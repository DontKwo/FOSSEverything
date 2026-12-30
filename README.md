<p align="center">
  <img src="assets/logo.png" alt="FOSSEverything Logo" width="240" />
</p>

# FOSSEverything

**24 desktop tools for PDFs, images, media and data. Files stay local.**

[![Release](https://img.shields.io/github/v/release/DontKwo/FOSSEverything?style=flat-square)](https://github.com/DontKwo/FOSSEverything/releases/latest) [![CI](https://img.shields.io/github/actions/workflow/status/DontKwo/FOSSEverything/ci.yml?branch=main&style=flat-square)](https://github.com/DontKwo/FOSSEverything/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/github/license/DontKwo/FOSSEverything?style=flat-square)](LICENSE) ![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android%20%7C%20Web-informational?style=flat-square)

Small file jobs often end with uploading a private file to a website you know nothing about. FOSSEverything does those jobs in one desktop app: merge and split PDFs, convert and compress files, read text from scans, edit images, vectorize graphics, trim audio and video, and open 3D models. Files are opened and saved locally on your own computer, with no account and no telemetry. Network-enabled tools and actions (Network Monitor, Sherlock Username Search, optional Playlist online sync, optional model downloads, Update Check, and the explicitly marked actions inside Data Broker Remover: registry refresh, SMTP sending, read-only IMAP reply checking, external form inspection, and opening browser/mail links) connect only when you trigger them; the [Privacy Statement](PRIVACY.md) lists every connection the app can make.

---

## Download

| Platform | Download | How to Install |
| :--- | :--- | :--- |
| **Live Web App** | [Launch Online (No Install)](https://dontkwo.github.io/FOSSEverything/) | Browser client session (no upload) |
| **Windows** | [FOSSEverything-Windows-Portable.zip](https://github.com/DontKwo/FOSSEverything/releases/latest/download/FOSSEverything-Windows-Portable.zip) | [Windows Install Steps](docs/INSTALLATION.md#windows) |
| **macOS** (Apple Silicon) | [FOSSEverything-macOS.tar.gz](https://github.com/DontKwo/FOSSEverything/releases/latest/download/FOSSEverything-macOS.tar.gz) | [macOS Install Steps](docs/INSTALLATION.md#macos) |
| **Linux** | [FOSSEverything-Linux.tar.gz](https://github.com/DontKwo/FOSSEverything/releases/latest/download/FOSSEverything-Linux.tar.gz) | [Linux Install Steps](docs/INSTALLATION.md#linux) |
| **Android** | [FOSSEverything-Android.apk](https://github.com/DontKwo/FOSSEverything/releases/latest/download/FOSSEverything-Android.apk) | [Android APK Guide](docs/APK_INSTALLATION.md) |

Browse release notes on [All Releases](https://github.com/DontKwo/FOSSEverything/releases/latest). Installers are 200 to 370 MB because they include FFmpeg, OCR and image libraries.

---

## Screenshots

<p align="center">
  <img src="assets/screenshots/hero.png" alt="FOSSEverything home hub listing all 24 tools" width="760" />
</p>
<p align="center">
  <img src="assets/screenshots/demo.gif" alt="Short tour of the PDF, image, converter and 3D tools" width="760" />
</p>

---

## How to Use

1. Download the installer for your computer from the table above.
2. Install and open FOSSEverything. If your system shows a security prompt, follow the linked install steps.
3. Pick a tool on the home screen, or open the command palette and type what you want to do.
4. Drop in a file, choose the options, and save the result where you want it.

---

## Key Features

| Area | Tools |
| :--- | :--- |
| Documents | PDF Studio, OCR Studio, Markdown Studio, Resume Studio |
| Visuals | Image Studio, Collage & Layers, Color Palette, 3D Model Studio, SVG Vectorizer |
| Media | Audio & Video Studio, Playlist Converter |
| Files & Storage | File Converter, File Compressor, Archive Studio, Batch Renamer |
| Security & Network | Metadata Tools, Data Broker Remover, Network Monitor, Sherlock Username Search |
| Data & Text | Data Studio, Text & Word Studio, Encoding & Decoding, Unit Converter |
| Utilities | QR & Barcode Studio |

- **Architecture**: Native Tauri v2 desktop application (`src-tauri/`) backed by a pure-Rust engine (`crates/foss-core/`), compiled to WebAssembly (`crates/foss-wasm/`) for Live Web and Android, paired with a React 19 + TypeScript workspace (`ui/`) and an optional lazy Python worker (`app/worker.py`).
- Local files are processed on your device across desktop, browser WebAssembly, and Android, while optional features marked "Uses network" (such as Sherlock, Network Monitor, optional AI model downloads, Playlist sync, Update Check, and Data Broker Remover's registry refresh, SMTP/IMAP mail sync, form checks, and external links) connect only on explicit user action.
- Ten WCAG AA+ color themes, live color token overrides, selectable navigation/home layouts, and interface scaling from 50% to 250%.
- The Windows installer optionally adds Explorer context-menu entries, and the uninstaller removes them cleanly.

## How It Compares

| | FOSSEverything | Stirling-PDF | PDFsam Basic | PowerToys |
| :--- | :--- | :--- | :--- | :--- |
| Covers | PDFs, images, media, 3D, data | PDFs | PDF split, merge, rotate | Windows system utilities |
| Runs as | Desktop app | Local web server or desktop app | Desktop app | Desktop app |
| Platforms | Windows, macOS, Linux | Windows, macOS, Linux, Docker | Windows, macOS, Linux | Windows |
| Account | None | None for local use | None | None |

Checked against each project's own documentation on 2026-12-09.

## Roadmap

- PDF Studio: digital signatures and signing ([#14](https://github.com/DontKwo/FOSSEverything/issues/14))
- Intel Mac build ([#18](https://github.com/DontKwo/FOSSEverything/issues/18))
- Portable Windows build ([#17](https://github.com/DontKwo/FOSSEverything/issues/17))

## Documentation

### User Documentation
- [User Guide](docs/USER_GUIDE.md) | [Desktop Installation Guide](docs/INSTALLATION.md) | [Android APK Guide](docs/APK_INSTALLATION.md) | [Frequently Asked Questions](docs/FAQ.md) | [Privacy Statement](PRIVACY.md)

### Developer Documentation
- [Developer Guide](docs/DEVELOPMENT.md) | [Developer uv Installation](docs/UV_INSTALLATION.md) | [Contributing Guidelines](CONTRIBUTING.md) | [Changelog](CHANGELOG.md) | [AI Agent Reference](AGENTS.md)

### Legal & Security Policies
- [Security Policy](SECURITY.md) | [Third-Party Notices](THIRD_PARTY_NOTICES.md) | [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md) | [MIT License](LICENSE)

## Acknowledgement

Free and open source. If you use this code in a project, or build on a modified version, a credit to [DontKwo on GitHub](https://github.com/DontKwo) is much appreciated.

---

## Safety & Disclaimers

- **Official `main` Releases Only**: Download installers exclusively from [DontKwo/FOSSEverything Releases](https://github.com/DontKwo/FOSSEverything/releases/latest) (`main` branch). Never run forked builds unless you are sure they contain no malware; only official `main` releases are maintained by the author, and I make no promises.
- **OS Security Warnings**: Windows SmartScreen and macOS Gatekeeper will likely warn that independently built executables are unrecognized or unsafe. Bypassing prompts is strictly at your own discretion using [Desktop Installation Guide](docs/INSTALLATION.md).
- **File & System Modifications Disclaimer**: FOSSEverything transforms local files, metadata, and optional OS context-menu entries when requested. Provided "AS IS" under the [MIT License](LICENSE) with zero warranty or liability; keep backups and run batch operations at your own risk.
- **License Consistency**: FOSSEverything source code (including the vendored `gary23w/f-ck_data_brokers` engine) is licensed under the [MIT License](LICENSE) (`Copyright (c) 2026 DontKwo`). Separate prebuilt desktop installers also bundle independent upstream executables and libraries under their own licenses (including GPL, LGPL, and third-party terms documented in [Third-Party Notices](THIRD_PARTY_NOTICES.md)).
