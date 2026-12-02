"""Unit tests for version resolution, release update checks, downloads, and API wiring."""
from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any
import urllib.error

import pytest

from app.system import updater, version
from app.web.api import WebApi


class _FakeHttpResponse:
    def __init__(self, body: bytes, content_length: int | None = None) -> None:
        self._stream = io.BytesIO(body)
        self.headers: dict[str, str] = {}
        if content_length is not None:
            self.headers["Content-Length"] = str(content_length)

    def read(self, size: int = -1) -> bytes:
        return self._stream.read(size)

    def __enter__(self) -> _FakeHttpResponse:
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> bool:
        return False


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("v0.1.31", "0.1.31"),
        (" V1.2.3 ", "1.2.3"),
        ("0.1.0", "0.1.0"),
        ("   ", ""),
    ],
)
def test_normalize_version(raw: str, expected: str) -> None:
    assert version.normalize_version(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("0.1.31", (0, 1, 31)),
        ("v2.0.5", (2, 0, 5)),
        ("1.4.2-rc1+build9", (1, 4, 2)),
    ],
)
def test_parse_semver_valid(raw: str, expected: tuple[int, int, int]) -> None:
    assert version.parse_semver(raw) == expected


@pytest.mark.parametrize("bad", ["", "v", "1.2", "1.2.x", "a.b.c", "1.2.3.4"])
def test_parse_semver_invalid(bad: str) -> None:
    with pytest.raises(ValueError):
        version.parse_semver(bad)


@pytest.mark.parametrize(
    ("current", "latest", "expected"),
    [
        ("0.1.30", "0.1.31", -1),
        ("0.1.31", "v0.1.31", 0),
        ("0.2.0", "0.1.99", 1),
        ("1.0.0", "2.0.0", -1),
    ],
)
def test_compare_versions(current: str, latest: str, expected: int) -> None:
    assert version.compare_versions(current, latest) == expected


def test_get_app_version_prefers_bundled_file_and_falls_back(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    ver_file = tmp_path / "app_version.txt"
    ver_file.write_text("v0.9.5\n", encoding="utf-8")
    monkeypatch.setattr(version, "calc_app_base_dir", lambda: tmp_path)
    assert version.get_app_version() == "0.9.5"

    ver_file.unlink()
    (tmp_path / "pyproject.toml").write_text('[project]\nversion = "0.4.2"\n', encoding="utf-8")
    assert version.get_app_version() == "0.4.2"


@pytest.mark.parametrize(
    "good_url",
    [
        "https://github.com/DontKwo/FOSSEverything/releases/download/v0.1.32/FOSSEverything-Windows-Installer.exe",
        "https://objects.githubusercontent.com/github-production-release-asset-2e65be/example.exe",
        "https://release-assets.githubusercontent.com/asset/example.dmg",
    ],
)
def test_validate_download_url_accepts_github_https(good_url: str) -> None:
    assert updater.validate_download_url(good_url) == good_url


@pytest.mark.parametrize(
    "bad_url",
    [
        "",
        "http://github.com/DontKwo/FOSSEverything/releases/latest",
        "https://evil.example.com/FOSSEverything-Windows-Installer.exe",
        "https://github.com/DontKwo/FOSSEverything/releases/latest with space",
    ],
)
def test_validate_download_url_rejects_untrusted_urls(bad_url: str) -> None:
    with pytest.raises(ValueError):
        updater.validate_download_url(bad_url)


def test_select_release_asset_prefers_new_windows_installer_and_falls_back() -> None:
    assets_new = [
        {"name": "FOSSEverything-Windows.exe", "browser_download_url": "https://github.com/old.exe"},
        {"name": "FOSSEverything-Windows-Installer.exe", "browser_download_url": "https://github.com/new.exe"},
        {"name": "FOSSEverything-Linux.tar.gz", "browser_download_url": "https://github.com/lin.tar.gz"},
    ]
    picked = updater.select_release_asset(assets_new, platform_name="win32")
    assert picked is not None
    assert picked["name"] == "FOSSEverything-Windows-Installer.exe"

    assets_legacy = [
        {"name": "FOSSEverything-Windows.exe", "browser_download_url": "https://github.com/old.exe"},
    ]
    picked_legacy = updater.select_release_asset(assets_legacy, platform_name="win32")
    assert picked_legacy is not None
    assert picked_legacy["name"] == "FOSSEverything-Windows.exe"

    picked_linux = updater.select_release_asset(assets_new, platform_name="linux")
    assert picked_linux is not None
    assert picked_linux["name"] == "FOSSEverything-Linux.tar.gz"

    assert updater.select_release_asset(assets_new, platform_name="darwin") is None


def test_check_for_updates_detects_available_and_matching_versions(monkeypatch: pytest.MonkeyPatch) -> None:
    release_payload = {
        "tag_name": "v0.1.32",
        "html_url": "https://github.com/DontKwo/FOSSEverything/releases/tag/v0.1.32",
        "published_at": "2026-12-02T01:00:00Z",
        "body": "Installer and update fixes",
        "draft": False,
        "prerelease": False,
        "assets": [
            {
                "name": "FOSSEverything-Windows-Installer.exe",
                "browser_download_url": "https://github.com/DontKwo/FOSSEverything/releases/download/v0.1.32/FOSSEverything-Windows-Installer.exe",
                "size": 123456,
            }
        ],
    }
    raw_bytes = json.dumps(release_payload).encode("utf-8")
    monkeypatch.setattr(updater.urllib.request, "urlopen", lambda req, timeout=12.0: _FakeHttpResponse(raw_bytes))

    newer = updater.check_for_updates(current_version="0.1.31", platform_name="win32")
    assert newer["update_available"] is True
    assert newer["is_different"] is True
    assert newer["latest_version"] == "0.1.32"
    assert newer["asset_name"] == "FOSSEverything-Windows-Installer.exe"
    assert newer["can_auto_install"] is True

    same = updater.check_for_updates(current_version="0.1.32", platform_name="win32")
    assert same["update_available"] is False
    assert same["is_different"] is False

    ahead = updater.check_for_updates(current_version="0.2.0", platform_name="win32")
    assert ahead["update_available"] is False
    assert ahead["is_different"] is True


def test_check_for_updates_rejects_draft_and_network_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    draft_bytes = json.dumps({"tag_name": "v0.9.0", "draft": True}).encode("utf-8")
    monkeypatch.setattr(updater.urllib.request, "urlopen", lambda req, timeout=12.0: _FakeHttpResponse(draft_bytes))
    with pytest.raises(RuntimeError, match="draft or prerelease"):
        updater.check_for_updates(current_version="0.1.0")

    def _raise_url_err(req: Any, timeout: float = 12.0) -> Any:
        raise urllib.error.URLError("offline")

    monkeypatch.setattr(updater.urllib.request, "urlopen", _raise_url_err)
    with pytest.raises(RuntimeError, match="Unable to reach GitHub Releases"):
        updater.check_for_updates(current_version="0.1.0")


def test_download_update_asset_progress_and_cancel(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    payload = b"A" * 131072
    url = "https://github.com/DontKwo/FOSSEverything/releases/download/v0.1.32/FOSSEverything-Windows-Installer.exe"
    monkeypatch.setattr(
        updater.urllib.request,
        "urlopen",
        lambda req, timeout=30.0: _FakeHttpResponse(payload, content_length=len(payload)),
    )

    progress_events: list[float] = []
    dest = updater.download_update_asset(
        download_url=url,
        asset_name="FOSSEverything-Windows-Installer.exe",
        expected_size=len(payload),
        dest_dir=tmp_path,
        progress_cb=lambda frac, _msg: progress_events.append(frac),
    )
    assert dest.is_file()
    assert dest.read_bytes() == payload
    assert progress_events[0] < progress_events[-1]
    assert not (tmp_path / "FOSSEverything-Windows-Installer.exe.part").exists()

    with pytest.raises(RuntimeError, match="cancelled"):
        updater.download_update_asset(
            download_url=url,
            asset_name="FOSSEverything-Windows-Installer.exe",
            dest_dir=tmp_path,
            cancel_check=lambda: True,
        )
    assert not (tmp_path / "FOSSEverything-Windows-Installer.exe.part").exists()


def test_build_windows_update_args_and_launcher(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    sample_dir = str(tmp_path / "FOSSEverything")
    user_args = updater.build_windows_update_args(install_dir=sample_dir, all_users=False, relaunch=True)
    assert "/VERYSILENT" in user_args
    assert "/UPDATE" in user_args
    assert "/RELAUNCH" in user_args
    assert "/CURRENTUSER" in user_args
    assert f"/DIR={sample_dir}" in user_args

    installer = tmp_path / "FOSSEverything-Windows-Installer.exe"
    installer.write_bytes(b"MZ")
    spawned: list[list[str]] = []
    monkeypatch.setattr(updater, "is_all_users_install", lambda _d: False)
    monkeypatch.setattr(updater.subprocess, "Popen", lambda cmd, **_kw: spawned.append(cmd))

    res = updater.launch_windows_installer_update(installer, install_dir=str(tmp_path))
    assert res["launched"] is True
    assert res["will_restart"] is True
    assert spawned and spawned[0][0] == str(installer)


def test_webapi_update_endpoints(monkeypatch: pytest.MonkeyPatch) -> None:
    api = WebApi()
    ver_res = api.get_version({})
    assert ver_res["ok"] is True
    assert isinstance(ver_res["version"], str) and ver_res["version"]

    assert api.updates_check({})["ok"] is False
    assert api.updates_install({})["ok"] is False

    monkeypatch.setattr(
        "app.web.api.base.check_for_updates",
        lambda: {"current_version": "0.1.31", "latest_version": "0.1.32", "update_available": True},
    )
    chk_res = api.updates_check({"confirm": True})
    assert chk_res["ok"] is True
    assert chk_res["update_available"] is True

    monkeypatch.setattr(
        "app.web.api.base.download_and_apply_update",
        lambda **_kw: {"launched": True, "will_restart": False, "message": "Launched"},
    )
    inst_res = api.updates_install({
        "confirm": True,
        "download_url": "https://github.com/DontKwo/FOSSEverything/releases/download/v0.1.32/FOSSEverything-Windows-Installer.exe",
        "asset_name": "FOSSEverything-Windows-Installer.exe",
    })
    assert inst_res["ok"] is True
    assert inst_res["launched"] is True
