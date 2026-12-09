"""Tests for GUI self-updater detection, path validation, version comparison, and safety."""
from __future__ import annotations

import io
import json
import tarfile
from pathlib import Path
from typing import Any

import pytest

from app.system import updater
from app.web.api import WebApi


def test_compare_versions_handles_semver_and_prerelease() -> None:
    """Semantic versions with optional v-prefix and pre-release tags order accurately."""
    assert updater.compare_versions("v0.2.0", "0.1.0") == 1
    assert updater.compare_versions("0.1.0", "0.1.0") == 0
    assert updater.compare_versions("0.1.0-rc1", "0.1.0") == -1
    assert updater.compare_versions("1.0.0", "0.99.9") == 1


def test_inspect_install_location_and_auto_detect(tmp_path: Path) -> None:
    """Detect Windows exe, Git source, Linux binary, and reject invalid directories."""
    exe_dir = tmp_path / "win_install"
    exe_dir.mkdir()
    (exe_dir / "FOSSEverything.exe").write_bytes(b"MZ")
    exe_info = updater.inspect_install_location(str(exe_dir))
    assert exe_info["valid"] is True
    assert exe_info["kind"] == "exe"

    git_dir = tmp_path / "git_install"
    (git_dir / ".git").mkdir(parents=True)
    (git_dir / "main.py").write_text("# entry", encoding="utf-8")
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
    """check_for_updates compares GitHub release version and selects a matching asset."""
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
                "name": "FOSSEverything-linux-x86_64.tar.gz",
                "browser_download_url": "https://example.invalid/FOSSEverything-linux-x86_64.tar.gz",
                "size": 123456,
            },
        ],
    }

    class FakeResp:
        def __enter__(self) -> FakeResp:
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def read(self) -> bytes:
            return json.dumps(payload).encode("utf-8")

    monkeypatch.setattr(updater.urllib.request, "urlopen", lambda req, timeout=10.0: FakeResp())
    res = updater.check_for_updates()
    assert res["update_available"] is True
    assert res["latest_version"] == "9.9.9"
    assert res["asset_name"] != ""
    assert res["asset_url"].startswith("https://")


def test_apply_update_inno_exe_and_tar_slip_guard(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Windows EXE update targets /DIR= silently and unsafe tar archives are rejected."""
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

    # Tar-Slip safety test
    evil_tar = tmp_path / "evil.tar.gz"
    with tarfile.open(evil_tar, "w:gz") as tf:
        info = tarfile.TarInfo("../escape.txt")
        data = b"pwned"
        info.size = len(data)
        tf.addfile(info, io.BytesIO(data))
    with pytest.raises(ValueError, match="Unsafe archive member"):
        updater._safe_extract_tar_gz(evil_tar, tmp_path / "extract_target")


def test_updater_api_empty_params_are_safe() -> None:
    """Calling updater API methods without confirmation never touches network or disk."""
    api = WebApi()
    chk = api.updater_check({})
    assert chk["ok"] is True
    assert chk["skipped"] is True

    app_res = api.updater_apply({"target_dir": "sample_install_dir"})
    assert app_res["ok"] is True
    assert app_res["skipped"] is True
