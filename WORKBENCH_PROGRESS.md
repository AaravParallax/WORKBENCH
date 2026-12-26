# WORKBENCH progress

> Historical notes below are preserved from earlier development passes. For the current source-tree status, use `FEATURES.md` and `RELEASE_NOTES.md`; older entries intentionally describe earlier snapshots and are not current feature claims.

## Current terminal integration pass
- Added PTY reader-thread lifecycle tracking so buffered output is drained before exit is reported.
- Added deterministic input/reader thread shutdown when a terminal session closes.
- Improved terminal fit behaviour when the dock, pane or window resizes.
- Desktop CSP: removed the dangerous Tauri asset-CSP modification override and removed `unsafe-inline` from `script-src`. The inline HTML knowledge-base script was moved to `html-knowledge-base.js`; its generated click handler now uses delegated events.
- Updated release docs and the stale settings-panel notice.
- Windows compilation and desktop runtime remain unverified; no installer is included.


## This round
- Tauri sources now live in src-tauri/ (with Cargo.lock and icons); workflows use them instead of generating files.
- Historical CSP note (superseded): the earlier policy allowed inline and HTTPS scripts. Current desktop policy blocks inline and remote scripts; see RELEASE_NOTES.md for the current policy.
- Explorer: new file (creates parent folders), delete with confirmation (palette, or Delete key on a file).

## Verified
- tests/e2e.py, headless Chromium, mocked pickers: 12/12 passed.
- Linux debug build compiled (rustc 1.97) and launched under Xvfb; Monaco rendered.

## Not verified
Windows installer, Android APK, WebView2 pickers/prompt/confirm, updated CI workflows.

## Limits
- WebKit (Linux build) lacks folder write access; select menus are hard to read there.
- No rename/move, folder delete, split editors, terminal, run controls, Git or AI.

## Next
1. Run the Windows workflow (creates a draft release) and test folder open, create, delete, save.
2. Native Rust file commands scoped to the chosen folder, then terminal and run.
3. Serve the preview from its own origin so the app's CSP can be strict.

## Redesign ("cutting mat")
- studio.css replaces the old styles; shell.js arranges Home, Build, Preview and Control spaces. Element ids are unchanged.
- Preview is named for what it does: it does not run processes. AI, Source and Debug spaces wait until those features exist.
- tests/e2e.py: 15 checks passed in headless Chromium with mocked pickers. Desktop app not recompiled since the redesign; small windows not checked.

## v7 quiet redesign
- No permanent toolbar or tabs; Ctrl+K / Ctrl+P lists commands, open files and folder files (fuzzy). Floating preview: Ctrl+\.
- Fixed: file names are escaped in the command list.
- tests/e2e.py: 18 checks passed (mocked pickers; Monaco's 'Canceled' rejection is filtered). Desktop not recompiled; touch and phone sizes untested.
- Not built: split editors, rename/move, terminal, run controls, Git, AI, debugger, custom shortcuts, timeline.

## v8.0.0-alpha.1 (first slice)
- Added: split editor (palette), ranked palette with recent commands (rank.js), one version across app and release workflow.
- Changed: index.html, editor.js, rank.js, scripts/dist.mjs, version files, build.yml, README.md, tests/.
- Not verified: desktop build (no Rust toolchain), Windows, CI workflow.
- Not started: redesign, native files/watching, terminal, execution, Git, AI, debugger, LSP, extensions.
- Known: opening the palette before Monaco loads can drop Monaco commands (shell.js truncates the list). Current CSP blocks inline and remote scripts; inline styles remain allowed for editor compatibility.
- Next: fix that race, redesign, then scoped Rust file commands on a machine with cargo.

## v8.0.0-alpha.2
- Done: single new stylesheet, visible space navigation, late-command loss fixed, focus moved to Alt+0 (Ctrl+. is Monaco quick fix), floating preview resets on resize.
- Changed: studio.css, shell.js, editor.js, README.md, version files, tests/e2e.py.
- Not done: native Rust files/watching (no cargo here), terminal, runner, Git, AI, debugger, LSP, extensions, tab drag between groups, docking/saved layouts. CSP tightening is partial: inline scripts are disallowed, but inline styles remain allowed.
- Not verified: desktop and Windows builds, CI, dependency audit (no network).
- Next: on a machine with cargo, scoped file commands in src-tauri with path and symlink tests, then terminal and runner.

## v8.0.0-alpha.3
- Done: palette save and editor commands follow the focused split group; picking a file focuses the main group.
- Written, NOT compiled or run: src-tauri/src/workspace.rs (+ tests), .github/workflows/rust.yml. ARCHITECTURE.md added.
- Not done: UI redesign, folder picker, IPC commands, watching, terminal, runner, Git, AI, debugger, LSP, extensions.
- Next: push, get rust.yml green on both OSes (add a Windows junction test). Then register commands in lib.rs with tauri-plugin-dialog choosing the root (never a path from the page), and switch project.js to them when running in Tauri.

## v8.0.0-alpha.4: interface rebuilt
- IMPLEMENTED (browser tested): island navigation, desk Home, file chips, editor tools, bottom file tray, floating preview, bottom palette, Control tiles.
- PARTIAL: files (browser folder access only), preview (static HTML only).
- BLOCKED here (no Rust toolchain): compiling workspace.rs, desktop and Windows builds.
- NOT IMPLEMENTED: native commands and folder dialog, watching, terminal, Run/Stop, Git, AI, debugger, LSP, extensions.
- Next: green rust.yml, then native file commands.

## Native files and five themes
- Added: native.js, themes.js, Tauri commands in lib.rs, rename/move for files, tests/native_themes.py, desktop compile job in rust.yml.
- Passed in headless Chrome: tests/e2e.py, tests/native_themes.py; workspace.rs unit tests (Linux).
- Not verified: lib.rs compile, desktop app, Windows, WebView2 prompt/confirm, dependency audit. Cargo.lock does not yet list tauri-plugin-dialog.
- Next: run the desktop job, fix what it reports, test on Windows, then terminal (PTY) and runner.

## Run and Source
- Added: runner.rs, git.rs, tools.js, run/git Tauri commands, FEATURES.md.
- Passed: 6 Rust tests, rank tests, e2e.py, native_themes.py, native_tools.py (Linux, headless Chrome).
- Not verified: lib.rs compile, desktop app, anything on Windows (cmd quoting, taskkill).
- Next: green desktop CI job, test on Windows, then PTY terminal and file watching.

## Alpha 6: debugger, Python language server, advanced Git
- Passed (Linux, headless Chrome): 7 Rust tests, rank 3, e2e 32, themes/native 21, run/git 12, devtools 38.
- Not verified: lib.rs compile, desktop app, Windows, authenticated Git remotes, Pause button.
- Next: green CI (desktop compile and Windows browser jobs), then PTY terminal, AI studio, layouts.


## Implementation continuation — AI Coding Studio first native slice

- Baseline: `WORKBENCH-final-product-audit.zip` (the audited source archive).
- Added `ai.js` and an AI Studio navigation space. It connects to OpenAI Chat Completions or a user-configured OpenAI-compatible endpoint.
- Added native Rust commands in `src-tauri/src/ai.rs`: OS credential-store save/remove, streamed HTTP response handling, bounded response polling, and provider endpoint validation (HTTPS required except loopback HTTP).
- Added bounded workspace context in `workspace.rs`: at most 60 source/config files and 120 KB; symlinks and common generated/dependency trees are skipped.
- Proposed edits are parsed as JSON, displayed as current/proposed file contents, restricted to existing relative paths, then applied only after a user click and OS confirmation. The native write checks the original file version to reject stale reviews.
- Added reqwest, futures-util, serde, serde_json and keyring Rust dependencies. Cargo.lock was NOT regenerated in this environment.
- Added three frontend regression assertions; `node --test tests/*.test.js`: 12 passed, 0 failed. `node --check ai.js` and `node --check shell.js` passed.
- **Not verified:** Rust compilation, OS credential-manager behavior, live provider streaming, AI edit application, frontend distribution, Tauri runtime or Windows installer. This is source implementation, not a tested release.
- **Remaining systems:** extensions, multi-language LSP, advanced docking/session restoration, and further Git/debugger/runner/terminal/preview integration remain unimplemented or partial as recorded in `FEATURES.md`.
- **Exact continuation point:** first install dependencies and regenerate both lockfiles on a network-enabled Windows/Rust host; compile and test `src-tauri/src/ai.rs` (especially keyring backend and streaming); then run an end-to-end OpenAI-compatible test with a throwaway key, verify rejected stale edits and path traversal, and only then begin the extension permission/lifecycle subsystem.
