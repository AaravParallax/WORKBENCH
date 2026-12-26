# WORKBENCH Alpha 6 — terminal integration update

This update adds the interactive terminal implementation to the Alpha 6 source tree. It is **not yet a verified desktop release** and does not include a compiled `.exe`.

## Added in source

- xterm.js terminal UI with Fit and Search addons.
- Rust PTY sessions through `portable-pty`.
- Multiple terminal tabs, supported-shell selection and a workspace-relative starting directory.
- Terminal resize, input/output streaming, copy/paste, search, exit reporting and session cleanup.
- OS confirmation before opening a shell. The shell runs with the current user's permissions; the project directory is only the starting directory and is not a sandbox.
- Improved PTY reader lifecycle so the UI waits for buffered output to drain before reporting process exit.
- Terminal fitting on dock, pane and window resize.
- Desktop CSP: removed the dangerous Tauri asset-CSP modification override and removed `unsafe-inline` from `script-src`. The inline HTML knowledge-base script was moved to `html-knowledge-base.js`; its generated click handler now uses delegated events. `style-src` still includes `unsafe-inline` for the editor and dynamically styled UI; this is a known residual relaxation.

## Existing systems retained

- Native workspace filesystem commands.
- Native runner and process management.
- Git workflows including branches, merge/conflict choices, remotes, stash, restore, amend, blame and graph.
- Node V8 Inspector debugger.
- Python Pyright language-server client.
- Five-theme system and Monaco editor integration.

## Not included yet

- AI Coding Studio.
- Extension framework.
- Multi-language LSP orchestration beyond the Python/Pyright client.
- Full docking and saved workspace layouts.
- Verified Windows installer.

## Build and verification status

The archive has not been compiled or launched as a Tauri desktop application in this environment. Rust/Cargo and dependency network access were unavailable during this pass. The package and Cargo lockfiles may need regeneration by the Windows build environment because the new xterm.js and `portable-pty` dependencies are declared in the manifests.

On Windows, the final verification pass should run:

```powershell
npm install
cargo test --manifest-path src-tauri/Cargo.toml
npx tauri dev
```

Then exercise PowerShell and CMD, multiple terminal tabs, input/output, resize, copy/paste, search, long-running process termination, folder switching and application shutdown. Finally run `npx tauri build`, install the NSIS package on a clean Windows environment and verify launch.

## Release build fixes
- Tauri asset-CSP modification is enabled (the dangerous override is absent), allowing Tauri to apply its normal asset policy adjustments. Application-owned scripts are external files; `script-src` does not allow inline scripts. `style-src` retains `unsafe-inline` because Monaco/editor and dynamic UI styling still rely on inline styles. This remains a known security trade-off. HTTPS scripts remain blocked by the app policy.
- The Windows workflow regenerates dependency lockfiles with npm and Cargo, runs frontend, browser/native-bridge and Rust tests, then builds and uploads the actual NSIS installer and `WORKBENCH.exe`. No installer is claimed until that workflow succeeds.

### Build the installer
GitHub: Actions → WORKBENCH Windows verification → Run workflow. Download the `WORKBENCH-Windows-<commit>` artifact after the job succeeds. Manual runs do not publish a release.

Local Windows (Node 22+, Rust stable, MSVC build tools, Windows SDK, NSIS): run `npm install`, `cargo generate-lockfile --manifest-path src-tauri/Cargo.toml`, `npm ci`, `npm test`, `cargo test --manifest-path src-tauri/Cargo.toml --locked`, then `npx tauri build --bundles nsis`. The installer is in `src-tauri/target/release/bundle/nsis/`.
