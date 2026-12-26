'use strict';
// Zero-dependency owner-managed AI proxy server for WORKBENCH Secret AI Studio.
// Holds upstream provider credentials server-side only; never leaks keys to clients.

const http = require('node:http');
const crypto = require('node:crypto');

const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

function safeEqual(a, b) {
  const ab = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  if (ab.length !== bb.length || ab.length === 0) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function redact(text, secrets) {
  let out = String(text || '');
  for (const s of secrets) {
    if (s && s.length >= 6) out = out.split(s).join('[REDACTED]');
  }
  return out.replace(/sk-[A-Za-z0-9_-]{12,}/g, '[REDACTED]');
}

function loadConfig(env = process.env) {
  let providers = [];
  if (env.AI_PROVIDERS_JSON) {
    const parsed = JSON.parse(env.AI_PROVIDERS_JSON);
    if (Array.isArray(parsed)) {
      providers = parsed.map(p => ({
        id: String(p.id || 'provider'),
        label: String(p.label || p.id || 'Provider'),
        baseUrl: String(p.baseUrl || '').replace(/\/+$/, ''),
        apiKey: String(p.apiKey || (p.apiKeyEnv ? env[p.apiKeyEnv] || '' : '')),
        models: Array.isArray(p.models) ? p.models.map(String) : [],
        priority: Number(p.priority || 100),
      })).sort((a, b) => a.priority - b.priority);
    }
  }
  return {
    port: Number(env.PORT || 8787),
    host: env.HOST || '127.0.0.1',
    clientTokens: String(env.WORKBENCH_CLIENT_TOKENS || '').split(',').map(s => s.trim()).filter(Boolean),
    adminToken: String(env.WORKBENCH_ADMIN_TOKEN || '').trim(),
    rateLimitPerMin: Math.max(1, Number(env.RATE_LIMIT_PER_MIN || 30)),
    upstreamTimeoutMs: Math.max(1000, Number(env.UPSTREAM_TIMEOUT_MS || 60000)),
    maxRetries: Math.max(0, Math.min(5, Number(env.MAX_RETRIES ?? 2))),
    baseBackoffMs: Math.max(10, Number(env.BASE_BACKOFF_MS ?? 250)),
    providers,
  };
}

function isValidUpstreamUrl(baseUrl) {
  try {
    const u = new URL(baseUrl);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    return u.protocol === 'https:' || (u.protocol === 'http:' && local);
  } catch {
    return false;
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', chunk => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(new Error('Request body exceeds 2 MB limit'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(Object.assign(new Error('Invalid JSON body'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function createServer(initialConfig = loadConfig()) {
  const state = {
    config: initialConfig,
    usage: {
      startedAt: new Date().toISOString(),
      requests: 0,
      succeeded: 0,
      failed: 0,
      retries: 0,
      fallbacks: 0,
      rateLimited: 0,
      byProvider: {},
    },
    rateBuckets: new Map(),
    health: new Map(),
  };

  const secretList = () => state.config.providers.map(p => p.apiKey).filter(Boolean);

  function json(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }

  function bearer(req) {
    const h = req.headers.authorization || '';
    return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  }

  function requireClient(req, res) {
    const tok = bearer(req);
    if (!state.config.clientTokens.length) {
      json(res, 503, { error: 'Server has no client tokens configured.' });
      return null;
    }
    if (!state.config.clientTokens.some(expected => safeEqual(tok, expected))) {
      json(res, 401, { error: 'Unauthorized client token.' });
      return null;
    }
    return crypto.createHash('sha256').update(tok).digest('hex').slice(0, 12);
  }

  function requireAdmin(req, res) {
    if (!state.config.adminToken || !safeEqual(bearer(req), state.config.adminToken)) {
      json(res, 401, { error: 'Unauthorized admin token.' });
      return false;
    }
    return true;
  }

  function allowRate(clientId) {
    const now = Date.now();
    const windowMs = 60_000;
    const hits = (state.rateBuckets.get(clientId) || []).filter(t => now - t < windowMs);
    if (hits.length >= state.config.rateLimitPerMin) {
      state.rateBuckets.set(clientId, hits);
      return false;
    }
    hits.push(now);
    state.rateBuckets.set(clientId, hits);
    return true;
  }

  function selectProviders(requestedModel) {
    const usable = state.config.providers.filter(p => p.apiKey && isValidUpstreamUrl(p.baseUrl));
    if (!requestedModel) return usable;
    const matching = usable.filter(p => !p.models.length || p.models.includes(requestedModel));
    const others = usable.filter(p => p.models.length && !p.models.includes(requestedModel));
    return [...matching, ...others];
  }

  function recordProvider(id, ok, status, message) {
    const entry = state.usage.byProvider[id] ||= { requests: 0, errors: 0 };
    entry.requests++;
    if (!ok) entry.errors++;
    state.health.set(id, {
      ok,
      lastStatus: status ?? null,
      lastError: message ? redact(message, secretList()).slice(0, 200) : null,
      checkedAt: new Date().toISOString(),
    });
  }

  async function callUpstream(provider, body, stream) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), state.config.upstreamTimeoutMs);
    try {
      const target = `${provider.baseUrl}/chat/completions`;
      const payload = { ...body };
      if (provider.models.length && (!payload.model || !provider.models.includes(payload.model))) {
        payload.model = provider.models[0];
      }
      const res = await fetch(target, {
        method: 'POST',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${provider.apiKey}`,
          ...(stream ? { 'Accept': 'text/event-stream' } : {}),
        },
        body: JSON.stringify(payload),
      });
      return res;
    } finally {
      clearTimeout(timer);
    }
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');

      if (req.method === 'GET' && url.pathname === '/health') {
        const configured = state.config.providers.filter(p => p.apiKey && isValidUpstreamUrl(p.baseUrl));
        return json(res, configured.length ? 200 : 503, {
          status: configured.length ? 'ok' : 'unconfigured',
          providersReady: configured.length,
          totalProviders: state.config.providers.length,
          uptimeSeconds: Math.floor(process.uptime()),
          disclaimer: 'Availability depends on upstream provider accounts, billing, quotas, and network.',
        });
      }

      if (req.method === 'POST' && url.pathname === '/admin/rotate') {
        if (!requireAdmin(req, res)) return;
        const body = await readJsonBody(req);
        const provider = state.config.providers.find(p => p.id === body.providerId);
        if (!provider) return json(res, 404, { error: 'Provider not found.' });
        if (typeof body.apiKey !== 'string' || body.apiKey.trim().length < 8) {
          return json(res, 400, { error: 'Invalid apiKey.' });
        }
        provider.apiKey = body.apiKey.trim();
        state.health.delete(provider.id);
        return json(res, 200, { rotated: true, providerId: provider.id });
      }

      const clientId = requireClient(req, res);
      if (!clientId) return;

      if (req.method === 'GET' && url.pathname === '/v1/models') {
        return json(res, 200, {
          object: 'list',
          data: state.config.providers.flatMap(p =>
            (p.models.length ? p.models : ['default']).map(id => ({
              id,
              object: 'model',
              owned_by: p.id,
              ready: Boolean(p.apiKey && isValidUpstreamUrl(p.baseUrl)),
            }))
          ),
        });
      }

      if (req.method === 'GET' && url.pathname === '/v1/usage') {
        return json(res, 200, { ...state.usage, rateLimitPerMin: state.config.rateLimitPerMin });
      }

      if (req.method === 'GET' && url.pathname === '/v1/diagnostics') {
        return json(res, 200, {
          providers: state.config.providers.map(p => ({
            id: p.id,
            label: p.label,
            priority: p.priority,
            configured: Boolean(p.apiKey),
            validEndpoint: isValidUpstreamUrl(p.baseUrl),
            models: p.models,
            health: state.health.get(p.id) || null,
          })),
          usage: {
            requests: state.usage.requests,
            succeeded: state.usage.succeeded,
            failed: state.usage.failed,
            retries: state.usage.retries,
            fallbacks: state.usage.fallbacks,
          },
        });
      }

      if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
        if (!allowRate(clientId)) {
          state.usage.rateLimited++;
          return json(res, 429, { error: 'Rate limit exceeded. Please retry shortly.' });
        }
        state.usage.requests++;
        const body = await readJsonBody(req);
        const candidates = selectProviders(body.model);
        if (!candidates.length) {
          state.usage.failed++;
          return json(res, 503, { error: 'No configured AI providers are available.' });
        }

        let lastError = 'All upstream providers failed.';
        let lastStatus = 502;
        const wantsStream = Boolean(body.stream);

        for (let pi = 0; pi < candidates.length; pi++) {
          const provider = candidates[pi];
          if (pi > 0) state.usage.fallbacks++;

          for (let attempt = 0; attempt <= state.config.maxRetries; attempt++) {
            try {
              const upstream = await callUpstream(provider, body, wantsStream);
              if (upstream.ok) {
                recordProvider(provider.id, true, upstream.status, null);
                state.usage.succeeded++;
                res.writeHead(200, {
                  'Content-Type': upstream.headers.get('content-type') || (wantsStream ? 'text/event-stream' : 'application/json'),
                  'Cache-Control': 'no-store',
                  'X-Workbench-Provider': provider.id,
                  'X-Workbench-Fallback': String(pi > 0),
                });
                if (upstream.body) {
                  const reader = upstream.body.getReader();
                  while (true) {
                    const { value, done } = await reader.read();
                    if (done) break;
                    res.write(value);
                  }
                }
                res.end();
                return;
              }
              const errText = redact(await upstream.text().catch(() => ''), secretList());
              lastStatus = upstream.status;
              lastError = `Provider ${provider.id} returned ${upstream.status}: ${errText.slice(0, 300)}`;
              recordProvider(provider.id, false, upstream.status, lastError);
              const retryable = upstream.status === 429 || upstream.status >= 500;
              if (retryable && attempt < state.config.maxRetries) {
                state.usage.retries++;
                await sleep(state.config.baseBackoffMs * (2 ** attempt));
                continue;
              }
              break;
            } catch (err) {
              lastStatus = err.name === 'AbortError' ? 504 : 502;
              lastError = redact(`Provider ${provider.id} error: ${err.message}`, secretList());
              recordProvider(provider.id, false, lastStatus, lastError);
              if (attempt < state.config.maxRetries) {
                state.usage.retries++;
                await sleep(state.config.baseBackoffMs * (2 ** attempt));
                continue;
              }
            }
          }
        }
        state.usage.failed++;
        return json(res, lastStatus, { error: lastError });
      }

      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, err.status || 500, { error: redact(err.message || 'Internal server error', secretList()) });
    }
  });

  return { server, state };
}

if (require.main === module) {
  const cfg = loadConfig();
  const { server } = createServer(cfg);
  server.listen(cfg.port, cfg.host, () => {
    console.log(`WORKBENCH Secret AI Studio server listening on http://${cfg.host}:${cfg.port}`);
  });
}

module.exports = { createServer, loadConfig, redact, isValidUpstreamUrl };
