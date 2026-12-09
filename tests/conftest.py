"""Suite-wide isolation: tests never read or write the real user profile."""
from __future__ import annotations

from collections.abc import Iterator
import os
from pathlib import Path

import pytest

REAL_SETTINGS_DIR = Path(os.path.expanduser("~")) / ".fosseverything"


def _snapshot(directory: Path) -> dict[str, tuple[int, int]]:
    # Map each settings JSON file under directory to (size, mtime_ns).
    if not directory.is_dir():
        return {}
    state: dict[str, tuple[int, int]] = {}
    for item in sorted(directory.rglob("*.json")):
        if item.is_file():
            info = item.stat()
            state[str(item.relative_to(directory))] = (info.st_size, info.st_mtime_ns)
    return state


@pytest.fixture(scope="session", autouse=True)
def isolated_settings_dir(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Path]:
    # Point FOSS_SETTINGS_DIR at a temp folder and fail if real settings files change.
    before = _snapshot(REAL_SETTINGS_DIR)
    prior_env = os.environ.get("FOSS_SETTINGS_DIR")
    settings_dir = tmp_path_factory.mktemp("foss-settings")
    os.environ["FOSS_SETTINGS_DIR"] = str(settings_dir)
    try:
        yield settings_dir
    finally:
        if prior_env is None:
            os.environ.pop("FOSS_SETTINGS_DIR", None)
        else:
            os.environ["FOSS_SETTINGS_DIR"] = prior_env
    after = _snapshot(REAL_SETTINGS_DIR)
    assert after == before, f"Tests modified real settings files in {REAL_SETTINGS_DIR}"
