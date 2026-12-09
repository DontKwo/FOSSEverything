"""Core file operations accept folders and names with spaces, Unicode and shell characters."""
from __future__ import annotations

from pathlib import Path
import shutil

import pytest

from app.features.archive.ops import create_archive, inspect_archive_members
from app.features.metadata.ops import strip_metadata
from app.features.pdf.ops import merge_pdfs, split_pdf
from tests.fixtures import make_fixtures

HOSTILE_DIR_NAMES: tuple[str, ...] = (
    "dk test ñ 日本",
    "café & co (final) [v2]",
    "100% done; rm -rf #1",
    "emoji 📄 folder",
    "trailing.dots and 'quotes'",
    "русский العربية",
)


@pytest.fixture(scope="module")
def base_fixtures(tmp_path_factory: pytest.TempPathFactory) -> dict[str, str]:
    return make_fixtures(tmp_path_factory.mktemp("plain"))


@pytest.fixture(params=HOSTILE_DIR_NAMES)
def hostile_dir(request: pytest.FixtureRequest, tmp_path: Path) -> Path:
    target = tmp_path / str(request.param)
    target.mkdir()
    return target


def _copy(src: str, dest_dir: Path, new_name: str) -> Path:
    dest = dest_dir / new_name
    shutil.copyfile(src, dest)
    return dest


def test_pdf_merge_and_split(base_fixtures: dict[str, str], hostile_dir: Path) -> None:
    first = _copy(base_fixtures["sample.pdf"], hostile_dir, "a é (1).pdf")
    second = _copy(base_fixtures["sample.pdf"], hostile_dir, "b #2 日.pdf")
    merged = hostile_dir / "merged out.pdf"
    merge_pdfs([str(first), str(second)], str(merged))
    assert merged.is_file() and merged.stat().st_size > 0
    parts = split_pdf(str(merged), [(1, 1)], str(hostile_dir))
    assert parts and all(Path(part).is_file() for part in parts)
    assert first.is_file() and second.is_file()


def test_metadata_strip_keeps_original(base_fixtures: dict[str, str], hostile_dir: Path) -> None:
    photo = _copy(base_fixtures["photo.jpg"], hostile_dir, "photo ñ (copy).jpg")
    original_bytes = photo.read_bytes()
    cleaned = hostile_dir / "photo clean.jpg"
    strip_metadata(str(photo), str(cleaned))
    assert cleaned.is_file() and cleaned.stat().st_size > 0
    assert photo.read_bytes() == original_bytes


def test_archive_roundtrip_lists_members(base_fixtures: dict[str, str], hostile_dir: Path) -> None:
    source = hostile_dir / "to zip ü"
    source.mkdir()
    _copy(base_fixtures["sample.txt"], source, "note 日本.txt")
    _copy(base_fixtures["sample.png"], source, "image & more.png")
    archive_path = hostile_dir / "bundle ñ.zip"
    create_archive(str(source), str(archive_path))
    members = inspect_archive_members(str(archive_path))
    assert len([m for m in members if not str(m.get("name", "")).endswith("/")]) >= 2
