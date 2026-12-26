// Monaco layer. The hidden textarea stays as the app's text model, so tabs, drafts and save are unchanged.
// If Monaco fails to load, the textarea editor keeps working.
if (window.require) {
  require.config({ paths: { vs: new URL("vendor/vs", location.href).href } });
  require(["vs/editor/editor.main"], () => {
    const host = document.createElement("div");
    host.style.cssText = "flex:1;min-width:0;min-height:0";
    const box = document.querySelector(".editor-container");
    Array.from(box.children).forEach(c => c.style.display = "none");
    box.appendChild(host);
    const defineTheme = () => monaco.editor.defineTheme("wb", WBThemes.monacoTheme());
    defineTheme();
    const ed = monaco.editor.create(host, { model: null, automaticLayout: true, theme: "wb", fontSize,
      tabSize: 2, stickyScroll: { enabled: true }, minimap: { enabled: localStorage.getItem("wb_minimap") === "true" },
      wordWrap: document.getElementById("setting-wrap").checked ? "on" : "off" });
    const models = new Map();
    window.wbEditor = ed; window.wbModels = models;
    let loading = false;
    const current = () => docs.find(d => d.id === activeDoc);
    const isHtml = () => /\.html?$/i.test(current().name);
    const languageFor = name => monaco.languages.getLanguages()
      .find(l => (l.extensions || []).includes("." + name.split(".").pop().toLowerCase()))?.id || "plaintext";

    function showProblems() {
      const model = ed.getModel(); if (!model || isHtml()) return;
      const list = monaco.editor.getModelMarkers({ resource: model.uri }).filter(m => m.severity >= 4);
      statusBadge.className = "status-badge " + (list.length ? "err" : "ok");
      statusBadge.textContent = list.length ? `⚠ ${list.length} problem(s)` : "✓ No problems reported";
      errorConsole.innerHTML = list.map(m => `<div class="error-item" data-jump-to-line="${m.startLineNumber}"><span class="error-line-tag">Line ${m.startLineNumber}:</span> <span>${escapeHtml(m.message)}</span></div>`).join("");
    }
    function sync() {
      const d = current(); if (!d) return;
      let model = models.get(d.id);
      if (!model) {
        model = monaco.editor.createModel(codeInput.value, languageFor(d.name));
        model.setEOL(monaco.editor.EndOfLineSequence.LF);
        models.set(d.id, model);
      }
      loading = true;
      if (model.getValue() !== codeInput.value) { model.setValue(codeInput.value); model.setEOL(monaco.editor.EndOfLineSequence.LF); }
      monaco.editor.setModelLanguage(model, languageFor(d.name));
      if (ed.getModel() !== model) ed.setModel(model);
      loading = false;
      monaco.editor.setModelMarkers(model, "wb", isHtml() ? lintCode(codeInput.value).map(e => ({
        startLineNumber: e.line, endLineNumber: e.line, startColumn: 1, endColumn: model.getLineMaxColumn(e.line),
        message: e.msg, severity: monaco.MarkerSeverity.Warning })) : []);
      showProblems();
    }
    ed.onDidChangeModelContent(() => {
      if (loading) return;
      codeInput.value = ed.getValue();
      codeInput.dispatchEvent(new Event("input"));
    });
    monaco.editor.onDidChangeMarkers(showProblems);
    // Second editor group. It keeps its file while the main editor follows the tabs.
    let split = null, splitId = null, lastSplit = false, shown = activeDoc;
    ed.onDidFocusEditorText(() => lastSplit = false);
    codeInput.focus = () => (split && lastSplit ? split : ed).focus();
    const closeSplit = () => { const side = split.getDomNode().parentElement; split.dispose(); side.remove(); split = null; lastSplit = false; };
    function toggleSplit() {
      if (split) return closeSplit();
      const side = box.appendChild(document.createElement("div"));
      side.style.cssText = host.style.cssText + ";border-left:1px solid var(--rule)";
      splitId = activeDoc;
      split = monaco.editor.create(side, { model: ed.getModel(), automaticLayout: true, theme: "wb", fontSize, tabSize: 2, minimap: { enabled: false },
        wordWrap: document.getElementById("setting-wrap").checked ? "on" : "off" });
      split.onDidChangeModelContent(() => {
        const d = docs.find(x => x.id === splitId);
        if (!d || splitId === activeDoc) return; // the main editor already syncs the active file
        d.code = split.getValue(); renderTabs(); persistDocs();
      });
      split.onDidFocusEditorText(() => lastSplit = true);
      split.focus();
    }
    window.focusedDocId = () => split && lastSplit ? splitId : activeDoc;
    commands.push(["Split editor", "", toggleSplit]);
    const baseTabs = renderTabs;
    renderTabs = function () { baseTabs(); if (split && !docs.some(d => d.id === splitId)) closeSplit(); sync(); if (activeDoc !== shown) { shown = activeDoc; if (split) { lastSplit = false; ed.focus(); } } };

    window.jumpToLine = n => { const t = split && lastSplit ? split : ed; t.revealLineInCenter(n); t.setPosition({ lineNumber: n, column: 1 }); t.focus(); };
    const run = id => { const t = split && lastSplit ? split : ed; t.focus(); t.getAction(id)?.run(); };
    const find = () => run("actions.find");
    openFind = find;
    commands.find(c => c[0] === "Find in current file")[2] = find;
    document.getElementById("btn-find").addEventListener("click", () => { findbar.classList.remove("open"); find(); });
    commands.push(
      ["Replace in current file", "Ctrl+H", () => run("editor.action.startFindReplaceAction")],
      ["Format document", "Shift+Alt+F", () => run("editor.action.formatDocument")],
      ["Go to symbol", "Ctrl+Shift+O", () => run("editor.action.quickOutline")],
      ["Toggle minimap", "", () => { const on = !ed.getRawOptions().minimap.enabled; ed.updateOptions({ minimap: { enabled: on } }); localStorage.setItem("wb_minimap", on); }]);

    window.addEventListener("wb-theme", () => { defineTheme(); monaco.editor.setTheme("wb"); });
    ["btn-font-inc", "btn-font-dec"].forEach(id => document.getElementById(id).addEventListener("click", () => { ed.updateOptions({ fontSize }); split?.updateOptions({ fontSize }); }));
    document.getElementById("setting-wrap").addEventListener("change", e => { const wordWrap = e.target.checked ? "on" : "off"; ed.updateOptions({ wordWrap }); split?.updateOptions({ wordWrap }); });
    renderTabs();
    updateStatus();
  });
}
