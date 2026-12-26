const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const ai = fs.readFileSync(path.join(root, 'ai.js'), 'utf8');
const native = fs.readFileSync(path.join(root, 'src-tauri/src/ai.rs'), 'utf8');
const lib = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
const workspace = fs.readFileSync(path.join(root, 'src-tauri/src/workspace.rs'), 'utf8');
test('AI keys are stored through native credential commands, not browser storage', () => {
  assert.match(ai, /ai_store_key/);
  assert.doesNotMatch(ai, /localStorage\.(?:setItem|getItem).*key/i);
  assert.match(native, /keyring::Entry/);
  assert.match(native, /Policy::none/);
  assert.match(native, /openai-compatible:\{\}:\{\}/);
});
test('AI responses use streamed provider chunks and bounded workspace context', () => {
  assert.match(native, /bytes_stream\(\)/);
  assert.match(lib, /ws_context/);
  assert.match(workspace, /MAX_FILES: usize = 60/);
  assert.match(workspace, /MAX_BYTES: usize = 120 \* 1024/);
  assert.match(workspace, /secrets\.json/);
  assert.match(workspace, /service_account\.json/);
});
test('AI edits require explicit review and a version-checked native write', () => {
  assert.match(ai, /Approve and replace/);
  assert.match(ai, /function diffLines/);
  assert.match(ai, /REVIEW DIFF/);
  assert.match(ai, /expected: version/);
  assert.match(lib, /ai_apply_edit/);
  assert.match(workspace, /FsError::Conflict/);
});

test('distribution build includes AI Studio source and UI entrypoint', () => {
  const dist = fs.readFileSync(path.join(root, 'scripts/dist.mjs'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(dist, /'ai\.js'/);
  assert.match(html, /<script src="ai\.js"><\/script>/);
});

test('distribution builder checks dependencies before deleting its previous output', () => {
  const dist = fs.readFileSync(path.join(root, 'scripts/dist.mjs'), 'utf8');
  assert.ok(dist.indexOf('missingXterm.length') < dist.indexOf("rmSync('dist'"));
});
