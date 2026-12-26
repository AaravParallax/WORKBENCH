// Source space: Git through the fixed operations in git.rs.
(() => {
  const { el, button, gate, unsaved, folder, invoke } = window.WBTools;
  const source = el("section", { className: "tool source" }); document.querySelector(".deck").append(source);
  const git = (op, arg = "") => invoke("git_op", { id: folder().id, op, arg });
  const message = el("input", { id: "commit-message", placeholder: "Commit message" }); message.setAttribute("aria-label", "Commit message");
  const branchName = el("input", { id: "branch-name", placeholder: "New branch name" }); branchName.setAttribute("aria-label", "New branch name");
  const problem = el("p", { className: "note", role: "status" }), view = el("div", { className: "diffview" });
  let editor = null, models = [];

  function clearView() { editor?.dispose(); editor = null; models.forEach(m => m.dispose()); models = []; view.replaceChildren(); view.classList.remove("full"); }
  const text = t => { clearView(); view.append(el("pre", { className: "output", textContent: t })); };
  const optional = p => p.catch(() => ""); // a new file has no older side

  async function showDiff(path, staged) {
    try {
      const before = staged ? await optional(git("show-head", path)) : await optional(git("show-index", path));
      const after = staged ? await optional(git("show-index", path)) : await invoke("ws_read", { id: folder().id, path }).then(r => r[0]).catch(() => "");
      clearView(); view.classList.add("full");
      const language = window.monaco?.languages?.getLanguages().find(l => (l.extensions || []).includes("." + path.split(".").pop()))?.id || "plaintext";
      models = [before, after].map(v => monaco.editor.createModel(v, language));
      editor = monaco.editor.createDiffEditor(view, { theme: "wb", readOnly: true, automaticLayout: true, renderSideBySide: view.clientWidth > 640, minimap: { enabled: false } });
      editor.setModel({ original: models[0], modified: models[1] });
    } catch (e) { problem.textContent = String(e); }
  }
  async function act(op, arg = "", confirmText) {
    if (confirmText && !confirm(confirmText)) return;
    problem.textContent = `${op}…`;
    try {
      await git(op, arg); problem.textContent = `${op} finished`;
      if (op === "commit" || op === "amend") message.value = "";
      if (op === "branch-create") branchName.value = "";
    } catch (e) { problem.textContent = String(e); }
    await show(true);
  }
  async function show(keep) {
    if (gate(source, "Source")) return;
    if (!keep) { problem.textContent = ""; clearView(); }
    let status, graph, branches, stashes;
    try { status = await git("status"); [graph, branches, stashes] = await Promise.all([git("graph"), git("branches"), git("stash-list")]); }
    catch (e) {
      if (String(e) !== "not-a-repository") return source.replaceChildren(el("h2", { textContent: "Source" }), el("p", { className: "note", textContent: String(e) }));
      return source.replaceChildren(el("h2", { textContent: "Source" }), el("p", { className: "note", textContent: "This folder is not a Git repository." }),
        button("Initialize repository", () => act("init"), "act primary"), problem);
    }
    const parts = status.split("\0").filter(Boolean), head = parts.shift().slice(3), staged = [], changed = [], conflicts = [];
    for (let i = 0; i < parts.length; i++) {
      const x = parts[i][0], y = parts[i][1], path = parts[i].slice(3);
      if (x === "R" || x === "C") i++;
      if (x === "U" || y === "U" || (x === y && (x === "A" || x === "D"))) conflicts.push({ path, mark: "!" });
      else {
        if (x !== " " && x !== "?") staged.push({ path, mark: x });
        if (y !== " ") changed.push({ path, mark: x === "?" ? "new" : y });
      }
    }
    const row = (c, isStaged, ...actions) => el("div", { className: "change" }, button(`${c.mark}  ${c.path}`, () => showDiff(c.path, isStaged), "path"), ...actions);
    const list = (title, items, make) => el("div", {}, el("h3", { textContent: `${title} (${items.length})` }), ...items.map(make));
    const local = branches.split("\n").filter(Boolean).map(b => ({ name: b.slice(1), current: b[0] === "*" }));
    const commit = button("Commit", () => act("commit", message.value), "act primary"); commit.disabled = !staged.length && !/No commits/.test(head);
    source.replaceChildren(el("h2", { textContent: "Source" }), el("p", { className: "note", textContent: `${head}  ${unsaved()}` }),
      el("div", { className: "bar" }, message, commit, button("Amend", () => act("amend", message.value, "Rewrite the last commit?"))),
      el("div", { className: "bar" }, ...["fetch", "pull", "push"].map(op => button(op[0].toUpperCase() + op.slice(1), () => act(op))),
        button("Stash", () => act("stash")), stashes && button(`Pop stash (${stashes.trim().split("\n").length})`, () => act("stash-pop")), button("Refresh", () => show())),
      problem,
      conflicts.length ? el("div", { className: "conflicts" }, list("Merge conflicts", conflicts, c => row(c, false,
        button("Keep ours", () => act("ours", c.path, `Replace ${c.path} with our version?`)), button("Keep theirs", () => act("theirs", c.path, `Replace ${c.path} with their version?`)),
        button("Mark resolved", () => act("stage", c.path)))), button("Abort merge", () => act("merge-abort", "", "Abort the merge?"))) : "",
      el("div", { className: "columns" }, el("div", {},
        list("Staged", staged, c => row(c, true, button("Unstage", () => act("unstage", c.path)))),
        list("Changes", changed, c => row(c, false, button("Stage", () => act("stage", c.path)),
          c.mark === "new" ? "" : button("Restore", () => act("restore", c.path, `Discard your changes to ${c.path}? This cannot be undone.`)),
          c.mark === "new" ? "" : button("Blame", async () => { try { text(await git("blame", c.path)); } catch (e) { problem.textContent = String(e); } })))), view),
      el("h3", { textContent: "Branches" }),
      ...local.map(b => el("div", { className: "change branch" }, el("span", { className: "path", textContent: (b.current ? "● " : "  ") + b.name }),
        ...(b.current ? [] : [button("Switch", () => act("switch", b.name)), button("Merge", () => act("merge", b.name, `Merge ${b.name} into the current branch?`)),
          button("Delete", () => act("branch-delete", b.name, `Delete branch ${b.name}?`))]))),
      el("div", { className: "bar" }, branchName, button("Create branch", () => act("branch-create", branchName.value.trim()))),
      el("h3", { textContent: "Graph" }), el("pre", { className: "history", textContent: graph || "No commits yet." }));
  }
  new MutationObserver(() => { if (document.body.dataset.space === "source") show(); }).observe(document.body, { attributeFilter: ["data-space"] });
  commands.push(["Git: show changes", "Alt+6", () => document.querySelector('.space[title="Alt+6"]').click()]);
})();
