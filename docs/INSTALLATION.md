# Desktop Installation Guide

Install and launch `FOSSEverything` on your computer without Python or terminal setup.

---

## Platform Instructions

### Windows

1. Download `FOSSEverything-Windows-Portable.zip` from [Latest Releases](https://github.com/DontKwo/FOSSEverything/releases/latest).
2. Extract the archive and launch `FOSSEverything.exe` (Windows 11 includes the Microsoft Edge WebView2 Runtime; on Windows 10, install WebView2 from Microsoft if the window stays blank).
3. You can configure themes, layouts, and scaling directly inside the **Customize Workspace** dialog.
4. If **Microsoft Defender SmartScreen** displays *"Windows protected your PC"*:
   - Click **More info**.
   - Confirm the file came from `DontKwo/FOSSEverything`, then click **Run anyway** at your own discretion.
5. Alternative unblock method: Right-click `FOSSEverything-Windows-Portable.zip` -> **Properties** -> check **Unblock** under Security -> click **Apply** and **OK** -> extract and run normally.

---

### macOS

The build is for Apple Silicon. Intel Macs are not supported yet.

1. Download `FOSSEverything-macOS.tar.gz` from [Latest Releases](https://github.com/DontKwo/FOSSEverything/releases/latest).
2. Extract the archive and move **FOSSEverything** into **Applications**.
3. On macOS Sonoma and Sequoia, approve an independently distributed app in **System Settings**:
   - Double-click `FOSSEverything` once so macOS shows the blocked notice, then click **OK** (or **Done**).
   - Open **System Settings** -> **Privacy & Security** -> scroll to the **Security** section.
   - Next to the blocked notice, click **Open Anyway** and authenticate at your own discretion.
4. Developer Terminal Alternative: run `xattr -cr /Applications/FOSSEverything.app` and open normally.

---

### Linux

1. Download `FOSSEverything-Linux.tar.gz` from [Latest Releases](https://github.com/DontKwo/FOSSEverything/releases/latest).
2. Extract the archive in your file manager (or run `tar -xzf FOSSEverything-Linux.tar.gz`).
3. Run `./install.sh` (or run `./FOSSEverything` directly from the extracted directory).

---

### Android & Live Web

- **Android APK**: Download `FOSSEverything-Android.apk` from [Latest Releases](https://github.com/DontKwo/FOSSEverything/releases/latest) and follow [Android APK Installation Guide](APK_INSTALLATION.md).
- **Live Web App**: Launch the browser edition at [FOSSEverything Web App](https://dontkwo.github.io/FOSSEverything/) (`text`, `data`, `encoding`, `markdown`, and `unit_converter` tools run offline directly in your browser).

---

## Installer Size & Optional AI Downloads

- **Installer & Bundle Footprint**: Installers are about 200 MB (Windows), 280 MB (macOS), and 370 MB (Linux) compressed depending on platform and exclude heavy optional neural network weights and unused UI toolkits.
- **On-Demand AI Weights (`~/.u2net`)**: Local background-removal ONNX models (roughly 4.6 MB to 1 GB each depending on model) are **not** bundled in the installer. They download only when explicitly requested in Image Studio or **Settings -> Optional Models & Tools** and are stored in `~/.u2net`.

---

## Verifying a download

Builds are not code signed yet. Each release includes a `SHA256SUMS.txt` file.

### Verify on Windows
Run `Get-FileHash .\FOSSEverything-Windows-Installer.exe -Algorithm SHA256` in PowerShell and compare the result with the matching line in `SHA256SUMS.txt`.

### Verify on macOS
Run `shasum -a 256 FOSSEverything-macOS.dmg` in Terminal and compare.

### Verify on Linux
Run `sha256sum -c SHA256SUMS.txt --ignore-missing` in the download folder.

---

## Safety & Authenticity Warning

- **Official `main` Releases Only**: Download `FOSSEverything` exclusively from [DontKwo/FOSSEverything Releases](https://github.com/DontKwo/FOSSEverything/releases/latest).
- **Fork Warning**: Do **not** download or run executables from forked repositories unless you have verified the source code yourself and confirmed they contain no malware. Only official `main` releases are maintained by the author, and I make no promises.
- **Bypassing Security Prompts**: Because independent open-source executables do not carry paid commercial signing certificates, Windows and macOS will warn that the app is unrecognized or potentially unsafe. Bypassing these prompts is strictly at your own discretion, and the software is provided "AS IS" with zero liability.

---

## Related Documentation

- [Project Overview](../README.md)
- [Android APK Installation Guide](APK_INSTALLATION.md)
- [User Guide](USER_GUIDE.md)
- [Frequently Asked Questions](FAQ.md)
- [Privacy Statement](../PRIVACY.md)
- [Developer Guide](DEVELOPMENT.md)
- [Security Policy](../SECURITY.md)
