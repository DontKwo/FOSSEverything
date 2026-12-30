# Developer Guide & Architecture

Setup, test, lint, and package FOSSEverything from source across Windows, macOS, and Linux.

## Prerequisites

- **Rust & Cargo** (`wasm32-unknown-unknown` target + `wasm-pack`)
- **Node.js 22+**
- **Python 3.11+** & **[Astral `uv`](UV_INSTALLATION.md)** (for optional worker and Playwright verification)
- **Git**

---

### Windows

```powershell
cargo test -p foss-core
wasm-pack build crates\foss-wasm --target web --out-dir ..\..\ui\build\wasm-pkg
npm --prefix ui ci
npm --prefix ui run build
cargo build --release -p fosseverything_desktop
.\target\release\FOSSEverything.exe --self-test
```

---

### macOS

```bash
cargo test -p foss-core
wasm-pack build crates/foss-wasm --target web --out-dir ../../ui/build/wasm-pkg
npm --prefix ui ci
npm --prefix ui run build
cargo build --release -p fosseverything_desktop
./target/release/FOSSEverything --self-test
```

---

### Linux

```bash
cargo test -p foss-core
wasm-pack build crates/foss-wasm --target web --out-dir ../../ui/build/wasm-pkg
npm --prefix ui ci
npm --prefix ui run build
cargo build --release -p fosseverything_desktop
./target/release/FOSSEverything --self-test
```

---

## Architecture Overview

1. **Pure-Rust Engine (`crates/foss-core/` + `crates/foss-wasm/`)**: Fast zero-server execution for encoding, text, markdown, units, data/schemas, palettes, QR/barcodes, images/SVG tracing, 3D meshes, archives, metadata, PDFs, resumes, renamer, and broker/site catalogs.
2. **Tauri v2 Native Host (`src-tauri/`)**: Lightweight desktop container with native OS sockets/SQLite Network Monitor, concurrent Sherlock HTTP checks, direct `tesseract` / `ffmpeg` invocation, and `--self-test`.
3. **Astryx React 19 UI (`ui/`)**: Shared customizable interface across Desktop, GitHub Pages, and Android.
4. **Optional Lazy Worker (`app/worker.py`)**: Spawned on demand only for Python-exclusive desktop extras (`rembg`, `whisper`, `cadquery-ocp` STEP/IGES, `PyMuPDF` signing, HDF5, SMTP/IMAP).

---

## Verification, Strict Linting & Releases

> **Test isolation:** The pytest suite automatically overrides `FOSS_SETTINGS_DIR` to a temporary directory via `tests/conftest.py` so local user settings under `~/.fosseverything` are never modified. Override `FOSS_SETTINGS_DIR` manually when launching `FOSSEverything` against a scratch profile.

```bash
uv run pytest
uv run pytest tests/ui/test_v2_ui.py tests/test_web_static.py tests/test_api_contract.py -q
cargo test -p foss-core
uv run --no-project python ../ai-dev-tools/scripts/ai_linter.py . --level strict --full
uv run --no-project python ../ai-dev-tools/scripts/link_checker.py .
```

The consolidated CI workflow publishes single-platform assets (`FOSSEverything-Windows-Portable.zip`, `FOSSEverything-macOS.tar.gz`, `FOSSEverything-Linux.tar.gz`, `FOSSEverything-Android.apk`) under monotonic `vX.Y.Z` tags.

---

## Related Documentation

- [Project Overview](../README.md)
- [Developer uv Installation Guide](UV_INSTALLATION.md)
- [Desktop Installation Guide](INSTALLATION.md)
- [User Guide](USER_GUIDE.md)
- [Contributing Guidelines](../CONTRIBUTING.md)
- [AI Agent Reference](../AGENTS.md)
- [Security Policy](../SECURITY.md)
