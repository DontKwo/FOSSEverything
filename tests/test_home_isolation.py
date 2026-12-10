"""Every per-user data path resolves inside FOSS_SETTINGS_DIR."""
from __future__ import annotations

import os
from pathlib import Path

import pytest

from app.features.data_brokers.vendor import storage as fdb_storage
from app.features.network_monitor import db as netdb
from app.features.playlist import youtube_ops
from app.features.sherlock import engine as sherlock_engine
from app.system import settings


def _inside(child: str | Path, parent: str | Path) -> bool:
    child_path = Path(child).resolve()
    parent_path = Path(parent).resolve()
    return parent_path == child_path or parent_path in child_path.parents


def test_env_override_is_active(isolated_settings_dir: Path) -> None:
    assert Path(settings.calc_settings_dir()).resolve() == isolated_settings_dir.resolve()
    assert not _inside(settings.calc_settings_dir(), Path(os.path.expanduser("~")) / ".fosseverything")


@pytest.mark.parametrize(
    "resolver",
    [
        settings.calc_settings_file,
        netdb.app_data_dir,
        netdb.db_path,
        sherlock_engine.get_cached_data_path,
        youtube_ops._youtube_token_cache_path,
        fdb_storage.home,
    ],
)
def test_data_paths_live_in_settings_dir(
    resolver: object, isolated_settings_dir: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("FDB_HOME", raising=False)
    resolved = resolver()  # type: ignore[operator]
    assert _inside(resolved, isolated_settings_dir), f"{resolved} escapes {isolated_settings_dir}"


def test_sherlock_default_report_path(isolated_settings_dir: Path) -> None:
    out = sherlock_engine.export_results("tester", [], format_type="json")
    assert _inside(out, isolated_settings_dir)


def test_settings_roundtrip_stays_isolated(isolated_settings_dir: Path) -> None:
    settings.set_setting("isolation_probe", "ñ 日本")
    assert settings.get_setting("isolation_probe") == "ñ 日本"
    assert (isolated_settings_dir / "settings.json").is_file()
    settings.reset_all_settings()
    assert settings.get_setting("isolation_probe") is None
