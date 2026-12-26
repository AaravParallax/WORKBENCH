# WORKBENCH Security Model & Audit

## Trust boundaries

1. **Workspace confinement**: Native filesystem commands (`src-tauri/src/workspace.rs`) require a folder selected via the OS dialog (`tauri-plugin-dialog`). Relative paths only; `..`, drive/stream syntax (`:`), and symlinks are refused.
2. **Terminal (PTY)**: Opening a shell (`term_open`) requires explicit OS approval once per workspace folder. A shell runs with the **current Windows user's permissions** — the starting directory is not an OS sandbox.
3. **Process runner & LSP services**: Arbitrary commands (`run_start`) require per-command OS approval. LSP and debugger helpers (`service_start`) are restricted to a fixed server-side allowlist (`debug`, `python`, `typescript`, `html`, `css`, `json`, `rust`); the frontend cannot pass executable paths.
4. **Git subprocesses**: Hooks (`core.hooksPath=NUL`) and fsmonitor (`core.fsmonitor=false`) are disabled, credential prompts are suppressed (`GIT_TERMINAL_PROMPT=0`), and credential-bearing URLs are redacted from error messages. Repository-local filters in `.git/config` remain a trust boundary.
5. **AI Coding Studio**: API keys are stored exclusively via the OS credential store (`keyring`), never in `localStorage`. Compatible-provider credentials are scoped to `host:port`. HTTPS is enforced except for loopback HTTP. Redirects are disabled. Workspace context is capped at 60 files / 120 KB and excludes symlinks, hidden folders, dependency trees, and common secret/credential files. Edits require explicit diff review, OS confirmation, and version-checked atomic writes.
6. **Declarative extensions**: Extensions are JSON manifest v1 objects contributing command-palette tasks only. Arbitrary third-party JavaScript is never evaluated. Task execution requires explicit `process.execute` permission plus native command approval.
7. **Preview & CSP**: HTML preview runs in `<iframe sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer">`. Tauri desktop CSP uses `script-src 'self'` (no `unsafe-inline`, no `dangerousDisableAssetCspModification`).

## Checks performed (2026-12-25)

- Fixed inline `onclick=` handler in `editor.js` (replaced with CSP-safe `data-jump-to-line` event delegation).
- Expanded `ai_apply_edit` blocked credential filename list to match `workspace.rs` (`.npmrc`, `.pypirc`, `.netrc`, `id_rsa`, `id_ed25519`, `credentials.json`, `secrets.json`, `service-account.json`, `service_account.json`).
- Hardened `escapeHtml` in `html-knowledge-base.js` to escape `"` and `'`.
- Fixed literal `\\n` prompt escaping bug in `src-tauri/src/ai.rs`.
- Replaced `map.len() + 1` workspace ID assignment in `src-tauri/src/lib.rs` with `AtomicU32`.
- Static scan across `*.js`, `*.html`, and `src-tauri/src/*.rs`: zero occurrences of `eval(`, `new Function`, inline event handlers (`onclick=`, `onerror=`, `onload=`), `unsafe {`, `dangerousDisableAssetCspModification`, or hardcoded API keys.

## Known residual limitations

- `style-src` retains `'unsafe-inline'` for Monaco Editor and dynamic CSS styling.
- Terminal shells and approved runner commands execute with full user OS privileges.
- No software application can be claimed 100% secure; only open untrusted repositories after inspection.
- This source snapshot has not been code-signed or audited by an external third party.

## Secret AI Studio Managed Proxy Audit (2026-12-26)

- Upstream provider credentials are read exclusively from environment variables (`AI_PROVIDERS_JSON` / `apiKeyEnv`) in `ai-server/server.js`. Zero provider keys exist in the frontend, Rust backend, or Windows executable bundle.
- Client auth and admin rotation tokens are compared with `crypto.timingSafeEqual`.
- Upstream error strings and diagnostic health entries pass through `redact()`, stripping configured keys and `sk-...` tokens.
- Per-client rate limiting, 2 MB JSON request body limit, `redirect: 'manual'`, HTTPS-only upstream validation (HTTP loopback allowed only for local dev), and exponential backoff retries with provider fallback are enforced.
- In `src-tauri/src/lib.rs`, fixed module qualification for `ai::ai_store_key`, `ai::ai_remove_key`, `ai::ai_health`, `ai::ai_usage`, `ai::ai_chat_start`, `ai::ai_poll`, and `ai::ai_cancel` in `tauri::generate_handler![]` (previously unqualified, which would fail `rustc` compilation).
