# Building WORKBENCH for Windows (x64)

## Prerequisites

- **Node.js** 22+ and npm
- **Rust** stable (`x86_64-pc-windows-msvc`) and Cargo
- **Microsoft Visual Studio Build Tools** (Desktop development with C++ workload + Windows SDK)
- **NSIS** (`makensis` on `PATH`)
- **WebView2 Runtime** (installer bootstraps it if absent)

## Local Windows build

```powershell
# From the repository root (src/)
npm install
npm run dist
npm test
cargo generate-lockfile --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
npx tauri build --bundles nsis
```

### Expected outputs

- Executable: `src-tauri/target/release/workbench.exe`
- NSIS Installer: `src-tauri/target/release/bundle/nsis/WORKBENCH_<version>_x64-setup.exe`

## Reproducible GitHub Actions Windows build

If building without a local Rust/MSVC/NSIS toolchain:

1. Push this repository to GitHub.
2. Open **Actions → WORKBENCH Windows verification → Run workflow**.
3. Wait for the `windows-latest` job to complete (regenerates `Cargo.lock`, runs frontend tests, browser tests, Rust tests, and builds the NSIS installer).
4. Download the `WORKBENCH-Windows-<sha>` artifact containing `WORKBENCH.exe`, `WORKBENCH-Setup.exe`, `package-lock.json`, and `Cargo.lock`.

## Code signing

Release builds are **unsigned** unless a valid Windows code-signing certificate is configured for Tauri bundling. Windows SmartScreen may display an unrecognized-publisher prompt for unsigned installers.
