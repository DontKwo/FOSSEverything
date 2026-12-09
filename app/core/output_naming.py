"""Shared output file naming schemes and collision-safe batch path resolution."""
from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

NAMING_SCHEMES: tuple[tuple[str, str], ...] = (
    ("replace_ext", "Keep name + new extension (photo.ext)"),
    ("suffix", "Add suffix (photo_suffix.ext)"),
    ("prefix", "Add prefix (prefix_photo.ext)"),
    ("prefix_suffix", "Add prefix + suffix"),
    ("sequential", "Sequential numbers (1, 2, 3...)"),
    ("prefix_sequential", "Prefix + sequential (item_1, item_2...)"),
    ("stem_sequential", "Name + sequential (photo_1, photo_2...)"),
)

_UNSAFE_FILENAME_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


def sanitize_filename_part(value: str, fallback: str = "output") -> str:
    """Strip unsafe path characters from a filename component."""
    cleaned = _UNSAFE_FILENAME_RE.sub("_", str(value or "")).strip(" .")
    return cleaned or fallback


def _format_seq(num: int, total: int, start_index: int, zero_pad: int) -> str:
    if zero_pad < 0:
        width = len(str(max(1, start_index + max(1, total) - 1)))
        return str(num).zfill(width)
    if zero_pad > 0:
        return str(num).zfill(zero_pad)
    return str(num)


def build_output_filename(
    source_path: str,
    target_ext: str,
    index: int = 0,
    total: int = 1,
    scheme: str = "replace_ext",
    prefix: str = "",
    suffix: str = "",
    start_index: int = 1,
    zero_pad: int = 0,
) -> str:
    """Compute a clean output filename for *source_path* under *scheme*."""
    src = Path(source_path)
    stem = sanitize_filename_part(src.stem, fallback="output")
    ext = str(target_ext or src.suffix).lstrip(".").lower().strip()
    ext = re.sub(r"[^a-z0-9._-]", "", ext) or "bin"

    clean_prefix = _UNSAFE_FILENAME_RE.sub("_", str(prefix or ""))
    clean_suffix = _UNSAFE_FILENAME_RE.sub("_", str(suffix or ""))
    seq_num = int(start_index) + int(index)
    seq_str = _format_seq(seq_num, max(1, int(total)), int(start_index), int(zero_pad))

    sch = str(scheme or "replace_ext").strip().lower()
    if sch == "suffix":
        eff_suffix = clean_suffix or "_out"
        base = f"{stem}{eff_suffix}"
    elif sch == "prefix":
        base = f"{clean_prefix}{stem}"
    elif sch == "prefix_suffix":
        base = f"{clean_prefix}{stem}{clean_suffix}"
    elif sch == "sequential":
        base = seq_str
    elif sch == "prefix_sequential":
        eff_prefix = clean_prefix or "item_"
        base = f"{eff_prefix}{seq_str}"
    elif sch == "stem_sequential":
        base = f"{stem}_{seq_str}"
    else:
        # "replace_ext" (default)
        base = stem

    base = sanitize_filename_part(base, fallback="output")
    return f"{base}.{ext}"


def resolve_batch_output_path(
    source_path: str,
    output_dir: str,
    target_ext: str,
    index: int = 0,
    total: int = 1,
    naming: dict[str, Any] | None = None,
    rel_dir: str = "",
    preserve_tree: bool = False,
    used_paths: set[str] | None = None,
) -> str:
    """Build a collision-free output path for a batch item inside *output_dir*."""
    cfg = naming or {}
    filename = build_output_filename(
        source_path=source_path,
        target_ext=target_ext,
        index=index,
        total=total,
        scheme=str(cfg.get("scheme", "replace_ext")),
        prefix=str(cfg.get("prefix", "")),
        suffix=str(cfg.get("suffix", "")),
        start_index=int(cfg.get("start_index", 1) or 1),
        zero_pad=int(cfg.get("zero_pad", 0) or 0),
    )

    dest_dir = Path(output_dir)
    if preserve_tree and rel_dir and str(rel_dir) not in (".", ""):
        clean_rel = Path(*[p for p in Path(rel_dir).parts if p not in ("", ".", "..")])
        dest_dir = dest_dir / clean_rel
    dest_dir.mkdir(parents=True, exist_ok=True)

    stem_part, dot_ext = os.path.splitext(filename)
    candidate = dest_dir / filename
    norm = lambda p: os.path.normcase(os.path.abspath(str(p)))

    if used_paths is not None:
        counter = 2
        while norm(candidate) in used_paths:
            candidate = dest_dir / f"{stem_part}_{counter}{dot_ext}"
            counter += 1
        used_paths.add(norm(candidate))
    return str(candidate)
