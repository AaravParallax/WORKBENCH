// One token set per theme drives the interface, the editor and its syntax colors.
(() => {
  const T = (name, dark, bg, slab, ink, muted, rule, accent, err, warn, syn) => ({ name, dark, bg, slab, ink, muted, rule, accent, err, warn,
    syn: Object.fromEntries(["comment", "keyword", "string", "number", "type", "tag", "attr"].map((k, i) => [k, syn.split(" ")[i]])) });
  const THEMES = {
    obsidian: T("Obsidian", true, "#0e0f11", "#17191c", "#e8eaed", "#9aa0a8", "#2c3036", "#c3cad3", "#ff8a80", "#e8c06a", "#858c96 #c9d4e3 #b7c9a8 #d7b98e #9fc0d0 #dfe3e8 #aab6c8"),
    aurora: T("Aurora", true, "#071a1c", "#0c2527", "#e3f7f1", "#8ab8ae", "#1c4446", "#34e0b0", "#ff8f8f", "#f0d072", "#6f9f98 #5ce1e6 #7ee8a8 #f2c98a #9bd7ff #34e0b0 #a8e6cf"),
    arctic: T("Arctic", false, "#e8eef5", "#fbfdff", "#16222f", "#52657a", "#cbd7e4", "#1d63c4", "#b3261e", "#855a00", "#5c6e82 #1d52b8 #0b6b62 #8a4b00 #5b3fb0 #0d5c96 #44607a"),
    amethyst: T("Amethyst", true, "#150f24", "#201835", "#efe9fb", "#ab9dcb", "#3a2d5c", "#b794ff", "#ff8fa8", "#f2ca7e", "#9182b4 #cfa6ff #e3b8f0 #ffc08f #9fc5ff #b794ff #d9ccff"),
    solar: T("Solar", false, "#efe5cf", "#fdf8ec", "#2c2212", "#6f5c3a", "#ddcba3", "#8f5a00", "#ab2b18", "#805300", "#76653f #8f4700 #5a6400 #9b3d12 #6d5200 #8a5300 #735a24")
  };
  const EDITABLE = ["bg", "slab", "ink", "muted", "accent"];
  const HEX = /^#[0-9a-f]{6}$/i;
  const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(c => c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((s, c, i) => s + c * [.2126, .7152, .0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
  // Keep only known themes, known keys and real colors from storage or an imported file.
  const clean = raw => Object.fromEntries(Object.keys(THEMES).map(id => [id,
    Object.fromEntries(EDITABLE.filter(k => HEX.test(raw?.[id]?.[k])).map(k => [k, raw[id][k]]))]));
  let custom; try { custom = clean(JSON.parse(localStorage.getItem("wb_custom"))); } catch { custom = clean(); }
  let current = localStorage.getItem("wb_theme") || { light: "arctic", warm: "solar" }[localStorage.getItem("rustypad_theme")] || "obsidian";
  if (!Object.hasOwn(THEMES, current)) current = "obsidian";
  const get = (id = current) => ({ ...THEMES[id], ...custom[id] });

  const select = document.getElementById("theme-select");
  select.replaceChildren(...Object.entries(THEMES).map(([id, t]) => new Option(t.name, id)));
  const panel = document.getElementById("settings-panel");
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const cards = el("div", { className: "themes" });
  for (const id of Object.keys(THEMES)) {
    const card = el("button", { className: "theme-card", type: "button", onclick: () => apply(id) },
      el("span", { className: "swatch" }, el("i"), el("i"), el("i")), el("span", { textContent: THEMES[id].name }));
    card.dataset.id = id; cards.append(card);
  }
  const labels = { bg: "Background", slab: "Surface", ink: "Text", muted: "Secondary text", accent: "Accent" };
  const inputs = Object.fromEntries(EDITABLE.map(k => [k, el("input", { type: "color", id: "theme-" + k,
    oninput: e => { custom[current][k] = e.target.value; save(); apply(current); } })]));
  const warning = el("p", { className: "contrast", role: "status" });
  const picker = el("input", { type: "file", accept: ".json", hidden: true, id: "theme-import", onchange: async e => {
    try {
      const file = e.target.files[0]; if (file.size > 1e4) throw 0;
      const data = JSON.parse(await file.text()); if (data.workbenchThemes !== 1) throw 0;
      custom = clean(data.custom); save(); apply(current); notify("Themes imported");
    } catch { notify("Not a WORKBENCH theme file"); }
    e.target.value = "";
  } });
  const exportThemes = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ workbenchThemes: 1, custom }, null, 2)], { type: "application/json" }));
    el("a", { href: url, download: "workbench-themes.json" }).click(); URL.revokeObjectURL(url);
  };
  const button = (textContent, onclick) => el("button", { type: "button", className: "theme-action", textContent, onclick });
  panel.append(cards, ...EDITABLE.map(k => el("label", { className: "setting-row" }, el("span", { textContent: labels[k] }), inputs[k])),
    el("div", { className: "setting-row" }, button("Reset theme", () => { custom[current] = {}; save(); apply(current); }),
      button("Export", exportThemes), button("Import", () => picker.click()), picker), warning);

  function save() { localStorage.setItem("wb_custom", JSON.stringify(custom)); }
  function apply(id) {
    current = id; localStorage.setItem("wb_theme", id);
    const t = get(), root = document.documentElement.style;
    for (const [k, v] of Object.entries({ bg: t.bg, slab: t.slab, ink: t.ink, muted: t.muted, rule: t.rule, tape: t.accent, err: t.err, warn: t.warn,
      "tape-ink": contrast(t.accent, "#000000") > contrast(t.accent, "#ffffff") ? "#000000" : "#ffffff" })) root.setProperty("--" + k, v);
    root.colorScheme = t.dark ? "dark" : "light";
    select.value = id;
    for (const card of cards.children) {
      const c = get(card.dataset.id);
      card.setAttribute("aria-pressed", String(card.dataset.id === id));
      [c.bg, c.slab, c.accent].forEach((color, i) => card.querySelectorAll("i")[i].style.background = color);
    }
    for (const k of EDITABLE) inputs[k].value = t[k];
    const low = [["Text", t.ink, 4.5], ["Secondary text", t.muted, 4.5], ["Accent", t.accent, 3]].filter(([, c, min]) => contrast(c, t.slab) < min);
    warning.textContent = low.length ? `Low contrast on surface: ${low.map(x => x[0]).join(", ")}` : "";
    document.body.dataset.theme = id;
    window.dispatchEvent(new Event("wb-theme"));
  }
  function monacoTheme() {
    const t = get(), s = t.syn, rule = (token, c) => ({ token, foreground: c.slice(1) });
    return { base: t.dark ? "vs-dark" : "vs", inherit: true,
      rules: [rule("", t.ink), rule("comment", s.comment), rule("keyword", s.keyword), rule("string", s.string), rule("number", s.number),
        rule("type", s.type), rule("tag", s.tag), rule("metatag", s.tag), rule("attribute.name", s.attr), rule("attribute.value", s.string)],
      colors: { "editor.background": t.slab, "editor.foreground": t.ink, "editorLineNumber.foreground": t.muted, "editorCursor.foreground": t.accent,
        "editor.selectionBackground": t.accent + "44", "editorWidget.background": t.bg, "editorWidget.border": t.rule, "focusBorder": t.accent,
        "editorError.foreground": t.err, "editorWarning.foreground": t.warn } };
  }
  window.WBThemes = { ids: Object.keys(THEMES), get, apply, contrast, monacoTheme };
  select.addEventListener("change", () => apply(select.value));
  const cycle = commands.find(c => c[0] === "Switch theme");
  cycle[2] = () => { const ids = WBThemes.ids; apply(ids[(ids.indexOf(current) + 1) % ids.length]); };
  commands.push(...Object.entries(THEMES).map(([id, t]) => [`Theme: ${t.name}`, "", () => apply(id)]));
  apply(current);
})();
