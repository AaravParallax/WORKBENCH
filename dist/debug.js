// Debug space: talks to debug_bridge.js, one JSON message per line.
(() => {
  const { el, button, gate, unsaved, folder, invoke } = window.WBTools;
  const view = el("section", { className: "tool debug" }); document.querySelector(".deck").append(view);
  let proc = null, frames = [], frame = 0, state = "stopped", partial = "", queue = Promise.resolve(), req = 0, shown = "", lines = [], decorations = [];
  const replies = new Map(), watches = [];
  const key = () => `wb_breakpoints_${folder()?.name}`;
  let points = {}; // file -> { line: condition }
  const list = () => Object.entries(points).flatMap(([file, l]) => Object.entries(l).map(([line, condition]) => ({ file, line: +line, condition })));

  const file = el("input", { id: "debug-file", placeholder: "Script to debug, for example app.js" }); file.setAttribute("aria-label", "Script to debug");
  const status = el("p", { className: "note", role: "status" });
  const code = el("div", { className: "output code" }), stack = el("div"), vars = el("div"), watchList = el("div"), bps = el("div"), log = el("pre", { className: "output console" });
  const expr = el("input", { id: "debug-eval", placeholder: "Evaluate an expression" }), watch = el("input", { id: "debug-watch", placeholder: "Add a watch" });
  expr.setAttribute("aria-label", "Evaluate an expression"); watch.setAttribute("aria-label", "Add a watch expression");
  const controls = [["Continue", "continue", "paused"], ["Pause", "pause", "running"], ["Step over", "next", "paused"], ["Step into", "stepIn", "paused"], ["Step out", "stepOut", "paused"]]
    .map(([label, cmd, when]) => Object.assign(button(label, () => send({ cmd })), { when }));
  const startBtn = button("Start", start, "act primary"), stopBtn = button("Stop", stop);

  const send = message => queue = queue.then(() => proc && invoke("service_send", { proc, data: JSON.stringify(message) + "\n" })).catch(e => { status.textContent = String(e); });
  const ask = message => new Promise(resolve => { replies.set(++req, resolve); send({ ...message, req }); });
  const print = t => { log.textContent = (log.textContent + t).slice(-100000); log.scrollTop = log.scrollHeight; };

  async function start() {
    if (proc || !file.value.trim()) return;
    log.textContent = ""; status.textContent = unsaved();
    try {
      [proc] = await invoke("service_start", { id: folder().id, name: "debug" });
      partial = ""; state = "running"; open(file.value.trim()); draw();
      send({ cmd: "launch", file: file.value.trim(), breakpoints: list() }); poll();
    } catch (e) { status.textContent = String(e); }
  }
  async function stop() { if (proc) { await invoke("run_stop", { proc }); } }
  function finish(note) { proc = null; state = "stopped"; frames = []; replies.clear(); status.textContent = note; draw(); }
  async function poll() {
    if (!proc) return;
    try {
      const [text, exit] = await invoke("run_poll", { proc });
      const chunks = (partial + text).split("\n"); partial = chunks.pop();
      for (const c of chunks) { try { handle(JSON.parse(c)); } catch { print(c + "\n"); } }
      if (exit !== null) return finish(status.textContent.startsWith("Program") ? status.textContent : "Stopped");
    } catch (e) { return finish(String(e)); }
    setTimeout(poll, 100);
  }
  function handle(m) {
    if (m.event === "output") print(m.text);
    else if (m.event === "error") { status.textContent = m.text; print(m.text + "\n"); }
    else if (m.event === "ended") status.textContent = `Program exited with code ${m.code}`;
    else if (m.event === "resumed") { state = "running"; frames = []; status.textContent = "Running"; draw(); }
    else if (m.event === "paused") { state = "paused"; frames = m.frames; select(0); status.textContent = `Paused at ${frames[0].file}:${frames[0].line}`; }
    else if (replies.has(m.req)) { replies.get(m.req)(m.event === "props" ? m.items : m.text); replies.delete(m.req); }
  }
  async function open(path) {
    try { lines = (await invoke("ws_read", { id: folder().id, path }))[0].split("\n"); shown = path; } catch { lines = []; shown = ""; }
    drawCode();
  }
  async function select(i) { frame = i; await (frames[i].file !== shown ? open(frames[i].file) : null); draw(); }
  function toggle(path, line) {
    const set = points[path] ||= {};
    if (line in set) delete set[line]; else set[line] = "";
    changed();
  }
  function changed() {
    for (const f of Object.keys(points)) if (!Object.keys(points[f]).length) delete points[f];
    localStorage.setItem(key(), JSON.stringify(points));
    if (proc) send({ cmd: "setBreakpoints", breakpoints: list() });
    drawCode(); drawPoints(); decorate();
  }
  function variable(v) {
    const row = el("div", { className: "var" }), label = `${v.name}: ${v.value}`;
    if (!v.objectId) return el("div", { className: "var", textContent: label });
    const head = button(label, async () => {
      if (row.children.length > 1) return void row.replaceChildren(head);
      row.append(...(await ask({ cmd: "props", objectId: v.objectId })).map(variable));
    }, "path");
    row.append(head); return row;
  }
  function drawCode() {
    const at = state === "paused" && frames[frame]?.file === shown ? frames[frame].line : 0;
    code.replaceChildren(...lines.map((t, i) => {
      const n = i + 1, row = el("div", { className: "line" + (n === at ? " current" : "") });
      const num = button(`${points[shown]?.[n] !== undefined ? "●" : " "} ${n}`, () => toggle(shown, n), "num");
      num.setAttribute("aria-label", `Toggle breakpoint on line ${n}`); row.append(num, el("span", { textContent: t })); return row;
    }));
    code.querySelector(".current")?.scrollIntoView({ block: "nearest" });
  }
  function drawPoints() {
    bps.replaceChildren(...list().map(b => {
      const condition = el("input", { value: b.condition, placeholder: "condition", onchange: e => { points[b.file][b.line] = e.target.value; changed(); } });
      condition.setAttribute("aria-label", `Condition for ${b.file} line ${b.line}`);
      return el("div", { className: "change" }, button(`${b.file}:${b.line}`, () => open(b.file), "path"), condition, button("Remove", () => toggle(b.file, b.line)));
    }));
  }
  async function draw() {
    for (const c of controls) c.disabled = state !== c.when;
    startBtn.disabled = !!proc; stopBtn.disabled = !proc;
    stack.replaceChildren(...frames.map((f, i) => { const b = button(`${f.name}  ${f.file}:${f.line}`, () => select(i), "path"); b.setAttribute("aria-pressed", String(i === frame)); return b; }));
    drawCode(); decorate();
    const active = state === "paused" ? frames[frame] : null;
    const scopes = active ? await Promise.all(active.scopes.map(async s => el("div", {}, el("small", { textContent: s.type }), ...(await ask({ cmd: "props", objectId: s.objectId })).map(variable)))) : [];
    vars.replaceChildren(...scopes);
    const values = await Promise.all(watches.map(w => active ? ask({ cmd: "eval", expr: w, frame }) : "not paused"));
    watchList.replaceChildren(...watches.map((w, i) => el("div", { className: "change" }, el("span", { className: "path", textContent: `${w} = ${values[i]}` }), button("Remove", () => { watches.splice(i, 1); draw(); }))));
  }
  expr.onkeydown = async e => { if (e.key !== "Enter" || !proc || !expr.value) return; const q = expr.value; expr.value = ""; const v = await ask({ cmd: "eval", expr: q, frame }); print(`> ${q}\n${v}\n`); };
  watch.onkeydown = e => { if (e.key === "Enter" && watch.value.trim()) { watches.push(watch.value.trim()); watch.value = ""; draw(); } };
  file.onchange = () => open(file.value.trim());

  // Breakpoints in the main editor: click the margin or press F9.
  const relativePath = () => { const d = docs.find(x => x.id === activeDoc), prefix = folder() ? folder().name + "/" : null; return prefix && d?.path?.startsWith(prefix) ? d.path.slice(prefix.length) : null; };
  function decorate() {
    const ed = window.wbEditor; if (!ed) return;
    const path = relativePath(), at = state === "paused" && frames[frame]?.file === path ? frames[frame].line : 0;
    decorations = ed.deltaDecorations(decorations, [
      ...Object.keys(points[path] || {}).map(l => ({ range: new monaco.Range(+l, 1, +l, 1), options: { glyphMarginClassName: "bp-glyph" } })),
      ...(at ? [{ range: new monaco.Range(at, 1, at, 1), options: { isWholeLine: true, className: "bp-current" } }] : [])]);
  }
  function hookEditor() {
    const ed = window.wbEditor; if (!ed) return setTimeout(hookEditor, 200);
    ed.updateOptions({ glyphMargin: true });
    ed.onMouseDown(e => { const path = relativePath(); if (path && e.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) toggle(path, e.target.position.lineNumber); });
    ed.addCommand(monaco.KeyCode.F9, () => { const path = relativePath(); if (path) toggle(path, ed.getPosition().lineNumber); });
    ed.onDidChangeModel(decorate);
  }
  function show() {
    if (document.body.dataset.space !== "debug" || gate(view, "Debug")) return;
    if (!view.contains(file)) {
      const pane = (title, ...kids) => el("div", {}, el("h3", { textContent: title }), ...kids);
      view.replaceChildren(el("h2", { textContent: "Debug" }), el("div", { className: "bar" }, file, startBtn, stopBtn), el("div", { className: "bar" }, ...controls), status,
        el("div", { className: "columns debugger" }, el("div", {}, pane("Call stack", stack), pane("Variables", vars), pane("Watch", watch, watchList), pane("Breakpoints", bps)),
          el("div", {}, code, pane("Console", log, expr))));
    }
    const path = relativePath();
    if (!file.value && /\.[cm]?js$/.test(path || "")) file.value = path;
    if (file.value && !proc) open(file.value);
    drawPoints(); draw();
  }
  new MutationObserver(show).observe(document.body, { attributeFilter: ["data-space"] });
  window.addEventListener("wb-folder", () => { stop(); setTimeout(() => { try { points = JSON.parse(localStorage.getItem(key())) || {}; } catch { points = {}; } file.value = ""; show(); }, 300); });
  commands.push(["Debug: open debugger", "Alt+7", () => document.querySelector('.space[title="Alt+7"]').click()], ["Debug: stop", "", stop]);
  hookEditor();
})();
