const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const client = fs.readFileSync(path.join(root, 'lsp.js'), 'utf8');
const runner = fs.readFileSync(path.join(root, 'src-tauri/src/runner.rs'), 'utf8');

test('LSP client covers all requested language families', () => {
  for (const key of ['typescript', 'html', 'css', 'json', 'python', 'rust']) assert.match(client, new RegExp(`${key}: \\{`));
  for (const id of ['javascript', 'typescript', 'html', 'css', 'json', 'python', 'rust']) assert.match(client, new RegExp(`"${id}"`));
});

test('LSP starts only fixed server names through native service approval', () => {
  for (const name of ['typescript', 'html', 'css', 'json', 'python', 'rust']) {
    assert.match(runner, new RegExp(`"${name}" => shell\\(`));
  }
  assert.match(client, /invoke\("service_start", \{ id: folder\(\)\.id, name: s\.profile\.service \}\)/);
  assert.doesNotMatch(client, /service_start[^\n]*command:/);
});

test('LSP uses framed JSON-RPC and synchronizes editor document changes', () => {
  assert.match(client, /Content-Length:/);
  assert.match(client, /textDocument\/didOpen/);
  assert.match(client, /textDocument\/didChange/);
  assert.match(client, /textDocument\/didClose/);
  assert.match(client, /textDocument\/publishDiagnostics/);
});

test('LSP module loads before Monaco and defers provider registration until start', () => {
  assert.match(client, /if \(!invoke\) return;/);
  assert.doesNotMatch(client, /if \(!invoke \|\| !window\.monaco\) return/);
  assert.match(client, /registerProviders\(\); poll\(s\);/);
});

test('checked-in distribution carries the same multi-language LSP client', () => {
  const shipped = fs.readFileSync(path.join(root, 'dist/lsp.js'), 'utf8');
  assert.equal(shipped, client);
});
