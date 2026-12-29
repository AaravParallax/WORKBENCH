// Rearranges the existing controls into four spaces. Element ids are unchanged, so their behavior is too.
(() => {
  const $ = id => document.getElementById(id);
  const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
  const act = (label, keys, id) => make("button", { className: "row", onclick: () => $(id).click() }, make("span", { textContent: label }), make("span", { textContent: keys }));
  const deck = make("div", { className: "deck" }), list = make("div");
  const home = make("section", { className: "home" }, make("h1", { textContent: "What are you building?" }),
    act("New file", "Ctrl+N", "btn-new"), act("Open a file", "Ctrl+O", "btn-open"), act("Open a folder", "", "btn-open-project"),
    make("h2", { textContent: "Open now" }), list);
  const control = make("section", { className: "control" }, $("settings-panel"));
  const ws = $("workspace");
  ws.before(deck);
  deck.append(home, $("project-sidebar"), ws, $("tabbar"), control);

  const header = document.querySelector("header.toolbar");
  const ticket = make("div", { className: "ticket" }, make("span", { className: "mark", textContent: "WORKBENCH" }), $("project-name"), $("btn-command"));
  document.body.prepend(ticket);
  $("btn-command").textContent = "Commands  Ctrl+Shift+P";
  const filesBtn = make("button", { textContent: "Files", title: "Ctrl+B", onclick: () => drawer() });
  const splitBtn = make("button", { textContent: "Preview", onclick: () => document.body.classList.toggle("split") });
  $("editor-language-label").replaceChildren(filesBtn, make("button", { textContent: "Split", onclick: () => commands.find(c => c[0] === "Split editor")?.[2]() }), splitBtn, $("btn-find"), $("btn-save"));
  document.querySelector("#preview-pane .pane-header > span").textContent = "Running preview";
  document.querySelector(".preview-tools").append($("btn-browser"));
  const ruler = make("div", { className: "ruler" });
  $("preview-frame").before(ruler);
  new ResizeObserver(() => { if ($("preview-frame").offsetWidth) ruler.textContent = `${$("preview-frame").offsetWidth} px`; }).observe($("preview-frame"));

  $("sidebar-open-file").textContent = "Open file";
  $("sidebar-open-folder").textContent = "Open folder";
  document.querySelector(".sidebar-heading span").textContent = "Files";
  const theme = $("theme-select");
  const setting = (label, el) => make("div", { className: "setting-row" }, make("span", { textContent: label }), el);
  $("settings-panel").append(setting("Theme", theme));
  $("settings-panel").querySelector("h3").textContent = "Set up your bench";

  const names = ["home", "build", "preview", "control", "run", "source", "debug", "ai", "extensions"];
  const buttons = names.map((n, i) => make("button", { className: "space", textContent: n[0].toUpperCase() + n.slice(1), title: `Alt+${i + 1}`, onclick: () => go(n) }));
  const meta = make("div", { className: "meta" }, $("status-badge"), $("status-filetype"), $("status-lines"), $("status-save"), make("span", { textContent: "Build. Run. Refine. Created by Aarav" }));
  const rail = make("nav", { className: "island" }, ...buttons, meta);
  // Still clicked by Home and Control, so keep them in the page.
  document.body.append(make("div", { className: "hidden" }, ...["btn-new", "btn-open", "btn-open-project", "btn-font-inc", "btn-font-dec"].map($)));
  header.remove(); document.querySelector(".workbench-strip").remove(); document.querySelector(".statusbar").remove();
  $("error-console").after(rail);

  function go(space) {
    document.body.dataset.space = space;
    buttons.forEach((b, i) => names[i] === space ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
    if (space !== "home") return;
    list.className = "desk";
    list.replaceChildren(...docs.map(d => make("button", { className: "sheet", onclick: () => switchDoc(d.id) },
      make("strong", { textContent: d.path || d.name }),
      make("pre", { textContent: d.code.split("\n").slice(0, 7).join("\n") || "Empty file" }),
      make("small", { textContent: d.code !== d.saved ? "Unsaved" : "" }))));
  }
  function drawer(open = !document.body.classList.contains("drawer")) {
    document.body.classList.toggle("drawer", open); localStorage.setItem("wb_drawer", open);
  }
  const baseSwitch = switchDoc;
  switchDoc = function (id) { baseSwitch(id); go("build"); };
  $("btn-open-project").addEventListener("click", () => { go("build"); drawer(true); });
  const focus = () => { go("build"); document.body.classList.toggle("focus"); };
  commands.find(c => c[0] === "Toggle settings").splice(0, 3, "Settings", "Alt+4", () => go("control"));
  commands.push(...names.map((n, i) => [`Go to ${n[0].toUpperCase() + n.slice(1)}`, `Alt+${i + 1}`, () => go(n)]),
    ["Show or hide files", "Ctrl+B", () => { go("build"); drawer(); }], ["Focus mode", "Alt+0", focus]);
  window.addEventListener("keydown", e => {
    const space = e.altKey && !e.ctrlKey && names[+e.key - 1], mod = e.ctrlKey || e.metaKey;
    const run = space ? () => go(space) : mod && e.key === "b" ? () => { go("build"); drawer(); } : e.altKey && !e.ctrlKey && e.key === "0" ? focus
      : mod && e.shiftKey && e.key.toLowerCase() === "f" ? () => { go("build"); drawer(true); $("project-search").focus(); } : null;
    if (run) { e.preventDefault(); e.stopImmediatePropagation(); run(); }
  }, true);
  // Command bar: commands, open files and folder files in one list.
  const name = make("button", { id: "file-name", title: "Switch file (Ctrl+K)", onclick: () => openPalette() });
  const hint = $("btn-command").cloneNode();
  hint.textContent = "Ctrl K"; hint.onclick = () => openPalette(); $("btn-command").replaceWith(hint);
  rail.prepend(name); rail.append($("status-badge"), hint); document.querySelector(".sidebar-heading").prepend($("project-name")); ticket.remove();
  const title = () => { const d = docs.find(x => x.id === activeDoc); if (d) name.textContent = d.name + (d.code !== d.saved ? "  •" : ""); };
  const baseTabs = renderTabs;
  renderTabs = function () { baseTabs(); title(); };
  const basePalette = openPalette;
  openPalette = function () {
    commands.splice(0, commands.length, ...commands.filter(c => !c.dynamic));
    commands.push(...docs.map(d => [d.path || d.name, "open", () => switchDoc(d.id)]),
      ...projectFiles.map(f => {
        const rel = f.webkitRelativePath || f.name;
        return [rel, "in folder", () => {
          go("build"); drawer(true); $("project-search").value = rel;
          $("project-search").dispatchEvent(new Event("input"));
          const exact = [...document.querySelectorAll(".tree-file")].find(b => b.textContent === rel);
          (exact || document.querySelector(".tree-file"))?.click();
        }];
      })
      .map(c => Object.assign(c, { dynamic: true })));
    basePalette();
  };
  const float = () => { go("build"); document.body.classList.toggle("split"); };
  commands.push(["Close current file", "", () => document.querySelector(".file-tab.active .tab-close")?.click()],
    ["Floating preview", "Ctrl+\\", float], ["Open preview in browser", "", () => $("btn-browser").click()]);
  window.addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || !["k", "p", "\\"].includes(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    e.key === "\\" ? float() : openPalette();
  }, true);
  const pane = $("preview-pane"), grip = pane.querySelector(".pane-header");
  grip.addEventListener("pointerdown", e => {
    if (!document.body.classList.contains("split") || document.body.dataset.space !== "build" || e.target.closest("button,select")) return;
    const box = pane.getBoundingClientRect(), dx = e.clientX - box.left, dy = e.clientY - box.top;
    grip.setPointerCapture(e.pointerId);
    grip.onpointermove = m => Object.assign(pane.style, { left: `${Math.max(0, Math.min(innerWidth - 80, m.clientX - dx))}px`, top: `${Math.max(0, Math.min(innerHeight - 40, m.clientY - dy))}px`, right: "auto", bottom: "auto" });
    grip.onpointerup = grip.onpointercancel = () => grip.onpointermove = null;
  });
  // A dragged preview returns to its corner when the window changes size.
  addEventListener("resize", () => Object.assign(pane.style, { left: "", top: "", right: "", bottom: "" }));
  home.append(make("h2", { textContent: "Build. Run. Refine. Created by Aarav." }));

  // Web-only desktop download. Tauri's native bridge is present only in the installed desktop app.
  if (!window.__TAURI_INTERNALS__) {
    const download = make("section", { className: "desktop-download", "aria-labelledby": "desktop-download-title" },
      make("div", { className: "desktop-download__eyebrow" }, make("span", { className: "desktop-download__pulse" }), "THE WORKBENCH DESKTOP EXPERIENCE"),
      make("div", { className: "desktop-download__content" },
        make("div", { className: "desktop-download__copy" },
          make("span", { className: "desktop-download__overline", textContent: "BEYOND THE BROWSER" }),
          make("h2", { id: "desktop-download-title", textContent: "Your workflow. Without limits." }),
          make("p", { textContent: "Take WORKBENCH to your desktop. A focused, native workspace built for the way you create, build and refine." }),
          make("div", { className: "desktop-download__meta" }, make("span", {}, "WINDOWS 10 / 11"), make("i"), make("span", {}, "64-BIT")),
          make("a", { className: "desktop-download__button", href: "https://github.com/AaravParallax/WORKBENCH/releases/latest/download/WORKBENCH-Setup.exe", "aria-label": "Download the latest WORKBENCH Windows installer", rel: "noopener" },
            make("span", { className: "desktop-download__button-icon", "aria-hidden": "true", innerHTML: '<svg viewBox="0 0 24 24" focusable="false"><path fill="#0078D4" d="M2 3.5 10.8 2.3v8.4H2V3.5Zm10.1-1.3L22 1v9.7h-9.9V2.2ZM2 12.1h8.8v8.4L2 19.3v-7.2Zm10.1 0H22V23l-9.9-1.4v-9.5Z"/></svg>' }),
            make("span", {}, make("strong", { textContent: "Download for Windows" }), make("small", { textContent: "Latest stable desktop release" })),
            make("span", { className: "desktop-download__arrow", "aria-hidden": "true", textContent: "↗" })),
          make("span", { className: "desktop-download__footnote", textContent: "Free download · No GitHub account required" })),
        make("div", { className: "desktop-download__art", "aria-hidden": "true" },
          make("div", { className: "desktop-download__orb" }),
          make("div", { className: "desktop-download__window" },
            make("div", { className: "desktop-download__window-bar" }, make("span"), make("span"), make("span"), make("b", { textContent: "WORKBENCH / DESKTOP" })),
            make("div", { className: "desktop-download__window-body" },
              make("div", { className: "desktop-download__window-rail" }, make("i"), make("i"), make("i"), make("i")),
              make("div", { className: "desktop-download__code" },
                make("span", { textContent: "01  " }), make("b", { textContent: "const" }), " workspace = ",
                make("em", { textContent: '"yours"' }), ";", make("br"),
                make("span", { textContent: "02  " }), make("b", { textContent: "build" }), "();", make("br"),
                make("span", { textContent: "03  " }), make("b", { textContent: "refine" }), "();"))))));
    home.append(download);
  }
  title();
  drawer(localStorage.getItem("wb_drawer") === "true");
  go("home");
})();
