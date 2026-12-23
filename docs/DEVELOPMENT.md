# Developer Guide & Architecture

Setup, test, lint, and package FOSSEverything from source across Windows, macOS, and Linux.

## Prerequisites

- **Python 3.11+**
- **[Astral `uv`](UV_INSTALLATION.md)**
- **Git**

---

### Windows

```powershell
uv sync --dev
uv run python main.py
uv run pytest --ignore=tests/ui -q
uv run python scripts/build_executable.py
.\dist\FOSSEverything\FOSSEverything.exe --self-test
```

For Windows installer builds, install Inno Setup 6 and run `uv run python scripts/build_installer.py`.

---

### macOS

```bash
uv sync --dev
uv run python main.py
uv run pytest --ignore=tests/ui -q
uv run python scripts/build_executable.py
```

Output bundle: `dist/FOSSEverything.app`.

---

### Linux

```bash
uv sync --dev
uv run python main.py
uv run pytest --ignore=tests/ui -q
uv run python scripts/build_executable.py
```

Output directory: `dist/FOSSEverything/`.

---

## Architecture Overview

1. **Rust Core & WASM Engine (`crates/foss-core`, `crates/foss-wasm`)**: Pure-Rust domain implementations (encoding, text/words, GFM Markdown, scientific units, structured data conversion, palettes, QR/barcodes, archive inspection/creation, metadata stripping, STL/OBJ inspection, PDF inspection, ATS scoring) shared across desktop native IPC, browser WASM, and Android APK.
2. **Astryx React 19 Interface (`ui/`)**: Strict TypeScript UI using StyleX tokens and `@dontkwo/astryx-ui`, compiled with Vite into `ui/dist/`.
3. **Tauri v2 Desktop Host (`src-tauri/`)**: Lightweight native executable embedding `ui/dist/`, linked with `foss-core` + `adt-tauri-host`, spawning `app/worker.py` (`main.py --worker`) lazily only for native C/ML/OS studios.
4. **Python Worker & Feature Layer (`app/worker.py`, `app/features/`, `app/web/api/`)**: Headless JSON-RPC sidecar backing `PyMuPDF`, `cadquery-ocp`, `rembg`, `opencv`, `ffmpeg`, `yt-dlp`, `h5py`, and OS network/username tools without GUI dependencies.

---

## Verification, Strict Linting & Releases

> **Test isolation:** The pytest suite automatically overrides `FOSS_SETTINGS_DIR` to a temporary directory via `tests/conftest.py` so local user settings under `~/.fosseverything` are never modified. Override `FOSS_SETTINGS_DIR` manually when launching `main.py` against a scratch profile.

```bash
uv run pytest
uv run pytest tests/ui -q # full Playwright UI suite across viewports (~1 hour)
uv run pytest tests/test_api_contract.py tests/test_web_static.py tests/ui/test_ui_shell.py tests/ui/test_ui_tools.py
uv run python scripts/capture_screenshots.py --width 1440 --height 900 --theme dark
uv run --no-project python ../ai-dev-tools/scripts/ai_linter.py . --level strict
uv run --no-project python ../ai-dev-tools/scripts/link_checker.py .
```

The consolidated CI workflow publishes single-platform assets (`FOSSEverything-Windows-Installer.exe`, `FOSSEverything-macOS.dmg`, `FOSSEverything-Linux.tar.gz`) under monotonic `vX.Y.Z` tags.

---

## Related Documentation

- [Project Overview](../README.md)
- [Developer uv Installation Guide](UV_INSTALLATION.md)
- [Desktop Installation Guide](INSTALLATION.md)
- [User Guide](USER_GUIDE.md)
- [Contributing Guidelines](../CONTRIBUTING.md)
- [AI Agent Reference](../AGENTS.md)
- [Security Policy](../SECURITY.md)
