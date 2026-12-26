// Project folder access (writes back to disk where the browser allows it), file filter and text search.
(() => {
  const SKIP = new Set([".git", "node_modules", "target", "dist", ".next"]);
  const pathOf = f => f.webkitRelativePath || f.name;
  let hits = null, root = null;
  const box = document.createElement("input");
  box.type = "search"; box.id = "project-search"; box.placeholder = "Filter files · Enter searches text";
  box.setAttribute("aria-label", "Search project");
  box.style.cssText = "margin:0 8px 6px;padding:5px 8px;background:transparent;color:inherit;border:1px solid var(--text-muted);border-radius:6px;font-size:12px";
  projectTree.before(box);
  const add = document.createElement("button");
  add.type = "button"; add.id = "project-new-file"; add.textContent = "New file in folder";
  add.style.cssText = box.style.cssText + ";cursor:pointer";
  add.addEventListener("click", () => newFile());
  projectTree.before(add);

  const entry = (name, webkitRelativePath, handle, parent) => ({ name, webkitRelativePath, handle, parent, text: async () => (await handle.getFile()).text() });
  async function newFile() {
    if (!root) return notify("Open a folder first");
    const typed = prompt("New file path, for example src/app.js"); if (!typed) return;
    const parts = typed.trim().split("/");
    if (parts.some(s => !s || s === "." || s === ".." || s.includes("\\"))) return notify("Invalid path");
    try {
      const name = parts.pop(); let dir = root;
      for (const s of parts) dir = await dir.getDirectoryHandle(s, { create: true });
      try { await dir.getFileHandle(name); return notify(`${name} already exists`); }
      catch (e) { if (e.name !== "NotFoundError") throw e; }
      const f = entry(name, [root.name, ...parts, name].join("/"), await dir.getFileHandle(name, { create: true }), dir);
      projectFiles.push(f); hits = null; box.value = ""; renderProjectTree(); await openFile(f);
    } catch (err) { notify(`Create failed: ${err.message}`); }
  }
  async function removeFile(f) {
    if (!f || !f.parent) return notify("Not a file in the open folder");
    if (!confirm(`Permanently delete ${pathOf(f)}? It does not go to the Recycle Bin.`)) return;
    try {
      await f.parent.removeEntry(f.name);
      projectFiles = projectFiles.filter(x => x !== f); hits = null; renderProjectTree();
      // An open tab keeps its text and shows as unsaved.
      const d = docs.find(x => x.path === pathOf(f));
      if (d) { fileHandles.delete(d.id); d.saved = null; persistDocs(); renderTabs(); }
      notify(`Deleted ${f.name}`);
    } catch (err) { notify(`Delete failed: ${err.message}`); }
  }
  async function renameFile(f) {
    if (!f || !f.parent) return notify("Not a file in the open folder");
    if (!root.move) return notify("Rename and move need the desktop app");
    const from = pathOf(f).slice(root.name.length + 1);
    const to = prompt("New path", from)?.trim(); if (!to || to === from) return;
    const parts = to.split("/");
    if (parts.some(s => !s || s === "." || s === ".." || s.includes("\\"))) return notify("Invalid path");
    try {
      const name = parts.pop(); let dir = root;
      for (const s of parts) dir = await dir.getDirectoryHandle(s, { create: true });
      await root.move(from, to);
      const moved = entry(name, `${root.name}/${to}`, await dir.getFileHandle(name), dir);
      const d = docs.find(x => x.path === pathOf(f));
      projectFiles = projectFiles.map(x => x === f ? moved : x); hits = null; renderProjectTree();
      if (d) { d.path = pathOf(moved); d.name = name; fileHandles.set(d.id, moved.handle); persistDocs(); switchDoc(activeDoc); }
      notify(`Moved to ${to}`);
    } catch (err) { notify(`Move failed: ${err.message}`); }
  }
  async function walk(dir, prefix, out) {
    for await (const [name, handle] of dir.entries()) {
      if (out.length >= 5000) return;
      if (handle.kind === "directory") { if (!SKIP.has(name)) await walk(handle, prefix + name + "/", out); }
      else out.push(entry(name, prefix + name, handle, dir));
    }
  }
  async function openFolder() {
    if (!window.showDirectoryPicker) return document.getElementById("project-input").click();
    try {
      const dir = await window.showDirectoryPicker({ mode: "readwrite" }), out = [];
      await walk(dir, dir.name + "/", out);
      root = dir; projectFiles = out; projectNameEl.textContent = dir.name; box.value = ""; hits = null; renderProjectTree();
      notify(out.length >= 5000 ? "Showing the first 5000 files" : `Loaded ${out.length} files`);
    } catch (err) { if (err.name !== "AbortError") notify(`Open folder failed: ${err.message}`); }
  }
  async function openFile(f, line) {
    try {
      const raw = await f.text();
      // Saving a binary or non-UTF-8 file as text would corrupt it.
      if (/[\0\uFFFD]/.test(raw)) return notify(`${f.name} is not a UTF-8 text file`);
      const path = pathOf(f);
      let d = docs.find(x => x.path === path);
      if (!d) { newDoc(f.name, raw); d = docs.find(x => x.id === activeDoc); d.path = path; }
      else {
        if (d.code === d.saved) {
          d.code = d.saved = raw.replace(/\r\n/g, "\n"); d.eol = raw.includes("\r\n") ? "\r\n" : "\n";
          if (d.id === activeDoc) codeInput.value = d.code;
        }
        switchDoc(d.id);
      }
      if (f.handle) fileHandles.set(d.id, f.handle); else fileHandles.delete(d.id);
      persistDocs(); updateStatus(); notify(`Opened ${f.name}`);
      if (line) jumpToLine(line);
    } catch (err) { notify(`Could not read ${f.name}: ${err.message}`); }
  }
  function row(label, onClick, cls = "tree-file") {
    const el = document.createElement(onClick ? "button" : "div");
    el.className = cls; el.textContent = el.title = label;
    if (onClick) el.addEventListener("click", onClick);
    projectTree.appendChild(el);
    return el;
  }
  renderProjectTree = function () {
    projectTree.innerHTML = "";
    projectFileCount.textContent = `${projectFiles.length} file${projectFiles.length === 1 ? "" : "s"}`;
    if (hits) {
      if (!hits.length) row("No matches", null, "tree-empty");
      return hits.forEach(h => row(`${pathOf(h.f)}:${h.line}  ${h.text}`, () => openFile(h.f, h.line)));
    }
    if (!projectFiles.length) return row("Open a folder to browse its files. Files stay on your device.", null, "tree-empty");
    const q = box.value.toLowerCase();
    const list = projectFiles.filter(f => pathOf(f).toLowerCase().includes(q)).sort((a, b) => pathOf(a).localeCompare(pathOf(b)));
    list.slice(0, 500).forEach(f => row(pathOf(f), () => openFile(f)).addEventListener("keydown", e => { if (e.key === "Delete") removeFile(f); }));
    if (list.length > 500) row(`${list.length - 500} more: type to filter`, null, "tree-empty");
  };
  async function search() {
    const typed = box.value, q = typed.toLowerCase(), found = [];
    if (!q) return;
    for (const f of projectFiles) {
      if (found.length >= 200) break;
      try {
        const file = f.handle ? await f.handle.getFile() : f;
        if (file.size > 1e6) continue;
        const d = docs.find(x => x.path === pathOf(f));
        const text = d && d.code !== d.saved ? d.code : await file.text();
        if (text.includes("\0")) continue;
        text.split("\n").forEach((l, i) => { if (found.length < 200 && l.toLowerCase().includes(q)) found.push({ f, line: i + 1, text: l.trim().slice(0, 60) }); });
      } catch { /* unreadable file: skip */ }
    }
    if (box.value === typed) { hits = found; renderProjectTree(); }
  }
  box.addEventListener("input", () => { hits = null; renderProjectTree(); });
  box.addEventListener("keydown", e => { if (e.key === "Enter") search(); });
  const focusSearch = () => box.focus();
  window.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") { e.preventDefault(); e.stopImmediatePropagation(); focusSearch(); }
  }, true);

  document.getElementById("btn-open-project").onclick = openFolder;
  document.getElementById("sidebar-open-folder").onclick = openFolder;
  commands.find(c => c[0] === "Open project folder")[2] = openFolder;
  commands.push(["Search in project", "Ctrl+Shift+F", focusSearch], ["New file in project", "", newFile],
    ["Rename or move current project file", "", () => renameFile(projectFiles.find(f => pathOf(f) === docs.find(d => d.id === activeDoc)?.path))],
    ["Delete current project file", "", () => removeFile(projectFiles.find(f => pathOf(f) === docs.find(d => d.id === activeDoc)?.path))]);

  // Draft recovery: remember the choice, and warn before leaving if it is off.
  const toggle = document.getElementById("setting-autosave");
  if (localStorage.getItem("wb_autosave") === "false") { autoSave = false; toggle.checked = false; }
  toggle.addEventListener("change", () => localStorage.setItem("wb_autosave", toggle.checked));
  window.addEventListener("beforeunload", e => { if (!autoSave && docs.some(d => d.code !== d.saved)) e.preventDefault(); });
  renderProjectTree();
})();
