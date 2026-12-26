// Secret AI Studio: owner-managed AI backend (default, zero BYOK) + permission-gated
// autonomous coding agent with 7-stage workflow, structured tool actions, streamed output,
// explicit per-file diff review, reject, and version-checked revert.
(() => {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  const deck = document.querySelector('.deck');
  if (!deck) return;

  const STAGES = ['UNDERSTAND', 'PLAN', 'INSPECT', 'IMPLEMENT', 'TEST', 'VERIFY', 'REPORT'];
  const DEFAULT_PERMS = [
    { id: 'workspace.read', label: 'Workspace read', desc: 'List and read non-secret project files', default: true },
    { id: 'workspace.write', label: 'Workspace write', desc: 'Propose edits (always requires diff approval)', default: true },
    { id: 'terminal.execute', label: 'Terminal / commands', desc: 'Run tests/builds (always asks OS approval)', default: false },
    { id: 'git.op', label: 'Git inspection', desc: 'Read status and diffs inside the repository', default: true },
    { id: 'network.fetch', label: 'Network requests', desc: 'Allow outbound network tool requests', default: false },
    { id: 'browser.open', label: 'External browser', desc: 'Open preview links externally', default: false },
    { id: 'config.write', label: 'Project config writes', desc: 'Modify config files (requires explicit approval)', default: false },
  ];
  const CONFIG_FILES = /(?:^|\/)(?:package\.json|Cargo\.toml|tauri\.conf\.json|tsconfig\.json|\.github\/)/i;

  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(Boolean)); return n; };
  const btn = (label, fn, cls = 'act') => el('button', { type: 'button', className: cls, textContent: label, onclick: fn });

  const section = el('section', { className: 'tool ai-studio' });

  // Service status bar
  const statusPill = el('span', { className: 'ai-status-pill', textContent: 'Managed · Checking…' });
  const usageLabel = el('span', { className: 'note ai-usage-inline', textContent: '' });
  const diagBtn = btn('Diagnostics', runDiagnostics);
  const usageBtn = btn('Usage', fetchUsage);
  const statusBar = el('div', { className: 'ai-status-bar' }, statusPill, usageLabel, diagBtn, usageBtn);

  // Connection settings (Managed default — no provider API key needed!)
  const provider = el('select', {},
    el('option', { value: 'managed', textContent: 'Secret AI Studio (Owner-managed)' }),
    el('option', { value: 'openai', textContent: 'OpenAI (Direct)' }),
    el('option', { value: 'openai-compatible', textContent: 'OpenAI-compatible endpoint' })
  );
  const model = el('input', { value: 'auto', placeholder: 'Model route (e.g. auto)', spellcheck: false });
  const endpoint = el('input', { value: 'http://127.0.0.1:8787', placeholder: 'https://ai.example/v1', spellcheck: false });
  const key = el('input', { type: 'password', placeholder: 'Client session token (managed) or API key (direct)', autocomplete: 'off' });
  const saveKey = btn('Save token securely', async () => {
    if (!invoke) return note.textContent = 'Secret AI Studio requires the WORKBENCH desktop app.';
    try {
      await invoke('ai_store_key', { provider: provider.value, baseUrl: endpoint.value.trim(), key: key.value });
      key.value = '';
      note.textContent = 'Credential saved in the operating-system credential store.';
      runDiagnostics();
    } catch (e) { note.textContent = String(e); }
  });
  const removeKey = btn('Remove saved token', async () => {
    try {
      await invoke('ai_remove_key', { provider: provider.value, baseUrl: endpoint.value.trim() });
      note.textContent = 'Credential removed from the operating-system credential store.';
    } catch (e) { note.textContent = String(e); }
  });
  const connDetails = el('details', { className: 'ai-conn-details' },
    el('summary', { textContent: 'Connection settings (Managed by default — no user API key required)' }),
    el('p', { className: 'note', textContent: 'Ordinary users do not need to enter provider API keys. The owner supplies credentials centrally on the managed backend. Availability depends on upstream provider accounts, funding, quotas, and service status.' }),
    el('div', { className: 'bar ai-settings' }, provider, model, endpoint),
    el('div', { className: 'bar ai-settings' }, key, saveKey, removeKey)
  );

  // Granular permissions
  const perms = Object.fromEntries(DEFAULT_PERMS.map(p => [p.id, p.default]));
  const permGrid = el('div', { className: 'ai-perms' }, ...DEFAULT_PERMS.map(p => {
    const cb = el('input', { type: 'checkbox', checked: p.default, onchange: e => { perms[p.id] = e.target.checked; } });
    cb.dataset.perm = p.id;
    return el('label', { className: 'ai-perm', title: p.desc }, cb, el('span', { textContent: p.label }));
  }));

  // 7-stage autonomous workflow stepper
  const stageEls = Object.fromEntries(STAGES.map(s => [s, el('span', { className: 'ai-stage', textContent: s })]));
  const stepper = el('div', { className: 'ai-stepper', role: 'status', ariaLabel: 'Agent workflow stage' }, ...STAGES.map(s => stageEls[s]));
  function setStage(active) {
    const idx = STAGES.indexOf(active);
    STAGES.forEach((s, i) => {
      stageEls[s].classList.toggle('done', idx >= 0 && i < idx);
      stageEls[s].classList.toggle('active', i === idx);
    });
  }

  // Prompt & controls
  const prompt = el('textarea', { rows: 4, placeholder: 'Describe the task (e.g. "Inspect auth flow, fix bugs, run tests, and report results")…' });
  const run = btn('Run agent', start, 'act primary');
  const cancelBtn = btn('Cancel', () => {
    if (activeRequest !== null && invoke) {
      invoke('ai_cancel', { request: activeRequest }).catch(() => {});
      note.textContent = 'Cancelling request…';
    }
  });
  cancelBtn.disabled = true;

  let activeRequest = null;
  const history = [];
  const toolLog = el('div', { className: 'ai-tool-log' });
  const historyBox = el('div', { className: 'ai-history' });
  const output = el('pre', { className: 'output ai-output', textContent: 'Secret AI Studio responses stream here. Structured tool actions and proposed edits appear below for review.' });
  const note = el('p', { className: 'note', textContent: 'Ready. Uses owner-managed backend by default; no API keys are stored in browser storage or bundled in the app.' });
  const proposals = el('div', { className: 'ai-proposals' });

  section.append(
    el('h2', { textContent: 'Secret AI Studio' }),
    statusBar,
    stepper,
    connDetails,
    el('h3', { textContent: 'Agent permissions' }),
    permGrid,
    el('h3', { textContent: 'Task' }),
    prompt,
    el('div', { className: 'bar' }, run, cancelBtn, btn('Clear', () => {
      prompt.value = ''; output.textContent = ''; proposals.replaceChildren(); toolLog.replaceChildren(); setStage('');
    })),
    note,
    output,
    el('h3', { textContent: 'Agent actions & tool log' }),
    toolLog,
    el('h3', { textContent: 'Proposed edits (review required)' }),
    proposals,
    el('h3', { textContent: 'Session history' }),
    historyBox
  );
  deck.append(section);

  const originalGo = () => document.querySelector('.space[title="Alt+8"]')?.click();

  function gate() {
    if (!invoke) { note.textContent = 'Secret AI Studio requires the WORKBENCH desktop application.'; return false; }
    if (!window.wbFolder?.id) { note.textContent = 'Open a project folder before using project context.'; return false; }
    if (!perms['workspace.read']) { note.textContent = 'Enable "Workspace read" permission to inspect project files.'; return false; }
    return true;
  }

  async function runDiagnostics() {
    if (!invoke) { statusPill.textContent = 'Desktop app required'; statusPill.dataset.state = 'offline'; return; }
    if (provider.value !== 'managed') { statusPill.textContent = `Direct · ${provider.value}`; statusPill.dataset.state = 'ok'; return; }
    statusPill.textContent = 'Managed · Checking…';
    try {
      const res = await invoke('ai_health', { baseUrl: endpoint.value.trim() });
      const ok = res?.health?.status === 'ok';
      const ready = res?.health?.providersReady ?? 0;
      statusPill.textContent = ok ? `Managed · Online (${ready} provider${ready === 1 ? '' : 's'})` : 'Managed · Unconfigured';
      statusPill.dataset.state = ok ? 'ok' : 'warn';
      if (res?.diagnostics?.usage) {
        const u = res.diagnostics.usage;
        usageLabel.textContent = `${u.requests} req · ${u.fallbacks} fallback · ${u.retries} retry`;
      }
    } catch (e) {
      statusPill.textContent = 'Managed · Offline';
      statusPill.dataset.state = 'offline';
      note.textContent = String(e);
    }
  }

  async function fetchUsage() {
    if (!invoke || provider.value !== 'managed') return;
    try {
      const u = await invoke('ai_usage', { baseUrl: endpoint.value.trim() });
      usageLabel.textContent = `${u.requests} req · ${u.succeeded} ok · ${u.failed} fail · ${u.rateLimited} limited`;
      note.textContent = `Usage since ${u.startedAt}: ${u.requests} total requests (limit ${u.rateLimitPerMin}/min).`;
    } catch (e) { note.textContent = String(e); }
  }

  function logTool(action, status, detail) {
    toolLog.append(el('div', { className: `ai-tool-entry ${status}` },
      el('strong', { textContent: action }),
      el('span', { textContent: detail })
    ));
  }

  function renderHistory() {
    historyBox.replaceChildren(...(history.length ? history.slice().reverse().map(item =>
      el('details', { className: 'ai-history-item' },
        el('summary', { textContent: `${item.time} · ${item.prompt.slice(0, 72)}${item.prompt.length > 72 ? '…' : ''}` }),
        el('pre', { className: 'output', textContent: item.response || '(empty response)' })))
      : [el('p', { className: 'tree-empty', textContent: 'No agent runs in this session yet.' })]));
  }

  async function start() {
    if (!gate()) return;
    const question = prompt.value.trim(); if (!question) { note.textContent = 'Enter a task or prompt first.'; return; }
    run.disabled = true; cancelBtn.disabled = false; proposals.replaceChildren(); toolLog.replaceChildren(); output.textContent = '';
    setStage('UNDERSTAND');
    note.textContent = 'Collecting bounded workspace context…';
    try {
      const context = await invoke('ws_context', { id: window.wbFolder.id });
      setStage('PLAN');
      const request = await invoke('ai_chat_start', {
        provider: provider.value, model: model.value.trim(), baseUrl: endpoint.value.trim(), prompt: question, context
      });
      activeRequest = request;
      setStage('INSPECT');
      note.textContent = 'Streaming response from provider…';
      let previous = '';
      while (true) {
        const state = await invoke('ai_poll', { request });
        if (state.text !== previous) { output.textContent = state.text; previous = state.text; output.scrollTop = output.scrollHeight; }
        if (state.done) {
          if (state.error) { note.textContent = `Provider error: ${state.error}`; setStage(''); }
          else {
            note.textContent = 'Response complete. Processing structured actions and proposed edits…';
            history.push({ time: new Date().toLocaleTimeString(), prompt: question, response: output.textContent });
            renderHistory();
          }
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 140));
      }
      await parseProposals();
      setStage('REPORT');
    } catch (e) { note.textContent = String(e); setStage(''); }
    finally { activeRequest = null; cancelBtn.disabled = true; run.disabled = false; }
  }

  function extractJson(rawText) {
    const cleaned = String(rawText || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const first = cleaned.indexOf('{'), last = cleaned.lastIndexOf('}');
    if (first < 0 || last <= first) return null;
    try { return JSON.parse(cleaned.slice(first, last + 1)); } catch { return null; }
  }

  async function executeToolAction(action) {
    const type = String(action?.type || '');
    if (type === 'read_file' && action.path) {
      if (!perms['workspace.read']) return logTool('read_file', 'blocked', `${action.path} (permission disabled)`);
      try {
        const [content] = await invoke('ws_read', { id: window.wbFolder.id, path: String(action.path) });
        logTool('read_file', 'ok', `${action.path} (${content.length} bytes)`);
      } catch (e) { logTool('read_file', 'err', `${action.path}: ${e}`); }
    } else if (type === 'list_files') {
      if (!perms['workspace.read']) return logTool('list_files', 'blocked', 'permission disabled');
      try {
        const entries = await invoke('ws_list', { id: window.wbFolder.id, path: String(action.path || '') });
        logTool('list_files', 'ok', `${entries.length} entries`);
      } catch (e) { logTool('list_files', 'err', String(e)); }
    } else if (type === 'git_status' || type === 'git_diff') {
      if (!perms['git.op']) return logTool(type, 'blocked', 'Git permission disabled');
      try {
        const op = type === 'git_status' ? 'status' : 'diff';
        const out = await invoke('git_op', { id: window.wbFolder.id, op, arg: String(action.arg || '') });
        logTool(type, 'ok', out.trim().slice(0, 120) || 'clean');
      } catch (e) { logTool(type, 'err', String(e)); }
    } else if (type === 'run_command' && action.command) {
      setStage('TEST');
      if (!perms['terminal.execute']) return logTool('run_command', 'blocked', `${action.command} (enable Terminal permission)`);
      const approved = confirm(`Secret AI Studio wants to run:\n\n${action.command}\n\nProceed to native approval dialog?`);
      if (!approved) return logTool('run_command', 'blocked', `${action.command} (declined by user)`);
      try {
        const proc = await invoke('run_start', { id: window.wbFolder.id, command: String(action.command) });
        logTool('run_command', 'ok', `started process #${proc}: ${action.command}`);
      } catch (e) { logTool('run_command', 'err', String(e)); }
    } else if (type === 'report' && action.summary) {
      setStage('VERIFY');
      logTool('report', 'ok', String(action.summary).slice(0, 160));
    }
  }

  async function parseProposals() {
    const data = extractJson(output.textContent);
    if (!data) return;
    if (Array.isArray(data.actions)) {
      for (const action of data.actions.slice(0, 12)) await executeToolAction(action);
    }
    if (Array.isArray(data.edits) && data.edits.length) {
      setStage('IMPLEMENT');
      for (const edit of data.edits.slice(0, 10)) await showProposal(edit);
    }
  }

  function diffLines(before, after) {
    const a = before.split("\n"), b = after.split("\n");
    if (a.length > 500 || b.length > 500 || a.length * b.length > 160000) return [{ kind: 'context', text: 'Large file: compare the full current and proposed panes below.' }];
    const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const out = []; let i = 0, j = 0;
    while (i < a.length && j < b.length && out.length < 2000) {
      if (a[i] === b[j]) { out.push({ kind: 'context', text: `  ${a[i]}` }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ kind: 'del', text: `- ${a[i++]}` }); }
      else { out.push({ kind: 'add', text: `+ ${b[j++]}` }); }
    }
    while (i < a.length && out.length < 2000) out.push({ kind: 'del', text: `- ${a[i++]}` });
    while (j < b.length && out.length < 2000) out.push({ kind: 'add', text: `+ ${b[j++]}` });
    return out;
  }

  async function showProposal(edit) {
    const path = String(edit.path || '');
    if (!path || path.startsWith('/') || path.includes('\\') || path.split('/').some(p => !p || p === '.' || p === '..') || typeof edit.content !== 'string') return;
    if (edit.content.length > 5 * 1024 * 1024) return;
    if (!perms['workspace.write']) return logTool('propose_edit', 'blocked', `${path} (enable Workspace write permission)`);
    if (CONFIG_FILES.test(path) && !perms['config.write']) return logTool('propose_edit', 'blocked', `${path} (enable Project config writes permission)`);
    let before, version;
    try { [before, version] = await invoke('ws_read', { id: window.wbFolder.id, path }); }
    catch { return; }
    const card = el('article', { className: 'ai-proposal' });
    const oldText = el('pre', { className: 'output', textContent: before });
    const newText = el('pre', { className: 'output', textContent: edit.content });
    const reason = el('p', { className: 'note', textContent: edit.reason || 'No reason supplied.' });
    const diff = el('div', { className: 'ai-diff' }, ...diffLines(before, edit.content).map(line => el('div', { className: line.kind, textContent: line.text })));
    let appliedVersion = null;
    const syncOpenDoc = content => {
      const openDoc = typeof docs !== 'undefined' ? docs.find(d => d.path === path || (window.wbFolder && d.path === `${window.wbFolder.name}/${path}`)) : null;
      if (openDoc) {
        openDoc.code = openDoc.saved = content;
        if (openDoc.id === activeDoc) { codeInput.value = content; codeInput.dispatchEvent(new Event('input', { bubbles: true })); renderAll(); persistDocs(); }
        else { renderTabs(); persistDocs(); }
        return true;
      }
      return false;
    };
    const revert = btn('Revert', async () => {
      if (appliedVersion === null) return;
      revert.disabled = true;
      try {
        await invoke('ai_apply_edit', { id: window.wbFolder.id, path, text: before, expected: appliedVersion });
        appliedVersion = null;
        apply.disabled = false;
        apply.textContent = `Approve and replace ${path}`;
        syncOpenDoc(before);
        note.textContent = `Reverted ${path} to its pre-edit contents.`;
      } catch (e) { revert.disabled = false; note.textContent = `Revert failed: ${String(e)}`; }
    });
    revert.hidden = true;
    const reject = btn('Reject', () => { card.remove(); note.textContent = `Rejected proposed change for ${path}.`; });
    const apply = btn(`Approve and replace ${path}`, async () => {
      apply.disabled = true;
      try {
        appliedVersion = await invoke('ai_apply_edit', { id: window.wbFolder.id, path, text: edit.content, expected: version });
        apply.textContent = 'Applied';
        revert.hidden = false;
        reject.hidden = true;
        const refreshed = syncOpenDoc(edit.content);
        note.textContent = refreshed ? `${path} updated and the open editor model was refreshed.` : `${path} updated on disk. Open it from the explorer to view the saved version.`;
      } catch (e) { apply.disabled = false; note.textContent = `Not applied: ${String(e)}`; }
    }, 'act primary');
    card.append(el('h3', { textContent: path }), reason, el('strong', { textContent: 'REVIEW DIFF' }), diff, el('div', { className: 'ai-review-grid' }, el('div', {}, el('strong', { textContent: 'CURRENT FILE' }), oldText), el('div', {}, el('strong', { textContent: 'PROPOSED FILE' }), newText)), el('div', { className: 'bar' }, apply, reject, revert));
    proposals.append(card);
  }

  renderHistory();
  provider.addEventListener('change', () => {
    endpoint.value = provider.value === 'managed' ? 'http://127.0.0.1:8787' : provider.value === 'openai' ? 'https://api.openai.com/v1' : '';
    model.value = provider.value === 'managed' ? 'auto' : '';
    runDiagnostics();
  });
  new MutationObserver(() => {
    section.hidden = document.body.dataset.space !== 'ai';
    if (!section.hidden) runDiagnostics();
  }).observe(document.body, { attributes: true, attributeFilter: ['data-space'] });
  section.hidden = true;
  commands.push(['Open Secret AI Studio', 'Alt+8', originalGo]);
  window.addEventListener('keydown', e => { if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === '8') { e.preventDefault(); originalGo(); } });
  window.WBAiStudio = Object.freeze({ STAGES, DEFAULT_PERMS, extractJson, diffLines });
})();
