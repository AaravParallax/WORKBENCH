// Terminal dock (desktop only). Each tab is one native PTY session.
(() => {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (!invoke || !window.Terminal) return;
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const btn = (text, onclick) => el("button", { type: "button", textContent: text, onclick });
  const tabs = el("div", { className: "term-tabs" }), body = el("div", { className: "term-body" }), note = el("output");
  const shell = el("select", { ariaLabel: "Shell" }), cwd = el("input", { placeholder: "Folder in project", ariaLabel: "Working directory" });
  const find = el("input", { placeholder: "Search", ariaLabel: "Search terminal", onkeydown: e => { if (e.key === "Enter") active?.search[e.shiftKey ? "findPrevious" : "findNext"](find.value); } });
  const dock = el("section", { className: "term-dock", hidden: true, ariaLabel: "Terminal" },
    el("header", {}, tabs, shell, cwd, btn("New", () => open()), find, btn("Copy", () => copy()), btn("Paste", () => paste()), btn("Hide", () => toggle()), note), body);
  const toggleButton = btn("Terminal", () => toggle()); toggleButton.className = "term-toggle"; toggleButton.title = "Ctrl+`";
  document.body.append(dock, toggleButton);
  const sessions = new Set(); let active = null;
  const say = e => { note.textContent = e ? String(e) : ""; };
  const theme = () => {
    const css = getComputedStyle(document.body), v = n => css.getPropertyValue(n).trim();
    const dark = window.WBThemes?.get?.().dark ?? true;
    return {
      background: v("--bg"), foreground: v("--ink"), cursor: v("--tape") || v("--ink"), cursorAccent: v("--bg"),
      selectionBackground: v("--rule"),
      black: dark ? "#1a1d21" : "#2c313a", red: v("--err") || "#e06c75", green: dark ? "#7ee8a8" : "#1e7a46",
      yellow: v("--warn") || "#e5c07b", blue: dark ? "#61afef" : "#1d52b8", magenta: dark ? "#c678dd" : "#7c3aed",
      cyan: dark ? "#56b6c2" : "#0e7490", white: dark ? "#dcdfe4" : "#f4f6f8",
      brightBlack: v("--muted") || "#5c6370", brightRed: v("--err") || "#ff8a80", brightGreen: dark ? "#98f5be" : "#15803d",
      brightYellow: v("--warn") || "#f0d072", brightBlue: dark ? "#82caff" : "#2563eb", brightMagenta: dark ? "#d8a8ff" : "#9333ea",
      brightCyan: dark ? "#7fd8e2" : "#0891b2", brightWhite: dark ? "#ffffff" : "#ffffff"
    };
  };
  new MutationObserver(() => sessions.forEach(s => { s.term.options.theme = theme(); })).observe(document.body, { attributes: true, attributeFilter: ["data-theme", "style"] });
  const copy = () => { const text = active?.term.getSelection(); if (text) navigator.clipboard.writeText(text).catch(say); };
  const paste = () => { const s = active; if (s) navigator.clipboard.readText().then(t => s.term.paste(t)).catch(say); };

  function show(s) {
    active = s;
    for (const o of sessions) { o.pane.hidden = o !== s; o.tab.ariaSelected = String(o === s); }
    if (s && !dock.hidden) requestAnimationFrame(() => { s.fit.fit(); s.term.focus(); });
  }
  function close(s) {
    s.closed = true; sessions.delete(s); s.fitObserver?.disconnect(); s.pane.remove(); s.group.remove(); s.term.dispose();
    invoke("term_close", { session: s.id }).catch(say);
    if (active === s) show([...sessions].pop() || null);
  }
  async function open() {
    say();
    const pane = el("div", { className: "term-pane" }); body.append(pane);
    for (const o of sessions) o.pane.hidden = true;
    const term = new Terminal({ fontFamily: getComputedStyle(document.body).getPropertyValue("--mono") || "monospace", fontSize: 13, theme: theme(), scrollback: 5000 });
    const fit = new FitAddon.FitAddon(), search = new SearchAddon.SearchAddon();
    term.loadAddon(fit); term.loadAddon(search); term.open(pane); fit.fit();
    let id;
    try { id = await invoke("term_open", { folder: window.wbFolder?.id ?? null, shell: shell.value, cwd: cwd.value, cols: term.cols, rows: term.rows }); }
    catch (e) { term.dispose(); pane.remove(); show(active); return say(e); }
    const tab = btn(`${shell.value} ${id}`, () => show(s)); tab.role = "tab";
    const x = btn("×", () => close(s)); x.ariaLabel = `Close terminal ${id}`;
    const group = el("span", {}, tab, x), s = { id, term, fit, search, pane, tab, group, closed: false };
    sessions.add(s); tabs.append(group);
    const send = data => {
      if (!s.closed) invoke("term_write", { session: id, data }).catch(e => { if (!s.closed) say(e); });
    };
    term.onData(send);
    term.onResize(({ cols, rows }) => invoke("term_resize", { session: id, cols, rows }).catch(say));
    term.attachCustomKeyEventHandler(e => {
      const key = e.ctrlKey && e.shiftKey && e.code;
      if (key !== "KeyC" && key !== "KeyV") return !(e.ctrlKey && e.code === "Backquote");
      if (e.type === "keydown") { e.preventDefault(); key === "KeyC" ? copy() : paste(); }
      return false;
    });
    show(s);
    const fitObserver = new ResizeObserver(() => { if (!s.closed && !pane.hidden && !dock.hidden) fit.fit(); });
    fitObserver.observe(pane);
    s.fitObserver = fitObserver;
    let idle = 16;
    while (!s.closed) {
      try {
        const [bytes, code] = await invoke("term_read", { session: id });
        if (s.closed) break;
        if (bytes.length) { await new Promise(done => term.write(new Uint8Array(bytes), done)); idle = 16; }
        else idle = Math.min(idle * 1.5, 150);
        if (code !== null) {
          term.write(`\r\n[process exited with code ${code}]\r\n`);
          tab.textContent = `${shell.value} ${id} · ${code}`;
          break;
        }
      } catch (e) { if (!s.closed) say(e); break; }
      await new Promise(done => setTimeout(done, idle));
    }
  }
  let loadingShells = null;
  async function toggle() {
    dock.hidden = !dock.hidden;
    if (dock.hidden) return;
    try {
      if (!shell.length) {
        loadingShells ||= invoke("term_shells");
        const names = await loadingShells;
        for (const name of names) shell.append(el("option", { value: name, textContent: name }));
      }
      sessions.size ? show(active || [...sessions].pop()) : await open();
    } catch (e) { say(e); }
  }
  addEventListener("keydown", e => { if (e.ctrlKey && e.code === "Backquote") { e.preventDefault(); toggle(); } }, true);
  new ResizeObserver(() => { if (!dock.hidden && active && !active.pane.hidden) active.fit.fit(); }).observe(body);
  addEventListener("resize", () => { if (!dock.hidden && active) active.fit.fit(); });
  // A new project folder must not inherit shells from the old one.
  addEventListener("wb-folder", () => { [...sessions].forEach(close); cwd.value = ""; dock.hidden = true; });
})();
