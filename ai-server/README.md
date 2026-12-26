# Secret AI Studio — Owner-Managed AI Proxy Server

A zero-dependency Node.js server that holds owner-managed AI provider credentials centrally so WORKBENCH desktop users **never** need to enter their own API keys.

## Quick start

1. Copy `.env.example` to `.env` and fill in your provider credentials and strong random tokens:
   - `WORKBENCH_CLIENT_TOKENS`: comma-separated bearer tokens issued to authorized WORKBENCH clients.
   - `WORKBENCH_ADMIN_TOKEN`: secret token required for `/admin/rotate` and credential management.
   - `AI_PROVIDERS_JSON`: JSON array of upstream OpenAI-compatible providers in priority order (first = primary, rest = fallback).
2. Run:
   ```sh
   node ai-server/server.js
   ```
3. Configure WORKBENCH's managed endpoint URL (defaults to `http://127.0.0.1:8787` in local dev, or your HTTPS deployment URL in production).

## Security guarantees & limits

- Raw provider API keys are read from environment variables only — never stored in code, never returned by any endpoint, never bundled inside `WORKBENCH.exe`, and redacted from error responses and logs.
- Availability depends on your upstream provider accounts, billing status, quotas, rate limits, and server uptime. This server implements retries with exponential backoff, health checks, and automatic fallback across configured providers, **not** guaranteed unlimited access.

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/health` | none | Service status & provider readiness (no secrets) |
| `GET` | `/v1/models` | client | Configured model routes and providers |
| `GET` | `/v1/diagnostics` | client | Live upstream connectivity summary (no keys) |
| `GET` | `/v1/usage` | client | Request count, error count, fallback count, rate-limit stats |
| `POST` | `/v1/chat/completions` | client | Proxied chat completions (SSE streaming or JSON) with retry + fallback |
| `POST` | `/admin/rotate` | admin | Hot-rotate provider credentials without restarting |
