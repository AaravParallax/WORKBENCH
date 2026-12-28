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

    // Classic Notepad Mode: reversible visual mode for the editor area only.
    let notepadMode = false;
    let savedOptions = null;
    const notepadTheme = () => {
      const t = WBThemes.get();
      // Preserve syntax highlighting tokens using high-contrast colors on classic white paper.
      const syn = t.dark
        ? { comment: "#008000", keyword: "#0000ff", string: "#a31515", number: "#098658", type: "#267f99", tag: "#800000", attr: "#e50000" }
        : t.syn;
      const rule = (token, c) => ({ token, foreground: c.slice(1) });
      return {
        base: "vs",
        inherit: true,
        rules: [
          rule("", "#000000"),
          rule("comment", syn.comment),
          rule("keyword", syn.keyword),
          rule("string", syn.string),
          rule("number", syn.number),
          rule("type", syn.type),
          rule("tag", syn.tag),
          rule("metatag", syn.tag),
          rule("attribute.name", syn.attr),
          rule("attribute.value", syn.string)
        ],
        colors: {
          "editor.background": "#ffffff",
          "editor.foreground": "#000000",
          "editorLineNumber.foreground": "#6e6e6e",
          "editorLineNumber.activeForeground": "#000000",
          "editorCursor.foreground": "#000000",
          "editor.selectionBackground": "#0078d755",
          "editor.inactiveSelectionBackground": "#c6c6c688",
          "editor.lineHighlightBackground": "#00000000",
          "editor.lineHighlightBorder": "#00000000",
          "editorWidget.background": "#f3f3f3",
          "editorWidget.border": "#c0c0c0",
          "focusBorder": "#0078d7",
          "editorError.foreground": "#d13438",
          "editorWarning.foreground": "#986f0b",
          "scrollbarSlider.background": "#c2c2c2aa",
          "scrollbarSlider.hoverBackground": "#9e9e9ecc",
          "scrollbarSlider.activeBackground": "#787878dd"
        }
      };
    };
    const notepadOptions = () => ({
      fontFamily: '"Consolas", "Lucida Console", "Courier New", monospace',
      fontSize: 15,
      lineHeight: 20,
      renderLineHighlight: "none",
      cursorStyle: "line",
      cursorBlinking: "blink",
      scrollBeyondLastLine: false,
      padding: { top: 8, bottom: 8 },
      scrollbar: { verticalScrollbarSize: 17, horizontalScrollbarSize: 17, verticalSliderSize: 17, horizontalSliderSize: 17 }
    });
    function applyNotepadMode(on) {
      notepadMode = Boolean(on);
      box.classList.toggle("wb-notepad-mode", notepadMode);
      if (notepadMode) {
        if (!savedOptions) {
          const raw = ed.getRawOptions();
          savedOptions = {
            fontFamily: raw.fontFamily ?? "",
            fontSize,
            lineHeight: raw.lineHeight ?? 0,
            renderLineHighlight: raw.renderLineHighlight ?? "line",
            cursorStyle: raw.cursorStyle ?? "line",
            cursorBlinking: raw.cursorBlinking ?? "blink",
            scrollBeyondLastLine: raw.scrollBeyondLastLine ?? true,
            padding: raw.padding ?? { top: 0, bottom: 0 },
            scrollbar: {
              verticalScrollbarSize: raw.scrollbar?.verticalScrollbarSize ?? 14,
              horizontalScrollbarSize: raw.scrollbar?.horizontalScrollbarSize ?? 12,
              verticalSliderSize: raw.scrollbar?.verticalSliderSize ?? 14,
              horizontalSliderSize: raw.scrollbar?.horizontalSliderSize ?? 12
            }
          };
        }
        monaco.editor.defineTheme("wb-notepad", notepadTheme());
        monaco.editor.setTheme("wb-notepad");
        const opts = notepadOptions();
        ed.updateOptions(opts);
        split?.updateOptions(opts);
      } else {
        defineTheme();
        monaco.editor.setTheme("wb");
        const restore = savedOptions ? { ...savedOptions, fontSize } : { fontSize };
        ed.updateOptions(restore);
        split?.updateOptions(restore);
        savedOptions = null;
      }
      window.dispatchEvent(new CustomEvent("wb-notepad-mode", { detail: { enabled: notepadMode } }));
    }
    const toggleNotepadMode = () => applyNotepadMode(!notepadMode);
    window.toggleNotepadMode = toggleNotepadMode;
    window.isNotepadMode = () => notepadMode;
    commands.push(["Toggle Classic Notepad Mode", "Ctrl+Alt+N", toggleNotepadMode]);

    window.addEventListener("keydown", e => {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || e.shiftKey || e.key.toLowerCase() !== "n") return;
      const target = e.target;
      const inEditor = target?.closest?.(".monaco-editor");
      const inField = target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable);
      if (inField && !inEditor) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleNotepadMode();
    }, true);

    window.addEventListener("wb-theme", () => {
      defineTheme();
      if (notepadMode) {
        monaco.editor.defineTheme("wb-notepad", notepadTheme());
        monaco.editor.setTheme("wb-notepad");
      } else {
        monaco.editor.setTheme("wb");
      }
    });
    ["btn-font-inc", "btn-font-dec"].forEach(id => document.getElementById(id).addEventListener("click", () => {
      if (savedOptions) savedOptions.fontSize = fontSize;
      ed.updateOptions({ fontSize });
      split?.updateOptions({ fontSize });
    }));
    document.getElementById("setting-wrap").addEventListener("change", e => { const wordWrap = e.target.checked ? "on" : "off"; ed.updateOptions({ wordWrap }); split?.updateOptions({ wordWrap }); });
    renderTabs();
    updateStatus();
  });
}
