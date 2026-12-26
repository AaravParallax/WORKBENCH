# Changelog

## 8.0.0-alpha.6 — Stabilisation & Release Prep (2026-12-25)

### Fixed
- **CSP compliance (`editor.js`)**: Replaced inline `onclick="jumpToLine(...)"` attribute with CSP-safe `data-jump-to-line` delegated click handler.
- **Space visibility (`studio.css`)**: Hid `#workspace` and `#tabbar` when viewing `ai` and `extensions` spaces so panels no longer overlap.
- **Undefined CSS tokens (`studio.css`)**: Replaced undefined `--text`, `--surface`, `--border` variables in Extension Manager styles with `--ink`, `--slab`, `--rule`.
- **Split editor theming & sync (`editor.js`)**: Applied active `wb` theme, `wordWrap`, and `fontSize` updates to the split editor group, and routed `jumpToLine` to the focused split pane.
- **AI prompt formatting (`src-tauri/src/ai.rs`)**: Fixed literal `\\n` escaping in the formatted user prompt so real newlines are sent to the provider.
- **Workspace ID generation (`src-tauri/src/lib.rs`)**: Replaced `map.len() + 1` with `AtomicU32` to prevent ID collisions.
- **Shell detection (`src-tauri/src/terminal.rs`)**: Filtered Windows/Unix shell lists by executable availability on `PATH`.
- **Command palette exact match (`shell.js`)**: Registered all 9 spaces in the command palette and matched exact relative paths when jumping to a file from the palette.
- **HTML escaping (`html-knowledge-base.js`)**: Hardened `escapeHtml` to escape double and single quotes alongside `&`, `<`, and `>`.
- **Git diff safety (`source.js`)**: Guarded `window.monaco` lookup before opening diff view.

### Added / Enhanced
- **AI Coding Studio (`ai.js`, `src-tauri/src/ai.rs`)**: Added request cancellation (`ai_cancel` + Cancel button), Reject proposal action, version-checked Revert button for applied edits, and in-session conversation history.
- **LSP lifecycle (`lsp.js`)**: Added graceful `shutdown` + `exit` JSON-RPC messages before stopping a language server process.
- **Terminal theming (`term.js`)**: Added full ANSI color palette synchronized to the active WORKBENCH theme.
- **UI polish (`studio.css`)**: Aligned default `:root` tokens to Obsidian (eliminating startup palette flash), added themed scrollbars across all five themes, and refined card/dock surfaces.
- **Packaging metadata (`src-tauri/tauri.conf.json`)**: Added publisher, category, copyright, and short/long descriptions for the NSIS installer.
- **Documentation**: Added `SECURITY.md`, `BUILD.md`, and `CHANGELOG.md`.
- **Regression tests (`tests/release_fixes.test.js`)**: Added 6 new tests verifying all fixes above.
