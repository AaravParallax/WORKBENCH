const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer, redact } = require('../ai-server/server.js');

function listen(server) {
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

test('Secret AI Studio proxy: auth, retry, fallback, usage, rate-limit, rotation, no key leak', async () => {
  const SECRET_PRIMARY = 'sk-owner-primary-secret-key-99999';
  const SECRET_FALLBACK = 'sk-owner-fallback-secret-key-88888';
  let primaryCalls = 0;
  let fallbackCalls = 0;

  const mockPrimary = http.createServer((req, res) => {
    primaryCalls++;
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `boom ${SECRET_PRIMARY}` }));
  });
  const mockFallback = http.createServer((req, res) => {
    fallbackCalls++;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: 'fallback ok' } }] }));
  });

  const primaryUrl = await listen(mockPrimary);
  const fallbackUrl = await listen(mockFallback);

  const { server } = createServer({
    port: 0,
    host: '127.0.0.1',
    clientTokens: ['client-tok-1'],
    adminToken: 'admin-tok-secret',
    rateLimitPerMin: 2,
    upstreamTimeoutMs: 5000,
    maxRetries: 1,
    baseBackoffMs: 10,
    providers: [
      { id: 'primary', label: 'Primary', baseUrl: primaryUrl, apiKey: SECRET_PRIMARY, models: ['auto'], priority: 1 },
      { id: 'fallback', label: 'Fallback', baseUrl: fallbackUrl, apiKey: SECRET_FALLBACK, models: ['auto'], priority: 2 },
    ],
  });
  const proxyUrl = await listen(server);

  try {
    // 1. Health endpoint works without exposing keys
    const healthRes = await fetch(`${proxyUrl}/health`);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.providersReady, 2);
    assert.doesNotMatch(JSON.stringify(health), /sk-owner/);

    // 2. Unauthorized client token is rejected
    const unauth = await fetch(`${proxyUrl}/v1/models`);
    assert.equal(unauth.status, 401);

    // 3. Chat request retries primary and falls back to fallback
    const chatRes = await fetch(`${proxyUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer client-tok-1' },
      body: JSON.stringify({ model: 'auto', messages: [{ role: 'user', content: 'hi' }] }),
    });
    assert.equal(chatRes.status, 200);
    assert.equal(chatRes.headers.get('x-workbench-provider'), 'fallback');
    assert.equal(chatRes.headers.get('x-workbench-fallback'), 'true');
    assert.equal(primaryCalls, 2); // 1 attempt + 1 retry
    assert.equal(fallbackCalls, 1);

    // 4. Diagnostics redact secrets
    const diagRes = await fetch(`${proxyUrl}/v1/diagnostics`, {
      headers: { 'Authorization': 'Bearer client-tok-1' },
    });
    const diagText = await diagRes.text();
    assert.doesNotMatch(diagText, new RegExp(SECRET_PRIMARY));
    assert.doesNotMatch(diagText, new RegExp(SECRET_FALLBACK));

    // 5. Usage endpoint reports counts
    const usageRes = await fetch(`${proxyUrl}/v1/usage`, {
      headers: { 'Authorization': 'Bearer client-tok-1' },
    });
    const usage = await usageRes.json();
    assert.equal(usage.requests, 1);
    assert.equal(usage.succeeded, 1);
    assert.equal(usage.retries, 1);
    assert.equal(usage.fallbacks, 1);

    // 6. Rate limiting kicks in after 2 requests per minute
    const r2 = await fetch(`${proxyUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer client-tok-1' },
      body: JSON.stringify({ model: 'auto', messages: [] }),
    });
    assert.equal(r2.status, 200);
    const r3 = await fetch(`${proxyUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer client-tok-1' },
      body: JSON.stringify({ model: 'auto', messages: [] }),
    });
    assert.equal(r3.status, 429);

    // 7. Admin rotation rejects wrong token and accepts valid token
    const badRot = await fetch(`${proxyUrl}/admin/rotate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer wrong' },
      body: JSON.stringify({ providerId: 'primary', apiKey: 'sk-new-rotated-key-1234' }),
    });
    assert.equal(badRot.status, 401);
    const okRot = await fetch(`${proxyUrl}/admin/rotate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer admin-tok-secret' },
      body: JSON.stringify({ providerId: 'primary', apiKey: 'sk-new-rotated-key-1234' }),
    });
    assert.equal(okRot.status, 200);
    const rotData = await okRot.json();
    assert.equal(rotData.rotated, true);

    // 8. Redact helper masks provider secrets
    assert.equal(redact(`err ${SECRET_PRIMARY}`, [SECRET_PRIMARY]), 'err [REDACTED]');
  } finally {
    server.close();
    mockPrimary.close();
    mockFallback.close();
  }
});
