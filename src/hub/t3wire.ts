import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const T3_SOURCE_ID = "magpie-t3code-hub";
export const T3_HTTP_SOURCE_ID = "magpie-t3code-hub-http";
export const T3_DEFAULT_LABEL = "Magpie";
export const T3_HTTP_DEFAULT_LABEL = "Magpie (HTTP)";

export type T3SourceKind = "cliproxy" | "http";

/**
 * Exact marker T3 Code writes into settings.json after moving a literal secret
 * into its encrypted ServerSecretStore.
 */
export const T3_SECRET_REDACTED = "\u2022\u2022\u2022\u2022\u2022\u2022";

export interface T3WireResult {
  changed: boolean;
  wired: boolean;
  status:
    | "disabled"
    | "t3-not-found"
    | "invalid-settings"
    | "up-to-date"
    | "disabled-in-t3"
    | "updated"
    | "removed"
    | "not-present";
  wiredKeyHash: string;
  error?: string;
}

export interface T3SourceInspection {
  sourceId: string;
  kind: T3SourceKind;
  exists: boolean;
  installed: boolean;
  upToDate: boolean;
  disabledInT3: boolean;
  label: string;
  url: string;
  error?: string;
}

export interface SyncT3CodeSourceOptions {
  settingsPath: string | null;
  sourceId: string;
  kind: T3SourceKind;
  url: string;
  managementKey: string;
  lastWiredKeyHash?: string;
  forceKey?: boolean;
  forceEnable?: boolean;
  label?: string;
}

export interface SyncT3CodeHubOptions {
  settingsPath: string | null;
  url: string;
  managementKey: string;
  lastWiredKeyHash?: string;
  forceKey?: boolean;
  forceEnable?: boolean;
  label?: string;
}

export interface T3WireState {
  lastWiredKeyHash: string;
  hubOptOut?: boolean;
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function isT3SecretReference(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { provider?: unknown }).provider === "string"
  );
}

export function isT3ManagedSecret(value: unknown): boolean {
  return value === T3_SECRET_REDACTED || isT3SecretReference(value);
}

/**
 * Resolves T3 Code's settings.json path:
 *   $T3CODE_HOME (expanding leading ~) else ~/.t3, then userdata/settings.json.
 */
export function resolveT3SettingsPath(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): string {
  const raw = (env.T3CODE_HOME ?? "").trim();
  let base: string;
  if (!raw) {
    base = join(home, ".t3");
  } else if (raw === "~") {
    base = home;
  } else if (raw.startsWith("~/") || raw.startsWith("~\\")) {
    base = join(home, raw.slice(2));
  } else {
    base = raw;
  }
  return join(base, "userdata", "settings.json");
}

function wireStatePath(dataDir: string): string {
  return join(dataDir, "t3wire.json");
}

export function readWireState(dataDir: string): T3WireState {
  try {
    const raw = JSON.parse(readFileSync(wireStatePath(dataDir), "utf8")) as Record<string, unknown>;
    return {
      lastWiredKeyHash: typeof raw.lastWiredKeyHash === "string" ? raw.lastWiredKeyHash : "",
      ...(raw.hubOptOut === true ? { hubOptOut: true } : {}),
    };
  } catch {
    return { lastWiredKeyHash: "" };
  }
}

export function writeWireState(dataDir: string, state: T3WireState): void {
  const target = wireStatePath(dataDir);
  const temp = `${target}.tmp.${process.pid}`;
  try {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, {
      mode: 0o600,
    });
    renameSync(temp, target);
  } catch {
    try {
      rmSync(temp, { force: true });
    } catch {
      // Best-effort cleanup.
    }
  }
}

export function readLastWiredKeyHash(dataDir: string): string {
  return readWireState(dataDir).lastWiredKeyHash;
}

export function writeLastWiredKeyHash(dataDir: string, keyHash: string): void {
  const prev = readWireState(dataDir);
  writeWireState(dataDir, { ...prev, lastWiredKeyHash: keyHash });
}

function readSettingsObject(settingsPath: string): {
  exists: boolean;
  data: Record<string, unknown> | null;
  error?: string;
} {
  if (!existsSync(settingsPath)) {
    return { exists: false, data: null };
  }
  try {
    const parsed = JSON.parse(readFileSync(settingsPath, "utf8")) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { exists: true, data: null, error: "T3 Code settings.json is not a JSON object." };
    }
    return { exists: true, data: parsed as Record<string, unknown> };
  } catch (error) {
    return {
      exists: true,
      data: null,
      error: `Could not parse T3 Code settings.json: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function writeSettingsAtomic(settingsPath: string, data: Record<string, unknown>): void {
  let mode = 0o600;
  try {
    mode = statSync(settingsPath).mode & 0o777;
  } catch {
    // Default to 0600 if stat fails.
  }
  mkdirSync(dirname(settingsPath), { recursive: true });
  const temp = `${settingsPath}.magpie-t3code-hub.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode });
    renameSync(temp, settingsPath);
  } catch (error) {
    try {
      rmSync(temp, { force: true });
    } catch {
      // Best-effort cleanup.
    }
    throw error;
  }
}

function keyMatchesEntry(
  entry: Record<string, unknown>,
  managementKey: string,
  lastWiredKeyHash: string,
): boolean {
  if (entry.managementKey === managementKey) return true;
  if (isT3ManagedSecret(entry.managementKey)) {
    // T3 Code moved our literal key into its encrypted secret store and left "••••••".
    // Treat as matching unless we know managementKey rotated since last sync.
    if (!lastWiredKeyHash) return true;
    return lastWiredKeyHash === hashSecret(managementKey);
  }
  return false;
}

export function inspectT3CodeSource(options: {
  settingsPath: string | null;
  sourceId: string;
  kind: T3SourceKind;
  url: string;
  managementKey: string;
  lastWiredKeyHash?: string;
  defaultLabel?: string;
}): T3SourceInspection {
  const {
    settingsPath,
    sourceId,
    kind,
    url,
    managementKey,
    lastWiredKeyHash = "",
    defaultLabel = kind === "http" ? T3_HTTP_DEFAULT_LABEL : T3_DEFAULT_LABEL,
  } = options;

  if (!settingsPath) {
    return {
      sourceId,
      kind,
      exists: false,
      installed: false,
      upToDate: false,
      disabledInT3: false,
      label: defaultLabel,
      url,
    };
  }

  const { exists, data, error } = readSettingsObject(settingsPath);
  if (!exists || error || !data) {
    return {
      sourceId,
      kind,
      exists,
      installed: false,
      upToDate: false,
      disabledInT3: false,
      label: defaultLabel,
      url,
      ...(error ? { error } : {}),
    };
  }

  const sources = data.usageLimitSources;
  const rawEntry =
    typeof sources === "object" && sources !== null && !Array.isArray(sources)
      ? (sources as Record<string, unknown>)[sourceId]
      : undefined;
  if (typeof rawEntry !== "object" || rawEntry === null || Array.isArray(rawEntry)) {
    return {
      sourceId,
      kind,
      exists: true,
      installed: false,
      upToDate: false,
      disabledInT3: false,
      label: defaultLabel,
      url,
    };
  }

  const entry = rawEntry as Record<string, unknown>;
  const disabledInT3 = entry.enabled === false;
  const urlMatches = entry.kind === kind && entry.url === url;
  const keyMatches = keyMatchesEntry(entry, managementKey, lastWiredKeyHash);

  return {
    sourceId,
    kind,
    exists: true,
    installed: true,
    upToDate: urlMatches && keyMatches && !disabledInT3,
    disabledInT3,
    label: typeof entry.label === "string" && entry.label.trim() ? entry.label.trim() : defaultLabel,
    url: typeof entry.url === "string" ? entry.url : url,
  };
}

/**
 * Registers or updates `usageLimitSources[sourceId]` in T3 Code's settings.json.
 *
 * Safety guarantees:
 * - Never creates ~/.t3 or settings.json when T3 Code is not installed.
 * - Never overwrites invalid JSON.
 * - Preserves all other settings, all other sources, user-customized label, and
 *   (unless `forceEnable` is true) whether the user manually disabled it.
 * - Respects T3 Code's encrypted secret marker ("••••••") so restarts do not
 *   repeatedly rewrite settings.json.
 */
export function syncT3CodeSource(options: SyncT3CodeSourceOptions): T3WireResult {
  const {
    settingsPath,
    sourceId,
    kind,
    url,
    managementKey,
    lastWiredKeyHash = "",
    forceKey = false,
    forceEnable = false,
    label = kind === "http" ? T3_HTTP_DEFAULT_LABEL : T3_DEFAULT_LABEL,
  } = options;

  if (!settingsPath) {
    return { changed: false, wired: false, status: "disabled", wiredKeyHash: "" };
  }

  const { exists, data, error } = readSettingsObject(settingsPath);
  if (!exists) {
    return { changed: false, wired: false, status: "t3-not-found", wiredKeyHash: "" };
  }
  if (error || !data) {
    return { changed: false, wired: false, status: "invalid-settings", wiredKeyHash: "", error };
  }

  const existingSources = data.usageLimitSources;
  const sources: Record<string, unknown> =
    typeof existingSources === "object" && existingSources !== null && !Array.isArray(existingSources)
      ? { ...(existingSources as Record<string, unknown>) }
      : {};

  const rawPrev = sources[sourceId];
  const prev =
    typeof rawPrev === "object" && rawPrev !== null && !Array.isArray(rawPrev)
      ? (rawPrev as Record<string, unknown>)
      : null;

  const keptLabel =
    prev && typeof prev.label === "string" && prev.label.trim() ? prev.label.trim() : label;

  const enabled = forceEnable
    ? true
    : prev && typeof prev.enabled === "boolean"
      ? prev.enabled
      : true;

  const currentKeyHash = hashSecret(managementKey);
  const prevHasManagedSecret = prev ? isT3ManagedSecret(prev.managementKey) : false;
  const keyAlreadySynced = prev ? keyMatchesEntry(prev, managementKey, lastWiredKeyHash) : false;

  const nextKeyValue =
    prev && !forceKey && prevHasManagedSecret && keyAlreadySynced
      ? prev.managementKey
      : managementKey;

  const nextEntry = {
    kind,
    label: keptLabel,
    url,
    managementKey: nextKeyValue,
    enabled,
  };

  const same =
    prev !== null &&
    prev.kind === nextEntry.kind &&
    prev.label === nextEntry.label &&
    prev.url === nextEntry.url &&
    prev.enabled === nextEntry.enabled &&
    JSON.stringify(prev.managementKey) === JSON.stringify(nextEntry.managementKey);

  if (same) {
    return {
      changed: false,
      wired: true,
      status: enabled ? "up-to-date" : "disabled-in-t3",
      wiredKeyHash: keyAlreadySynced ? currentKeyHash : "",
    };
  }

  sources[sourceId] = nextEntry;
  writeSettingsAtomic(settingsPath, { ...data, usageLimitSources: sources });
  return {
    changed: true,
    wired: true,
    status: "updated",
    wiredKeyHash: currentKeyHash,
  };
}

/** Removes only `usageLimitSources[sourceId]` from T3 Code's settings.json. */
export function removeT3CodeSource(options: {
  settingsPath: string | null;
  sourceId: string;
}): T3WireResult {
  const { settingsPath, sourceId } = options;
  if (!settingsPath) {
    return { changed: false, wired: false, status: "disabled", wiredKeyHash: "" };
  }
  const { exists, data, error } = readSettingsObject(settingsPath);
  if (!exists) {
    return { changed: false, wired: false, status: "t3-not-found", wiredKeyHash: "" };
  }
  if (error || !data) {
    return { changed: false, wired: false, status: "invalid-settings", wiredKeyHash: "", error };
  }

  const sources = data.usageLimitSources;
  if (
    typeof sources !== "object" ||
    sources === null ||
    Array.isArray(sources) ||
    !(sourceId in sources)
  ) {
    return { changed: false, wired: false, status: "not-present", wiredKeyHash: "" };
  }

  const nextSources = { ...(sources as Record<string, unknown>) };
  delete nextSources[sourceId];
  const nextData = { ...data };
  if (Object.keys(nextSources).length === 0) {
    delete nextData.usageLimitSources;
  } else {
    nextData.usageLimitSources = nextSources;
  }
  writeSettingsAtomic(settingsPath, nextData);
  return { changed: true, wired: false, status: "removed", wiredKeyHash: "" };
}

export function syncT3CodeHub(options: SyncT3CodeHubOptions): T3WireResult {
  return syncT3CodeSource({
    ...options,
    sourceId: T3_SOURCE_ID,
    kind: "cliproxy",
    label: options.label ?? T3_DEFAULT_LABEL,
  });
}
