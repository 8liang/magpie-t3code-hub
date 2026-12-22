// Magpie sidebar page bootstrap: runs inside Magpie's sandboxed iframe
// (connect-src 'none') and redirects to the plugin's local HTTP server
// (or magpie.service when opened via `magpie web`).

(async () => {
  const DEFAULT_PORT = 4319;
  const BRIDGE_TIMEOUT_MS = 2500;
  let port = DEFAULT_PORT;
  let host = "127.0.0.1";
  let theme = "";
  let lang = "";
  let service = "";

  const withTimeout = (promise, ms) =>
    Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
    ]);

  try {
    if (window.magpie?.ready) {
      const info = await withTimeout(window.magpie.ready, BRIDGE_TIMEOUT_MS);
      if (info) {
        if (typeof info.dark === "boolean") theme = info.dark ? "dark" : "light";
        if (typeof info.lang === "string" && info.lang.trim()) lang = info.lang.trim();
      }
    }
  } catch {
    // Fallback to browser defaults.
  }

  const isZh = (lang || navigator.language || "").toLowerCase().startsWith("zh");
  const said = document.getElementById("said");
  if (said) said.textContent = isZh ? "正在连接本地服务…" : "Connecting to local hub…";

  try {
    const s = window.magpie?.service;
    if (typeof s === "string" && /^https?:\/\//.test(s)) service = s;
  } catch {
    // Desktop or older Magpie.
  }

  try {
    if (window.magpie?.options?.get) {
      const opts = await withTimeout(window.magpie.options.get(), BRIDGE_TIMEOUT_MS);
      if (opts && typeof opts === "object") {
        const p = Number(opts.port);
        if (Number.isInteger(p) && p >= 1 && p <= 65535) port = p;
        if (typeof opts.host === "string" && opts.host.trim()) {
          const h = opts.host.trim();
          host = h === "0.0.0.0" || h === "::" ? "127.0.0.1" : h;
        }
      }
    }
  } catch {
    // Use defaults.
  }

  const applyParams = (u) => {
    if (theme) u.searchParams.set("theme", theme);
    if (lang) u.searchParams.set("lang", lang);
    const parentOrigin = new URLSearchParams(location.search).get("_o");
    if (parentOrigin) u.searchParams.set("_o", parentOrigin);
    return u.toString();
  };

  setTimeout(() => {
    if (!said) return;
    said.textContent = isZh
      ? `连不上本地服务（${host}:${port}），请确认插件已开启。`
      : `Cannot reach local hub (${host}:${port}). Make sure the plugin is enabled.`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = isZh ? "重试" : "Retry";
    btn.addEventListener("click", () => location.reload());
    said.append(document.createElement("br"), btn);
  }, 4500);

  if (service) {
    try {
      location.replace(applyParams(new URL(service, location.href)));
      return;
    } catch {
      location.replace(service);
      return;
    }
  }

  const formattedHost = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  location.replace(applyParams(new URL(`http://${formattedHost}:${port}/`)));
})();
