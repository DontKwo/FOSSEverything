"""One-click standalone executable compilation script for FOSSEverything using PyInstaller."""
import os
import re
import sys
import subprocess
from pathlib import Path

import imageio_ffmpeg
import webview

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENTRY_POINT = os.path.join(ROOT_DIR, "main.py")
DIST_DIR = os.path.join(ROOT_DIR, "dist")
BUILD_DIR = os.path.join(ROOT_DIR, "build")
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
    "IPython",
    "jupyter",
    "notebook",
    "numpy.testing",
    "scipy.tests",
    "matplotlib.tests",
    "pydoc_data",
    "_pytest",
    "setuptools",
    "pkg_resources",
    "distutils",
    "pygments",
    "py",
    "pluggy",
    "unittest",
    "pydoc",
    "test",
    "sympy",
    "torch",
    "tensorflow",
    "sphinx",
    "docutils",
    "PIL.ImageQt",
]


def _resolve_build_version(version_arg: str | None = None) -> str:
    # Resolve semantic build version from CLI argument or pyproject.toml.
    if version_arg:
        cleaned = version_arg.strip().lstrip("vV")
        if cleaned:
            return cleaned
    pyproject_path = Path(ROOT_DIR) / "pyproject.toml"
    if pyproject_path.is_file():
        match = re.search(r'^\s*version\s*=\s*"([^"]+)"', pyproject_path.read_text(encoding="utf-8"), re.MULTILINE)
        if match and match.group(1).strip():
            return match.group(1).strip().lstrip("vV")
    return "0.1.0"


def _parse_win_version_quad(version_str: str) -> tuple[int, int, int, int]:
    core = version_str.split("+", 1)[0].split("-", 1)[0]
    nums = [int(p) for p in core.split(".") if p.isdigit()]
    while len(nums) < 4:
        nums.append(0)
    return (nums[0], nums[1], nums[2], nums[3])


def _write_version_artifacts(version_str: str) -> tuple[Path, Path | None]:
    # Write app_version.txt and optional Windows VSVersionInfo resource script.
    build_path = Path(BUILD_DIR)
    build_path.mkdir(parents=True, exist_ok=True)
    app_version_path = build_path / "app_version.txt"
    app_version_path.write_text(f"{version_str}\n", encoding="utf-8")

    if sys.platform != "win32":
        return app_version_path, None

    quad = _parse_win_version_quad(version_str)
    win_info_path = build_path / "version_info.txt"
    win_info = (
        "VSVersionInfo(\n"
        "  ffi=FixedFileInfo(\n"
        f"    filevers={quad},\n"
        f"    prodvers={quad},\n"
        "    mask=0x3f,\n"
        "    flags=0x0,\n"
        "    OS=0x40004,\n"
        "    fileType=0x1,\n"
        "    subtype=0x0,\n"
        "    date=(0, 0)\n"
        "  ),\n"
        "  kids=[\n"
        "    StringFileInfo([\n"
        "      StringTable(\n"
        "        '040904B0',\n"
        "        [\n"
        "          StringStruct('CompanyName', 'DontKwo'),\n"
        "          StringStruct('FileDescription', 'FOSSEverything'),\n"
        f"          StringStruct('FileVersion', '{version_str}'),\n"
        "          StringStruct('InternalName', 'FOSSEverything'),\n"
        "          StringStruct('LegalCopyright', 'Copyright (c) 2026 DontKwo'),\n"
        "          StringStruct('OriginalFilename', 'FOSSEverything.exe'),\n"
        "          StringStruct('ProductName', 'FOSSEverything'),\n"
        f"          StringStruct('ProductVersion', '{version_str}')\n"
        "        ]\n"
        "      )\n"
        "    ]),\n"
        "    VarFileInfo([VarStruct('Translation', [1033, 1200])])\n"
        "  ]\n"
        ")\n"
    )
    win_info_path.write_text(win_info, encoding="utf-8")
    return app_version_path, win_info_path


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


def analyze_internal_bundle(bundle_root: str, top_n: int = 12) -> list[tuple[str, int]]:
    # Measure directory/file sizes inside _internal (or app bundle) for size reporting.
    root_path = Path(bundle_root)
    internal = root_path / "_internal"
    target = internal if internal.is_dir() else root_path
    if not target.is_dir():
        return []
    totals: dict[str, int] = {}
    for entry in target.iterdir():
        if entry.is_file():
            totals[entry.name] = entry.stat().st_size
        elif entry.is_dir():
            dir_bytes = sum(f.stat().st_size for f in entry.rglob("*") if f.is_file())
            totals[entry.name] = dir_bytes
    ranked = sorted(totals.items(), key=lambda pair: pair[1], reverse=True)
    return ranked[:top_n]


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
    resolved_ver = _resolve_build_version(version)
    app_version_path, win_version_file = _write_version_artifacts(resolved_ver)
    _write_app_version(resolved_ver)
    print("=" * 60)  # noqa: 25 (CLI status output, not debug)
    print(f"   FOSSEverything v{resolved_ver} - Standalone Executable Builder")  # noqa: 25 (CLI status output, not debug)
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
        "--specpath", BUILD_DIR,
    ]

    if onefile:
        cmd.append("--onefile")
    else:
        cmd.append("--onedir")

    # Bundle runtime brand icons only (keep screenshots/demo GIF out of binaries).
    assets_dir = os.path.join(ROOT_DIR, "assets")
    for icon_name in ("icon.ico", "icon.png"):
        icon_file = os.path.join(assets_dir, icon_name)
        if os.path.isfile(icon_file):
            cmd.extend(["--add-data", f"{icon_file}{os.pathsep}assets"])
    web_dir = os.path.join(ROOT_DIR, "app", "web")
    if os.path.exists(web_dir):
        cmd.extend(["--add-data", f"{web_dir}{os.pathsep}app/web"])
    cmd.extend(["--add-data", f"{app_version_path}{os.pathsep}."])
    import webview  # noqa: 13 (resolved after CLI flags are parsed)
    wv_lib = os.path.join(os.path.dirname(webview.__file__), "lib")
    if os.path.exists(wv_lib):
        cmd.extend(["--add-data", f"{wv_lib}{os.pathsep}webview/lib"])
        cmd.extend(["--add-data", f"{wv_lib}{os.pathsep}."])

    if sys.platform == "win32":
        icon_path = os.path.join(assets_dir, "icon.ico")
        if os.path.isfile(icon_path):
            cmd.extend(["--icon", icon_path])
        if win_version_file is not None and win_version_file.is_file():
            cmd.extend(["--version-file", str(win_version_file)])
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
    if sys.platform.startswith("linux"):
        for linux_imp in ("gi", "gi.repository.Gtk", "gi.repository.WebKit2", "gi.repository.GLib", "gi.repository.Gdk"):
            cmd.extend(["--hidden-import", linux_imp])

    for exc in GUI_AND_TEST_EXCLUDES:
        cmd.extend(["--exclude-module", exc])

    if os.path.isdir(HOOKS_DIR):
        cmd.extend(["--additional-hooks-dir", HOOKS_DIR])

    # Collect all dynamic app submodules, package data, and native runtimes.
    for pkg in ("app", "rembg"):
        cmd.extend(["--collect-submodules", pkg])
    for pkg in ("app.features", "spellchecker", "barcode", "googleapiclient"):
        cmd.extend(["--collect-data", pkg])
    for pkg in ("onnxruntime", "pillow_heif", "rawpy"):
        cmd.extend(["--collect-binaries", pkg])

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
            breakdown = analyze_internal_bundle(out_location)
            if breakdown:
                print("Bundle _internal size breakdown (top components):")  # noqa: 25 (CLI status output, not debug)
                for comp_name, comp_bytes in breakdown:
                    print(f"  {comp_name}: {comp_bytes / (1024 * 1024):.2f} MB")  # noqa: 25 (CLI status output, not debug)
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
