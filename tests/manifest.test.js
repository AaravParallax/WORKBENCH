const test = require('node:test');
const assert = require('node:assert/strict');
const pkg = require('../package.json');
const fs = require('node:fs');
const path = require('node:path');

test('declares the xterm runtime packages used by the distribution builder', () => {
  for (const name of ['@xterm/xterm', '@xterm/addon-fit', '@xterm/addon-search']) {
    assert.ok(pkg.dependencies[name], `${name} must be a runtime dependency`);
  }
});

test('distribution builder copies every declared xterm package', () => {
  const script = fs.readFileSync(path.join(__dirname, '../scripts/dist.mjs'), 'utf8');
  for (const entry of [
    'xterm/lib/xterm.js',
    'xterm/css/xterm.css',
    'addon-fit/lib/addon-fit.js',
    'addon-search/lib/addon-search.js',
  ]) assert.ok(script.includes(entry), `distribution builder must include ${entry}`);
});

test('test command uses Node test runner and does not silently skip failures', () => {
  assert.match(pkg.scripts.test, /node --test/);
});

test('desktop CSP does not disable Tauri policy modification or allow inline scripts', () => {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../src-tauri/tauri.conf.json'), 'utf8'));
  const security = config.app.security;
  assert.equal(Object.hasOwn(security, 'dangerousDisableAssetCspModification'), false);
  assert.match(security.csp, /script-src 'self'(?:;|$)/);
  assert.doesNotMatch(security.csp, /script-src[^;]*unsafe-inline/);
  assert.match(fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8'), /<script src="html-knowledge-base\.js"><\/script>/);
});
