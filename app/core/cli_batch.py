"""Headless CLI batch execution entry points using feature ops."""
from __future__ import annotations

import os
import sys
from pathlib import Path


def _extract_flag_value(argv: list[str], flag: str) -> str | None:
    for idx, tok in enumerate(argv):
        if tok == flag and idx + 1 < len(argv):
            return argv[idx + 1]
        if tok.startswith(f"{flag}="):
            return tok.split("=", 1)[1]
    return None


def _positional_args(argv: list[str], value_flags: set[str]) -> list[str]:
    out: list[str] = []
    skip_next = False
    for tok in argv:
        if skip_next:
            skip_next = False
            continue
        if tok in value_flags:
            skip_next = True
            continue
        if tok.startswith("--"):
            continue
        out.append(tok)
    return out


def _exec_pdf_merge(inputs: list[str], output_arg: str | None) -> int:
    from app.features.pdf.ops import merge_pdfs  # noqa: 13

    if not output_arg or len(inputs) < 2:
        sys.stderr.write("Usage: fosseverything --pdf-merge <in1.pdf> <in2.pdf> ... --output <out.pdf>\n")
        return 2
    merge_pdfs(inputs, output_arg)
    sys.stdout.write(f"{output_arg}\n")
    return 0


def _exec_pdf_compress(argv: list[str], inputs: list[str], output_arg: str | None) -> int:
    from app.features.pdf.ops import compress_pdf  # noqa: 13

    if not output_arg or not inputs:
        sys.stderr.write("Usage: fosseverything --pdf-compress <in.pdf> --output <out.pdf> [--dpi 120] [--quality ebook]\n")
        return 2
    dpi = int(_extract_flag_value(argv, "--dpi") or "120")
    quality = _extract_flag_value(argv, "--quality") or "ebook"
    written = compress_pdf(inputs[0], output_arg, dpi=dpi, quality=quality)
    sys.stdout.write(f"{written}\n")
    return 0


def _exec_pdf_split(argv: list[str], inputs: list[str], output_arg: str | None) -> int:
    from app.features.pdf.ops import open_pdf, page_count, parse_split_ranges, split_pdf  # noqa: 13

    if not output_arg or not inputs:
        sys.stderr.write("Usage: fosseverything --pdf-split <in.pdf> --ranges <spec> --output <out_dir>\n")
        return 2
    spec = _extract_flag_value(argv, "--ranges") or "all"
    with open_pdf(inputs[0]) as doc:
        total = page_count(doc)
    ranges = parse_split_ranges(spec, total)
    files = split_pdf(inputs[0], ranges, output_arg)
    for item in files:
        sys.stdout.write(f"{item}\n")
    return 0


def _exec_convert(argv: list[str], inputs: list[str], output_arg: str | None) -> int:
    from app.features.converter.ops import convert_file  # noqa: 13

    if not output_arg or not inputs:
        sys.stderr.write("Usage: fosseverything --convert <in_file> --output <out_file>\n")
        return 2
    out_path = Path(output_arg)
    target_fmt = _extract_flag_value(argv, "--format") or out_path.suffix.lstrip(".")
    out_dir = str(out_path.parent) if str(out_path.parent) else "."
    stem = out_path.stem or None
    written = convert_file(inputs[0], out_dir, target_fmt, output_stem=stem)
    for item in written:
        sys.stdout.write(f"{item}\n")
    return 0


def _exec_metadata_strip(inputs: list[str], output_arg: str | None) -> int:
    from app.features.metadata.ops import strip_metadata  # noqa: 13

    if not output_arg or not inputs:
        sys.stderr.write("Usage: fosseverything --metadata-strip <in_file> --output <out_file>\n")
        return 2
    os.makedirs(os.path.dirname(os.path.abspath(output_arg)), exist_ok=True)
    written = strip_metadata(inputs[0], output_arg)
    sys.stdout.write(f"{written}\n")
    return 0


def run_cli_batch(argv: list[str]) -> int | None:
    """Execute headless CLI batch mode when batch subcommand/flags are given, else return None."""
    value_flags = {"--output", "-o", "--dpi", "--quality", "--ranges", "--format"}
    output_arg = _extract_flag_value(argv, "--output") or _extract_flag_value(argv, "-o")
    inputs = _positional_args(argv, value_flags)

    try:
        if "--pdf-merge" in argv:
            return _exec_pdf_merge(inputs, output_arg)
        if "--pdf-compress" in argv:
            return _exec_pdf_compress(argv, inputs, output_arg)
        if "--pdf-split" in argv:
            return _exec_pdf_split(argv, inputs, output_arg)
        if "--convert" in argv:
            return _exec_convert(argv, inputs, output_arg)
        if "--metadata-strip" in argv:
            return _exec_metadata_strip(inputs, output_arg)
    except Exception as exc:
        sys.stderr.write(f"Error: {exc}\n")
        return 1

    return None
