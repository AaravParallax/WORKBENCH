// Run space and shared helpers. Both need the desktop commands; in a browser they say so.
(() => {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(Boolean)); return n; };
  const button = (textContent, onclick, cls = "act") => el("button", { type: "button", className: cls, textContent, onclick });
  const deck = document.querySelector(".deck");
  const run = el("section", { className: "tool run" });
  deck.append(run);
  const folder = () => window.wbFolder;
  const unsaved = () => docs.some(d => d.path && d.code !== d.saved) ? "Unsaved changes are not included." : "";
  const gate = (host, title) => {
    const why = !invoke ? "This needs the WORKBENCH desktop app." : !folder() ? "Open a folder to begin." : "";
    if (!why) return false;
    host.replaceChildren(el("h2", { textContent: title }), el("p", { className: "note", textContent: why }),
      invoke ? button("Open folder", () => document.getElementById("sidebar-open-folder").click()) : null);
    return true;
  };

  // ---- Run ----
  const procs = []; let selected = null, timer = null;
  const input = el("input", { id: "run-command", placeholder: "Command, for example npm run dev", spellcheck: false, onkeydown: e => { if (e.key === "Enter") start(); } });
  input.setAttribute("aria-label", "Command to run");
  const found = el("div", { className: "chips" }), tabs = el("div", { className: "chips" }), note = el("p", { className: "note" });
  const output = el("pre", { className: "output", tabIndex: 0 }), stopBtn = button("Stop", () => stop(), "act"), restartBtn = button("Restart", () => restart());
  output.setAttribute("aria-label", "Process output");

  async function detect() {
    const has = name => projectFiles.find(f => (f.webkitRelativePath || f.name) === `${folder().name}/${name}`);
    const list = [];
    const pkg = has("package.json");
    if (pkg) try {
      const names = Object.keys(JSON.parse(await pkg.text()).scripts || {}).filter(n => /^[\w:.-]+$/.test(n));
      list.push(...names.map(n => `npm run ${n}`));
    } catch { note.textContent = "package.json could not be read"; }
    if (has("Cargo.toml")) list.push("cargo run", "cargo test");
    if (has("main.py")) list.push("python main.py");
    found.replaceChildren(...list.map(c => button(c, () => { input.value = c; input.focus(); }, "chip")));
  }
  async function start() {
    const command = input.value.trim(); if (!command || !folder()) return;
    note.textContent = unsaved();
    try {
      const id = await invoke("run_start", { id: folder().id, command });
      procs.push(selected = { id, command, folder: folder().id, text: "", code: null });
      draw(); tick();
    } catch (e) { note.textContent = String(e); }
  }
  async function stop(p = selected) {
    if (p && p.code === null) { await invoke("run_stop", { proc: p.id }).catch(e => { note.textContent = String(e); }); tick(); }
  }
  async function restart() {
    if (!selected) return;
    if (selected.folder !== folder().id) { note.textContent = "That process belongs to another folder"; return; }
    await stop(); input.value = selected.command; await start();
  }
  let busy = false;
  async function tick() {
    clearTimeout(timer); if (busy) return; busy = true;
    for (const p of procs.filter(p => p.code === null)) {
      try {
        const [text, code] = await invoke("run_poll", { proc: p.id });
        p.text = (p.text + text.replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "")).slice(-200000); p.code = code;
      } catch (e) { p.text += `\n${e}`; p.code = -1; }
    }
    busy = false; draw();
    if (procs.some(p => p.code === null)) timer = setTimeout(tick, 200);
  }
  function draw() {
    tabs.replaceChildren(...procs.map(p => {
      const b = button(`${p.command} · ${p.code === null ? "running" : "exit " + p.code}`, () => { selected = p; draw(); }, "chip");
      b.setAttribute("aria-pressed", String(p === selected)); return b;
    }));
    const stick = output.scrollHeight - output.scrollTop - output.clientHeight < 40;
    output.textContent = selected ? selected.text : "Output appears here.";
    if (stick) output.scrollTop = output.scrollHeight;
    stopBtn.disabled = !selected || selected.code !== null; restartBtn.disabled = !selected;
  }
  function showRun() {
    if (gate(run, "Run")) return;
    if (!run.contains(input)) run.replaceChildren(el("h2", { textContent: "Run" }), found,
      el("div", { className: "bar" }, input, button("Run", start, "act primary"), restartBtn, stopBtn), note, tabs, output);
    detect(); draw();
  }

  const show = () => { if (document.body.dataset.space === "run") showRun(); };
  new MutationObserver(show).observe(document.body, { attributeFilter: ["data-space"] });
  window.addEventListener("wb-folder", () => setTimeout(show, 300));
  const goRun = () => document.querySelector('.space[title="Alt+5"]').click();
  commands.push(["Run a command", "Alt+5", () => { goRun(); input.focus(); }], ["Stop the selected process", "", () => stop()]);
  window.WBTools = { el, button, gate, unsaved, folder, invoke };
})();
