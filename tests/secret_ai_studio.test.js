const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('Secret AI Studio defaults to owner-managed mode with no embedded provider keys', () => {
  const aiJs = fs.readFileSync(path.join(root, 'ai.js'), 'utf8');
  const aiRs = fs.readFileSync(path.join(root, 'src-tauri/src/ai.rs'), 'utf8');
  const libRs = fs.readFileSync(path.join(root, 'src-tauri/src/lib.rs'), 'utf8');
  assert.match(aiJs, /value: 'managed'/);
  assert.match(aiRs, /pub async fn ai_health/);
  assert.match(aiRs, /pub async fn ai_usage/);
  assert.match(libRs, /ai::ai_health,\s*ai::ai_usage/);
  assert.doesNotMatch(aiJs, /sk-[A-Za-z0-9]{16,}/);
  assert.doesNotMatch(aiRs, /sk-[A-Za-z0-9]{16,}/);
});

test('Secret AI Studio implements 7-stage workflow and granular permission gates', () => {
  const aiJs = fs.readFileSync(path.join(root, 'ai.js'), 'utf8');
  for (const stage of ['UNDERSTAND', 'PLAN', 'INSPECT', 'IMPLEMENT', 'TEST', 'VERIFY', 'REPORT']) {
    assert.match(aiJs, new RegExp(`'${stage}'`));
  }
  for (const perm of ['workspace.read', 'workspace.write', 'terminal.execute', 'git.op', 'network.fetch', 'browser.open', 'config.write']) {
    assert.match(aiJs, new RegExp(`'${perm}'`));
  }
});

test('Secret AI Studio server proxy uses env vars only and ships .env.example', () => {
  const srv = fs.readFileSync(path.join(root, 'ai-server/server.js'), 'utf8');
  const envEx = fs.readFileSync(path.join(root, 'ai-server/.env.example'), 'utf8');
  assert.match(srv, /AI_PROVIDERS_JSON/);
  assert.match(srv, /timingSafeEqual/);
  assert.match(envEx, /WORKBENCH_CLIENT_TOKENS/);
  assert.match(envEx, /WORKBENCH_ADMIN_TOKEN/);
});
