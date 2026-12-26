    // School-Syllabus HTML & CSS Knowledge Base
    const VALID_TAGS = new Set([
      "html", "head", "title", "body", "meta", "link", "style", "script",
      "h1", "h2", "h3", "h4", "h5", "h6", "p", "br", "hr",
      "b", "i", "u", "strong", "em", "mark", "small", "del", "ins", "sub", "sup",
      "center", "font", "marquee", "pre", "code", "blockquote", "q",
      "div", "span", "header", "footer", "nav", "main", "section", "article", "aside",
      "ul", "ol", "li", "dl", "dt", "dd",
      "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td",
      "img", "a", "audio", "video", "source", "iframe",
      "form", "input", "textarea", "button", "select", "option", "optgroup", "label", "fieldset", "legend"
    ]);

    const VOID_TAGS = new Set([
      "area", "base", "br", "col", "embed", "hr", "img", "input",
      "link", "meta", "param", "source", "track", "wbr"
    ]);

    const VALID_CSS_PROPS = new Set([
      "color", "background", "background-color", "background-image",
      "font-family", "font-size", "font-weight", "font-style", "text-align", "text-decoration",
      "width", "height", "margin", "margin-top", "margin-bottom", "margin-left", "margin-right",
      "padding", "padding-top", "padding-bottom", "padding-left", "padding-right",
      "border", "border-color", "border-width", "border-style", "border-radius", "border-collapse",
      "display", "position", "top", "left", "right", "bottom", "float", "clear", "list-style-type"
    ]);

    // Elements
    const codeInput = document.getElementById("code-input");
    const highlightLayer = document.getElementById("highlight-layer");
    const gutter = document.getElementById("gutter");
    const previewFrame = document.getElementById("preview-frame");
    const errorConsole = document.getElementById("error-console");
    const statusBadge = document.getElementById("status-badge");
    const workspace = document.getElementById("workspace");
    const editorPane = document.getElementById("editor-pane");
    const previewPane = document.getElementById("preview-pane");
    const resizer = document.getElementById("resizer");
    const fileLabel = document.getElementById("file-label");
    const fileInput = document.getElementById("file-input");

    let currentFileName = "untitled.html";
    let fontSize = 15;

    // Levenshtein distance for "Did you mean?" suggestions
    function closestMatch(word, dictionary) {
      let best = null;
      let bestDist = 3;
      for (const candidate of dictionary) {
        const dp = Array.from({ length: word.length + 1 }, (_, i) => [i]);
        for (let j = 0; j <= candidate.length; j++) dp[0][j] = j;
        for (let i = 1; i <= word.length; i++) {
          for (let j = 1; j <= candidate.length; j++) {
            const cost = word[i - 1] === candidate[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
          }
        }
        if (dp[word.length][candidate.length] < bestDist) {
          bestDist = dp[word.length][candidate.length];
          best = candidate;
        }
      }
      return best;
    }

    // Strict School HTML + Basic CSS Checker
    function lintCode(code) {
      const errors = [];
      const lines = code.split("\n");
      const stack = [];
      let inStyleBlock = false;
      let styleOpenLine = 1;
      let braceBalance = 0;

      lines.forEach((lineText, idx) => {
        const lineNum = idx + 1;
        const trimmed = lineText.trim();

        // Check unclosed quotes on a line
        const quoteCount = (lineText.match(/"/g) || []).length;
        if (quoteCount % 2 !== 0) {
          errors.push({ line: lineNum, msg: 'Unclosed double quote (") on this line.' });
        }

        // Check unclosed '<' bracket
        const openBrackets = (lineText.match(/</g) || []).length;
        const closeBrackets = (lineText.match(/>/g) || []).length;
        if (openBrackets > closeBrackets) {
          errors.push({ line: lineNum, msg: 'Missing closing ">" bracket on this tag.' });
        }

        // Inside <style> CSS checks
        if (inStyleBlock && !trimmed.toLowerCase().includes("</style>")) {
          braceBalance += (lineText.match(/\{/g) || []).length;
          braceBalance -= (lineText.match(/\}/g) || []).length;

          const propMatch = trimmed.match(/^([a-zA-Z-]+)\s*:/);
          if (propMatch) {
            const prop = propMatch[1].toLowerCase();
            if (!VALID_CSS_PROPS.has(prop)) {
              const hint = closestMatch(prop, VALID_CSS_PROPS);
              errors.push({
                line: lineNum,
                msg: hint
                  ? `Unknown CSS property "${prop}". Did you mean "${hint}"?`
                  : `Unknown CSS property "${prop}".`
              });
            }
          } else if (trimmed && !trimmed.includes("{") && !trimmed.includes("}") && !trimmed.startsWith("/*")) {
            errors.push({ line: lineNum, msg: 'CSS rule looks incomplete — missing ":" (example: color: red;).' });
          }
          return;
        }

        // Parse HTML tags on this line
        const tagRegex = /<\/?([a-zA-Z0-9-]+)([^>]*)>/g;
        let match;
        while ((match = tagRegex.exec(lineText)) !== null) {
          const fullTag = match[0];
          const rawName = match[1];
          const tagName = rawName.toLowerCase();
          const attrs = match[2] || "";
          const isClosing = fullTag.startsWith("</");
          const isSelfClosing = fullTag.endsWith("/>") || VOID_TAGS.has(tagName);

          if (!VALID_TAGS.has(tagName)) {
            const suggestion = closestMatch(tagName, VALID_TAGS);
            errors.push({
              line: lineNum,
              msg: suggestion
                ? `<${rawName}> is not a real HTML tag. Did you mean <${suggestion}>?`
                : `<${rawName}> is not a recognized HTML tag.`
            });
            continue;
          }

          if (tagName === "style") {
            if (!isClosing) {
              inStyleBlock = true;
              styleOpenLine = lineNum;
              braceBalance = 0;
            } else {
              inStyleBlock = false;
              if (braceBalance !== 0) {
                errors.push({ line: lineNum, msg: "Unclosed curly brace { } inside your <style> block." });
              }
            }
          }

          // Check required attributes (only src on img, href on a — NO alt check)
          if (!isClosing && tagName === "img" && !/\bsrc\s*=/i.test(attrs)) {
            errors.push({ line: lineNum, msg: '<img> tag is missing src="..." so no image will show.' });
          }
          if (!isClosing && tagName === "a" && !/\bhref\s*=/i.test(attrs)) {
            errors.push({ line: lineNum, msg: '<a> link tag is missing href="..." destination.' });
          }

          if (isSelfClosing) continue;

          if (!isClosing) {
            stack.push({ tag: tagName, line: lineNum });
          } else {
            if (stack.length === 0) {
              errors.push({ line: lineNum, msg: `Extra closing </${tagName}> tag with no opening <${tagName}>.` });
            } else if (stack[stack.length - 1].tag === tagName) {
              stack.pop();
            } else {
              const top = stack[stack.length - 1];
              errors.push({
                line: lineNum,
                msg: `Mismatched closing tag </${tagName}> — expected </${top.tag}> (opened on Line ${top.line}).`
              });
              const foundIdx = stack.map(s => s.tag).lastIndexOf(tagName);
              if (foundIdx !== -1) stack.splice(foundIdx);
            }
          }
        }
      });

      if (inStyleBlock) {
        errors.push({ line: styleOpenLine, msg: "You opened <style> and forgot to close it with </style>." });
      }

      // Report any unclosed tags left at the end of the document
      while (stack.length > 0) {
        const unclosed = stack.pop();
        errors.push({
          line: unclosed.line,
          msg: `You opened <${unclosed.tag}> on Line ${unclosed.line} and forgot to close it with </${unclosed.tag}>.`
        });
      }

      return errors;
    }

    function escapeHtml(str) {
      return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function highlightLineHtml(line) {
      let escaped = escapeHtml(line);
      escaped = escaped.replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="tok-com">$1</span>');
      escaped = escaped.replace(/(&lt;\/?[a-zA-Z0-9-]+)([\s\S]*?)(&gt;)/g, (_, open, rest, close) => {
        const coloredRest = rest.replace(/([a-zA-Z-]+)(=)("[^"]*"|'[^']*')/g,
          '<span class="tok-attr">$1</span>$2<span class="tok-str">$3</span>');
        return `<span class="tok-tag">${open}</span>${coloredRest}<span class="tok-tag">${close}</span>`;
      });
      return escaped || " ";
    }

    function renderAll() {
      const code = codeInput.value;
      if (typeof autoSave === "undefined" || autoSave) localStorage.setItem("rustypad_autosave", code);

      const isHtmlFile = /\.html?$/i.test(currentFileName);
      const errors = isHtmlFile ? lintCode(code) : [];
      const errorLines = new Set(errors.map(e => e.line));
      const lines = code.split("\n");

      // Render Gutter + Syntax Highlight Layer
      gutter.innerHTML = lines.map((_, i) => {
        const ln = i + 1;
        return `<div class="gutter-line ${errorLines.has(ln) ? "has-error" : ""}">${ln}</div>`;
      }).join("");

      highlightLayer.innerHTML = lines.map((line, i) => {
        const ln = i + 1;
        return `<span class="code-line ${errorLines.has(ln) ? "error-line" : ""}">${highlightLineHtml(line)}</span>`;
      }).join("");

      // Update Live Output Frame
      if (typeof livePreview === "undefined" || livePreview) { if (isHtmlFile) renderPreview(code); }

      // Update Status Badge & Bottom Console
      if (errors.length === 0) {
        statusBadge.className = "status-badge ok";
        statusBadge.textContent = "✓ 0 Errors";
        errorConsole.innerHTML = code.trim() === ""
          ? `<div class="ok-msg">Ready — Start typing your HTML code above.</div>`
          : `<div class="ok-msg">✓ Clean code! No HTML or CSS mistakes found.</div>`;
      } else {
        statusBadge.className = "status-badge err";
        statusBadge.textContent = `⚠ ${errors.length} ${errors.length === 1 ? "Error" : "Errors"}`;
        errorConsole.innerHTML = errors.map(err => `
          <div class="error-item" data-jump-to-line="${err.line}">
            <span class="error-line-tag">Line ${err.line}:</span>
            <span>${escapeHtml(err.msg)}</span>
          </div>
        `).join("");
      }
    }

    window.jumpToLine = function(lineNum) {
      const lines = codeInput.value.split("\n");
      let charPos = 0;
      for (let i = 0; i < lineNum - 1 && i < lines.length; i++) {
        charPos += lines[i].length + 1;
      }
      codeInput.focus();
      codeInput.setSelectionRange(charPos, charPos + (lines[lineNum - 1]?.length || 0));
    };

    // Sync scrolling
    codeInput.addEventListener("scroll", () => {
      highlightLayer.scrollTop = codeInput.scrollTop;
      highlightLayer.scrollLeft = codeInput.scrollLeft;
      gutter.scrollTop = codeInput.scrollTop;
    });

    // Tab indentation support
    codeInput.addEventListener("keydown", (e) => {
      if (e.key === "Tab") {
        e.preventDefault();
        const start = codeInput.selectionStart;
        const end = codeInput.selectionEnd;
        codeInput.value = codeInput.value.substring(0, start) + "  " + codeInput.value.substring(end);
        codeInput.selectionStart = codeInput.selectionEnd = start + 2;
        renderAll();
      }
    });

    codeInput.addEventListener("input", () => renderAll());

    // 4-Way Layout Switcher
    document.querySelectorAll(".layout-segmented button").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".layout-segmented button").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        const mode = btn.dataset.layout;

        editorPane.style.flex = "1";
        previewPane.style.flex = "1";
        workspace.classList.remove("layout-side", "layout-top");

        if (mode === "side") {
          workspace.classList.add("layout-side");
          editorPane.classList.remove("hidden");
          previewPane.classList.remove("hidden");
          resizer.classList.remove("hidden");
        } else if (mode === "top") {
          workspace.classList.add("layout-top");
          editorPane.classList.remove("hidden");
          previewPane.classList.remove("hidden");
          resizer.classList.remove("hidden");
        } else if (mode === "code") {
          workspace.classList.add("layout-side");
          editorPane.classList.remove("hidden");
          previewPane.classList.add("hidden");
          resizer.classList.add("hidden");
        } else if (mode === "output") {
          workspace.classList.add("layout-side");
          editorPane.classList.add("hidden");
          previewPane.classList.remove("hidden");
          resizer.classList.add("hidden");
        }
      });
    });

    // Draggable Split Resizer
    let isDragging = false;
    resizer.addEventListener("mousedown", () => {
      isDragging = true;
      resizer.classList.add("dragging");
      previewFrame.style.pointerEvents = "none";
    });
    window.addEventListener("mousemove", (e) => {
      if (!isDragging) return;
      const rect = workspace.getBoundingClientRect();
      if (workspace.classList.contains("layout-side")) {
        const pct = Math.min(85, Math.max(15, ((e.clientX - rect.left) / rect.width) * 100));
        editorPane.style.flex = `0 0 ${pct}%`;
        previewPane.style.flex = "1";
      } else {
        const pct = Math.min(85, Math.max(15, ((e.clientY - rect.top) / rect.height) * 100));
        editorPane.style.flex = `0 0 ${pct}%`;
        previewPane.style.flex = "1";
      }
    });
    window.addEventListener("mouseup", () => {
      if (isDragging) {
        isDragging = false;
        resizer.classList.remove("dragging");
        previewFrame.style.pointerEvents = "auto";
      }
    });

    // Theme Switcher
    const themeSelect = document.getElementById("theme-select");
    themeSelect.addEventListener("change", () => {
      document.body.setAttribute("data-theme", themeSelect.value);
      localStorage.setItem("rustypad_theme", themeSelect.value);
    });

    // Font Size Controls
    document.getElementById("btn-font-inc").addEventListener("click", () => {
      fontSize = Math.min(26, fontSize + 1);
      document.documentElement.style.setProperty("--font-size", fontSize + "px");
    });
    document.getElementById("btn-font-dec").addEventListener("click", () => {
      fontSize = Math.max(11, fontSize - 1);
      document.documentElement.style.setProperty("--font-size", fontSize + "px");
    });

    // File Actions: New, Open, Save, Browser Preview
    function saveHtmlFile(doc) {
      const blob = new Blob([doc ? doc.code : codeInput.value], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc ? doc.name : currentFileName;
      a.click();
      URL.revokeObjectURL(url);
    }


    // Desktop: the preview is served from its own loopback origin under its own policy (preview.rs).
    // Browser preview (no native bridge) keeps the srcdoc behaviour.
    async function renderPreview(code) {
      const invoke = window.__TAURI_INTERNALS__?.invoke;
      if (!invoke) { previewFrame.removeAttribute("src"); previewFrame.srcdoc = code; return; }
      try { previewFrame.removeAttribute("srcdoc"); previewFrame.src = await invoke("preview_set", { html: code }); }
      catch (e) { previewFrame.removeAttribute("src"); previewFrame.srcdoc = "<p>Preview unavailable: " + String(e).replace(/[<&]/g, c => c === "<" ? "&lt;" : "&amp;") + "</p>"; }
    }

    document.getElementById("btn-browser").addEventListener("click", async () => {
      const invoke = window.__TAURI_INTERNALS__?.invoke;
      if (invoke) { window.open(await invoke("preview_set", { html: codeInput.value }), "_blank"); return; }
      const src = codeInput.value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
      const page = `<!doctype html><meta charset="utf-8"><title>Preview</title><iframe sandbox="allow-scripts allow-forms" style="position:fixed;inset:0;width:100%;height:100%;border:0" srcdoc="${src}"></iframe>`;
      const blob = new Blob([page], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank");
    });

    // Workbench layer: tabs, command palette, find/replace, settings and safer preview.
    const tabbar = document.getElementById("tabbar");
    const dirtyIndicator = document.getElementById("dirty-indicator");
    const toastEl = document.getElementById("toast");
    const commandModal = document.getElementById("command-modal");
    const commandSearch = document.getElementById("command-search");
    const commandList = document.getElementById("command-list");
    const settingsPanel = document.getElementById("settings-panel");
    const findbar = document.getElementById("findbar");
    let docs = [{ id: 1, name: "index.html", code: "", saved: "" }];
    let activeDoc = 1, nextDocId = 2, commandIndex = 0;
    let autoSave = true, livePreview = true;
    const notify = (message) => { toastEl.textContent = message; toastEl.classList.add("show"); clearTimeout(notify.timer); notify.timer=setTimeout(()=>toastEl.classList.remove("show"),2200); };
    function syncActiveDoc() { const d=docs.find(x=>x.id===activeDoc); if(!d)return; d.code=codeInput.value; currentFileName=d.name; fileLabel.textContent=d.name; dirtyIndicator.textContent=d.code!==d.saved?"●":""; }
    function renderTabs() {
      tabbar.innerHTML="";
      docs.forEach(d=>{ const b=document.createElement("button"); b.className="file-tab"+(d.id===activeDoc?" active":""); b.setAttribute("role","tab"); b.setAttribute("aria-selected",String(d.id===activeDoc)); b.textContent=d.name; if(d.code!==d.saved){const dot=document.createElement("span");dot.className="dirty";dot.textContent="●";b.appendChild(dot);} b.addEventListener("click",()=>switchDoc(d.id)); tabbar.appendChild(b); });
    }
    function switchDoc(id) { syncActiveDoc(); activeDoc=id; const d=docs.find(x=>x.id===id); codeInput.value=d.code; currentFileName=d.name; fileLabel.textContent=d.name; renderTabs(); renderAll(); }
    function newDoc(name="untitled.html", code="") { syncActiveDoc(); const eol=code.includes("\r\n")?"\r\n":"\n"; code=code.replace(/\r\n/g,"\n"); const d={id:nextDocId++,name,code,saved:code,eol}; docs.push(d); switchDoc(d.id); notify("New file created"); }
    function persistDocs() { if(!autoSave)return; try{localStorage.setItem("rustypad_docs",JSON.stringify(docs));localStorage.setItem("rustypad_active",String(activeDoc));}catch(e){notify("Local storage is full; export your work.");} }
    const originalRenderAll=renderAll;
    renderAll=function(){ originalRenderAll(); syncActiveDoc(); renderTabs(); persistDocs(); };
    function openFind() { findbar.classList.add("open"); document.getElementById("find-input").focus(); }
    document.getElementById("btn-find").addEventListener("click",openFind);
    document.getElementById("find-close").addEventListener("click",()=>findbar.classList.remove("open"));
    function findNext(){const q=document.getElementById("find-input").value;if(!q)return;const start=codeInput.selectionEnd;let i=codeInput.value.indexOf(q,start);if(i<0)i=codeInput.value.indexOf(q);if(i<0){notify("No matches found");return;}codeInput.focus();codeInput.setSelectionRange(i,i+q.length);}
    document.getElementById("find-next").addEventListener("click",findNext);
    document.getElementById("replace-one").addEventListener("click",()=>{const q=document.getElementById("find-input").value,r=document.getElementById("replace-input").value;if(!q)return;const a=codeInput.selectionStart,b=codeInput.selectionEnd;if(codeInput.value.slice(a,b)===q){codeInput.setRangeText(r,a,b,"end");renderAll();}else findNext();});
    document.getElementById("replace-all").addEventListener("click",()=>{const q=document.getElementById("find-input").value,r=document.getElementById("replace-input").value;if(!q)return;const n=codeInput.value.split(q).length-1;codeInput.value=codeInput.value.split(q).join(r);renderAll();notify(`${n} replacement(s)`);});
    const commands=[
      ["New file","Ctrl+N",()=>newDoc()], ["Open HTML file","Ctrl+O",()=>fileInput.click()], ["Save current file","Ctrl+S",saveHtmlFile],
      ["Find in current file","Ctrl+F",openFind], ["Toggle live preview","",()=>{livePreview=!livePreview;document.getElementById("preview-state").textContent=livePreview?"Auto":"Paused";notify(livePreview?"Live preview enabled":"Live preview paused");}],
      ["Refresh preview","",()=>{renderPreview(codeInput.value);notify("Preview refreshed");}],
      ["Switch theme","",()=>{const values=["dark","light","warm"];const next=values[(values.indexOf(themeSelect.value)+1)%values.length];themeSelect.value=next;themeSelect.dispatchEvent(new Event("change"));}],
      ["Toggle settings","",()=>settingsPanel.classList.toggle("open")], ["Export HTML","",saveHtmlFile],
    ];
    const recentCommands=()=>{try{return JSON.parse(localStorage.getItem("wb_recent"))||[];}catch{return [];}};
    function pickCommands(query){return rankCommands(query,commands,recentCommands());}
    function runCommand(c){closePalette();try{localStorage.setItem("wb_recent",JSON.stringify([c[0],...recentCommands().filter(n=>n!==c[0])].slice(0,8)));}catch{}c[2]();}
    function renderCommands(filter=""){commandList.innerHTML="";const matches=pickCommands(filter);matches.forEach((c,i)=>{const b=document.createElement("button");b.className="palette-item"+(i===commandIndex?" selected":"");b.innerHTML=`<span>${escapeHtml(c[0])}</span><small>${c[1]}</small>`;b.addEventListener("click",()=>{runCommand(c);});commandList.appendChild(b);});if(!matches.length)commandList.innerHTML='<p style="padding:14px;color:var(--text-muted);font-size:12px">No matching commands</p>';}
    function openPalette(){commandModal.classList.add("open");commandSearch.value="";commandIndex=0;renderCommands();commandSearch.focus();}
    function closePalette(){commandModal.classList.remove("open");codeInput.focus();}
    document.getElementById("btn-command").addEventListener("click",openPalette);
    commandModal.addEventListener("click",e=>{if(e.target===commandModal)closePalette();});
    commandSearch.addEventListener("input",()=>{commandIndex=0;renderCommands(commandSearch.value);});
    commandSearch.addEventListener("keydown",e=>{const list=pickCommands(commandSearch.value);if(e.key==="Escape")closePalette();if(e.key==="ArrowDown"){e.preventDefault();commandIndex=Math.min(list.length-1,commandIndex+1);renderCommands(commandSearch.value);}if(e.key==="ArrowUp"){e.preventDefault();commandIndex=Math.max(0,commandIndex-1);renderCommands(commandSearch.value);}if(e.key==="Enter"&&list[commandIndex]){e.preventDefault();runCommand(list[commandIndex]);}});
    document.getElementById("btn-settings").addEventListener("click",()=>settingsPanel.classList.toggle("open"));
    document.getElementById("setting-font-up").addEventListener("click",()=>document.getElementById("btn-font-inc").click());
    document.getElementById("setting-font-down").addEventListener("click",()=>document.getElementById("btn-font-dec").click());
    document.getElementById("setting-wrap").addEventListener("change",e=>{codeInput.style.whiteSpace=e.target.checked?"pre-wrap":"pre";highlightLayer.style.whiteSpace=e.target.checked?"pre-wrap":"pre";localStorage.setItem("rustypad_wrap",String(e.target.checked));});
    document.getElementById("setting-autosave").addEventListener("change",e=>{autoSave=e.target.checked;persistDocs();});
    document.getElementById("setting-live").addEventListener("change",e=>{livePreview=e.target.checked;if(livePreview)renderPreview(codeInput.value);document.getElementById("preview-state").textContent=livePreview?"Auto":"Paused";});
    document.getElementById("btn-font-inc").addEventListener("click",()=>document.getElementById("setting-font-value").textContent=fontSize+"px");
    document.getElementById("btn-font-dec").addEventListener("click",()=>document.getElementById("setting-font-value").textContent=fontSize+"px");
    document.getElementById("preview-size").addEventListener("change",e=>{previewFrame.style.width=e.target.value;});
    document.getElementById("preview-refresh").addEventListener("click",()=>{renderPreview(codeInput.value);});
    const previousSave=saveHtmlFile;
    saveHtmlFile=function(doc){previousSave(doc);const d=doc||docs.find(x=>x.id===activeDoc);if(d){if(!doc)d.code=codeInput.value;d.saved=d.code;renderTabs();persistDocs();}notify("File exported");};
    // Ensure legacy New/Open actions are reflected in the document workspace.
    const newButton=document.getElementById("btn-new");
    newButton.addEventListener("click",()=>newDoc());
    codeInput.addEventListener("input",()=>{const d=docs.find(x=>x.id===activeDoc);if(d){d.code=codeInput.value;renderTabs();}});
    window.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==="p"){e.preventDefault();openPalette();}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="f"){e.preventDefault();openFind();}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="n"){e.preventDefault();newDoc();}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"){e.preventDefault();saveCurrentFile();}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="o"){e.preventDefault();openNativeFile();}else if(e.key==="Escape"){closePalette();settingsPanel.classList.remove("open");}});
    // Restore multi-document workspace if present.
    try{const stored=JSON.parse(localStorage.getItem("rustypad_docs")||"null");if(Array.isArray(stored)&&stored.length){docs=stored;nextDocId=Math.max(...docs.map(d=>d.id||0))+1;activeDoc=Number(localStorage.getItem("rustypad_active"))||docs[0].id;const d=docs.find(x=>x.id===activeDoc)||docs[0];activeDoc=d.id;codeInput.value=d.code||"";currentFileName=d.name||"index.html";fileLabel.textContent=currentFileName;renderTabs();}}catch(e){}
    const wrapSaved=localStorage.getItem("rustypad_wrap")==="true";document.getElementById("setting-wrap").checked=wrapSaved;if(wrapSaved){codeInput.style.whiteSpace="pre-wrap";highlightLayer.style.whiteSpace="pre-wrap";}

    // Initialize Clean Blank Notepad + Restore Theme
    const savedTheme = localStorage.getItem("rustypad_theme");
    if (savedTheme) {
      themeSelect.value = savedTheme;
      document.body.setAttribute("data-theme", savedTheme);
    }

    const savedCode = localStorage.getItem("rustypad_autosave");
    if (!localStorage.getItem("rustypad_docs")) codeInput.value = savedCode !== null ? savedCode : "";
    renderAll();


    // WORKBENCH project/file layer. Browser File System Access is used when available;
    // folder import falls back to the standard directory picker. No fake terminal/AI is exposed.
    let projectFiles = [];
    const fileHandles = new Map();
    let projectDirectoryHandle = null;
    const projectTree = document.getElementById("project-tree");
    const projectFileCount = document.getElementById("project-file-count");
    const projectNameEl = document.getElementById("project-name");
    const statusLines = document.getElementById("status-lines");
    const statusFiletype = document.getElementById("status-filetype");
    const statusSave = document.getElementById("status-save");
    const fileTypeFor = name => (name.split(".").pop() || "text").toUpperCase();
    const fileGlyph = name => ({html:"◇",htm:"◇",css:"#",js:"JS",json:"{}",md:"M",svg:"◇",xml:"<>"}[(name.split(".").pop()||"").toLowerCase()] || "·");
    function updateStatus() {
      const count = codeInput.value.split("\n").length;
      statusLines.textContent = `${count} line${count===1?"":"s"}`;
      statusFiletype.textContent = fileTypeFor(currentFileName);
      statusSave.textContent = fileHandles.has(activeDoc) ? "File handle connected" : "Browser draft";
    }
    function renderProjectTree() {
      projectTree.innerHTML = "";
      projectFileCount.textContent = `${projectFiles.length} file${projectFiles.length===1?"":"s"}`;
      if (!projectFiles.length) {
        const empty=document.createElement("div"); empty.className="tree-empty"; empty.textContent="Open a folder to browse its files. Files stay on your device."; projectTree.appendChild(empty); return;
      }
      projectFiles.slice().sort((a,b)=>a.webkitRelativePath.localeCompare(b.webkitRelativePath)).forEach(file=>{
        const b=document.createElement("button"); b.className="tree-file"; b.title=file.webkitRelativePath || file.name;
        const icon=document.createElement("span"); icon.className="file-kind"; icon.textContent=fileGlyph(file.name);
        const label=document.createElement("span"); label.textContent=file.webkitRelativePath || file.name;
        b.append(icon,label); b.addEventListener("click",async()=>{
          try { const text=await file.text();  newDoc(file.name,text); renderTabs(); updateStatus(); notify(`Opened ${file.name}`); }
          catch(err){notify(`Could not read ${file.name}: ${err.message}`);}
        }); projectTree.appendChild(b);
      });
    }
    async function openNativeFile() {
      if (window.showOpenFilePicker) {
        try {
          const [handle]=await window.showOpenFilePicker({multiple:false,types:[{description:"Code files",accept:{"text/*":[".html",".htm",".txt",".css",".js",".json",".md",".xml",".svg"]}}]});
          const file=await handle.getFile(); const text=await file.text(); newDoc(file.name,text); fileHandles.set(activeDoc,handle); renderTabs(); updateStatus(); notify(`Opened ${file.name}`);
        } catch(err) { if(err.name!=="AbortError") notify(`Open failed: ${err.message}`); }
      } else { fileInput.click(); }
    }
    async function saveCurrentFile() {
      syncActiveDoc();
      // Capture the tab and its text now: the user may switch tabs or type during the await.
      const doc=docs.find(x=>x.id===(window.focusedDocId?.() ?? activeDoc)); if(!doc)return;
      const content=doc.code;
      try {
        let handle=fileHandles.get(doc.id);
        if (handle && handle.getFile) {
          const disk=(await (await handle.getFile()).text()).replace(/\r\n/g,"\n");
          if (disk!==doc.saved && disk!==content && !confirm(`${handle.name} changed on disk. Overwrite it?`)) return;
        }
        if (!handle) {
          if (!window.showSaveFilePicker) { saveHtmlFile(doc); return; }
          handle=await window.showSaveFilePicker({suggestedName:doc.name});
        }
        const writable=await handle.createWritable(); await writable.write(content.replace(/\n/g, doc.eol||"\n")); await writable.close();
        fileHandles.set(doc.id,handle); doc.name=handle.name; doc.saved=content;
        syncActiveDoc(); renderTabs(); persistDocs(); notify(`Saved ${handle.name}`);
      } catch(err) { if(err.name!=="AbortError") notify(`Save failed: ${err.message}`); }
    }
    document.getElementById("btn-open").onclick = openNativeFile;
    document.getElementById("sidebar-open-file").onclick = openNativeFile;
    document.getElementById("btn-open-project").onclick = () => document.getElementById("project-input").click();
    document.getElementById("sidebar-open-folder").onclick = () => document.getElementById("project-input").click();
    document.getElementById("project-input").addEventListener("change",e=>{projectFiles=Array.from(e.target.files||[]);const first=projectFiles[0];if(first){const parts=(first.webkitRelativePath||first.name).split("/");projectNameEl.textContent=parts[0]||"Project";}renderProjectTree();notify(`Loaded ${projectFiles.length} project files`);});
    document.getElementById("file-input").addEventListener("change",async e=>{
      const file=e.target.files && e.target.files[0]; if(!file)return;
      try{const text=await file.text();newDoc(file.name,text);renderTabs();updateStatus();}catch(err){notify(`Open failed: ${err.message}`);} e.target.value="";
    });
    document.getElementById("btn-save").onclick = saveCurrentFile;
    // Override palette actions to point only at implemented capabilities.
    const originalCommands = commands.slice();
    commands.splice(0,commands.length,
      ["New file","Ctrl+N",()=>newDoc()],
      ["Open file","Ctrl+O",openNativeFile],
      ["Open project folder","",()=>document.getElementById("project-input").click()],
      ["Save current file","Ctrl+S",saveCurrentFile],
      ["Find in current file","Ctrl+F",openFind],
      ["Refresh live preview","",()=>{renderPreview(codeInput.value);notify("Preview refreshed");}],
      ["Toggle live preview","",()=>{livePreview=!livePreview;document.getElementById("preview-state").textContent=livePreview?"Auto":"Paused";if(livePreview)renderPreview(codeInput.value);notify(livePreview?"Live preview enabled":"Live preview paused");}],
      ["Switch theme","",()=>{const values=["dark","light","warm"];const next=values[(values.indexOf(themeSelect.value)+1)%values.length];themeSelect.value=next;themeSelect.dispatchEvent(new Event("change"));}],
      ["Toggle settings","",()=>settingsPanel.classList.toggle("open")],
      ["Export HTML","",saveHtmlFile]
    );
    // Close tabs with explicit protection against losing unsaved edits.
    const renderTabsWithClose=renderTabs;
    renderTabs=function(){
      renderTabsWithClose();
      updateStatus();
      Array.from(tabbar.querySelectorAll(".file-tab")).forEach((button,index)=>{
        const doc=docs[index]; if(!doc)return;
        const close=document.createElement("span"); close.className="tab-close"; close.setAttribute("role","button"); close.setAttribute("aria-label",`Close ${doc.name}`); close.textContent="×";
        close.addEventListener("click",e=>{e.stopPropagation();if(doc.code!==doc.saved&&!confirm(`Discard unsaved changes in ${doc.name}?`))return;docs=docs.filter(x=>x.id!==doc.id);if(!docs.length){docs=[{id:nextDocId++,name:"index.html",code:"",saved:""}];}if(activeDoc===doc.id){activeDoc=docs[Math.max(0,index-1)].id;const d=docs.find(x=>x.id===activeDoc);codeInput.value=d.code;currentFileName=d.name;fileLabel.textContent=d.name;}renderTabs();renderAll();});
        button.appendChild(close);
      });
    };
    codeInput.addEventListener("input",updateStatus);
    updateStatus();
    renderProjectTree();
    renderTabs();

    // Register Offline Service Worker for GitHub Pages
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

// Use delegated events instead of inline HTML event attributes (CSP-safe).
document.addEventListener('click', (event) => {
  const item = event.target.closest('[data-jump-to-line]');
  if (item) jumpToLine(Number(item.dataset.jumpToLine));
});
