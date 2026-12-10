"""Core file operations accept folders and names with spaces, Unicode and shell characters."""
from __future__ import annotations

from pathlib import Path
import shutil

import pytest

from app.features.archive.ops import create_archive, inspect_archive_members
from app.features.converter.ops import convert_file
from app.features.image.ops import load_image, resize_image, save_image
from app.features.metadata.ops import strip_metadata
from app.features.pdf.ops import merge_pdfs, split_pdf
from app.features.renamer.ops import RenamePlan, execute_renames, preview_renames, undo_renames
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


def test_converter_keeps_original(base_fixtures: dict[str, str], hostile_dir: Path) -> None:
    photo = _copy(base_fixtures["photo.jpg"], hostile_dir, "convert ñ (1).jpg")
    original_bytes = photo.read_bytes()
    out_dir = hostile_dir / "converted & out"
    outputs = convert_file(str(photo), str(out_dir), "WEBP")
    assert outputs and all(Path(out).is_file() for out in outputs)
    assert photo.read_bytes() == original_bytes


def test_batch_renamer_preview_rename_and_undo(base_fixtures: dict[str, str], hostile_dir: Path) -> None:
    note = _copy(base_fixtures["sample.txt"], hostile_dir, "note ñ (v1).txt")
    original_bytes = note.read_bytes()
    plans = preview_renames([str(note)], "prefix_suffix", {"prefix": "pre_"})
    assert len(plans) == 1 and plans[0].error is None
    results = execute_renames(plans)
    assert results and results[0].success is True
    renamed = Path(results[0].new_path)
    assert renamed.is_file() and not note.exists()
    pairs = undo_renames([(results[0].old_path, results[0].new_path)])
    undo_plans = [
        RenamePlan(curr, Path(curr).name, Path(orig).name, orig)
        for curr, orig in pairs
    ]
    undo_results = execute_renames(undo_plans)
    assert undo_results and undo_results[0].success is True
    assert note.is_file() and note.read_bytes() == original_bytes


def test_image_studio_resize_keeps_original(base_fixtures: dict[str, str], hostile_dir: Path) -> None:
    photo = _copy(base_fixtures["sample.png"], hostile_dir, "studio ñ [crop].png")
    original_bytes = photo.read_bytes()
    out_path = hostile_dir / "studio resized #1.png"
    img = load_image(str(photo))
    resized = resize_image(img, 120, 90, keep_aspect=False)
    save_image(resized, out_path, format="PNG")
    assert out_path.is_file() and out_path.stat().st_size > 0
    assert photo.read_bytes() == original_bytes
