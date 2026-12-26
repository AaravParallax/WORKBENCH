const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'extensions.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
test('extension host validates versioned declarative manifests and bounded commands', () => {
  assert.match(source, /manifestVersion !== 1/);
  assert.match(source, /commands\.length > 30/);
  assert.match(source, /c\.task\.length > 500/);
  assert.match(source, /new Set\(m\.commands\.map/);
});
test('extensions do not evaluate supplied JavaScript and process tasks use native approval', () => {
  assert.doesNotMatch(source, /eval\s*\(|new Function|innerHTML\s*=/);
  assert.match(source, /invoke\('run_start'/);
  assert.match(source, /process\.execute/);
});
test('extension manager is included in the shipped application', () => {
  assert.match(html, /<script src="extensions\.js"><\/script>/);
});

test('extension host is copied into desktop distribution', () => {
  const dist = fs.readFileSync(path.join(root, 'scripts/dist.mjs'), 'utf8');
  assert.match(dist, /'extensions\.js'/);
});
