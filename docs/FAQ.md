# Frequently Asked Questions

Answers to common questions about installing, licensing, privacy, and operating FOSSEverything.

## Offline Operation & Search

**How does FOSSEverything search tools offline?**

Tool discovery in `app/core/tool_registry.py` and `app/core/tooltips.py` runs completely locally using intent keywords, normalized strings, and similarity scoring without cloud APIs.

**Does FOSSEverything send my files anywhere?**

No. Files you open are processed on your computer. A few features connect to the network when you start them. The [Privacy Statement](../PRIVACY.md) lists each one.

### Windows says "Windows protected your PC". Is the download safe?

The installers are not code signed, so SmartScreen does not recognise them. Download only from this repository's Releases page and compare the SHA-256 as shown in the [Desktop Installation Guide](INSTALLATION.md).

### macOS says the app is damaged or cannot be opened.

The build is not notarized. Follow the macOS steps in the [Desktop Installation Guide](INSTALLATION.md). Intel Macs are not supported yet.

### The window is blank on Windows 10.

Install the Microsoft Edge WebView2 Runtime from Microsoft, then start the app again.

### The app does not start on Linux.

It needs WebKitGTK 4.1 and GTK 3. Install your distribution's packages for them (on Ubuntu: `gir1.2-webkit2-4.1` and `gir1.2-gtk-3.0`).

### OCR finds no text or says an engine is missing.

OCR Studio uses the Tesseract program. Install Tesseract for your system and restart the app.

### Why does an offline app offer Spotify and Google sign-in?

Only Playlist Converter uses them, and only if you choose online sync. Converting playlist files works without signing in.

### Why is the installer so large?

It contains FFmpeg, OCR, PDF, image and 3D libraries so that nothing is downloaded later.

### Which licence applies?

The source code is MIT. The installers bundle components under AGPL-3.0, GPL and LGPL terms listed in [Third-Party Notices](../THIRD_PARTY_NOTICES.md).

## Licensing

**What license applies to FOSSEverything?**

FOSSEverything is licensed under the [MIT License](../LICENSE) (`Copyright (c) 2026 DontKwo`). External dependencies, optional command-line binaries, pretrained neural model weights, icons, and fonts retain their own upstream licenses listed in [Third-Party Notices](../THIRD_PARTY_NOTICES.md).

## Installation Warnings

**Why do Windows SmartScreen or macOS Gatekeeper show security warnings?**

Prebuilt releases do not include commercial paid code-signing certificates. Download only from [Official Releases](https://github.com/DontKwo/FOSSEverything/releases/latest) and follow the [Desktop Installation Guide](INSTALLATION.md) at your own discretion.

## Related Documentation

- [Project Overview](../README.md)
- [User Guide](USER_GUIDE.md)
- [Desktop Installation Guide](INSTALLATION.md)
- [Privacy Statement](../PRIVACY.md)
- [Third-Party Notices](../THIRD_PARTY_NOTICES.md)
- [Security Policy](../SECURITY.md)
