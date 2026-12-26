# WORKBENCH architecture

## Frontend

- `index.html`: application shell and document surface.
- `editor.js`: Monaco models, tabs and split editing.
- `shell.js`: spaces, navigation, command palette and floating preview.
- `themes.js`: five-theme tokens and theme persistence.
- `project.js` + `native.js`: workspace explorer and native filesystem bridge.
- `tools.js`: native process runner UI.
- `term.js`: xterm.js terminal dock, injected into the production frontend by `scripts/dist.mjs`.
- `source.js`: Git/source-control UI.
- `debug.js`: Node debugger UI.
- `lsp.js`: Python/Pyright LSP client.

## Native backend

Tauri 2 registers commands in `src-tauri/src/lib.rs`:

- `workspace.rs`: filesystem operations scoped to a folder selected by the native dialog.
- `runner.rs`: approved native process execution and named long-lived services.
- `terminal.rs`: PTY shell sessions, bounded output channels, resize and process cleanup.
- `git.rs`: fixed Git operation allowlist, disabled hooks/fsmonitor and credential-prompt suppression.
- `debug_bridge.js`: Node V8 Inspector protocol bridge embedded into the Rust binary.

## Trust boundaries

- The webview does not choose an arbitrary workspace root; the OS folder picker establishes it.
- The terminal is deliberately powerful: a shell has the user's OS permissions. Workspace confinement validates only its initial working directory and does not sandbox shell commands.
- Runner commands require OS confirmation. Named helper services are limited to the fixed `debug` and `python` commands.
- Git remote authentication is delegated to the user's existing credential helper or SSH agent; credentials are not stored by WORKBENCH.
- The HTML preview is sandboxed and must remain isolated from Tauri IPC. Recheck this boundary when changing preview permissions or CSP.

## Build and packaging

`scripts/dist.mjs` assembles `dist/` and copies xterm.js plus its addons from npm dependencies. Tauri builds the Rust backend and bundles the frontend into the NSIS installer. The Windows workflow is configured, but no successful installer build is asserted by this repository snapshot.

## Remaining release blockers

1. Compile the complete Tauri application on Windows and resolve any Rust, dependency or WebView2 build errors.
2. Regenerate and commit lockfiles using the declared npm and Cargo dependencies.
3. Exercise PTY startup, resize, output draining, process-tree cleanup and app shutdown on Windows.
4. Verify the preview cannot invoke native commands and review CSP behaviour with Monaco workers and the xterm assets.
5. Audit repository-controlled Git configuration, filters and terminal execution threat boundaries.
6. Complete AI Coding Studio, multi-language LSP and extension architecture before claiming the full product vision is complete.
7. Install and launch the NSIS package on a clean Windows environment.
