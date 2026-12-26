// Desktop only: presents the Rust commands as a browser directory handle, so project.js works unchanged.
(() => {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (!invoke) return;
  const call = (cmd, args) => invoke(cmd, args).catch(e => { throw new Error(String(e)); });
  const join = (a, b) => a ? `${a}/${b}` : b;
  const missing = name => { throw new DOMException(`${name} not found`, "NotFoundError"); };

  function file(id, path, name) {
    let version = null; // what was last read; the Rust side refuses a write if disk moved on
    return { kind: "file", name,
      async getFile() { const [text, v] = await call("ws_read", { id, path }); version = v; return new File([text], name); },
      async createWritable() {
        let text = "";
        return { write: async c => { text += c; }, close: async () => { version = await call("ws_write", { id, path, text, expected: version }); } };
      } };
  }
  function folder(id, path, name) {
    const list = () => call("ws_list", { id, path });
    return { kind: "directory", name,
      async *entries() {
        for (const n of await list()) {
          if (n.endsWith("/")) { const d = n.slice(0, -1); yield [d, folder(id, join(path, d), d)]; }
          else yield [n, file(id, join(path, n), n)];
        }
      },
      async getDirectoryHandle(n, o) {
        if (!(await list()).includes(n + "/")) { if (!o?.create) missing(n); await call("ws_mkdir", { id, path: join(path, n) }); }
        return folder(id, join(path, n), n);
      },
      async getFileHandle(n, o) {
        if (!(await list()).includes(n)) { if (!o?.create) missing(n); await call("ws_write", { id, path: join(path, n), text: "", expected: null }); }
        const h = file(id, join(path, n), n);
        await h.getFile();
        return h;
      },
      removeEntry: n => call("ws_delete", { id, path: join(path, n) }),
      move: (from, to) => call("ws_move", { id, from: join(path, from), to: join(path, to) }) };
  }
  window.showDirectoryPicker = async () => {
    const picked = await call("ws_open");
    if (!picked) throw new DOMException("cancelled", "AbortError");
    window.wbFolder = { id: picked[0], name: picked[1] };
    window.dispatchEvent(new Event("wb-folder"));
    return folder(picked[0], "", picked[1]);
  };
})();
