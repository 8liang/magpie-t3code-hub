/**
 * Self-contained HTML control page served at `GET /` for Magpie's sidebar page.
 * Talks only to same-origin `/api/ui/*` endpoints authenticated with the
 * per-process random `X-UI-Token`.
 */
export function renderUiPage(options: {
  uiToken: string;
  initialState?: unknown;
  theme?: string;
  lang?: string;
}): string {
  const safeToken = JSON.stringify(options.uiToken);
  const safeInitialState = JSON.stringify(options.initialState ?? null).replace(/</g, "\\u003c");
  const initialTheme = options.theme === "dark" || options.theme === "light" ? options.theme : "";
  const isZh = (options.lang ?? "zh").toLowerCase().startsWith("zh");

  return `<!doctype html>
<html lang="${isZh ? "zh-CN" : "en"}"${initialTheme ? ` data-theme="${initialTheme}"` : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>T3 Code Hub</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f8f9fb;
    --surface: #ffffff;
    --surface-subtle: #f3f4f6;
    --fg: #111827;
    --muted: #6b7280;
    --border: #e5e7eb;
    --accent: #4f46e5;
    --accent-soft: rgba(79, 70, 229, 0.1);
    --ok: #16a34a;
    --ok-soft: rgba(22, 163, 74, 0.12);
    --warn: #d97706;
    --warn-soft: rgba(217, 119, 6, 0.12);
    --danger: #dc2626;
    --danger-soft: rgba(220, 38, 38, 0.1);
    --radius: 12px;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #111318;
      --surface: #181b22;
      --surface-subtle: #20242e;
      --fg: #f3f4f6;
      --muted: #9ca3af;
      --border: #2a2f3a;
      --accent: #818cf8;
      --accent-soft: rgba(129, 140, 248, 0.16);
      --ok: #4ade80;
      --ok-soft: rgba(74, 222, 128, 0.14);
      --warn: #fbbf24;
      --warn-soft: rgba(251, 191, 36, 0.14);
      --danger: #f87171;
      --danger-soft: rgba(248, 113, 113, 0.14);
    }
  }
  :root[data-theme="dark"] {
    --bg: #111318;
    --surface: #181b22;
    --surface-subtle: #20242e;
    --fg: #f3f4f6;
    --muted: #9ca3af;
    --border: #2a2f3a;
    --accent: #818cf8;
    --accent-soft: rgba(129, 140, 248, 0.16);
    --ok: #4ade80;
    --ok-soft: rgba(74, 222, 128, 0.14);
    --warn: #fbbf24;
    --warn-soft: rgba(251, 191, 36, 0.14);
    --danger: #f87171;
    --danger-soft: rgba(248, 113, 113, 0.14);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 20px 24px 36px;
    background: var(--bg);
    color: var(--fg);
    font: 13px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  }
  .wrap { max-width: 880px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
  .header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .header h1 { margin: 0; font-size: 18px; font-weight: 600; }
  .header p { margin: 2px 0 0; color: var(--muted); font-size: 12.5px; }
  .header-right { display: flex; align-items: center; gap: 8px; }
  .pill {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 500;
    background: var(--ok-soft); color: var(--ok);
  }
  .pill.warn { background: var(--warn-soft); color: var(--warn); }
  .pill.muted { background: var(--surface-subtle); color: var(--muted); }
  .card {
    background: var(--surface); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 16px 18px;
  }
  .card-title { margin: 0 0 4px; font-size: 14px; font-weight: 600; }
  .card-sub { margin: 0 0 14px; color: var(--muted); font-size: 12px; }
  .modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
  .mode-card {
    border: 1px solid var(--border); border-radius: 10px; padding: 14px;
    display: flex; flex-direction: column; gap: 10px; background: var(--surface);
  }
  .mode-card.active { border-color: var(--accent); background: var(--accent-soft); }
  .mode-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .mode-name { font-weight: 600; font-size: 13.5px; display: flex; align-items: center; gap: 6px; }
  .tag {
    font-size: 11px; padding: 1px 7px; border-radius: 999px;
    background: var(--ok-soft); color: var(--ok); font-weight: 500;
  }
  .mode-desc { margin: 0; color: var(--muted); font-size: 12px; min-height: 36px; }
  .endpoint {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px;
    padding: 6px 8px; border-radius: 6px; background: var(--surface-subtle);
    color: var(--fg); word-break: break-all;
  }
  .actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: auto; }
  button {
    font: inherit; font-size: 12.5px; font-weight: 500; padding: 6px 12px;
    border-radius: 7px; border: 1px solid var(--border); background: var(--surface);
    color: var(--fg); cursor: pointer; transition: opacity .12s ease;
  }
  button:hover:not(:disabled) { opacity: 0.85; }
  button:disabled { opacity: 0.5; cursor: not-allowed; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  button.danger { color: var(--danger); border-color: var(--danger-soft); background: var(--danger-soft); }
  .meta-line { margin-top: 12px; font-size: 11.5px; color: var(--muted); display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .toast {
    padding: 8px 12px; border-radius: 8px; font-size: 12.5px;
    background: var(--ok-soft); color: var(--ok); display: none;
  }
  .toast.error { background: var(--danger-soft); color: var(--danger); }
  .toast.show { display: block; }
  details summary { cursor: pointer; font-weight: 500; color: var(--muted); user-select: none; }
  .manual-grid { margin-top: 12px; display: flex; flex-direction: column; gap: 8px; }
  .field { display: grid; grid-template-columns: 120px 1fr auto auto; gap: 8px; align-items: center; }
  .field label { color: var(--muted); font-size: 12px; }
  .field input {
    width: 100%; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px;
    padding: 5px 8px; border-radius: 6px; border: 1px solid var(--border);
    background: var(--surface-subtle); color: var(--fg);
  }
  .acc-list { display: flex; flex-direction: column; gap: 8px; }
  .acc-row {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 9px 12px; border-radius: 8px; background: var(--surface-subtle); flex-wrap: wrap;
  }
  .acc-name { font-weight: 500; font-size: 12.5px; }
  .win-list { display: flex; gap: 6px; flex-wrap: wrap; }
  .win-chip {
    font-size: 11.5px; padding: 2px 8px; border-radius: 6px;
    background: var(--surface); border: 1px solid var(--border); color: var(--muted);
  }
  .empty { color: var(--muted); font-size: 12.5px; padding: 6px 0; }
</style>
</head>
<body>
  <div class="wrap">
    <div class="header">
      <div>
        <h1>T3 Code Hub</h1>
        <p id="subtitle"></p>
      </div>
      <div class="header-right">
        <span id="statusPill" class="pill muted">…</span>
        <button id="refreshBtn" type="button"></button>
      </div>
    </div>

    <div id="toast" class="toast"></div>

    <section class="card">
      <h2 class="card-title" id="installTitle"></h2>
      <p class="card-sub" id="installSub"></p>
      <div class="modes" id="modes"></div>
      <div class="meta-line" id="t3Meta"></div>
    </section>

    <section class="card">
      <details>
        <summary id="manualSummary"></summary>
        <div class="manual-grid" id="manualGrid"></div>
      </details>
    </section>

    <section class="card">
      <h2 class="card-title" id="accountsTitle"></h2>
      <p class="card-sub" id="accountsSub"></p>
      <div class="acc-list" id="accountsList"></div>
    </section>
  </div>

<script>
(() => {
  const UI_TOKEN = ${safeToken};
  const INITIAL_STATE = ${safeInitialState};
  const zh = (document.documentElement.lang || navigator.language || "").toLowerCase().startsWith("zh");
  const L = zh ? {
    subtitle: "将 Magpie 各账号额度同步到 T3 Code 的 Usage → Limits",
    refresh: "刷新",
    running: (n) => "● 运行中 · " + n + " 个账号",
    installTitle: "安装到 T3 Code",
    installSub: "选择一种接入方式，一键写入 T3 Code 配置并自动热加载（可随时移除）。",
    hubTitle: "以 Hub 形式安装",
    hubTag: "推荐",
    hubDesc: "CLIProxyAPI 协议，在 T3 Code 中以原生进度条卡片展示；Claude/Codex 原生合并，其他供应商由 Magpie 账号承载。",
    httpTitle: "以 HTTP 形式安装",
    httpDesc: "通用 HTTP JSON 接口（version: 1），所有供应商及全部窗口独立展示（当前 T3 Code 以文本列表渲染）。",
    installed: "已安装",
    disabledInT3: "已在 T3 Code 中禁用",
    notInstalled: "未安装",
    needsSync: "配置有变更",
    installHub: "以 Hub 形式安装",
    installHttp: "以 HTTP 形式安装",
    resync: "重新同步",
    remove: "从 T3 Code 移除",
    t3Path: "T3 Code 配置：",
    t3Missing: "未检测到本机 T3 Code 配置文件（请先安装并打开一次 T3 Code）。",
    manualSummary: "手动 / 远程接入信息",
    hubUrl: "Hub 地址",
    httpUrl: "HTTP source 地址",
    key: "Management key",
    copy: "复制",
    copied: "已复制",
    show: "显示",
    hide: "隐藏",
    accountsTitle: "当前额度预览",
    accountsSub: "实时读取自 Magpie 网关",
    noAccounts: "暂无可展示的额度账号。",
    installedMsg: (m) => (m === "cliproxy" ? "已以 Hub 形式安装到 T3 Code（按 ⌘U 查看）" : "已以 HTTP 形式安装到 T3 Code（按 ⌘U 查看）"),
    removedMsg: (m) => (m === "cliproxy" ? "已从 T3 Code 移除 Hub 配置" : "已从 T3 Code 移除 HTTP 配置"),
    left: "剩",
  } : {
    subtitle: "Sync Magpie account quotas into T3 Code Usage → Limits",
    refresh: "Refresh",
    running: (n) => "● Running · " + n + " accounts",
    installTitle: "Install into T3 Code",
    installSub: "Choose an integration mode to write directly into T3 Code settings with hot reload.",
    hubTitle: "Install as Hub",
    hubTag: "Recommended",
    hubDesc: "CLIProxyAPI protocol with T3 Code's native progress-bar cards. Claude/Codex merge natively; other providers ride on Magpie.",
    httpTitle: "Install as HTTP Source",
    httpDesc: "Generic HTTP JSON endpoint (version: 1) exposing every provider and window directly (rendered as a text list in T3 Code).",
    installed: "Installed",
    disabledInT3: "Disabled in T3 Code",
    notInstalled: "Not installed",
    needsSync: "Out of sync",
    installHub: "Install as Hub",
    installHttp: "Install as HTTP",
    resync: "Re-sync",
    remove: "Remove from T3 Code",
    t3Path: "T3 Code settings: ",
    t3Missing: "Local T3 Code settings.json not found (launch T3 Code once first).",
    manualSummary: "Manual / Remote setup",
    hubUrl: "Hub URL",
    httpUrl: "HTTP source URL",
    key: "Management key",
    copy: "Copy",
    copied: "Copied",
    show: "Show",
    hide: "Hide",
    accountsTitle: "Current Quotas",
    accountsSub: "Live from Magpie gateway",
    noAccounts: "No drawable quota accounts yet.",
    installedMsg: (m) => (m === "cliproxy" ? "Installed Hub into T3 Code (press ⌘U)" : "Installed HTTP source into T3 Code (press ⌘U)"),
    removedMsg: (m) => (m === "cliproxy" ? "Removed Hub from T3 Code" : "Removed HTTP source from T3 Code"),
    left: "left",
  };

  document.getElementById("subtitle").textContent = L.subtitle;
  document.getElementById("refreshBtn").textContent = L.refresh;
  document.getElementById("installTitle").textContent = L.installTitle;
  document.getElementById("installSub").textContent = L.installSub;
  document.getElementById("manualSummary").textContent = L.manualSummary;
  document.getElementById("accountsTitle").textContent = L.accountsTitle;
  document.getElementById("accountsSub").textContent = L.accountsSub;

  let toastTimer = null;
  let reloading = false;
  function showToast(msg, isError = false) {
    if (reloading) return;
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.className = "toast show" + (isError ? " error" : "");
    clearTimeout(toastTimer);
    if (!isError) {
      toastTimer = setTimeout(() => { el.className = "toast"; }, 4000);
    }
  }

  async function api(path, body) {
    const res = await fetch(path, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      headers: {
        "x-ui-token": UI_TOKEN,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (res.status === 401) {
      // The hub restarted with a new per-process UI token. GET / embeds the
      // current token, so reload to recover instead of showing "unauthorized".
      if (!reloading) {
        reloading = true;
        location.reload();
      }
      throw new Error("unauthorized");
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    return data;
  }

  function el(tag, attrs = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "on") for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
      else if (k in node) node[k] = v;
      else node.setAttribute(k, v);
    }
    node.append(...kids);
    return node;
  }

  async function copyText(value, btn) {
    try {
      await navigator.clipboard.writeText(value);
      btn.textContent = L.copied;
      setTimeout(() => { btn.textContent = L.copy; }, 1500);
    } catch {}
  }

  function renderModeCard(mode, info, endpointUrl, t3Installed) {
    const isHub = mode === "cliproxy";
    const active = info.installed && !info.disabledInT3;
    const statusText = !info.installed
      ? L.notInstalled
      : info.disabledInT3
        ? L.disabledInT3
        : info.upToDate
          ? L.installed
          : L.needsSync;
    const pillClass = !info.installed ? "pill muted" : info.upToDate ? "pill" : "pill warn";

    const title = el("div", { className: "mode-name" }, isHub ? L.hubTitle : L.httpTitle);
    if (isHub) title.append(el("span", { className: "tag", textContent: L.hubTag }));

    const actions = el("div", { className: "actions" });
    const installBtn = el("button", {
      type: "button",
      className: info.installed && info.upToDate ? "" : "primary",
      disabled: !t3Installed,
      textContent: info.installed && !info.disabledInT3 ? L.resync : (isHub ? L.installHub : L.installHttp),
    });
    installBtn.addEventListener("click", async () => {
      installBtn.disabled = true;
      try {
        const res = await api("./api/ui/t3/install", { mode });
        renderState(res.state);
        showToast(L.installedMsg(mode));
      } catch (err) {
        showToast(err.message || String(err), true);
        installBtn.disabled = false;
      }
    });
    actions.append(installBtn);

    if (info.installed) {
      const removeBtn = el("button", {
        type: "button",
        className: "danger",
        textContent: L.remove,
      });
      removeBtn.addEventListener("click", async () => {
        removeBtn.disabled = true;
        try {
          const res = await api("./api/ui/t3/remove", { mode });
          renderState(res.state);
          showToast(L.removedMsg(mode));
        } catch (err) {
          showToast(err.message || String(err), true);
          removeBtn.disabled = false;
        }
      });
      actions.append(removeBtn);
    }

    return el(
      "div",
      { className: "mode-card" + (active ? " active" : "") },
      el("div", { className: "mode-head" }, title, el("span", { className: pillClass, textContent: statusText })),
      el("p", { className: "mode-desc", textContent: isHub ? L.hubDesc : L.httpDesc }),
      el("div", { className: "endpoint", textContent: endpointUrl }),
      actions,
    );
  }

  function renderField(label, value, secret = false) {
    const input = el("input", { readOnly: true, type: secret ? "password" : "text", value });
    input.addEventListener("focus", () => input.select());
    const copyBtn = el("button", { type: "button", textContent: L.copy });
    copyBtn.addEventListener("click", () => copyText(value, copyBtn));
    const toggle = secret ? el("button", { type: "button", textContent: L.show }) : el("span");
    if (secret) {
      toggle.addEventListener("click", () => {
        const hidden = input.type === "password";
        input.type = hidden ? "text" : "password";
        toggle.textContent = hidden ? L.hide : L.show;
      });
    }
    return el("div", { className: "field" }, el("label", { textContent: label }), input, copyBtn, toggle);
  }

  function renderState(state) {
    const pill = document.getElementById("statusPill");
    if (state.upstreamError) {
      pill.className = "pill warn";
      pill.textContent = state.upstreamError;
    } else {
      pill.className = "pill";
      pill.textContent = L.running(state.accounts.length);
    }

    const modes = document.getElementById("modes");
    modes.replaceChildren(
      renderModeCard("cliproxy", state.hub, state.url, state.t3Installed),
      renderModeCard("http", state.http, state.httpUrl, state.t3Installed),
    );

    const meta = document.getElementById("t3Meta");
    meta.textContent = state.t3Installed
      ? L.t3Path + state.t3SettingsPath
      : L.t3Missing;

    const manual = document.getElementById("manualGrid");
    manual.replaceChildren(
      renderField(L.hubUrl, state.url, false),
      renderField(L.httpUrl, state.httpUrl, false),
      renderField(L.key, state.managementKey, true),
    );

    const list = document.getElementById("accountsList");
    if (!state.accounts.length) {
      list.replaceChildren(el("div", { className: "empty", textContent: state.upstreamError || L.noAccounts }));
    } else {
      list.replaceChildren(
        ...state.accounts.map((acc) =>
          el(
            "div",
            { className: "acc-row" },
            el("div", { className: "acc-name", textContent: acc.label }),
            el(
              "div",
              { className: "win-list" },
              ...acc.windows.map((w) => {
                const rem = Math.max(0, Math.round(100 - w.usedPercent));
                return el("span", {
                  className: "win-chip",
                  textContent: zh ? (w.label + " " + L.left + " " + rem + "%") : (w.label + " " + rem + "% " + L.left),
                });
              }),
            ),
          ),
        ),
      );
    }
  }

  async function load() {
    try {
      const state = await api("./api/ui/state");
      renderState(state);
    } catch (err) {
      showToast(err.message || String(err), true);
    }
  }

  document.getElementById("refreshBtn").addEventListener("click", load);
  if (INITIAL_STATE) {
    try {
      renderState(INITIAL_STATE);
    } catch (err) {
      showToast(err.message || String(err), true);
    }
  } else {
    load();
  }
})();
</script>
</body>
</html>`;
}
