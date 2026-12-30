"""Official GitHub release update checker, downloader, and installer launcher."""
from __future__ import annotations

from collections.abc import Callable
import ctypes
import hashlib
import importlib
import inspect
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tarfile
import tempfile
from typing import Any
import urllib.error
import urllib.parse
import urllib.request

from app.system.version import (
    GITHUB_REPO,
    compare_versions as _base_compare_versions,
    get_app_version,
    normalize_version,
)

RELEASES_LATEST_API: str = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
RELEASES_PAGE_URL: str = f"https://github.com/{GITHUB_REPO}/releases/latest"
GITHUB_LATEST_API: str = RELEASES_LATEST_API
INNO_APP_ID: str = "{E4A1B8F2-6C3D-4F9A-8E7B-2D5C9A1F3B60}"
ALLOWED_DOWNLOAD_HOSTS: frozenset[str] = frozenset({
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
})
PLATFORM_ASSET_CANDIDATES: dict[str, tuple[str, ...]] = {
    "win32": ("FOSSEverything-Windows-Installer.exe", "FOSSEverything-Windows.exe"),
    "darwin": ("FOSSEverything-macOS.dmg",),
    "linux": ("FOSSEverything-Linux.tar.gz",),
}
_CHUNK_SIZE: int = 65536
_PRE_SEMVER_RE = re.compile(r"^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-.](.+))?$", re.IGNORECASE)
CHECKSUMS_ASSET_NAME = "SHA256SUMS.txt"
_MAX_CHECKSUMS_BYTES = 65536
_HEX_DIGITS = frozenset("0123456789abcdef")


def normalize_sha256(value: str) -> str:
    """Return a lowercase 64-character SHA-256 hex digest, or an empty string when invalid."""
    cleaned = str(value).strip().lower()
    return cleaned if len(cleaned) == 64 and set(cleaned) <= _HEX_DIGITS else ""


def parse_sha256sums(text: str) -> dict[str, str]:
    """Parse sha256sum output into a mapping of file name to lowercase hex digest."""
    digests: dict[str, str] = {}
    for line in str(text).splitlines():
        parts = line.strip().split(None, 1)
        if len(parts) != 2:
            continue
        digest = normalize_sha256(parts[0])
        name = parts[1].strip().lstrip("*")
        if digest and name:
            digests[name] = digest
    return digests


def fetch_expected_sha256(assets: list[dict[str, Any]], asset_name: str, timeout: float = 12.0) -> str:
    """Return the published SHA-256 for asset_name, or an empty string when none is published."""
    for asset in assets if isinstance(assets, list) else []:
        if not isinstance(asset, dict) or str(asset.get("name", "")).strip() != CHECKSUMS_ASSET_NAME:
            continue
        try:
            sums_url = validate_download_url(str(asset.get("browser_download_url", "")).strip())
            req = urllib.request.Request(sums_url, headers={"User-Agent": f"FOSSEverything/{get_app_version()}"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: 32
                text = resp.read(_MAX_CHECKSUMS_BYTES).decode("utf-8", errors="replace")
        except (ValueError, urllib.error.URLError, TimeoutError, OSError):
            return ""
        return parse_sha256sums(text).get(asset_name, "")
    return ""


def get_current_version() -> str:
    """Return the running application semantic version string."""
    return get_app_version()


def _parse_version_pre(raw: str) -> tuple[tuple[int, int, int], str]:
    cleaned = str(raw or "").strip()
    match = _PRE_SEMVER_RE.match(cleaned)
    if not match:
        return ((0, 0, 0), cleaned.lower())
    major = int(match.group(1) or 0)
    minor = int(match.group(2) or 0)
    patch = int(match.group(3) or 0)
    pre = (match.group(4) or "").strip().lower()
    return ((major, minor, patch), pre)


def compare_versions(a: str, b: str) -> int:
    """Compare semantic versions with optional pre-release suffixes."""
    if "-" in str(a) or "-" in str(b):
        core_a, pre_a = _parse_version_pre(a)
        core_b, pre_b = _parse_version_pre(b)
        if core_a != core_b:
            return 1 if core_a > core_b else -1
        if pre_a == pre_b:
            return 0
        if not pre_a and pre_b:
            return 1
        if pre_a and not pre_b:
            return -1
        return 1 if pre_a > pre_b else -1
    return _base_compare_versions(a, b)


def _canonical_platform(platform_name: str | None = None) -> str:
    raw = (platform_name or sys.platform).lower()
    if raw.startswith("linux"):
        return "linux"
    if raw.startswith("win"):
        return "win32"
    return raw


def validate_download_url(url: str) -> str:
    """Ensure update downloads use HTTPS from official GitHub release hosts."""
    cleaned = str(url).strip()
    if not cleaned or any(ch.isspace() for ch in cleaned):
        raise ValueError("Invalid download URL.")
    parsed = urllib.parse.urlparse(cleaned)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not host:
        raise ValueError("Update downloads must use HTTPS.")
    if host not in ALLOWED_DOWNLOAD_HOSTS:
        raise ValueError(f"Untrusted update download host: {host}")
    return cleaned


def _select_platform_asset(assets: list[dict[str, Any]], platform_name: str | None = None) -> dict[str, Any]:
    if not isinstance(assets, list) or not assets:
        return {}
    plat = _canonical_platform(platform_name)
    if plat == "win32":
        preferred_exts = ("setup", ".exe", ".zip")
    elif plat == "darwin":
        preferred_exts = (".dmg", ".zip")
    else:
        preferred_exts = (".tar.gz", ".tgz", ".appimage")

    scored: list[tuple[int, dict[str, Any]]] = []
    for asset in assets:
        if not isinstance(asset, dict):
            continue
        name = str(asset.get("name") or "").lower()
        score = -1
        for rank, ext in enumerate(preferred_exts):
            if ext in name:
                score = len(preferred_exts) - rank
                break
        if plat == "win32" and name.endswith(".exe"):
            score += 10
        if score >= 0:
            scored.append((score, asset))
    if not scored:
        return {}
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return scored[0][1]


def select_release_asset(
    assets: list[dict[str, Any]],
    platform_name: str | None = None,
) -> dict[str, Any] | None:
    """Pick the matching release asset for the target OS in priority order."""
    plat = _canonical_platform(platform_name)
    candidates = PLATFORM_ASSET_CANDIDATES.get(plat, ())
    if not candidates or not isinstance(assets, list):
        return None
    by_name: dict[str, dict[str, Any]] = {}
    for asset in assets:
        if not isinstance(asset, dict):
            continue
        name = str(asset.get("name", "")).strip()
        url = str(asset.get("browser_download_url", "")).strip()
        if name and url:
            by_name[name] = asset
    for candidate in candidates:
        if candidate in by_name:
            return by_name[candidate]
    return None


def detect_install_dir() -> str:
    """Return the installation directory when running as a frozen executable."""
    if getattr(sys, "frozen", False):
        return str(Path(sys.executable).resolve().parent)
    return ""


def _read_version_from_dir(root: Path) -> str:
    ver_py = root / "app" / "_version.py"
    if ver_py.is_file():
        text = ver_py.read_text(encoding="utf-8", errors="ignore")
        match = re.search(r'APP_VERSION\s*=\s*["\']([^"\']+)["\']', text)
        if match:
            return match.group(1).strip()
    for ver_txt in (root / "app_version.txt", root / "_internal" / "app_version.txt"):
        if ver_txt.is_file():
            lines = ver_txt.read_text(encoding="utf-8", errors="ignore").strip().splitlines()
            if lines:
                return lines[0].strip()
    ver_old = root / "VERSION"
    if ver_old.is_file():
        lines = ver_old.read_text(encoding="utf-8", errors="ignore").strip().splitlines()
        if lines:
            return lines[0].strip()
    return ""


def inspect_install_location(path: str) -> dict[str, Any]:
    """Validate whether path points to an existing FOSSEverything installation."""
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

    if (resolved / ".git").exists() and ((resolved / "src-tauri" / "Cargo.toml").is_file() or (resolved / "main.py").is_file()):
        return {
            "valid": True,
            "kind": "git",
            "path": str(resolved),
            "detected_version": detected_ver,
            "reason": "Git source checkout detected.",
        }

    if ((resolved / "src-tauri" / "Cargo.toml").is_file() or (resolved / "main.py").is_file()) and (resolved / "app").is_dir():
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


def find_installations_in_path(search_path: str, max_depth: int = 4) -> list[dict[str, Any]]:
    """Inspect a user-supplied file or search a directory tree for existing FOSSEverything installations."""
    raw = str(search_path or "").strip()
    if not raw:
        return []
    root = Path(raw).expanduser()
    direct = inspect_install_location(str(root))
    if direct.get("valid"):
        return [direct]
    if not root.is_dir():
        return []

    found: list[dict[str, Any]] = []
    seen: set[str] = set()
    for dir_path, dirs, files in os.walk(root):
        rel_depth = len(Path(dir_path).relative_to(root).parts)
        if rel_depth >= max_depth:
            dirs[:] = []
        if any(name in files for name in ("FOSSEverything.exe", "FOSSEverything", "main.py", "worker.py")):
            info = inspect_install_location(dir_path)
            if info.get("valid"):
                norm = os.path.normcase(os.path.abspath(info["path"]))
                if norm not in seen:
                    seen.add(norm)
                    found.append(info)
    return found


def is_all_users_install(install_dir: str) -> bool:
    """Detect whether an installation directory requires elevation on Windows."""
    if not install_dir:
        return False
    norm_dir = os.path.normcase(os.path.abspath(install_dir))
    for env_var in ("ProgramFiles", "ProgramFiles(x86)"):
        root = os.environ.get(env_var, "")
        if root:
            norm_root = os.path.normcase(os.path.abspath(root))
            if norm_dir == norm_root or norm_dir.startswith(norm_root + os.sep):
                return True
    target_path = Path(install_dir)
    if target_path.is_dir():
        probe = target_path / f".write_test_{os.getpid()}.tmp"
        try:
            probe.write_text("", encoding="utf-8")
            probe.unlink(missing_ok=True)
            return False
        except OSError:
            return True
    return not os.access(install_dir, os.W_OK)


def check_for_updates(
    current_version: str | None = None,
    api_url: str = RELEASES_LATEST_API,
    timeout: float = 12.0,
    platform_name: str | None = None,
) -> dict[str, Any]:
    """Query the latest official GitHub release and compare it with the local version."""
    cur_ver = normalize_version(current_version) if current_version else get_app_version()
    plat = _canonical_platform(platform_name)
    req = urllib.request.Request(
        api_url,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": f"FOSSEverything/{cur_ver}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: 32
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        if exc.code == 403:
            raise RuntimeError("GitHub rate limit reached. Try again later or open Releases.") from exc
        if exc.code == 404:
            raise RuntimeError("No official releases were found on GitHub yet.") from exc
        raise RuntimeError(f"Update check failed (HTTP {exc.code}).") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise RuntimeError("Unable to reach GitHub Releases. Check your internet connection.") from exc
    except ValueError as exc:
        raise RuntimeError("Received an unreadable response from GitHub Releases.") from exc

    if not isinstance(payload, dict):
        raise RuntimeError("Unexpected response format from GitHub Releases.")
    if payload.get("draft") or payload.get("prerelease"):
        raise RuntimeError("Latest GitHub release is a draft or prerelease.")

    raw_tag = str(payload.get("tag_name", "")).strip()
    latest_ver = normalize_version(raw_tag)
    if not latest_ver:
        raise RuntimeError("Latest GitHub release is missing a version tag.")

    try:
        cmp_res = compare_versions(cur_ver, latest_ver)
        update_available = cmp_res < 0
    except ValueError:
        update_available = cur_ver != latest_ver

    is_different = cur_ver != latest_ver
    assets = payload.get("assets", [])
    asset = select_release_asset(assets, platform_name=plat)
    fallback_asset = asset if asset is not None else _select_platform_asset(assets, platform_name=plat)
    download_url = ""
    asset_url = ""
    asset_name = ""
    asset_size = 0
    expected_sha256 = ""
    if asset is not None:
        raw_dl = str(asset.get("browser_download_url", "")).strip()
        download_url = validate_download_url(raw_dl)
        asset_url = download_url
        asset_name = str(asset.get("name", "")).strip()
        asset_size = int(asset.get("size") or 0)
        expected_sha256 = fetch_expected_sha256(assets, asset_name, timeout=timeout)
    elif fallback_asset:
        asset_url = str(fallback_asset.get("browser_download_url", "")).strip()
        asset_name = str(fallback_asset.get("name", "")).strip()
        asset_size = int(fallback_asset.get("size") or 0)

    release_url = str(payload.get("html_url") or RELEASES_PAGE_URL).strip()
    notes = str(payload.get("body") or "").strip()
    if len(notes) > 1200:
        notes = notes[:1197].rstrip() + "..."

    return {
        "current_version": cur_ver,
        "latest_version": latest_ver,
        "tag_name": raw_tag,
        "update_available": update_available,
        "is_different": is_different,
        "release_url": release_url,
        "published_at": str(payload.get("published_at") or ""),
        "release_notes": notes,
        "asset_name": asset_name,
        "asset_url": asset_url or download_url,
        "download_url": download_url,
        "asset_size": asset_size,
        "expected_sha256": expected_sha256,
        "platform": plat,
        "frozen": bool(getattr(sys, "frozen", False)),
        "install_dir": detect_install_dir(),
        "can_auto_install": bool(download_url and expected_sha256),
    }


def _sanitize_asset_filename(asset_name: str) -> str:
    clean = Path(str(asset_name).strip()).name
    if not clean or clean in (".", "..") or "/" in asset_name or "\\" in asset_name:
        raise ValueError(f"Unsafe asset filename: '{asset_name}'.")
    return clean


def download_update_asset(
    download_url: str,
    asset_name: str,
    expected_size: int = 0,
    dest_dir: Path | None = None,
    progress_cb: Callable[[float, str], None] | None = None,
    cancel_check: Callable[[], bool] | None = None,
    timeout: float = 30.0,
    expected_sha256: str = "",
) -> Path:
    """Download a verified GitHub release asset atomically with progress and cancellation."""
    wanted = normalize_sha256(expected_sha256)
    if not wanted:
        raise RuntimeError("No published checksum for this download. Open the Releases page to update manually.")
    safe_url = validate_download_url(download_url)
    safe_name = _sanitize_asset_filename(asset_name)
    target_dir = dest_dir or (Path(tempfile.gettempdir()) / "FOSSEverything-Updates")
    target_dir.mkdir(parents=True, exist_ok=True)
    final_path = target_dir / safe_name
    part_path = target_dir / f"{safe_name}.part"
    part_path.unlink(missing_ok=True)

    req = urllib.request.Request(
        safe_url,
        headers={"User-Agent": f"FOSSEverything/{get_app_version()}"},
    )
    if progress_cb:
        progress_cb(0.05, f"Connecting to download {safe_name}...")

    downloaded = 0
    content_length = 0
    digest = hashlib.sha256()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: 32
            raw_len = resp.headers.get("Content-Length") if resp.headers else None
            if raw_len and str(raw_len).isdigit():
                content_length = int(raw_len)
            total = content_length or max(0, int(expected_size))
            with open(part_path, "wb") as out_file:
                while True:
                    if cancel_check and cancel_check():
                        raise RuntimeError("Update download cancelled.")
                    chunk = resp.read(_CHUNK_SIZE)
                    if not chunk:
                        break
                    out_file.write(chunk)
                    digest.update(chunk)
                    downloaded += len(chunk)
                    if progress_cb:
                        if total > 0:
                            frac = 0.05 + 0.85 * min(1.0, downloaded / total)
                            pct = int(min(100, (downloaded * 100) / total))
                            progress_cb(frac, f"Downloading {safe_name} ({pct}%)...")
                        else:
                            mb_done = downloaded / (1024 * 1024)
                            progress_cb(0.45, f"Downloading {safe_name} ({mb_done:.1f} MB)...")
    except RuntimeError:
        part_path.unlink(missing_ok=True)
        raise
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError) as exc:
        part_path.unlink(missing_ok=True)
        raise RuntimeError(f"Failed to download {safe_name}: {exc}") from exc

    if downloaded <= 0 or (content_length > 0 and downloaded != content_length):
        part_path.unlink(missing_ok=True)
        raise RuntimeError(f"Downloaded {safe_name} appears incomplete.")

    if digest.hexdigest() != wanted:
        part_path.unlink(missing_ok=True)
        raise RuntimeError(f"Checksum mismatch for {safe_name}. The download was discarded.")

    part_path.replace(final_path)
    if progress_cb:
        progress_cb(0.92, f"Downloaded {safe_name}.")
    return final_path


def build_windows_update_args(
    install_dir: str = "",
    all_users: bool = False,
    relaunch: bool = True,
) -> list[str]:
    """Build silent Inno Setup arguments for updating an existing Windows installation."""
    args = [
        "/VERYSILENT",
        "/SUPPRESSMSGBOXES",
        "/NORESTART",
        "/CLOSEAPPLICATIONS",
        "/FORCECLOSEAPPLICATIONS",
        "/UPDATE",
    ]
    if relaunch:
        args.append("/RELAUNCH")
    args.append("/ALLUSERS" if all_users else "/CURRENTUSER")
    if install_dir:
        args.append(f"/DIR={install_dir}")
    return args


def launch_windows_installer_update(
    installer_path: Path,
    install_dir: str = "",
    relaunch: bool = True,
) -> dict[str, Any]:
    """Launch the downloaded Windows installer in silent in-place update mode."""
    target_dir = install_dir or detect_install_dir()
    all_users = is_all_users_install(target_dir) if target_dir else False
    args = build_windows_update_args(
        install_dir=target_dir,
        all_users=all_users,
        relaunch=relaunch,
    )
    if all_users and sys.platform == "win32":
        rc = ctypes.windll.shell32.ShellExecuteW(
            None,
            "runas",
            str(installer_path),
            subprocess.list2cmdline(args),
            str(installer_path.parent),
            1,
        )
        if int(rc) <= 32:
            raise RuntimeError("Elevation was cancelled or blocked while starting the updater.")
    else:
        flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
        subprocess.Popen(
            [str(installer_path), *args],
            cwd=str(installer_path.parent),
            creationflags=flags,
            close_fds=True,
        )
    return {
        "launched": True,
        "will_restart": True,
        "installer_path": str(installer_path),
        "message": "Update downloaded. Installing update and restarting FOSSEverything...",
    }


def _safe_extract_tar_gz(archive_path: Path, dest_dir: Path) -> None:
    dest_root = dest_dir.resolve()
    with tarfile.open(archive_path, "r:gz") as tar:
        for member in tar.getmembers():
            if member.issym() or member.islnk():
                raise ValueError(f"Unsafe archive member entry in update archive: {member.name}")
            member_path = (dest_root / member.name).resolve()
            if member_path != dest_root and dest_root not in member_path.parents:
                raise ValueError(f"Unsafe archive member escapes destination: {member.name}")
        tar.extractall(dest_root, filter="data")


def launch_linux_tarball_update(
    archive_path: Path,
    install_dir: str = "",
    relaunch: bool = True,
) -> dict[str, Any]:
    """Extract the Linux release archive and spawn a detached install.sh update script."""
    staging_dir = Path(tempfile.mkdtemp(prefix="foss-update-"))
    try:
        _safe_extract_tar_gz(archive_path, staging_dir)
    except Exception:
        shutil.rmtree(staging_dir, ignore_errors=True)
        raise

    install_sh = staging_dir / "install.sh"
    if not install_sh.is_file():
        matches = list(staging_dir.rglob("install.sh"))
        if not matches:
            shutil.rmtree(staging_dir, ignore_errors=True)
            raise RuntimeError("Downloaded Linux archive does not contain install.sh.")
        install_sh = matches[0]
    install_sh.chmod(0o755)

    target = install_dir or detect_install_dir() or str(Path.home() / ".local" / "opt" / "FOSSEverything")
    helper_sh = staging_dir / "apply_update.sh"
    relaunch_line = f'nohup {shlex.quote(str(Path(target) / "FOSSEverything"))} >/dev/null 2>&1 &\n' if relaunch else ""
    script_text = (
        "#!/usr/bin/env bash\n"
        "set -e\n"
        "sleep 1\n"
        f"{shlex.quote(str(install_sh))} --prefix {shlex.quote(target)} --yes\n"
        f"{relaunch_line}"
        f"rm -rf {shlex.quote(str(staging_dir))}\n"
    )
    helper_sh.write_text(script_text, encoding="utf-8")
    helper_sh.chmod(0o755)
    subprocess.Popen(["bash", str(helper_sh)], start_new_session=True, close_fds=True)
    return {
        "launched": True,
        "will_restart": relaunch,
        "installer_path": str(archive_path),
        "message": "Update downloaded. Installing update and restarting FOSSEverything...",
    }


def launch_macos_dmg_update(dmg_path: Path) -> dict[str, Any]:
    """Open the downloaded macOS DMG so the user can drag FOSSEverything to Applications."""
    subprocess.Popen(["open", str(dmg_path)], close_fds=True)
    return {
        "launched": True,
        "will_restart": False,
        "installer_path": str(dmg_path),
        "message": "Opened macOS update image. Drag FOSSEverything into Applications to finish updating.",
    }


def download_and_apply_update(
    download_url: str = "",
    asset_name: str = "",
    expected_size: int = 0,
    install_dir: str = "",
    platform_name: str | None = None,
    progress_cb: Callable[[float, str], None] | None = None,
    cancel_check: Callable[[], bool] | None = None,
    expected_sha256: str = "",
) -> dict[str, Any]:
    """Re-verify the latest official release, verify its checksum, and launch the platform updater."""
    plat = _canonical_platform(platform_name)
    fresh = check_for_updates(platform_name=plat)
    if not fresh.get("update_available"):
        raise RuntimeError("No newer version is available.")
    fresh_url = str(fresh.get("download_url") or "")
    fresh_name = str(fresh.get("asset_name") or "")
    fresh_sha = str(fresh.get("expected_sha256") or "")
    if (download_url and str(download_url).strip() != fresh_url) or (
        asset_name and str(asset_name).strip() != fresh_name
    ):
        raise RuntimeError("Update information changed. Check again.")
    target_sha = fresh_sha or expected_sha256
    downloaded_path = download_update_asset(
        download_url=fresh_url,
        asset_name=fresh_name,
        expected_size=int(fresh.get("asset_size") or expected_size),
        progress_cb=progress_cb,
        cancel_check=cancel_check,
        expected_sha256=target_sha,
    )
    if progress_cb:
        progress_cb(0.95, "Launching updater...")
    if plat == "win32":
        return launch_windows_installer_update(downloaded_path, install_dir=install_dir)
    if plat == "linux":
        return launch_linux_tarball_update(downloaded_path, install_dir=install_dir)
    if plat == "darwin":
        return launch_macos_dmg_update(downloaded_path)
    return {
        "launched": False,
        "will_restart": False,
        "installer_path": str(downloaded_path),
        "message": f"Downloaded update package to {downloaded_path}.",
    }


def _download_asset(
    asset_url: str,
    dest_file: Path,
    progress_cb: Callable[[int, str], None] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> str:
    parsed = urllib.parse.urlparse(asset_url)
    if parsed.scheme not in ("https", "http"):
        raise ValueError(f"Unsupported download URL scheme: {parsed.scheme}")
    req = urllib.request.Request(
        asset_url,
        headers={"User-Agent": f"FOSSEverything/{get_app_version()}"},
    )
    if progress_cb:
        progress_cb(5, f"Connecting to download {dest_file.name}...")
    part_file = dest_file.with_name(f"{dest_file.name}.part")
    part_file.unlink(missing_ok=True)
    hasher = hashlib.sha256()
    downloaded = 0
    total = 0
    try:
        with urllib.request.urlopen(req, timeout=60.0) as resp:  # noqa: 32
            raw_len = resp.headers.get("Content-Length") if resp.headers else None
            if raw_len and str(raw_len).isdigit():
                total = int(raw_len)
            with open(part_file, "wb") as out_f:
                while True:
                    if cancel_check and cancel_check():
                        raise RuntimeError("Update download cancelled.")
                    chunk = resp.read(_CHUNK_SIZE)
                    if not chunk:
                        break
                    out_f.write(chunk)
                    hasher.update(chunk)
                    downloaded += len(chunk)
                    if progress_cb:
                        if total > 0:
                            pct = min(90, max(5, int((downloaded / total) * 85) + 5))
                            progress_cb(pct, f"Downloading {dest_file.name} ({pct}%)...")
                        else:
                            mb_done = downloaded / (1024 * 1024)
                            progress_cb(45, f"Downloading {dest_file.name} ({mb_done:.1f} MB)...")
    except RuntimeError:
        part_file.unlink(missing_ok=True)
        raise
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError) as exc:
        part_file.unlink(missing_ok=True)
        raise RuntimeError(f"Failed to download {dest_file.name}: {exc}") from exc

    if downloaded <= 0 or (total > 0 and downloaded != total):
        part_file.unlink(missing_ok=True)
        raise RuntimeError(f"Downloaded {dest_file.name} appears incomplete.")

    part_file.replace(dest_file)
    return hasher.hexdigest()


def apply_update(
    target_dir: str,
    asset_url: str = "",
    expected_sha256: str = "",
    progress_cb: Callable[[int, str], None] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> dict[str, Any]:
    """Apply an update to target_dir via git fast-forward or downloaded installer."""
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
    dl_params = inspect.signature(_download_asset).parameters
    if "cancel_check" in dl_params:
        actual_sha = _download_asset(
            asset_url,
            download_path,
            progress_cb=progress_cb,
            cancel_check=cancel_check,
        )
    else:
        actual_sha = _download_asset(asset_url, download_path, progress_cb=progress_cb)
    if cancel_check and cancel_check():
        raise RuntimeError("Update download cancelled.")
    if expected_sha256 and actual_sha.lower() != expected_sha256.strip().lower():
        raise ValueError(f"Checksum mismatch for update download: {actual_sha}")

    lower_name = filename.lower()
    if lower_name.endswith(".exe"):
        all_users = is_all_users_install(resolved_dir)
        args = build_windows_update_args(
            install_dir=resolved_dir,
            all_users=all_users,
            relaunch=True,
        )
        full_cmd = [str(download_path), *args]
        if progress_cb:
            progress_cb(95, "Launching silent Windows installer...")
        if all_users and sys.platform == "win32":
            rc = ctypes.windll.shell32.ShellExecuteW(
                None,
                "runas",
                str(download_path),
                subprocess.list2cmdline(args),
                str(download_path.parent),
                1,
            )
            if int(rc) <= 32:
                raise RuntimeError("Elevation was cancelled or blocked while starting the updater.")
        else:
            flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
            subprocess.Popen(
                full_cmd,
                cwd=str(download_path.parent),
                creationflags=flags,
                close_fds=True,
            )
        current_root = detect_install_dir()
        is_self = bool(
            current_root
            and os.path.normcase(os.path.abspath(current_root)) == os.path.normcase(os.path.abspath(resolved_dir))
        )
        return {
            "method": "inno_exe",
            "target_dir": resolved_dir,
            "installer_path": str(download_path),
            "command": full_cmd,
            "launched": True,
            "will_restart": is_self,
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
