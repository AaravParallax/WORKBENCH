# WORKBENCH feature status

Status describes what is present in this source tree, not what has been proven in a packaged desktop build.

- **Implemented in source** — code and integration are present; desktop runtime may still be unverified.
- **Partial** — a useful subset exists, with listed gaps.
- **Not implemented** — no working implementation is present.
- **Unverified** — a build or runtime check is still required.

| System | Source status | Implemented | Remaining work / limits |
|---|---|---|---|
| Interface and navigation | Partial | Home/Build/Preview/Control spaces, command palette, floating preview, compact navigation | Dockable layouts, saved layouts, richer context menus and onboarding |
| Themes | Implemented in source | Five themes, centralized tokens, editor theme integration, custom accent, import/export and reset | Terminal ANSI palette and deeper per-workspace customization |
| Editor | Partial | Monaco, tabs, independent models, split editor, find/replace, formatting and command navigation | Tab drag/pin, breadcrumbs, history and broader language-server coverage |
| Files and workspace | Implemented in source | Native folder selection, scoped read/write/list/create/move/delete and conflict checks | File watching, multi-project/recent workspaces, folder rename/delete and copy/duplicate |
| Terminal | Implemented in source; desktop unverified | xterm.js, portable-pty, multiple sessions, shell selection, working folder validation, resize, copy/paste, search, exit reporting and cleanup | Compile and exercise on Windows; confirm shell discovery, descendant cleanup and long-output behaviour |
| Runner | Implemented in source | Native processes, streaming output, exit codes, stop/restart, multiple processes and command approval | Interactive stdin for runner tasks, saved configurations and port management |
| Preview | Partial | Sandboxed authored-HTML preview, floating preview and sizing | Project dev-server preview, console capture and multiple preview sessions |
| Git | Implemented in source | Init/status, stage/unstage, diffs, commit/amend, branches, merge/conflict choices, fetch/pull/push, stash/restore, blame and graph | Authenticated remotes and platform behaviour need runtime verification; rebase and hunk staging absent |
| JavaScript debugger | Implemented in source | Node V8 Inspector bridge, breakpoints, conditions, stepping, variables, stack, watches and console | Node 22+ required; source maps, child-process workflows and other runtimes absent |
| Language intelligence | Partial | Pyright LSP client for Python diagnostics, completion, hover, definitions, references, symbols and rename | Multi-language LSP orchestration; TypeScript/Rust/HTML/CSS/JSON servers; unopened-file navigation |
| AI Coding Studio | Partial; native runtime unverified | OpenAI Chat Completions and OpenAI-compatible streaming endpoint; API keys stored through OS credential manager; bounded project context (60 files / 120 KB); per-file before/after review; version-checked write and OS confirmation | Rust build/runtime not verified here; no Anthropic-native protocol, conversation history, multi-file transaction/rollback, provider discovery, token/cost controls or automated diff hunks |
| Extensions | Not implemented | — | Extension API, permissions, packaging and lifecycle |
| Command center | Partial | Fuzzy commands/files and recent commands | Custom shortcuts, symbols and user-defined commands |
| Settings | Partial | Font, wrapping, autosave, preview and theme preferences | Searchable settings and shortcut editor |
| Security | Partial | Workspace-scoped filesystem API, confirmation gates, sandboxed preview and tightened desktop CSP | Full threat-model review, dependency audit, preview/native IPC isolation tests and terminal process audit |
| Windows distribution | Configured; unverified | Tauri NSIS bundle configuration and GitHub Actions workflow | Successful Windows build, installer launch and clean-machine verification |

## Important terminal security note

A PTY shell is a full user shell. It can read and modify anything the current Windows account can access, regardless of the initial working directory. The application asks for explicit OS approval before opening a terminal in a workspace, but this is consent—not an operating-system sandbox. Only open terminals in projects and environments you trust.

## Release gate

Do not mark WORKBENCH production-ready until the final Windows build succeeds and the packaged installer is launched on a clean Windows environment. Terminal, Git, debugger, Python language server, WebView2 dialogs and process cleanup must be checked in the actual desktop application, not inferred from browser tests.
