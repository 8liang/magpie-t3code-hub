import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHub } from "../src/hub/server";
import {
  hashSecret,
  readLastWiredKeyHash,
  readWireState,
  resolveT3SettingsPath,
  syncT3CodeHub,
  T3_HTTP_SOURCE_ID,
  T3_SECRET_REDACTED,
  T3_SOURCE_ID,
} from "../src/hub/t3wire";
import { fixture, NOW } from "./fixtures";

const silent = { info() {}, warn() {}, error() {} };

describe("T3 Code auto-wire", () => {
  test("resolves settings.json from default home or T3CODE_HOME", () => {
    expect(resolveT3SettingsPath({}, "/Users/tester")).toBe(
      "/Users/tester/.t3/userdata/settings.json",
    );
    expect(resolveT3SettingsPath({ T3CODE_HOME: "~/custom-t3" }, "/Users/tester")).toBe(
      "/Users/tester/custom-t3/userdata/settings.json",
    );
    expect(resolveT3SettingsPath({ T3CODE_HOME: "/opt/t3" }, "/Users/tester")).toBe(
      "/opt/t3/userdata/settings.json",
    );
  });

  test("never creates settings.json when T3 Code is not installed", () => {
    const dir = mkdtempSync(join(tmpdir(), "magpie-t3wire-missing-"));
    try {
      const settingsPath = join(dir, "userdata", "settings.json");
      const result = syncT3CodeHub({
        settingsPath,
        url: "http://127.0.0.1:4319",
        managementKey: "mgt_secret",
      });
      expect(result.status).toBe("t3-not-found");
      expect(result.changed).toBe(false);
      expect(existsSync(settingsPath)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("refuses to overwrite invalid JSON in settings.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "magpie-t3wire-invalid-"));
    try {
      const settingsPath = join(dir, "settings.json");
      writeFileSync(settingsPath, "{ invalid json");
      const result = syncT3CodeHub({
        settingsPath,
        url: "http://127.0.0.1:4319",
        managementKey: "mgt_secret",
      });
      expect(result.status).toBe("invalid-settings");
      expect(result.changed).toBe(false);
      expect(readFileSync(settingsPath, "utf8")).toBe("{ invalid json");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("writes hub entry while preserving other settings, custom label, and disabled state", () => {
    const dir = mkdtempSync(join(tmpdir(), "magpie-t3wire-preserve-"));
    try {
      const settingsPath = join(dir, "settings.json");
      writeFileSync(
        settingsPath,
        JSON.stringify({
          theme: "dark",
          usageLimitSources: {
            other: { kind: "cliproxy", url: "http://127.0.0.1:9999", managementKey: "k", enabled: true },
          },
        }),
      );

      const first = syncT3CodeHub({
        settingsPath,
        url: "http://127.0.0.1:4319",
        managementKey: "mgt_key_1",
      });
      expect(first.changed).toBe(true);
      expect(first.status).toBe("updated");
      expect(first.wiredKeyHash).toBe(hashSecret("mgt_key_1"));

      const saved = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
      expect(saved.theme).toBe("dark");
      const sources = saved.usageLimitSources as Record<string, Record<string, unknown>>;
      expect(sources.other?.url).toBe("http://127.0.0.1:9999");
      expect(sources[T3_SOURCE_ID]).toEqual({
        kind: "cliproxy",
        label: "Magpie",
        url: "http://127.0.0.1:4319",
        managementKey: "mgt_key_1",
        enabled: true,
      });

      // Simulate T3 Code redacting the secret and user customizing label + disabling.
      sources[T3_SOURCE_ID] = {
        ...sources[T3_SOURCE_ID],
        label: "My Magpie",
        managementKey: T3_SECRET_REDACTED,
        enabled: false,
      };
      writeFileSync(settingsPath, JSON.stringify(saved));

      const second = syncT3CodeHub({
        settingsPath,
        url: "http://127.0.0.1:4319",
        managementKey: "mgt_key_1",
        lastWiredKeyHash: first.wiredKeyHash,
      });
      expect(second.changed).toBe(false);
      expect(second.status).toBe("disabled-in-t3");

      // Rotating managementKey rewrites the literal key while keeping label and disabled state.
      const rotated = syncT3CodeHub({
        settingsPath,
        url: "http://127.0.0.1:4319",
        managementKey: "mgt_key_2",
        lastWiredKeyHash: first.wiredKeyHash,
      });
      expect(rotated.changed).toBe(true);
      expect(rotated.wiredKeyHash).toBe(hashSecret("mgt_key_2"));
      const afterRotate = JSON.parse(readFileSync(settingsPath, "utf8")) as {
        usageLimitSources: Record<string, Record<string, unknown>>;
      };
      expect(afterRotate.usageLimitSources[T3_SOURCE_ID]).toEqual({
        kind: "cliproxy",
        label: "My Magpie",
        url: "http://127.0.0.1:4319",
        managementKey: "mgt_key_2",
        enabled: false,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("startHub auto-wires T3 Code settings.json and persists lastWiredKeyHash", async () => {
    const dir = mkdtempSync(join(tmpdir(), "magpie-t3wire-hub-"));
    const dataDir = join(dir, "data");
    const t3Dir = join(dir, "t3", "userdata");
    mkdirSync(t3Dir, { recursive: true });
    const settingsPath = join(t3Dir, "settings.json");
    writeFileSync(settingsPath, JSON.stringify({ theme: "system" }));

    const hub = await startHub({
      port: 0,
      managementKey: "mgt_auto_key",
      dataDir,
      t3SettingsPath: settingsPath,
      fetchQuotas: async () => fixture,
      logger: silent,
      now: () => NOW,
    });
    try {
      const settings = JSON.parse(readFileSync(settingsPath, "utf8")) as {
        usageLimitSources?: Record<string, Record<string, unknown>>;
      };
      expect(settings.usageLimitSources?.[T3_SOURCE_ID]).toEqual({
        kind: "cliproxy",
        label: "Magpie",
        url: hub.url,
        managementKey: "mgt_auto_key",
        enabled: true,
      });
      expect(readLastWiredKeyHash(dataDir)).toBe(hashSecret("mgt_auto_key"));
    } finally {
      await hub.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("UI API installs and removes both Hub and HTTP sources and respects hub opt-out", async () => {
    const dir = mkdtempSync(join(tmpdir(), "magpie-t3wire-ui-"));
    const dataDir = join(dir, "data");
    const t3Dir = join(dir, "t3", "userdata");
    mkdirSync(t3Dir, { recursive: true });
    const settingsPath = join(t3Dir, "settings.json");
    writeFileSync(settingsPath, JSON.stringify({ theme: "dark" }));

    const hub = await startHub({
      port: 0,
      managementKey: "mgt_ui_key",
      dataDir,
      t3SettingsPath: settingsPath,
      fetchQuotas: async () => fixture,
      logger: silent,
      now: () => NOW,
    });
    try {
      const pageRes = await fetch(`${hub.url}/`);
      expect(pageRes.status).toBe(200);
      const html = await pageRes.text();
      const tokenMatch = html.match(/const UI_TOKEN = "([a-f0-9]+)"/);
      expect(tokenMatch).not.toBeNull();
      const uiToken = tokenMatch![1]!;

      expect((await fetch(`${hub.url}/api/ui/state`)).status).toBe(401);

      // Magpie renders plugin pages inside a sandboxed iframe (Origin: null),
      // so custom X-UI-Token triggers a CORS preflight OPTIONS request.
      const preflight = await fetch(`${hub.url}/api/ui/state`, {
        method: "OPTIONS",
        headers: { origin: "null" },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe("null");
      expect(preflight.headers.get("access-control-allow-headers")).toContain("X-UI-Token");

      const uiHeaders = { "x-ui-token": uiToken, "content-type": "application/json" };
      const state0Res = await fetch(`${hub.url}/api/ui/state`, {
        headers: { "x-ui-token": uiToken, origin: "null" },
      });
      expect(state0Res.headers.get("access-control-allow-origin")).toBe("null");
      const state0 = (await state0Res.json()) as {
        hub: { installed: boolean };
        http: { installed: boolean };
      };
      expect(state0.hub.installed).toBe(true);
      expect(state0.http.installed).toBe(false);

      // Install HTTP source via UI API.
      const installHttp = await fetch(`${hub.url}/api/ui/t3/install`, {
        method: "POST",
        headers: uiHeaders,
        body: JSON.stringify({ mode: "http" }),
      });
      expect(installHttp.status).toBe(200);
      const afterHttp = JSON.parse(readFileSync(settingsPath, "utf8")) as {
        usageLimitSources?: Record<string, Record<string, unknown>>;
      };
      expect(afterHttp.usageLimitSources?.[T3_HTTP_SOURCE_ID]).toEqual({
        kind: "http",
        label: "Magpie (HTTP)",
        url: `${hub.url}/v1/hub/quotas`,
        managementKey: "mgt_ui_key",
        enabled: true,
      });

      // Remove Hub via UI API; HTTP remains and hubOptOut is recorded.
      const removeHub = await fetch(`${hub.url}/api/ui/t3/remove`, {
        method: "POST",
        headers: uiHeaders,
        body: JSON.stringify({ mode: "cliproxy" }),
      });
      expect(removeHub.status).toBe(200);
      expect(readWireState(dataDir).hubOptOut).toBe(true);
      const afterRemoveHub = JSON.parse(readFileSync(settingsPath, "utf8")) as {
        usageLimitSources?: Record<string, Record<string, unknown>>;
      };
      expect(afterRemoveHub.usageLimitSources?.[T3_SOURCE_ID]).toBeUndefined();
      expect(afterRemoveHub.usageLimitSources?.[T3_HTTP_SOURCE_ID]).toBeDefined();

      // Remove HTTP via UI API; usageLimitSources is cleaned up cleanly.
      const removeHttp = await fetch(`${hub.url}/api/ui/t3/remove`, {
        method: "POST",
        headers: uiHeaders,
        body: JSON.stringify({ mode: "http" }),
      });
      expect(removeHttp.status).toBe(200);
      const afterRemoveAll = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
      expect(afterRemoveAll.usageLimitSources).toBeUndefined();
      expect(afterRemoveAll.theme).toBe("dark");
    } finally {
      await hub.stop();
    }

    // Restarting after explicit hub removal must NOT re-add hub automatically.
    const restarted = await startHub({
      port: 0,
      managementKey: "mgt_ui_key",
      dataDir,
      t3SettingsPath: settingsPath,
      fetchQuotas: async () => fixture,
      logger: silent,
      now: () => NOW,
    });
    try {
      const afterRestart = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
      expect(afterRestart.usageLimitSources).toBeUndefined();
    } finally {
      await restarted.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
