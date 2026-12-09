"""Self-update detection, validation, and installation helpers for FOSSEverything."""
from __future__ import annotations

import hashlib
import importlib
import json
import os
import re
import subprocess
import sys
import tarfile
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable

from app._version import APP_VERSION

GITHUB_REPO = "DontKwo/FOSSEverything"
GITHUB_LATEST_API = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
INNO_APP_ID = "{E4A1B8F2-6C3D-4F9A-8E7B-2D5C9A1F3B60}"

_SEMVER_RE = re.compile(r"^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-.](.+))?$", re.IGNORECASE)


def get_current_version() -> str:
    """Return the running application semantic version string."""
    return str(APP_VERSION or "0.1.0").strip()


def _parse_version(raw: str) -> tuple[tuple[int, int, int], str]:
    cleaned = str(raw or "").strip()
    match = _SEMVER_RE.match(cleaned)
    if not match:
        return ((0, 0, 0), cleaned.lower())
    major = int(match.group(1) or 0)
    minor = int(match.group(2) or 0)
    patch = int(match.group(3) or 0)
    pre = (match.group(4) or "").strip().lower()
    return ((major, minor, patch), pre)


def compare_versions(a: str, b: str) -> int:
    """Compare semantic versions *a* and *b*, returning -1, 0, or 1."""
    core_a, pre_a = _parse_version(a)
    core_b, pre_b = _parse_version(b)
    if core_a != core_b:
        return 1 if core_a > core_b else -1
    if pre_a == pre_b:
        return 0
    if not pre_a and pre_b:
        return 1
    if pre_a and not pre_b:
        return -1
    return 1 if pre_a > pre_b else -1


def _read_version_from_dir(root: Path) -> str:
    ver_py = root / "app" / "_version.py"
    if ver_py.is_file():
        text = ver_py.read_text(encoding="utf-8", errors="ignore")
        match = re.search(r'APP_VERSION\s*=\s*["\']([^"\']+)["\']', text)
        if match:
            return match.group(1).strip()
    ver_txt = root / "VERSION"
    if ver_txt.is_file():
        return ver_txt.read_text(encoding="utf-8", errors="ignore").strip().splitlines()[0].strip()
    return ""


def inspect_install_location(path: str) -> dict[str, Any]:
    """Validate whether *path* points to an existing FOSSEverything installation."""
    raw = str(path or "").strip()
    if not raw:
        return {
            "valid": False,
            "kind": "unknown",
            "path": "",
            "detected_version": "",
            "reason": "Installation path is empty.",
        }

    p = Path(raw).expanduser()
    if p.is_file():
        p = p.parent
    if not p.exists() or not p.is_dir():
        return {
            "valid": False,
            "kind": "unknown",
            "path": str(p),
            "detected_version": "",
            "reason": "Directory does not exist.",
        }

    resolved = Path(os.path.abspath(str(p)))
    detected_ver = _read_version_from_dir(resolved)

    exe_candidates = [resolved / "FOSSEverything.exe", resolved / "main.exe"]
    if any(c.is_file() for c in exe_candidates):
        return {
            "valid": True,
            "kind": "exe",
            "path": str(resolved),
            "detected_version": detected_ver,
            "reason": "Windows executable installation detected.",
        }

    if (resolved / "Contents" / "MacOS" / "FOSSEverything").is_file() or (
        resolved / "FOSSEverything.app"
    ).is_dir():
        return {
            "valid": True,
            "kind": "macos_app",
            "path": str(resolved),
            "detected_version": detected_ver,
            "reason": "macOS app bundle installation detected.",
        }

    if (resolved / "FOSSEverything").is_file() or (resolved / "bin" / "FOSSEverything").is_file():
        return {
            "valid": True,
            "kind": "linux_bin",
            "path": str(resolved),
            "detected_version": detected_ver,
            "reason": "Linux binary installation detected.",
        }

    if (resolved / ".git").exists() and (resolved / "main.py").is_file():
        return {
            "valid": True,
            "kind": "git",
            "path": str(resolved),
            "detected_version": detected_ver,
            "reason": "Git source checkout detected.",
        }

    if (resolved / "main.py").is_file() and (resolved / "app").is_dir():
        return {
            "valid": True,
            "kind": "source",
            "path": str(resolved),
            "detected_version": detected_ver,
            "reason": "Source folder installation detected.",
        }

    return {
        "valid": False,
        "kind": "unknown",
        "path": str(resolved),
        "detected_version": "",
        "reason": "Folder does not contain FOSSEverything binaries or source files.",
    }


def _read_windows_registry_installs() -> list[tuple[str, str]]:
    if os.name != "nt":
        return []
    winreg = importlib.import_module("winreg")

    found: list[tuple[str, str]] = []
    subkey = rf"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{INNO_APP_ID}_is1"
    for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        for view in (0, winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY):
            try:
                with winreg.OpenKey(hive, subkey, 0, winreg.KEY_READ | view) as key:
                    loc, _ = winreg.QueryValueEx(key, "InstallLocation")
                    ver = ""
                    try:
                        ver, _ = winreg.QueryValueEx(key, "DisplayVersion")
                    except OSError:
                        ver = ""
                    if loc:
                        found.append((str(loc).strip(), str(ver).strip()))
            except OSError:
                continue
    return found


def _candidate_standard_dirs() -> list[Path]:
    candidates: list[Path] = []
    if getattr(sys, "frozen", False):
        candidates.append(Path(sys.executable).resolve().parent)
    else:
        candidates.append(Path(__file__).resolve().parents[2])

    home = Path.home()
    if os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA", "")
        prog_files = os.environ.get("ProgramFiles", "")
        prog_files_x86 = os.environ.get("ProgramFiles(x86)", "")
        for base in (local_app, prog_files, prog_files_x86):
            if base:
                candidates.append(Path(base) / "FOSSEverything")
                candidates.append(Path(base) / "Programs" / "FOSSEverything")
    elif sys.platform == "darwin":
        candidates.extend([
            Path("/Applications/FOSSEverything.app"),
            home / "Applications" / "FOSSEverything.app",
        ])
    else:
        candidates.extend([
            home / ".local" / "share" / "FOSSEverything",
            home / ".local" / "opt" / "FOSSEverything",
            Path("/opt/FOSSEverything"),
            Path("/usr/local/share/FOSSEverything"),
        ])
    return candidates


def detect_installations() -> list[dict[str, Any]]:
    """Discover existing FOSSEverything installations across the machine."""
    current_root = (
        Path(sys.executable).resolve().parent
        if getattr(sys, "frozen", False)
        else Path(__file__).resolve().parents[2]
    )
    current_norm = os.path.normcase(os.path.abspath(str(current_root)))

    candidates: list[tuple[Path, str]] = []
    for reg_loc, reg_ver in _read_windows_registry_installs():
        candidates.append((Path(reg_loc), reg_ver))
    for cand in _candidate_standard_dirs():
        candidates.append((cand, ""))

    seen: set[str] = set()
    installations: list[dict[str, Any]] = []
    for cand_path, reg_ver in candidates:
        info = inspect_install_location(str(cand_path))
        if not info.get("valid"):
            continue
        norm = os.path.normcase(os.path.abspath(info["path"]))
        if norm in seen:
            continue
        seen.add(norm)
        if not info.get("detected_version") and reg_ver:
            info["detected_version"] = reg_ver
        info["is_current"] = norm == current_norm
        installations.append(info)
    return installations


def _select_platform_asset(assets: list[dict[str, Any]]) -> dict[str, Any]:
    if not assets:
        return {}
    if os.name == "nt":
        preferred_exts = ("setup", ".exe", ".zip")
    elif sys.platform == "darwin":
        preferred_exts = (".dmg", ".zip")
    else:
        preferred_exts = (".tar.gz", ".tgz", ".appimage")

    scored: list[tuple[int, dict[str, Any]]] = []
    for asset in assets:
        name = str(asset.get("name") or "").lower()
        score = -1
        for rank, ext in enumerate(preferred_exts):
            if ext in name:
                score = len(preferred_exts) - rank
                break
        if os.name == "nt" and name.endswith(".exe"):
            score += 10
        if score >= 0:
            scored.append((score, asset))
    if not scored:
        return {}
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return scored[0][1]


def check_for_updates(timeout: float = 10.0) -> dict[str, Any]:
    """Query GitHub Releases for the latest FOSSEverything release metadata."""
    current = get_current_version()
    req = urllib.request.Request(
        GITHUB_LATEST_API,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": f"FOSSEverything/{current}",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        payload = json.loads(resp.read().decode("utf-8"))

    tag_name = str(payload.get("tag_name") or "").strip()
    latest = tag_name.lstrip("vV") or current
    assets = list(payload.get("assets") or [])
    chosen = _select_platform_asset(assets)
    return {
        "current_version": current,
        "latest_version": latest,
        "tag_name": tag_name,
        "update_available": compare_versions(latest, current) > 0,
        "release_url": str(payload.get("html_url") or ""),
        "release_notes": str(payload.get("body") or ""),
        "published_at": str(payload.get("published_at") or ""),
        "asset_name": str(chosen.get("name") or ""),
        "asset_url": str(chosen.get("browser_download_url") or ""),
        "asset_size": int(chosen.get("size") or 0),
    }


def _safe_extract_tar_gz(archive_path: Path, dest_dir: Path) -> None:
    root_abs = os.path.abspath(str(dest_dir))
    with tarfile.open(archive_path, "r:gz") as tf:
        for member in tf.getmembers():
            member_path = os.path.abspath(os.path.join(root_abs, member.name))
            if os.path.commonpath([root_abs, member_path]) != root_abs:
                raise ValueError(f"Unsafe archive member escapes destination: {member.name}")
        tf.extractall(path=root_abs)


def _download_asset(
    asset_url: str,
    dest_file: Path,
    progress_cb: Callable[[int, str], None] | None = None,
) -> str:
    parsed = urllib.parse.urlparse(asset_url)
    if parsed.scheme not in ("https", "http"):
        raise ValueError(f"Unsupported download URL scheme: {parsed.scheme}")
    req = urllib.request.Request(asset_url, headers={"User-Agent": "FOSSEverything-Updater"})
    hasher = hashlib.sha256()
    with urllib.request.urlopen(req, timeout=60.0) as resp:
        total = int(resp.headers.get("Content-Length") or 0)
        downloaded = 0
        with open(dest_file, "wb") as out_f:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                out_f.write(chunk)
                hasher.update(chunk)
                downloaded += len(chunk)
                if progress_cb and total > 0:
                    pct = min(90, max(5, int((downloaded / total) * 85) + 5))
                    progress_cb(pct, f"Downloading update ({pct}%)...")
    return hasher.hexdigest()


def apply_update(
    target_dir: str,
    asset_url: str = "",
    expected_sha256: str = "",
    progress_cb: Callable[[int, str], None] | None = None,
) -> dict[str, Any]:
    """Apply an update to *target_dir* via git fast-forward or downloaded installer."""
    info = inspect_install_location(target_dir)
    if not info.get("valid"):
        raise ValueError(info.get("reason") or f"Invalid installation path: {target_dir}")

    resolved_dir = info["path"]
    if info["kind"] == "git" and not asset_url:
        if progress_cb:
            progress_cb(25, "Running git pull --ff-only...")
        proc = subprocess.run(
            ["git", "pull", "--ff-only"],
            cwd=resolved_dir,
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(proc.stderr.strip() or proc.stdout.strip() or "git pull failed")
        if progress_cb:
            progress_cb(100, "Git source updated.")
        return {
            "method": "git",
            "target_dir": resolved_dir,
            "launched": False,
            "output": proc.stdout.strip() or "Already up to date.",
        }

    if not asset_url:
        raise ValueError("Download asset URL is required for binary updates.")

    filename = Path(urllib.parse.urlparse(asset_url).path).name or "FOSSEverything-update.bin"
    stage_dir = Path(tempfile.mkdtemp(prefix="foss_update_"))
    download_path = stage_dir / filename
    actual_sha = _download_asset(asset_url, download_path, progress_cb=progress_cb)
    if expected_sha256 and actual_sha.lower() != expected_sha256.strip().lower():
        raise ValueError(f"Checksum mismatch for update download: {actual_sha}")

    lower_name = filename.lower()
    if lower_name.endswith(".exe"):
        cmd = [
            str(download_path),
            "/VERYSILENT",
            "/CLOSEAPPLICATIONS",
            "/RESTARTAPPLICATIONS",
            f"/DIR={resolved_dir}",
        ]
        if progress_cb:
            progress_cb(95, "Launching silent Windows installer...")
        subprocess.Popen(cmd)
        return {
            "method": "inno_exe",
            "target_dir": resolved_dir,
            "installer_path": str(download_path),
            "command": cmd,
            "launched": True,
            "sha256": actual_sha,
        }

    if lower_name.endswith(".tar.gz") or lower_name.endswith(".tgz"):
        if progress_cb:
            progress_cb(92, "Extracting update archive...")
        extract_dir = stage_dir / "extracted"
        extract_dir.mkdir(parents=True, exist_ok=True)
        _safe_extract_tar_gz(download_path, extract_dir)
        install_scripts = list(extract_dir.rglob("install-linux.sh"))
        if install_scripts:
            cmd = ["bash", str(install_scripts[0]), "--prefix", resolved_dir, "-y"]
            subprocess.run(cmd, check=True)
            return {
                "method": "linux_script",
                "target_dir": resolved_dir,
                "command": cmd,
                "launched": False,
                "sha256": actual_sha,
            }
        return {
            "method": "tar_gz",
            "target_dir": resolved_dir,
            "extracted_dir": str(extract_dir),
            "launched": False,
            "sha256": actual_sha,
        }

    if lower_name.endswith(".dmg"):
        if sys.platform == "darwin":
            subprocess.Popen(["open", str(download_path)])
        return {
            "method": "macos_dmg",
            "target_dir": resolved_dir,
            "installer_path": str(download_path),
            "launched": sys.platform == "darwin",
            "sha256": actual_sha,
        }

    return {
        "method": "downloaded",
        "target_dir": resolved_dir,
        "installer_path": str(download_path),
        "launched": False,
        "sha256": actual_sha,
    }
