// WORKBENCH declarative extension host. Extensions contribute reviewed commands and
// project tasks only; untrusted extension JavaScript is never evaluated in the UI.
(() => {
  const { invoke, folder } = window.WBTools || {};
  const KEY = 'wb_extensions_v1';
  const deck = document.querySelector('.deck');
  if (!deck) return;
  const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children.filter(Boolean)); return node; };
  const panel = el('section', { className: 'tool extension-manager' });
  const input = el('textarea', { rows: 12, spellcheck: false, placeholder: '{\n  "manifestVersion": 1,\n  "id": "sample.tools",\n  "name": "Sample Tools",\n  "version": "1.0.0",\n  "permissions": ["process.execute"],\n  "commands": [{"id":"hello","title":"Run project check","task":"npm test"}]\n}' });
  const status = el('p', { className: 'note', textContent: 'Extensions are declarative. No extension-supplied JavaScript is executed.' });
  const installed = el('div', { className: 'extension-list' });
  const taskOutput = el('pre', { className: 'output', textContent: 'Extension task output will appear here.' });
  const install = el('button', { className: 'act primary', type: 'button', textContent: 'Validate and install manifest' });
  const list = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const valid = m => {
    if (!m || m.manifestVersion !== 1 || !/^[a-z0-9][a-z0-9.-]{2,63}$/.test(m.id || '') ||
        typeof m.name !== 'string' || !m.name.trim() || m.name.length > 80 ||
        typeof m.version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(m.version) ||
        !Array.isArray(m.permissions) || !Array.isArray(m.commands) || m.commands.length > 30) return 'Invalid manifest metadata or command list.';
    if (m.permissions.some(p => p !== 'process.execute')) return 'Unsupported permission. Only process.execute is currently available.';
    if (m.commands.some(c => !c || !/^[a-z0-9][a-z0-9._-]{0,39}$/.test(c.id || '') || typeof c.title !== 'string' || !c.title.trim() || c.title.length > 80 || typeof c.task !== 'string' || !c.task.trim() || c.task.length > 500)) return 'Each command needs a safe id, title, and task string (max 500 characters).';
    if (new Set(m.commands.map(c => c.id)).size !== m.commands.length) return 'Command ids must be unique within an extension.';
    return '';
  };
  function render() {
    const all = list(); installed.replaceChildren();
    if (!all.length) installed.append(el('p', { className: 'tree-empty', textContent: 'No extensions installed.' }));
    for (const m of all) {
      const card = el('article', { className: 'extension-card' }, el('h3', { textContent: `${m.name} · ${m.version}` }),
        el('p', { className: 'note', textContent: `${m.id} · ${m.commands.length} command(s) · ${m.permissions.join(', ') || 'no permissions'}` }));
      const revoke = el('button', { className: 'act', type: 'button', textContent: m.grantedPermissions.includes('process.execute') ? 'Revoke process permission' : 'Grant process permission', onclick: () => { const all = list(), target = all.find(x => x.id === m.id); target.grantedPermissions = target.grantedPermissions.includes('process.execute') ? [] : ['process.execute']; localStorage.setItem(KEY, JSON.stringify(all)); register(); render(); status.textContent = `Permissions updated for ${m.name}.`; } });
      const remove = el('button', { className: 'act', type: 'button', textContent: 'Uninstall', onclick: () => { localStorage.setItem(KEY, JSON.stringify(list().filter(x => x.id !== m.id))); register(); render(); status.textContent = `${m.name} uninstalled.`; } });
      card.append(revoke, remove); installed.append(card);
    }
  }
  function register() {
    for (let i = commands.length - 1; i >= 0; i--) if (commands[i].extensionCommand) commands.splice(i, 1);
    const ext = list();
    for (const m of ext) for (const c of m.commands) {
      const title = `[${m.name}] ${c.title}`;
      if (commands.some(x => x[0] === title)) continue;
      const command = [title, 'Extension', async () => {
        if (!m.grantedPermissions.includes('process.execute')) return notify(`${m.name} needs the process.execute permission. Grant it in Extension Manager first.`);
        if (!invoke || !folder()) return notify('Open a project in the WORKBENCH desktop app first.');
        try {
          const proc = await invoke('run_start', { id: folder().id, command: c.task });
          taskOutput.textContent = `$ ${c.task}\n`; status.textContent = `${m.name}: task running…`;
          window.dispatchEvent(new CustomEvent('wb-extension-task', { detail: { proc, extensionId: m.id, commandId: c.id } }));
          while (true) { const [chunk, exitCode] = await invoke('run_poll', { proc }); if (chunk) { taskOutput.textContent += chunk; taskOutput.scrollTop = taskOutput.scrollHeight; } if (exitCode !== null) { status.textContent = `${m.name}: task finished with exit code ${exitCode}.`; break; } await new Promise(resolve => setTimeout(resolve, 120)); }
        } catch (e) { notify(`Extension task was not started: ${String(e)}`); }
      }];
      command.extensionCommand = true; command.extensionId = m.id; commands.push(command);
    }
  }
  install.addEventListener('click', () => {
    let manifest; try { manifest = JSON.parse(input.value); } catch (e) { status.textContent = `Invalid JSON: ${e.message}`; return; }
    const issue = valid(manifest); if (issue) { status.textContent = issue; return; }
    const all = list(); if (all.some(x => x.id === manifest.id)) { status.textContent = 'That extension id is already installed. Uninstall it before replacing it.'; return; }
    const granted = manifest.permissions.includes('process.execute') && confirm(`${manifest.name} requests permission: process.execute\n\nThis allows its commands to start project processes. WORKBENCH will still ask for native approval when a new command runs. Grant this permission?`);
    all.push({ manifestVersion: 1, id: manifest.id, name: manifest.name.trim(), version: manifest.version,
      permissions: [...new Set(manifest.permissions)], grantedPermissions: granted ? ['process.execute'] : [], commands: manifest.commands.map(c => ({ id: c.id, title: c.title.trim(), task: c.task.trim() })) });
    localStorage.setItem(KEY, JSON.stringify(all)); input.value = ''; register(); render(); status.textContent = `${manifest.name} installed. Its commands appear in the command palette.`;
  });
  panel.append(el('h2', { textContent: 'Extension Manager' }), el('p', { className: 'note', textContent: 'Install version-1 JSON manifests. Extensions can add command-palette tasks; each process launch still passes through WORKBENCH native approval. Arbitrary JavaScript, filesystem access, network access, and background execution are not supported.' }), el('h3', { textContent: 'Install extension manifest' }), input, install, status, el('h3', { textContent: 'Installed extensions' }), installed, el('h3', { textContent: 'Extension task output' }), taskOutput);
  deck.append(panel);
  commands.push(['Open Extension Manager', '', () => { document.body.dataset.space = 'extensions'; panel.hidden = false; }]);
  new MutationObserver(() => { panel.hidden = document.body.dataset.space !== 'extensions'; }).observe(document.body, { attributes: true, attributeFilter: ['data-space'] });
  panel.hidden = true; register(); render();
  window.WBExtensions = Object.freeze({ validate: valid, list });
})();
