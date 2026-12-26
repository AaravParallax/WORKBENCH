# WORKBENCH final product pass — verification report

Date: 2026-12-25
Input: `WORKBENCH-stabilisation-review-corrected.zip`

## Executed checks

| Check | Result | Exact outcome |
|---|---|---|
| ZIP integrity | PASS | Python `zipfile.testzip()` returned `None`; 320 archive entries extracted. |
| Node version | PASS | `node --version` → `v22.16.0`. |
| npm version | PASS | `npm --version` → `10.9.2`. |
| Frontend tests | PASS | `npm test` → 7 tests passed, 0 failed, 0 skipped. |
| JavaScript syntax | PASS | `node --check` passed for `lsp.js`, `native.js`, `editor.js`, `project.js`, `debug.js`, `term.js`, `tools.js`, `shell.js`, `source.js`, and `html-knowledge-base.js`. |
| Frontend distribution | BLOCKED | `npm run dist` failed: `node_modules/@xterm/xterm/lib/xterm.js` does not exist because dependencies are not installed. |
| Workflow YAML parse | PASS | Python PyYAML `safe_load` parsed `.github/workflows/build.yml`; top-level workflow keys were present. GitHub Actions execution was not performed. |
| Python syntax compilation | PASS | `python -m py_compile` succeeded for `tests/e2e.py`, `tests/bridge.py`, `tests/csp_preview.py`, `tests/native_themes.py`, `tests/native_tools.py`, and `tests/native_devtools.py`. |
| Cargo availability | BLOCKED | `cargo --version` could not execute (`Permission denied` in this runtime); Rust tests not run. |
| npm lockfile regeneration | NOT RUN | Existing lockfile was not rewritten or represented as fresh. |
| Cargo lockfile regeneration | NOT RUN | Existing lockfile was not rewritten or represented as fresh. |
| Browser/native bridge tests | NOT RUN | These require installed browser/test dependencies and native runtime integration. |
| Tauri build / Windows NSIS | NOT RUN | No Windows/MSVC build host or Rust toolchain available. |
| Packaged application launch | NOT RUN | No Windows installer was produced. |

## Existing dependency lockfile status

The supplied `package-lock.json` and `src-tauri/Cargo.lock` are retained from the input archive. Prior inspection found that their root dependency metadata did not match the current manifests (xterm packages missing from npm root metadata; `portable-pty` and `tauri-plugin-dialog` missing from the Cargo root dependency list). They must be regenerated with npm and Cargo on a network-enabled build host. No lockfile contents were fabricated.

## Product scope

See `FEATURE_AUDIT.md` for the system-by-system source audit. The requested complete AI Coding Studio, extension runtime, multi-language LSP manager and full IDE workspace system are not present as complete working systems. This pass does not label them implemented.

## Security

The actual Tauri configuration was inspected. `dangerousDisableAssetCspModification` is absent, `script-src` disallows inline scripts, and the knowledge-base script is external. `style-src` still permits inline styles; this residual relaxation is explicitly documented. The terminal has current-user permissions and is not a sandbox.

## Build/distribution status

No `WORKBENCH-Setup.exe` or portable executable was built. The existing GitHub Actions Windows workflow remains the intended route for a real Windows build, but it has not been executed in this environment. The product is not certified build-ready or production-ready.


## AI Coding Studio implementation pass

Input baseline: `WORKBENCH-final-product-audit.zip` (6,889,622 bytes).

### Implemented in source
- Native OpenAI Chat Completions / OpenAI-compatible streaming client.
- API key persistence through the Rust `keyring` crate (OS credential backend), with compatible-provider credentials bound to host/port; browser code only sends the key once to the native credential command and clears the input.
- HTTPS-only provider endpoints, except HTTP loopback endpoints for local compatible servers; redirects are disabled.
- Workspace context snapshot capped at 60 files / 120 KB; skips symlinks, hidden directories, common dependency/build folders and common credential-like files.
- Explicit per-file line diff plus before/after panes, OS confirmation and version-checked native write for existing files.

### Checks executed in this pass
- `node --test tests/*.test.js`: 12 passed, 0 failed.
- `node --check ai.js`: passed.
- `node --check shell.js`: passed.

### Not verified / release blockers
- No Rust toolchain is available in this environment; `ai.rs`, the added workspace test and Cargo dependency resolution have not been compiled or run.
- `Cargo.lock` was not regenerated.
- No real API key or provider request was used; streaming and credential storage remain runtime-unverified.
- `npm run dist`, Tauri build, Windows NSIS packaging and installer launch have not been completed.
- The extension runtime, seven-language LSP, docking/session system and the remaining integrations are not implemented in this pass.

Do not treat this archive as a finished product or a verified Windows release.


## Final implementation pass (25 December 2026)

- Added declarative extension manager and command task host; regression suite now reports 16 passed, 0 failed.
- `npm run dist` blocked: required xterm runtime packages are absent from `node_modules`; existing `dist` was not deleted.
- `cargo check` blocked: Cargo is not installed. No native Windows build or installer test was possible.
- See `IMPLEMENTATION_REPORT.md` for the exact implemented scope and outstanding release blockers.

## Final implementation attempt — 25 December 2026

- `npm test`: 21 passed, 0 failed (includes AI Studio, declarative extensions, LSP launch/configuration regression checks, distribution checks and ranking tests).
- `node --check` across root JavaScript, scripts and JavaScript tests: passed.
- `python3 -m compileall -q tests`: passed.
- `npm run dist`: blocked before output deletion; xterm runtime dependencies are not installed in this environment.
- `cargo check` / Tauri build: not run; Cargo/Rust toolchain is unavailable.
- LSP client protocol tests validate configuration and message synchronization statically; no external language-server executable was available for a live protocol test.
- Windows NSIS installer: not built or tested.

See `IMPLEMENTATION_REPORT.md` for exact release limitations. These checks do not establish production readiness.


## Local Windows Engineering Pass (2026-12-25)

- **Git baseline checkpoint**: `25085eb` created in `src/`.
- **Dependencies installed**: `npm.cmd install --no-audit --no-fund` succeeded (5 packages installed; `package-lock.json` refreshed).
- **Frontend distribution**: `node scripts/dist.mjs` exited **0**, producing updated `dist/` with Monaco and xterm.js runtime + Fit/Search addons.
- **JavaScript syntax checks**: `node --check` passed on all root `*.js`, `scripts/dist.mjs`, and `src-tauri/src/debug_bridge.js`.
- **Frontend test suite**: `node --test tests/*.test.js` → **27 passed, 0 failed, 0 skipped**.
- **Static security scan**: Zero hits for `eval(`, `new Function`, inline `onclick=`/`onerror=`/`onload=`, `unsafe {`, `dangerousDisableAssetCspModification`, or hardcoded API keys.
- **Blocked (environment toolchain)**: `cargo` / `rustc`, MSVC Build Tools (`vswhere.exe`), `makensis` (NSIS), and Python are **not installed** in this Windows environment. Therefore:
  - Rust backend compilation (`cargo check`, `cargo test`) could **not** run locally.
  - `src-tauri/target/release/workbench.exe` and the NSIS installer (`src-tauri/target/release/bundle/nsis/`) could **not** be built locally.
  - Use the GitHub Actions workflow `.github/workflows/build.yml` on `windows-latest` to regenerate `src-tauri/Cargo.lock`, execute Rust and Playwright browser tests, and produce the unsigned Windows EXE and NSIS installer.


## Combined Verification Pass — Both Phases (2026-12-26)

- **Git history verified**: `25085eb` (baseline) → `4811732` (Phase 1 fixes/polish/dist) → `14cca0f` (report) → `dab2057` (Secret AI Studio). All changes from both phases are present and clean.
- **Distribution hash parity**: 17/17 copied frontend files in `dist/` match source SHA-256 hashes identically.
- **Rust compile-safety catch**: Fixed unqualified Tauri command paths in `src-tauri/src/lib.rs` (`ai::ai_store_key`, `ai::ai_remove_key`, `ai::ai_health`, `ai::ai_usage`, `ai::ai_chat_start`, `ai::ai_poll`, `ai::ai_cancel`), and aligned `src-tauri/src/ai.rs` system prompt with the structured `actions` + `edits` schema and managed-mode token error message.
- **Static security scan** (including `ai-server/*.js`): 0 hits for `eval(`, `new Function`, inline event handlers, `unsafe {`, `dangerousDisableAssetCspModification`, or hardcoded keys.
- **Combined test suite**: `node --test tests/*.test.js` → **31 passed, 0 failed** (verified again after the `lib.rs`/`ai.rs` fix).
- **Windows release toolchain status**: `cargo`, `rustc`, MSVC Build Tools, and NSIS are not installed locally; `winget` is available. No EXE or NSIS installer has been built or claimed in this environment.
