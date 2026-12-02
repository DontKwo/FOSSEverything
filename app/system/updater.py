"""Official GitHub release update checker, downloader, and installer launcher."""
from __future__ import annotations

from collections.abc import Callable
import ctypes
import json
import os
from pathlib import Path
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
    compare_versions,
    get_app_version,
    normalize_version,
)

RELEASES_LATEST_API: str = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
RELEASES_PAGE_URL: str = f"https://github.com/{GITHUB_REPO}/releases/latest"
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
    if host not in ALLOWED_DOWNLOAD_HOSTS and not host.endswith(".githubusercontent.com"):
        raise ValueError(f"Untrusted update download host: {host}")
    return cleaned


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
    asset = select_release_asset(payload.get("assets", []), platform_name=plat)
    download_url = ""
    asset_name = ""
    asset_size = 0
    if asset is not None:
        raw_dl = str(asset.get("browser_download_url", "")).strip()
        download_url = validate_download_url(raw_dl)
        asset_name = str(asset.get("name", "")).strip()
        asset_size = int(asset.get("size") or 0)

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
        "download_url": download_url,
        "asset_size": asset_size,
        "platform": plat,
        "frozen": bool(getattr(sys, "frozen", False)),
        "install_dir": detect_install_dir(),
        "can_auto_install": bool(download_url),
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
) -> Path:
    """Download a verified GitHub release asset atomically with progress and cancellation."""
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
                raise RuntimeError(f"Unsafe link entry in update archive: {member.name}")
            member_path = (dest_root / member.name).resolve()
            if member_path != dest_root and dest_root not in member_path.parents:
                raise RuntimeError(f"Unsafe path in update archive: {member.name}")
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
    download_url: str,
    asset_name: str,
    expected_size: int = 0,
    install_dir: str = "",
    platform_name: str | None = None,
    progress_cb: Callable[[float, str], None] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> dict[str, Any]:
    """Download the requested release asset and launch the platform update flow."""
    plat = _canonical_platform(platform_name)
    downloaded_path = download_update_asset(
        download_url=download_url,
        asset_name=asset_name,
        expected_size=expected_size,
        progress_cb=progress_cb,
        cancel_check=cancel_check,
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
