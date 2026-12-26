# WORKBENCH product capability audit

Date: 2026-12-25
Source audited: `WORKBENCH-stabilisation-review-corrected.zip`

This document distinguishes existing source implementations from requested capabilities that are absent or incomplete. A file name, label, or architecture note is not proof that a feature is operational.

## Existing systems found in source

| System | Source evidence | Assessment |
|---|---|---|
| Monaco editor | `editor.js`, vendored `vendor/vs` | Implemented in source; desktop runtime not verified here. |
| Workspace/filesystem | `project.js`, `workspace.rs` | Native filesystem operations exist; watcher and complete session restore are not established. |
| Terminal | `term.js`, `terminal.rs` | PTY-backed sessions, I/O, resize, bounded output, close/cleanup code and tests exist; Windows runtime not verified. |
| Runner | `tools.js`, `runner.rs` | Native process runner and output polling exist; Windows process-tree edge cases remain documented in source. |
| Git | `source.js`, `git.rs` | Real Git command integration exists for common operations; hunk staging, remote configuration UX and full conflict tooling are incomplete. |
| Debugger | `debug.js`, `debug_bridge.js` | Node inspector bridge and debugging UI exist; full debugger coverage and Windows behaviour are unverified. |
| Python language server | `lsp.js`, `runner.rs` | A Pyright stdio client/service exists. This is not a general multi-language LSP manager. |
| Preview | `index.html`, `shell.js` | Existing preview surface exists; multiple isolated preview sessions, robust console forwarding and full development-server lifecycle are not established. |
| Themes | `themes.js` and theme CSS | Five theme names/styles are present; cross-platform visual verification is outstanding. |

## Requested systems not implemented as complete systems

### AI Coding Studio — partial source implementation added after this audit
A first native slice now exists in `ai.js`, `src-tauri/src/ai.rs`, `lib.rs` and `workspace.rs`: OpenAI Chat Completions / OpenAI-compatible streaming, OS credential-store integration, host-bound compatible-provider credentials, bounded project context, explicit before/after file review and version-checked approved writes. It is not compiled or runtime-verified in this environment. Conversation history, native Anthropic protocol, multi-file transactions/rollback, per-hunk diffs and broader provider/model management remain absent. Treat the feature as implemented in source but unverified, not complete.

### Extension platform
No enforceable extension manifest/runtime, install/uninstall manager, version resolver, permission broker, sandboxed extension execution, lifecycle host, or extension-contributed command API was found. Extensions are not implemented.

### Multi-language LSP
The current Python/Pyright client is not a multi-session Language Server Protocol implementation. JavaScript/TypeScript, HTML, CSS, JSON and Rust language-server lifecycle and protocol integrations are not established. Monaco's bundled language workers provide editor language features but are not substitutes for external LSP servers.

### Workspace/IDE completion
The requested complete docking framework, multiple independently managed editor groups, durable saved layouts, pinned/draggable tabs, reliable project session restoration, filesystem watching, symbol navigation and searchable settings are not implemented as a complete integrated system.

### Development workflow completion
The existing Git, runner, debugger, terminal and preview systems are separate source modules with some integration. The full requested unified run/debug configurations, conditional breakpoints, watch expressions, robust process supervision and multi-preview lifecycle are not complete or verified.

## Security observations

- The desktop CSP no longer contains `dangerousDisableAssetCspModification`.
- `script-src` does not include `unsafe-inline`; the app-owned knowledge-base script is external.
- `style-src` still includes `unsafe-inline`. This is a residual relaxation retained for current editor/dynamic styling and needs a future nonce/hash or style architecture before it can be removed safely.
- The terminal and runner execute with the current user's OS permissions. A project directory is a working directory, not a security sandbox.
- The existing native command surface is a fixed set of Tauri commands. No extension permission broker exists, so third-party extensions must not be enabled or advertised.
- No secure AI API-key storage implementation exists; no AI credentials should be collected or stored by the current app.

## Completion decision

The supplied source is a functional development-workbench foundation, not the complete product described in the final directive. The missing AI provider/patch system, extension runtime, multi-language LSP manager and advanced workspace systems are substantial architectural features. They are not safely delivered by adding UI controls or placeholder APIs. This archive therefore does not claim final product completion or production readiness.
