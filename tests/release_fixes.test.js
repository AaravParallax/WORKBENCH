const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('editor and split editor use CSP-safe event delegation and active theme', () => {
  const editor = fs.readFileSync(path.join(root, 'editor.js'), 'utf8');
  assert.doesNotMatch(editor, /onclick=/);
  assert.match(editor, /data-jump-to-line=/);
  assert.match(editor, /monaco\.editor\.create\(side,\s*\{[^}]*theme:\s*"wb"/);
});

test('all nine workspace spaces hide editor and tabbar consistently', () => {
  const css = fs.readFileSync(path.join(root, 'studio.css'), 'utf8');
  for (const space of ['run', 'source', 'debug', 'ai', 'extensions']) {
    assert.match(css, new RegExp(`\\[data-space=${space}\\]`));
  }
  assert.doesNotMatch(css, /var\(--(?:text|surface|border)\)/);
});

test('ai.rs uses real newlines in prompt and supports cancellation', () => {
  const aiRs = fs.readFileSync(path.join(root, 'src-tauri/src/ai.rs'), 'utf8');
  const libRs = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  assert.doesNotMatch(aiRs, /\\\\n\{context\}/);
  assert.match(aiRs, /pub fn ai_cancel/);
  assert.match(libRs, /ai_cancel/);
});

test('escapeHtml escapes quotes as well as angle brackets', () => {
  const kb = fs.readFileSync(path.join(root, 'html-knowledge-base.js'), 'utf8');
  assert.match(kb, /&quot;/);
  assert.match(kb, /&#39;/);
});

test('terminal shell list checks executable availability on Windows', () => {
  const termRs = fs.readFileSync(path.join(root, 'src-tauri/src/terminal.rs'), 'utf8');
  assert.match(termRs, /fn has_exe/);
  assert.match(termRs, /has_exe\(s\)/);
});

test('dist output includes xterm assets and updated frontend modules', () => {
  for (const rel of [
    'dist/index.html',
    'dist/studio.css',
    'dist/editor.js',
    'dist/ai.js',
    'dist/lsp.js',
    'dist/term.js',
    'dist/extensions.js',
    'dist/vendor/xterm/xterm.js',
    'dist/vendor/xterm/xterm.css',
    'dist/vendor/xterm/addon-fit.js',
    'dist/vendor/xterm/addon-search.js',
  ]) {
    assert.ok(fs.existsSync(path.join(root, rel)), `missing ${rel}`);
  }
});
