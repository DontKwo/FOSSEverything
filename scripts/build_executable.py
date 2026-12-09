"""One-click standalone executable compilation script for FOSSEverything using PyInstaller."""
import os
import sys
import subprocess
from pathlib import Path

import imageio_ffmpeg

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENTRY_POINT = os.path.join(ROOT_DIR, "main.py")
DIST_DIR = os.path.join(ROOT_DIR, "dist")
HOOKS_DIR = os.path.join(ROOT_DIR, "scripts", "pyinstaller_hooks")
GUI_AND_TEST_EXCLUDES = [
    "PyQt6",
    "PyQt6.QtCore",
    "PyQt6.QtGui",
    "PyQt6.QtWidgets",
    "PyQt5",
    "PySide6",
    "PySide2",
    "tkinter",
    "wx",
    "pytest",
    "playwright",
]


def _prune_discovery_cache_documents(bundle_root: str) -> int:
    # Remove unused Google API discovery schemas while preserving youtube.v3.json.
    root_path = Path(bundle_root)
    if not root_path.is_dir():
        return 0
    removed = 0
    for docs_dir in root_path.rglob("googleapiclient/discovery_cache/documents"):
        if not docs_dir.is_dir():
            continue
        for item in docs_dir.iterdir():
            if item.is_file() and item.name != "youtube.v3.json":
                item.unlink(missing_ok=True)
                removed += 1
    return removed


def _write_app_version(version: str | None) -> None:
    if not version:
        return
    clean = version.strip().lstrip("vV")
    if not clean:
        return
    ver_file = Path(ROOT_DIR) / "app" / "_version.py"
    ver_file.write_text(
        '"""Application version constant updated during release builds."""\n'
        "from __future__ import annotations\n\n"
        f'APP_VERSION = "{clean}"\n',
        encoding="utf-8",
    )


def build(onefile: bool = False, skip_tests: bool = False, version: str | None = None) -> None:
    _write_app_version(version)
    print("=" * 60)  # noqa: 25 (CLI status output, not debug)
    print("   FOSSEverything - One-Click Standalone Executable Builder")  # noqa: 25 (CLI status output, not debug)
    print("=" * 60)  # noqa: 25 (CLI status output, not debug)
    print(f"Project Root: {ROOT_DIR}")  # noqa: 25 (CLI status output, not debug)
    print(f"Entry Point:  {ENTRY_POINT}")  # noqa: 25 (CLI status output, not debug)
    print()  # noqa: 25 (CLI status output, not debug)

    if skip_tests:
        print("Skipping pre-build test suite (--skip-tests).")  # noqa: 25
    else:
        print("Running pre-build test suite (pytest --ignore=tests/ui -q)...")  # noqa: 25
        test_res = subprocess.run([sys.executable, "-m", "pytest", "--ignore=tests/ui", "-q"], cwd=ROOT_DIR)
        if test_res.returncode != 0:
            print("PRE-BUILD TESTS FAILED. Aborting build.")  # noqa: 25
            sys.exit(test_res.returncode)

    # Collect imageio-ffmpeg binaries if present
    extra_data = []
    try:
        ffmpeg_bin_dir = os.path.dirname(imageio_ffmpeg.get_ffmpeg_exe())
        if os.path.exists(ffmpeg_bin_dir):
            extra_data.append(f"{ffmpeg_bin_dir}{os.pathsep}imageio_ffmpeg/binaries")
            print(f"Found bundled FFmpeg binaries at: {ffmpeg_bin_dir}")  # noqa: 25 (CLI status output, not debug)
    except Exception as exc:
        print(f"Notice: FFmpeg binary path detection: {exc}")  # noqa: 25 (CLI status output, not debug)

    cmd = [
        sys.executable, "-m", "PyInstaller",
        "--noconfirm",
        "--name", "FOSSEverything",
        "--windowed",
        "--clean",
    ]

    if onefile:
        cmd.append("--onefile")
    else:
        cmd.append("--onedir")

    # Bundles branding assets and embeds the exe icon so Explorer/taskbar/"Open
    # with" show FOSSEverything's icon instead of the generic Python one.
    assets_dir = os.path.join(ROOT_DIR, "assets")
    if os.path.exists(assets_dir):
        cmd.extend(["--add-data", f"{assets_dir}{os.pathsep}assets"])
    web_dir = os.path.join(ROOT_DIR, "app", "web")
    if os.path.exists(web_dir):
        cmd.extend(["--add-data", f"{web_dir}{os.pathsep}app/web"])
    import webview  # noqa: 13 (resolved after CLI flags are parsed)
    wv_lib = os.path.join(os.path.dirname(webview.__file__), "lib")
    if os.path.exists(wv_lib):
        cmd.extend(["--add-data", f"{wv_lib}{os.pathsep}webview/lib"])
        cmd.extend(["--add-data", f"{wv_lib}{os.pathsep}."])

    if sys.platform == "win32":
        icon_path = os.path.join(assets_dir, "icon.ico")
        if os.path.isfile(icon_path):
            cmd.extend(["--icon", icon_path])
    elif sys.platform == "darwin":
        icns_path = os.path.join(assets_dir, "icon.icns")
        png_path = os.path.join(assets_dir, "icon.png")
        if os.path.isfile(icns_path):
            cmd.extend(["--icon", icns_path])
        elif os.path.isfile(png_path):
            cmd.extend(["--icon", png_path])

    # Add hidden imports
    hidden_imports = [
        "webview",
        "pythonnet",
        "clr_loader",
        "bottle",
        "proxy_tools",
        "pymupdf",
        "fitz",
        "PIL",
        "PIL.Image",
        "imageio_ffmpeg",
        "mutagen",
        "tinytag",
        "yaml",
        "cv2",
        "trimesh",
        "shapely",
        "mapbox_earcut",
        "psutil",
        "matplotlib",
        "pint",
        "yt_dlp",
    ]
    for imp in hidden_imports:
        cmd.extend(["--hidden-import", imp])

    for exc in GUI_AND_TEST_EXCLUDES:
        cmd.extend(["--exclude-module", exc])

    if os.path.isdir(HOOKS_DIR):
        cmd.extend(["--additional-hooks-dir", HOOKS_DIR])

    cmd.extend(["--collect-all", "language_tool_python"])
    cmd.extend(["--collect-all", "pint"])

    # Built-in CAD backend (OCP) ships native binaries PyInstaller can't auto-discover.
    import OCP  # noqa: 13, 22 (build-time verification that OCP is installed)
    cmd.extend(["--collect-all", "OCP"])
    print("Collecting built-in CAD backend (OCP) into the build.")  # noqa: 25 (CLI status output, not debug)

    sherlock_data = os.path.join(ROOT_DIR, "app", "features", "sherlock", "data.json")
    if os.path.isfile(sherlock_data):
        cmd.extend(["--add-data", f"{sherlock_data}{os.pathsep}app/features/sherlock"])
    data_brokers_dir = os.path.join(ROOT_DIR, "app", "features", "data_brokers", "vendor", "data")
    if os.path.isdir(data_brokers_dir):
        cmd.extend(["--add-data", f"{data_brokers_dir}{os.pathsep}app/features/data_brokers/vendor/data"])



    for item in extra_data:
        cmd.extend(["--add-data", item])

    cmd.append(ENTRY_POINT)

    print("Running PyInstaller command:")  # noqa: 25 (CLI status output, not debug)
    print(" ".join(cmd))  # noqa: 25 (CLI status output, not debug)
    print("-" * 60)  # noqa: 25 (CLI status output, not debug)

    res = subprocess.run(cmd, cwd=ROOT_DIR)
    if res.returncode == 0:
        print("=" * 60)  # noqa: 25 (CLI status output, not debug)
        if sys.platform == "win32":
            binary_name = "FOSSEverything.exe" if onefile else "FOSSEverything"
        elif sys.platform == "darwin":
            binary_name = "FOSSEverything.app" if not onefile else "FOSSEverything"
        else:
            binary_name = "FOSSEverything"
        out_location = os.path.join(DIST_DIR, binary_name)
        if not onefile:
            pruned = _prune_discovery_cache_documents(out_location)
            if pruned:
                print(f"Pruned {pruned} unused Google Discovery cache document(s).")  # noqa: 25 (CLI status output, not debug)
        print(f"Standalone executable output located at:\n  {out_location}")  # noqa: 25 (CLI status output, not debug)
        print("=" * 60)  # noqa: 25 (CLI status output, not debug)
    else:
        print("=" * 60)  # noqa: 25 (CLI status output, not debug)
        print("BUILD FAILED. Review error messages above.")  # noqa: 25 (CLI status output, not debug)
        print("=" * 60)  # noqa: 25 (CLI status output, not debug)
        sys.exit(res.returncode)


if __name__ == "__main__":
    ver_arg = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--version=")), None)
    build(onefile="--onefile" in sys.argv, skip_tests="--skip-tests" in sys.argv, version=ver_arg)
