# WORKBENCH

**BUILD. RUN. REFINE.**  
Created by **Aarav**.

WORKBENCH is a local-first desktop development environment built with a web frontend, Monaco Editor, Tauri 2 and a Rust native backend. Its design principle is **minimum visual noise, maximum functional depth**.

## Current release state

This repository contains the Alpha 6 codebase plus an interactive-terminal implementation. The terminal and its native PTY backend are present in source, but this archive has **not** been compiled or launched as a desktop application. No Windows installer is included yet. Treat every desktop-native feature as pending Windows build verification until the release workflow succeeds. The current source also contains an unverified first AI Coding Studio slice (OpenAI-compatible streaming, OS credential storage, bounded project context and approval-gated edits).

See [FEATURES.md](FEATURES.md), [ARCHITECTURE.md](ARCHITECTURE.md) and [RELEASE_NOTES.md](RELEASE_NOTES.md) for precise implementation status and known limits.

## Development prerequisites

- Node.js 22 or newer and npm
- Rust stable and Cargo
- Microsoft C++ Build Tools on Windows
- WebView2 Runtime on Windows (the installer can bootstrap it)
- Git on PATH for source control
- Node.js 22+ for the JavaScript debugger
- `pyright-langserver` on PATH for Python language intelligence

## Run the desktop app

```sh
npm install
npx tauri dev
```

The Tauri build hook runs `npm run dist`, which assembles the frontend and copies xterm.js assets from the installed npm packages. The interactive PTY terminal is available only in the desktop app.

## Build a Windows installer

On a Windows development machine:

```powershell
npm install
npx tauri build
```

The configured bundle target is NSIS. The expected installer is produced under `src-tauri/target/release/bundle/nsis/`. Its existence and successful launch must be confirmed on Windows before distributing it.

Before building, ensure the C++ workload for Visual Studio Build Tools and the Windows SDK are installed, and that NSIS is available (`makensis` on PATH). The GitHub-hosted `windows-latest` runner supplies the MSVC toolchain and WebView2 runtime; the workflow installs NSIS explicitly.

The repository's submitted lockfiles are currently stale relative to the manifests. The verification workflow regenerates them using npm and Cargo (never by hand), then runs `npm ci`, frontend tests, browser/native-bridge regression tests, Rust tests and the actual NSIS build. A manual **WORKBENCH Windows verification** run uploads build artifacts without publishing a release. A pushed tag must exactly match the Tauri version (currently `v8.0.0-alpha.6`) and publishes the verified outputs only after a successful build.

## Browser preview

For the browser-only frontend, run `npm run dist` and serve the generated `dist/` directory with a static HTTP server. Native filesystem, PTY terminal, process execution, Git and debugger commands require the Tauri desktop shell; a static host such as GitHub Pages cannot provide those native services.

## Security model

- Native filesystem commands are scoped to an OS-selected workspace.
- New arbitrary runner commands require an OS confirmation.
- Opening a PTY shell requires an OS confirmation. A shell runs with the current user's permissions; the workspace starting directory is **not** a security boundary.
- Git hooks and filesystem monitoring are disabled for Git subprocesses, but repository-defined filters and other Git configuration remain a trust boundary.
- The HTML preview runs in a browser sandbox. Do not treat it as a secure environment for arbitrary hostile projects.
- Never commit API keys, credentials or private project data.

## Verification policy

A source implementation is not the same as a verified desktop feature. The Windows Tauri build, terminal interaction, process cleanup, WebView2 prompts, authenticated remote Git operations and installer launch all require execution on Windows. Do not describe the installer as available until the Windows workflow has completed successfully.


## Final product capability and verification status

See [FEATURE_AUDIT.md](FEATURE_AUDIT.md) for the source-grounded capability matrix and [TEST_REPORT.md](TEST_REPORT.md) for checks actually executed. This source archive does not include a verified Windows installer and is not declared production-ready.

## Language server integration (desktop)

WORKBENCH exposes native, approval-gated LSP sessions for JavaScript/TypeScript, HTML, CSS, JSON, Python and Rust. The corresponding language-server executables must be installed and available on `PATH` before starting them from the command palette:

- JavaScript / TypeScript: `typescript-language-server --stdio`
- HTML: `vscode-html-language-server --stdio`
- CSS: `vscode-css-language-server --stdio`
- JSON: `vscode-json-language-server --stdio`
- Python: `pyright-langserver --stdio`
- Rust: `rust-analyzer`

For HTML, CSS and JSON, the executables are commonly distributed by `vscode-langservers-extracted`. WORKBENCH does not silently download or execute language-server binaries. Starting a server asks for native desktop approval. LSP protocol connections and diagnostics are implemented in `lsp.js`; runtime interoperability still depends on the installed server version and was not exercised in this build environment.
