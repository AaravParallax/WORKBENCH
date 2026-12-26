// Multi-server LSP client. Servers are fixed native allow-list entries; no page-supplied executable paths.
(() => {
  const { folder, invoke } = window.WBTools;
  if (!invoke) return;
  const enc = new TextEncoder(), dec = new TextDecoder();
  const profiles = {
    typescript: { label: "JavaScript / TypeScript", service: "typescript", extensions: /\.(?:[cm]?js|[cm]?jsx|[cm]?ts|[cm]?tsx)$/i, languages: ["javascript", "typescript"], languageId: f => /\.tsx?$/i.test(f) ? "typescript" : "javascript" },
    html: { label: "HTML", service: "html", extensions: /\.html?$/i, languages: ["html"], languageId: () => "html" },
    css: { label: "CSS", service: "css", extensions: /\.(?:css|scss|less)$/i, languages: ["css", "scss", "less"], languageId: f => /\.scss$/i.test(f) ? "scss" : /\.less$/i.test(f) ? "less" : "css" },
    json: { label: "JSON", service: "json", extensions: /\.(?:json|jsonc)$/i, languages: ["json"], languageId: () => "json" },
    python: { label: "Python", service: "python", extensions: /\.pyi?$/i, languages: ["python"], languageId: () => "python" },
    rust: { label: "Rust", service: "rust", extensions: /\.rs$/i, languages: ["rust"], languageId: () => "rust" }
  };
  const sessions = new Map();
  const profileFor = path => Object.entries(profiles).find(([, p]) => p.extensions.test(path || ""))?.[0];
  const uriFor = (root, path) => root + "/" + path.split("/").map(encodeURIComponent).join("/");
  const norm = uri => decodeURIComponent(uri).replace(/^file:\/\/\/([a-z]):/i, (_, d) => `file:///${d.toLowerCase()}:`);
  const range = r => new monaco.Range(r.start.line + 1, r.start.character + 1, r.end.line + 1, r.end.character + 1);
  const notifyUser = message => { window.wbLspLast = message; window.WBTools.notify?.(message) || console.info(message); };
  function makeSession(key) {
    return { key, profile: profiles[key], proc: null, rootUri: "", buffer: new Uint8Array(0), seq: 0, queue: Promise.resolve(), ready: false, pending: new Map(), opened: new Map(), polling: false };
  }
  const getSession = key => sessions.get(key) || (sessions.set(key, makeSession(key)), sessions.get(key));
  function send(s, message) {
    if (!s.proc) return;
    const body = JSON.stringify({ jsonrpc: "2.0", ...message });
    const data = `Content-Length: ${enc.encode(body).length}\r\n\r\n${body}`;
    s.queue = s.queue.then(() => invoke("service_send", { proc: s.proc, data })).catch(e => notifyUser(`${s.profile.label} LSP: ${e}`));
  }
  function request(s, method, params) {
    return new Promise(resolve => {
      if (!s.proc || (!s.ready && method !== "initialize")) return resolve(null);
      const id = ++s.seq; s.pending.set(id, resolve); send(s, { id, method, params });
      setTimeout(() => { if (s.pending.delete(id)) resolve(null); }, 15000);
    });
  }
  function byUri(s, uri) { return [...s.opened.values()].find(o => norm(o.uri) === norm(uri)); }
  function receive(s, m) {
    if (m.error) { window.wbLspServerError = JSON.stringify(m.error); notifyUser(`${s.profile.label} server error ${m.error.code ?? ""}: ${m.error.message ?? JSON.stringify(m.error)}`); }
    if ((m.method === "window/logMessage" || m.method === "window/showMessage") && m.params) (window.wbLspServerLog ||= []).push(String(m.params.message).slice(0, 300)); if (window.wbLspServerLog?.length > 20) window.wbLspServerLog.splice(0, window.wbLspServerLog.length - 20);
    if (m.method && m.id !== undefined) return send(s, { id: m.id, result: m.method === "workspace/configuration" ? (m.params?.items || []).map(() => null) : null });
    if (m.method === "textDocument/publishDiagnostics") {
      const o = byUri(s, m.params.uri); if (!o || o.model.isDisposed()) return;
      monaco.editor.setModelMarkers(o.model, `lsp-${s.key}`, (m.params.diagnostics || []).map(d => ({ ...range(d.range), message: d.message, severity: [0, 8, 4, 2, 1][d.severity || 1] })));
    }
    if (s.pending.has(m.id)) { s.pending.get(m.id)(m.result ?? null); s.pending.delete(m.id); }
  }
  function parse(s) {
    for (;;) {
      let split = -1;
      for (let i = 0; i + 3 < s.buffer.length; i++) if (s.buffer[i] === 13 && s.buffer[i + 1] === 10 && s.buffer[i + 2] === 13 && s.buffer[i + 3] === 10) { split = i; break; }
      if (split < 0) return;
      const length = +/Content-Length: (\d+)/i.exec(dec.decode(s.buffer.slice(0, split)))?.[1];
      if (!Number.isFinite(length)) { s.buffer = s.buffer.slice(split + 4); continue; }
      if (s.buffer.length < split + 4 + length) return;
      const body = dec.decode(s.buffer.slice(split + 4, split + 4 + length)); s.buffer = s.buffer.slice(split + 4 + length);
      try { receive(s, JSON.parse(body)); } catch (e) { console.warn("Invalid LSP message", e); }
    }
  }
  function sync(s) {
    if (!s.ready) return;
    const prefix = folder().name + "/", live = new Set();
    for (const d of docs) {
      if (!d.path?.startsWith(prefix) || profileFor(d.path) !== s.key) continue;
      const model = window.wbModels?.get(d.id); if (!model) continue;
      live.add(d.id);
      if (!s.opened.has(d.id)) {
        const o = { uri: uriFor(s.rootUri, d.path.slice(prefix.length)), model, version: 1 };
        s.opened.set(d.id, o);
        send(s, { method: "textDocument/didOpen", params: { textDocument: { uri: o.uri, languageId: s.profile.languageId(d.path), version: 1, text: model.getValue() } } });
        o.sub = model.onDidChangeContent(() => send(s, { method: "textDocument/didChange", params: { textDocument: { uri: o.uri, version: ++o.version }, contentChanges: [{ text: model.getValue() }] } }));
      }
    }
    for (const [id, o] of s.opened) if (!live.has(id)) { o.sub.dispose(); s.opened.delete(id); send(s, { method: "textDocument/didClose", params: { textDocument: { uri: o.uri } } }); }
  }
  async function poll(s) {
    if (!s.proc || s.polling) return; s.polling = true;
    try {
      sync(s);
      const [text, exit] = await invoke("run_poll", { proc: s.proc });
      if (text) { const more = enc.encode(text), all = new Uint8Array(s.buffer.length + more.length); all.set(s.buffer); all.set(more, s.buffer.length); s.buffer = all; parse(s); }
      if (exit !== null) { reset(s); notifyUser(`${s.profile.label} language server exited (${exit}). Check that its server package is installed.`); return; }
    } catch (e) { reset(s); notifyUser(`${s.profile.label} LSP: ${e}`); return; }
    finally { s.polling = false; }
    setTimeout(() => poll(s), 100);
  }
  function reset(s) {
    const proc = s.proc;
    if (proc && s.ready) {
      try {
        const shutdown = JSON.stringify({ jsonrpc: "2.0", id: ++s.seq, method: "shutdown", params: null });
        const exitMsg = JSON.stringify({ jsonrpc: "2.0", method: "exit", params: null });
        invoke("service_send", { proc, data: `Content-Length: ${enc.encode(shutdown).length}\r\n\r\n${shutdown}Content-Length: ${enc.encode(exitMsg).length}\r\n\r\n${exitMsg}` }).catch(() => {});
      } catch {}
    }
    s.proc = null; s.ready = false; s.buffer = new Uint8Array(0); s.pending.forEach(resolve => resolve(null)); s.pending.clear();
    for (const o of s.opened.values()) { o.sub.dispose(); if (!o.model.isDisposed()) monaco.editor.setModelMarkers(o.model, `lsp-${s.key}`, []); }
    s.opened.clear(); if (proc) setTimeout(() => invoke("run_stop", { proc }).catch(() => {}), 80);
  }
  function entry(model) {
    for (const s of sessions.values()) { const o = [...s.opened.values()].find(x => x.model === model); if (o) return { s, o }; }
    return null;
  }
  function position(o, p) { return { textDocument: { uri: o.uri }, position: { line: p.lineNumber - 1, character: p.column - 1 } }; }
  let registered = false;
  function registerProviders() {
    if (registered) return; registered = true;
    for (const p of Object.values(profiles)) for (const language of p.languages) {
      monaco.languages.registerCompletionItemProvider(language, { triggerCharacters: [".", ":", "<", "\"", "'"] , async provideCompletionItems(model, pos) {
        const x = entry(model); if (!x) return { suggestions: [] };
        const r = await request(x.s, "textDocument/completion", position(x.o, pos)); const word = model.getWordUntilPosition(pos);
        const within = new monaco.Range(pos.lineNumber, word.startColumn, pos.lineNumber, word.endColumn), K = monaco.languages.CompletionItemKind;
        const kinds = { 2: K.Method, 3: K.Function, 5: K.Field, 6: K.Variable, 7: K.Class, 9: K.Module, 10: K.Property, 14: K.Keyword, 21: K.Constant };
        return { suggestions: (r?.items || r || []).slice(0, 500).map(i => ({ label: i.label, kind: kinds[i.kind] ?? K.Text, detail: i.detail, sortText: i.sortText, insertText: i.insertText || i.label, range: within })) };
      } });
      monaco.languages.registerHoverProvider(language, { async provideHover(model, pos) {
        const x = entry(model); if (!x) return null; const r = await request(x.s, "textDocument/hover", position(x.o, pos));
        return r && { contents: [r.contents].flat().map(c => ({ value: typeof c === "string" ? c : c.value })) };
      } });
      monaco.languages.registerDefinitionProvider(language, { async provideDefinition(model, pos) {
        const x = entry(model); if (!x) return null; const r = await request(x.s, "textDocument/definition", position(x.o, pos));
        return [r].flat().filter(Boolean).map(l => { const o = byUri(x.s, l.uri || l.targetUri); return o ? { uri: o.model.uri, range: range(l.range || l.targetSelectionRange) } : null; }).filter(Boolean);
      } });
      monaco.languages.registerRenameProvider(language, { async provideRenameEdits(model, pos, newName) {
        const x = entry(model); if (!x) return { edits: [] };
        const r = await request(x.s, "textDocument/rename", { ...position(x.o, pos), newName });
        const edits = [];
        const add = (uri, list) => { const o = byUri(x.s, uri); if (!o) return; for (const e of list || []) edits.push({ resource: o.model.uri, versionId: undefined, textEdit: { range: range(e.range), text: e.newText } }); };
        for (const [uri, list] of Object.entries(r?.changes || {})) add(uri, list);
        for (const dc of r?.documentChanges || []) if (dc.textDocument && dc.edits) add(dc.textDocument.uri, dc.edits);
        return { edits };
      } });
      monaco.languages.registerReferenceProvider(language, { async provideReferences(model, pos) {
        const x = entry(model); if (!x) return []; const r = await request(x.s, "textDocument/references", { ...position(x.o, pos), context: { includeDeclaration: true } });
        return (r || []).map(l => { const o = byUri(x.s, l.uri); return o ? { uri: o.model.uri, range: range(l.range) } : null; }).filter(Boolean);
      } });
    }
  }
  async function start(key) {
    if (!folder()) return notifyUser("Open a project folder first");
    const s = getSession(key); if (s.proc) return notifyUser(`${s.profile.label} language server is already running`);
    try {
      let dir; [s.proc, dir] = await invoke("service_start", { id: folder().id, name: s.profile.service });
      const slashed = dir.replace(/^\\\\\?\\/, "").replace(/\\/g, "/"); s.rootUri = "file://" + (slashed.startsWith("/") ? "" : "/") + slashed.split("/").map(encodeURIComponent).join("/");
      registerProviders(); poll(s);
      const r = await request(s, "initialize", { processId: null, rootUri: s.rootUri, workspaceFolders: [{ uri: s.rootUri, name: folder().name }], capabilities: { textDocument: { completion: { completionItem: { snippetSupport: false } }, hover: { contentFormat: ["markdown", "plaintext"] }, publishDiagnostics: {}, definition: {}, references: {}, documentSymbol: { hierarchicalDocumentSymbolSupport: true } } } });
      if (!r) throw new Error("No initialize response");
      send(s, { method: "initialized", params: {} }); s.ready = true; window.wbLsp = "ready"; notifyUser(`${s.profile.label} language server connected`);
    } catch (e) { reset(s); notifyUser(`${s.profile.label} LSP could not start: ${e}`); }
  }
  window.addEventListener("wb-folder", () => sessions.forEach(reset));
  for (const [key, p] of Object.entries(profiles)) commands.push([`Start ${p.label} language server`, "", () => start(key)], [`Stop ${p.label} language server`, "", () => { const s = sessions.get(key); if (s) reset(s); }]);
  window.WBLsp = { start, stop: key => { const s = sessions.get(key); if (s) reset(s); }, status: () => [...sessions].map(([key, s]) => ({ key, running: !!s.proc, ready: s.ready, rootUri: s.rootUri })) };
})();
