"""Unit tests for version resolution, release update checks, downloads, and API wiring."""
from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path
import tarfile
import time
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
    asset_url = "https://github.com/DontKwo/FOSSEverything/releases/download/v0.1.32/FOSSEverything-Windows-Installer.exe"
    sums_url = "https://github.com/DontKwo/FOSSEverything/releases/download/v0.1.32/SHA256SUMS.txt"
    expected_sha = "a" * 64
    sums_body = f"{expected_sha}  FOSSEverything-Windows-Installer.exe\n".encode("utf-8")
    release_payload = {
        "tag_name": "v0.1.32",
        "html_url": "https://github.com/DontKwo/FOSSEverything/releases/tag/v0.1.32",
        "published_at": "2026-12-03T00:00:00Z",
        "body": "Release notes.",
        "assets": [
            {
                "name": "FOSSEverything-Windows-Installer.exe",
                "browser_download_url": asset_url,
                "size": 123456,
            },
            {
                "name": "SHA256SUMS.txt",
                "browser_download_url": sums_url,
                "size": len(sums_body),
            },
        ],
    }
    raw_bytes = json.dumps(release_payload).encode("utf-8")

    def fake_urlopen(req: Any, timeout: float = 12.0) -> _FakeHttpResponse:
        if req.full_url == sums_url:
            return _FakeHttpResponse(sums_body, content_length=len(sums_body))
        return _FakeHttpResponse(raw_bytes)

    monkeypatch.setattr(updater.urllib.request, "urlopen", fake_urlopen)

    newer = updater.check_for_updates(current_version="0.1.31", platform_name="win32")
    assert newer["update_available"] is True
    assert newer["is_different"] is True
    assert newer["latest_version"] == "0.1.32"
    assert newer["asset_name"] == "FOSSEverything-Windows-Installer.exe"
    assert newer["expected_sha256"] == expected_sha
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
    payload_sha = hashlib.sha256(payload).hexdigest()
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
        expected_sha256=payload_sha,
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
            expected_sha256=payload_sha,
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

    good_url = "https://github.com/DontKwo/FOSSEverything/releases/download/v0.1.32/FOSSEverything-Windows-Installer.exe"
    good_sha = "b" * 64
    monkeypatch.setattr(
        "app.web.api.base.check_for_updates",
        lambda: {
            "current_version": "0.1.31",
            "latest_version": "0.1.32",
            "update_available": True,
            "download_url": good_url,
            "asset_name": "FOSSEverything-Windows-Installer.exe",
            "expected_sha256": good_sha,
            "asset_size": 123,
        },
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
        "download_url": good_url,
        "asset_name": "FOSSEverything-Windows-Installer.exe",
    })
    assert inst_res["ok"] is True
    assert inst_res["launched"] is True


def test_compare_versions_handles_semver_and_prerelease() -> None:
    assert updater.compare_versions("v0.2.0", "0.1.0") == 1
    assert updater.compare_versions("0.1.0", "0.1.0") == 0
    assert updater.compare_versions("0.1.0-rc1", "0.1.0") == -1
    assert updater.compare_versions("1.0.0", "0.99.9") == 1


def test_inspect_install_location_and_auto_detect(tmp_path: Path) -> None:
    exe_dir = tmp_path / "win_install"
    exe_dir.mkdir()
    (exe_dir / "FOSSEverything.exe").write_bytes(b"MZ")
    exe_info = updater.inspect_install_location(str(exe_dir))
    assert exe_info["valid"] is True
    assert exe_info["kind"] == "exe"

    git_dir = tmp_path / "git_install"
    (git_dir / ".git").mkdir(parents=True)
    (git_dir / "src-tauri").mkdir(parents=True)
    (git_dir / "src-tauri" / "Cargo.toml").write_text("[package]\nname = 'fosseverything_desktop'\n", encoding="utf-8")
    (git_dir / "app").mkdir()
    (git_dir / "app" / "_version.py").write_text('APP_VERSION = "0.2.5"\n', encoding="utf-8")
    git_info = updater.inspect_install_location(str(git_dir))
    assert git_info["valid"] is True
    assert git_info["kind"] == "git"
    assert git_info["detected_version"] == "0.2.5"

    empty_dir = tmp_path / "empty_folder"
    empty_dir.mkdir()
    assert updater.inspect_install_location(str(empty_dir))["valid"] is False
    assert updater.inspect_install_location(str(tmp_path / "missing"))["valid"] is False

    detected = updater.detect_installations()
    assert detected
    seen_paths = [d["path"] for d in detected]
    assert len(seen_paths) == len(set(seen_paths))


def test_check_for_updates_parses_release_with_mock_network(monkeypatch: pytest.MonkeyPatch) -> None:
    payload = {
        "tag_name": "v9.9.9",
        "html_url": "https://github.com/DontKwo/FOSSEverything/releases/tag/v9.9.9",
        "body": "Bug fixes and improvements.",
        "published_at": "2026-12-01T00:00:00Z",
        "assets": [
            {
                "name": "FOSSEverything-Setup-9.9.9.exe",
                "browser_download_url": "https://example.invalid/FOSSEverything-Setup-9.9.9.exe",
                "size": 123456,
            },
            {
                "name": "FOSSEverything-macOS-9.9.9.dmg",
                "browser_download_url": "https://example.invalid/FOSSEverything-macOS-9.9.9.dmg",
                "size": 123456,
            },
            {
                "name": "FOSSEverything-linux-x86_64.tar.gz",
                "browser_download_url": "https://example.invalid/FOSSEverything-linux-x86_64.tar.gz",
                "size": 123456,
            },
        ],
    }

    monkeypatch.setattr(
        updater.urllib.request,
        "urlopen",
        lambda req, timeout=12.0: _FakeHttpResponse(json.dumps(payload).encode("utf-8")),
    )
    res = updater.check_for_updates()
    assert res["update_available"] is True
    assert res["latest_version"] == "9.9.9"
    assert res["asset_name"] != ""
    assert res["asset_url"].startswith("https://")


def test_apply_update_inno_exe_and_tar_slip_guard(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    exe_dir = tmp_path / "CustomInstall"
    exe_dir.mkdir()
    (exe_dir / "FOSSEverything.exe").write_bytes(b"MZ")

    monkeypatch.setattr(updater, "_download_asset", lambda url, dest, progress_cb=None: dest.write_bytes(b"exe") or "abc")
    launched_cmds: list[list[str]] = []
    monkeypatch.setattr(updater.subprocess, "Popen", lambda cmd, **kw: launched_cmds.append(cmd))

    res = updater.apply_update(str(exe_dir), asset_url="https://example.invalid/FOSSEverything-Setup-9.9.9.exe")
    assert res["method"] == "inno_exe"
    assert res["launched"] is True
    assert f"/DIR={res['target_dir']}" in launched_cmds[0]
    assert "/VERYSILENT" in launched_cmds[0]

    evil_tar = tmp_path / "evil.tar.gz"
    with tarfile.open(evil_tar, "w:gz") as tf:
        info = tarfile.TarInfo("../escape.txt")
        data = b"pwned"
        info.size = len(data)
        tf.addfile(info, io.BytesIO(data))
    with pytest.raises(ValueError, match="Unsafe archive member"):
        updater._safe_extract_tar_gz(evil_tar, tmp_path / "extract_target")


def test_updater_api_empty_params_are_safe() -> None:
    api = WebApi()
    chk = api.updater_check({})
    assert chk["ok"] is True
    assert chk["skipped"] is True

    app_res = api.updater_apply({"target_dir": "sample_install_dir"})
    assert app_res["ok"] is True
    assert app_res["skipped"] is True


GOOD_URL = "https://github.com/DontKwo/FOSSEverything/releases/download/v9.9.9/FOSSEverything-Windows-Installer.exe"
ASSET = "FOSSEverything-Windows-Installer.exe"


def _patch_download(monkeypatch: pytest.MonkeyPatch, body: bytes) -> list[str]:
    calls: list[str] = []

    def fake_urlopen(req: Any, timeout: float = 0.0) -> _FakeHttpResponse:
        _ = timeout
        calls.append(req.full_url)
        return _FakeHttpResponse(body, content_length=len(body))

    monkeypatch.setattr(updater.urllib.request, "urlopen", fake_urlopen)
    return calls


@pytest.mark.parametrize(
    "bad_url",
    [
        "https://raw.githubusercontent.com/someone/repo/main/" + ASSET,
        "https://gist.githubusercontent.com/someone/abc/raw/" + ASSET,
        "https://evilgithubusercontent.com/" + ASSET,
        "https://objects.githubusercontent.com.evil.example/" + ASSET,
    ],
)
def test_validate_download_url_rejects_user_content_hosts(bad_url: str) -> None:
    with pytest.raises(ValueError):
        updater.validate_download_url(bad_url)


def test_parse_sha256sums_reads_standard_and_binary_lines() -> None:
    digest_a = "a" * 64
    digest_b = "B" * 64
    text = f"{digest_a}  FOSSEverything-Linux.tar.gz\n{digest_b} *FOSSEverything-macOS.dmg\n\nshort  x.bin\nnot-a-line\n"
    assert updater.parse_sha256sums(text) == {
        "FOSSEverything-Linux.tar.gz": digest_a,
        "FOSSEverything-macOS.dmg": digest_b.lower(),
    }


def test_download_accepts_matching_checksum(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    body = b"installer-bytes"
    _patch_download(monkeypatch, body)
    expected = hashlib.sha256(body).hexdigest().upper()
    out = updater.download_update_asset(GOOD_URL, ASSET, dest_dir=tmp_path, expected_sha256=expected)
    assert out.read_bytes() == body


def test_download_rejects_checksum_mismatch(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _patch_download(monkeypatch, b"tampered")
    expected = hashlib.sha256(b"original").hexdigest()
    with pytest.raises(RuntimeError, match="Checksum mismatch"):
        updater.download_update_asset(GOOD_URL, ASSET, dest_dir=tmp_path, expected_sha256=expected)
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("missing", ["", "   ", "abc123", "z" * 64])
def test_download_requires_checksum(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, missing: str) -> None:
    calls = _patch_download(monkeypatch, b"x")
    with pytest.raises(RuntimeError, match="checksum"):
        updater.download_update_asset(GOOD_URL, ASSET, dest_dir=tmp_path, expected_sha256=missing)
    assert calls == []


def test_fetch_expected_sha256_returns_empty_without_sums_asset() -> None:
    assets = [{"name": ASSET, "browser_download_url": GOOD_URL}]
    assert updater.fetch_expected_sha256(assets, ASSET) == ""


def test_check_for_updates_without_sums_disables_auto_install(monkeypatch: pytest.MonkeyPatch) -> None:
    payload = {
        "tag_name": "v9.9.9",
        "html_url": "https://github.com/DontKwo/FOSSEverything/releases/tag/v9.9.9",
        "assets": [{"name": ASSET, "browser_download_url": GOOD_URL, "size": 100}],
    }
    raw = json.dumps(payload).encode("utf-8")
    monkeypatch.setattr(updater.urllib.request, "urlopen", lambda req, timeout=12.0: _FakeHttpResponse(raw))
    res = updater.check_for_updates(current_version="0.1.0", platform_name="win32")
    assert res["update_available"] is True
    assert res["expected_sha256"] == ""
    assert res["can_auto_install"] is False


def test_updates_install_refuses_when_no_newer_version_or_changed(monkeypatch: pytest.MonkeyPatch) -> None:
    api = WebApi()
    monkeypatch.setattr(
        "app.web.api.base.check_for_updates",
        lambda: {
            "current_version": "0.1.36",
            "latest_version": "0.1.36",
            "update_available": False,
            "download_url": GOOD_URL,
            "asset_name": ASSET,
            "expected_sha256": "a" * 64,
        },
    )
    no_new = api.updates_install({"confirm": True, "download_url": GOOD_URL, "asset_name": ASSET})
    assert no_new["ok"] is False

    monkeypatch.setattr(
        "app.web.api.base.check_for_updates",
        lambda: {
            "current_version": "0.1.0",
            "latest_version": "9.9.9",
            "update_available": True,
            "download_url": GOOD_URL,
            "asset_name": ASSET,
            "expected_sha256": "a" * 64,
        },
    )
    stale = api.updates_install({
        "confirm": True,
        "download_url": "https://github.com/DontKwo/FOSSEverything/releases/download/v9.9.8/" + ASSET,
        "asset_name": ASSET,
    })
    assert stale["ok"] is False


def test_updater_apply_job_reports_progress_and_cancel(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    exe_dir = tmp_path / "OnedirInstall"
    (exe_dir / "_internal").mkdir(parents=True)
    (exe_dir / "FOSSEverything.exe").write_bytes(b"MZ")
    (exe_dir / "_internal" / "app_version.txt").write_text("0.1.48\n", encoding="utf-8")

    info = updater.inspect_install_location(str(exe_dir))
    assert info["valid"] is True
    assert info["detected_version"] == "0.1.48"

    chunk = b"X" * 65536
    body = chunk * 4

    class _ChunkedResp:
        def __init__(self, data: bytes) -> None:
            self._bio = io.BytesIO(data)
            self.headers = {"Content-Length": str(len(data))}

        def read(self, size: int = -1) -> bytes:
            time.sleep(0.03)
            return self._bio.read(size)

        def __enter__(self) -> _ChunkedResp:
            return self

        def __exit__(self, *_a: Any) -> bool:
            return False

    monkeypatch.setattr(updater.urllib.request, "urlopen", lambda req, timeout=60.0: _ChunkedResp(body))
    launched: list[list[str]] = []
    monkeypatch.setattr(updater, "is_all_users_install", lambda _d: False)
    monkeypatch.setattr(updater.subprocess, "Popen", lambda cmd, **_kw: launched.append(cmd))

    api = WebApi()
    job_res = api.job_start({
        "method": "updater_apply",
        "params": {
            "confirm": True,
            "target_dir": str(exe_dir),
            "asset_url": GOOD_URL,
            "expected_sha256": hashlib.sha256(body).hexdigest(),
        },
    })
    assert job_res["ok"] is True
    job_id = job_res["id"]

    progress_vals: list[float] = []
    final_poll: dict[str, Any] = {}
    for _ in range(80):
        poll = api.job_poll({"id": job_id})
        progress_vals.append(float(poll["progress"]))
        if poll["state"] != "running":
            final_poll = poll
            break
        time.sleep(0.02)

    assert final_poll.get("state") == "done", final_poll
    assert any(0.0 < prog_val < 1.0 for prog_val in progress_vals), f"Expected intermediate progress values, got {progress_vals}"
    assert launched and "/UPDATE" in launched[0] and "/RELAUNCH" in launched[0]

    # Verify cancellation stops an active download cleanly.
    cancel_job = api.job_start({
        "method": "updater_apply",
        "params": {
            "confirm": True,
            "target_dir": str(exe_dir),
            "asset_url": GOOD_URL,
            "expected_sha256": hashlib.sha256(body).hexdigest(),
        },
    })
    cancel_id = cancel_job["id"]
    time.sleep(0.04)
    api.job_cancel({"id": cancel_id})
    for _ in range(50):
        poll = api.job_poll({"id": cancel_id})
        if poll["state"] != "running":
            assert poll["state"] == "cancelled"
            break
        time.sleep(0.02)

