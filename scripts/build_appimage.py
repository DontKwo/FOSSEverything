"""Build a Linux AppDir (and AppImage via appimagetool when installed) from dist/FOSSEverything."""
from __future__ import annotations

import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys


DESKTOP_ENTRY = """[Desktop Entry]
Type=Application
Name=FOSSEverything
Comment=Free local-first file utility suite
Exec=AppRun %U
Icon=fosseverything
Categories=Utility;Office;
Terminal=false
"""

APPRUN_SCRIPT = """#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export WEBKIT_DISABLE_DMABUF_RENDERER="${WEBKIT_DISABLE_DMABUF_RENDERER:-1}"
exec "${HERE}/usr/bin/FOSSEverything" "$@"
"""


def build_appdir(dist_dir: Path, stage_dir: Path) -> Path:
    # Populate a standard Linux AppDir structure ready for appimagetool.
    if not dist_dir.is_dir():
        raise FileNotFoundError(f"PyInstaller dist folder not found: {dist_dir}")

    appdir = stage_dir / "FOSSEverything.AppDir"
    if appdir.exists():
        shutil.rmtree(appdir)

    usr_bin = appdir / "usr" / "bin"
    apps_dir = appdir / "usr" / "share" / "applications"
    icons_dir = appdir / "usr" / "share" / "icons" / "hicolor" / "256x256" / "apps"
    usr_bin.mkdir(parents=True, exist_ok=True)
    apps_dir.mkdir(parents=True, exist_ok=True)
    icons_dir.mkdir(parents=True, exist_ok=True)

    shutil.copytree(dist_dir, usr_bin, dirs_exist_ok=True)
    apprun_path = appdir / "AppRun"
    apprun_path.write_text(APPRUN_SCRIPT, encoding="utf-8", newline="\n")
    apprun_path.chmod(apprun_path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)

    desktop_root = appdir / "fosseverything.desktop"
    desktop_root.write_text(DESKTOP_ENTRY, encoding="utf-8", newline="\n")
    (apps_dir / "fosseverything.desktop").write_text(DESKTOP_ENTRY, encoding="utf-8", newline="\n")

    root_dir = Path(__file__).resolve().parent.parent
    icon_src = root_dir / "assets" / "icon.png"
    if icon_src.is_file():
        shutil.copy2(icon_src, appdir / "fosseverything.png")
        shutil.copy2(icon_src, appdir / ".DirIcon")
        shutil.copy2(icon_src, icons_dir / "fosseverything.png")

    return appdir


def package_appimage(dist_dir: Path, out_dir: Path) -> Path:
    # Build AppDir and invoke appimagetool when available, falling back to tar.gz of AppDir.
    out_dir.mkdir(parents=True, exist_ok=True)
    appdir = build_appdir(dist_dir, out_dir / "_appdir_stage")
    tool = shutil.which("appimagetool")
    if tool:
        out_img = out_dir / "FOSSEverything-x86_64.AppImage"
        env = dict(os.environ, ARCH="x86_64")
        subprocess.run([tool, "--no-appstream", str(appdir), str(out_img)], check=True, env=env)
        return out_img
    archive = shutil.make_archive(str(out_dir / "FOSSEverything-Linux-AppDir"), "gztar", str(appdir.parent), appdir.name)
    return Path(archive)


def main() -> int:
    dist_arg = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("dist/FOSSEverything")
    out_arg = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("release-assets")
    artifact = package_appimage(dist_arg, out_arg)
    sys.stdout.write(f"Built Linux AppImage artifact: {artifact}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
