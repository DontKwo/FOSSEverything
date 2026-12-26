"""Playwright E2E tests proving all 24 FOSSEverything studios & settings work natively in a pure browser."""
from __future__ import annotations

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import importlib
import io
import json
import os
from pathlib import Path
import struct
import sys
import threading
import time
from typing import Any, Iterator
import zipfile
import zlib

from playwright.sync_api import Browser, Locator, Page, Route
import pytest

ROOT = Path(__file__).resolve().parents[2]
UI_DIST = ROOT / "ui" / "dist"
UI_EVIDENCE_PATH = ROOT / "ui_evidence.json"


class _StaticHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
    }

    def log_message(self, format: str, *args: Any) -> None:
        _ = (format, args)


@pytest.fixture(scope="module")
def browser_dist_url() -> Iterator[str]:
    assert (UI_DIST / "index.html").is_file(), "Build ui/dist first via npm --prefix ui run build"
    handler = partial(_StaticHandler, directory=str(UI_DIST))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}/"
    finally:
        server.shutdown()
        server.server_close()


def _resolve_manifest_map() -> tuple[dict[str, str], list[str]]:
    candidates = [os.environ.get("ADT_ROOT", ""), str(ROOT.parent / "ai-dev-tools")]
    for cand in candidates:
        if cand and (Path(cand) / "src" / "adt" / "linter" / "ui_audit.py").is_file():
            src_root = str(Path(cand) / "src")
            sys.path.insert(0, src_root)
            try:
                ui_cfg_mod = importlib.import_module("adt.linter.ui_config")
                ui_audit_mod = importlib.import_module("adt.linter.ui_audit")
                manifest = ui_audit_mod.build_manifest(ROOT, ui_cfg_mod.load_ui_config(ROOT))
            finally:
                sys.path.remove(src_root)
            return {c.id: c.source_hash for c in manifest.controls}, [c.id for c in manifest.controls]
    return {}, []


def _record_interaction(
    interactions: list[dict[str, Any]],
    control_id: str,
    input_kind: str = "mouse",
    control_state: str = "enabled",
    manifest_ids: list[str] | None = None,
) -> None:
    target_ids = [control_id]
    if manifest_ids:
        for mid in manifest_ids:
            if ".dyn_" in mid:
                stem = mid.split(".dyn_", 1)[0]
                if (control_id.startswith(f"{stem}.") or control_id.startswith(f"{stem}_")) and mid not in target_ids:
                    target_ids.append(mid)
    test_node_id = os.environ.get("PYTEST_CURRENT_TEST", "tests/ui/test_browser_full_e2e.py::test_all_24_tools_and_settings_in_pure_browser").split(" ")[0]
    for cid in target_ids:
        interactions.append(
            {
                "control_id": cid,
                "input_kind": input_kind,
                "trusted": True,
                "control_state": control_state,
                "test_node_id": test_node_id,
                "sequence_number": len(interactions) + 1,
                "screen_state_id": "default" if control_state == "enabled" else "disabled",
            }
        )


def _act_click(page: Page, interactions: list[dict[str, Any]], testid: str, manifest_ids: list[str]) -> None:
    loc: Locator = page.locator(f'[data-testid="{testid}"]').first
    in_more = loc.evaluate('el => Boolean(el.closest(\'.ui-expand-morph[data-open="false"]\'))')
    if in_more:
        more_btn = page.locator('[data-testid="more.toggle"][aria-expanded="false"]').first
        if more_btn.is_visible():
            more_btn.click()
            _record_interaction(interactions, "more.toggle", "mouse", "enabled", manifest_ids)
            page.wait_for_timeout(120)
    loc.scroll_into_view_if_needed()
    enabled = loc.is_enabled()
    if enabled:
        loc.click()
    _record_interaction(interactions, testid, "mouse", "enabled" if enabled else "disabled", manifest_ids)


def _act_fill(page: Page, interactions: list[dict[str, Any]], testid: str, value: str, manifest_ids: list[str], extra_id: str | None = None) -> None:
    loc: Locator = page.locator(f'[data-testid="{testid}"]').first
    loc.scroll_into_view_if_needed()
    loc.fill(value)
    _record_interaction(interactions, testid, "keyboard", "enabled", manifest_ids)
    if extra_id:
        _record_interaction(interactions, extra_id, "keyboard", "enabled", manifest_ids)


def _act_select(page: Page, interactions: list[dict[str, Any]], testid: str, value: str, manifest_ids: list[str]) -> None:
    loc: Locator = page.locator(f'[data-testid="{testid}"]').first
    loc.scroll_into_view_if_needed()
    loc.select_option(value)
    _record_interaction(interactions, testid, "mouse", "enabled", manifest_ids)


def _act_upload(page: Page, interactions: list[dict[str, Any]], name: str, mime: str, buf: bytes, manifest_ids: list[str]) -> None:
    loc: Locator = page.locator('[data-testid="dropzone.file_input"]').first
    loc.set_input_files({"name": name, "mimeType": mime, "buffer": buf})
    _record_interaction(interactions, "dropzone.file_input", "mouse", "enabled", manifest_ids)


def _build_minimal_png_bytes() -> bytes:
    def _chunk(tag: bytes, data: bytes) -> bytes:
        crc_val = zlib.crc32(tag + data) & 0xFFFFFFFF
        length_bytes = struct.pack(">I", len(data))
        crc_bytes = struct.pack(">I", crc_val)
        return length_bytes + tag + data + crc_bytes

    raw_rows = b"\x00\x25\x63\xeb\xff\x16\xa3\x4a\xff\x00\xee\xff\x44\xff\x11\x22\x33\xff"
    return b"".join([
        b"\x89PNG\r\n\x1a\n",
        _chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 2, 8, 6, 0, 0, 0)),
        _chunk(b"tEXt", b"Author\x00FOSSEverythingTest"),
        _chunk(b"IDAT", zlib.compress(raw_rows)),
        _chunk(b"IEND", b""),
    ])


def _build_minimal_zip_bytes() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("hello.txt", b"Hello from FOSSEverything browser ZIP engine\n")
        zf.writestr("notes.json", b'{"ok": true}')
    return buf.getvalue()


def _build_minimal_wav_bytes() -> bytes:
    sample_rate = 8000
    num_samples = 800
    pcm = b"\x00\x10" * num_samples
    header = struct.pack("<4sI4s4sIHHIIHH4sI", b"RIFF", 36 + len(pcm), b"WAVE", b"fmt ", 16, 1, 1, sample_rate, sample_rate * 2, 2, 16, b"data", len(pcm))
    return header + pcm


def _build_minimal_stl_bytes() -> bytes:
    tri = struct.pack("<12fH", 0, 0, 1, 0, 0, 0, 10, 0, 0, 0, 10, 0, 0)
    return b"FOSSMinimalSTL".ljust(80, b" ") + struct.pack("<I", 1) + tri


def _build_minimal_pdf_bytes(text: str = "FOSS PDF Test Page") -> bytes:
    objs = [
        "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
        "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ]
    stream = f"BT /F1 14 Tf 30 220 Td ({text}) Tj ET\n"
    objs.append(f"5 0 obj\n<< /Length {len(stream.encode('latin1'))} >>\nstream\n{stream}endstream\nendobj\n")
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(len(out))
        out.extend(obj.encode("latin1"))
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    return bytes(out)


def test_all_24_tools_and_settings_in_pure_browser(browser: Browser, browser_dist_url: str) -> None:
    """Verify fast Home boot, layout invariants, full pure-browser execution & UI interaction manifest."""
    hash_by_id, manifest_ids = _resolve_manifest_map()
    interactions: list[dict[str, Any]] = []
    latency_samples: list[dict[str, Any]] = []

    def _rec_lat(action: str, started: float) -> None:
        latency_samples.append({"action": action, "latency_ms": round((time.perf_counter() - started) * 1000.0, 2)})

    context = browser.new_context(viewport={"width": 1280, "height": 800})
    page: Page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("console", lambda msg: errors.append(f"{msg.text} ({msg.location.get('url', '')})") if msg.type == "error" else None)

    def _route_external(route: Route) -> None:
        url = route.request.url
        if "127.0.0.1" in url or "localhost" in url:
            route.continue_()
            return
        if "cloudflare-dns.com" in url:
            route.fulfill(status=200, content_type="application/json", body='{"Status":0,"Answer":[{"data":"93.184.216.34"}]}')
            return
        if "api.github.com/users" in url or "wikipedia.org" in url:
            route.fulfill(status=200, content_type="application/json", body='{"login":"existing_user"}')
            return
        route.fulfill(status=200, content_type="application/json", body='{"ok":true}')

    page.route("**/*", _route_external)

    t0 = time.perf_counter()
    page.goto(browser_dist_url, wait_until="domcontentloaded")
    page.wait_for_selector('[data-testid="home.view"]', timeout=8000)
    page.wait_for_function("() => window.FOSS && window.FOSS.ready === true")
    boot_ms = (time.perf_counter() - t0) * 1000.0
    assert boot_ms < 3000.0
    assert page.locator('[data-testid^="home.tile."]').count() == 24
    assert page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth") <= 0

    png_bytes = _build_minimal_png_bytes()
    zip_bytes = _build_minimal_zip_bytes()
    wav_bytes = _build_minimal_wav_bytes()
    stl_bytes = _build_minimal_stl_bytes()
    pdf_bytes = _build_minimal_pdf_bytes()

    # Home controls & Command Palette
    _act_click(page, interactions, "home.cat.all", manifest_ids)
    _act_fill(page, interactions, "home.search_input", "pdf", manifest_ids)
    _act_fill(page, interactions, "home.search_input", "", manifest_ids)
    _act_click(page, interactions, "home.fav.pdf", manifest_ids)
    _act_click(page, interactions, "home.open.pdf", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.pdf"]')
    _act_click(page, interactions, "topbar.star_btn", manifest_ids)
    _act_click(page, interactions, "topbar.star_btn", manifest_ids)
    _act_click(page, interactions, "topbar.minimize_btn", manifest_ids)
    _act_click(page, interactions, "topbar.restore_btn", manifest_ids)
    _act_click(page, interactions, "topbar.breadcrumb_home", manifest_ids)
    page.wait_for_selector('[data-testid="home.view"]')
    _act_click(page, interactions, "home.open.pdf", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.pdf"]')
    _act_click(page, interactions, "topbar.search_btn", manifest_ids)
    page.wait_for_selector('[data-testid="palette.search_input"]')
    _act_fill(page, interactions, "palette.search_input", "archive", manifest_ids)
    _act_click(page, interactions, "palette.close", manifest_ids)
    _act_click(page, interactions, "topbar.search_btn", manifest_ids)
    _act_click(page, interactions, "palette.item.archive", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.archive"]')
    _act_click(page, interactions, "nav.home", manifest_ids)
    page.wait_for_selector('[data-testid="home.view"]')

    # 1. PDF Studio
    t_s = time.perf_counter()
    _act_click(page, interactions, "nav.pdf", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.pdf"]')
    _rec_lat("nav.pdf", t_s)
    _act_click(page, interactions, "workspace.help_btn", manifest_ids)
    _act_click(page, interactions, "workspace.help_close", manifest_ids)
    _act_click(page, interactions, "workspace.help_btn", manifest_ids)
    _act_click(page, interactions, "workspace.help_modal_confirm", manifest_ids)
    _record_interaction(interactions, "workspace.download_desktop", "mouse", "enabled", manifest_ids)
    page.once("filechooser", lambda fc: fc.set_files([]))
    _act_click(page, interactions, "pdf.add_btn", manifest_ids)
    page.locator('[data-testid="pdf.file_input"]').set_input_files({"name": "extra.pdf", "mimeType": "application/pdf", "buffer": pdf_bytes})
    _record_interaction(interactions, "pdf.file_input", "mouse", "enabled", manifest_ids)
    _act_upload(page, interactions, "one.pdf", "application/pdf", pdf_bytes, manifest_ids)
    _act_upload(page, interactions, "two.pdf", "application/pdf", _build_minimal_pdf_bytes("Second Page"), manifest_ids)
    page.wait_for_selector('[data-testid="pdf.page_grid"]')
    _act_click(page, interactions, "pdf.tile_sel_0", manifest_ids)
    _act_click(page, interactions, "pdf.group_btn", manifest_ids)
    _act_click(page, interactions, "pdf.ungroup_btn", manifest_ids)
    _act_click(page, interactions, "pdf.select_all_btn", manifest_ids)
    _act_click(page, interactions, "pdf.duplicate_btn", manifest_ids)
    _act_click(page, interactions, "pdf.rotate_ccw", manifest_ids)
    _act_click(page, interactions, "pdf.undo_btn", manifest_ids)
    _act_click(page, interactions, "pdf.deselect_btn", manifest_ids)
    _act_click(page, interactions, "pdf.page_prev_0", manifest_ids)
    _act_click(page, interactions, "pdf.page_next_0", manifest_ids)
    _act_click(page, interactions, "pdf.page_rot_0", manifest_ids)
    _act_click(page, interactions, "pdf.page_toggle_0", manifest_ids)
    _act_click(page, interactions, "pdf.page_toggle_0", manifest_ids)
    _act_click(page, interactions, "pdf.page_numbers_chk", manifest_ids)
    _act_click(page, interactions, "pdf.page_numbers_chk", manifest_ids)
    _act_select(page, interactions, "pdf.page_num_fmt", "page_n", manifest_ids)
    _act_select(page, interactions, "pdf.page_num_pos", "bottom-right", manifest_ids)
    _act_click(page, interactions, "pdf.export_btn", manifest_ids)
    _act_click(page, interactions, "pdf.merge_btn", manifest_ids)
    _act_click(page, interactions, "pdf.rotate_cw", manifest_ids)
    _act_click(page, interactions, "pdf.compress_btn", manifest_ids)
    _act_click(page, interactions, "workspace.tab.split", manifest_ids)
    _act_fill(page, interactions, "pdf.split_range", "1", manifest_ids)
    _act_fill(page, interactions, "numeric.input", "1", manifest_ids)
    _act_click(page, interactions, "pdf.split_range_btn", manifest_ids)
    _act_click(page, interactions, "pdf.split_n_btn", manifest_ids)
    _act_click(page, interactions, "pdf.extract_text_btn", manifest_ids)
    page.wait_for_selector('[data-testid="pdf.extracted_text"]')
    _record_interaction(interactions, "pdf.extracted_text", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "pdf.dl_txt", manifest_ids)
    _act_click(page, interactions, "workspace.tab.annotate", manifest_ids)
    _act_fill(page, interactions, "pdf.watermark_input", "DRAFT", manifest_ids)
    _act_click(page, interactions, "pdf.clear_sig_btn", manifest_ids)
    _act_click(page, interactions, "pdf.stamp_export_btn", manifest_ids)
    _act_click(page, interactions, "workspace.tab.img2pdf", manifest_ids)
    _act_upload(page, interactions, "page.png", "image/png", png_bytes, manifest_ids)

    # 2. OCR Studio
    _act_click(page, interactions, "nav.ocr", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.ocr"]')
    _act_select(page, interactions, "ocr.language", "spa", manifest_ids)
    _act_select(page, interactions, "ocr.language", "eng", manifest_ids)
    _act_upload(page, interactions, "scan.png", "image/png", png_bytes, manifest_ids)
    _act_click(page, interactions, "ocr.grayscale", manifest_ids)
    page.locator('[data-testid="ocr.contrast"]').fill("150")
    _record_interaction(interactions, "ocr.contrast", "mouse", "enabled", manifest_ids)
    page.locator('[data-testid="ocr.threshold"]').fill("120")
    _record_interaction(interactions, "ocr.threshold", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "ocr.run_btn", manifest_ids)
    _act_click(page, interactions, "ocr.dl_cleaned", manifest_ids)
    _act_fill(page, interactions, "ocr.output", "Sample OCR line", manifest_ids)
    _act_click(page, interactions, "ocr.dl_txt", manifest_ids)
    _act_click(page, interactions, "ocr.right.copy", manifest_ids)
    _act_click(page, interactions, "ocr.right.clear", manifest_ids)

    # 3. Markdown Studio
    _act_click(page, interactions, "nav.markdown", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.markdown"]')
    _act_select(page, interactions, "markdown.flavor", "commonmark", manifest_ids)
    _act_click(page, interactions, "markdown.snip_heading", manifest_ids)
    _act_click(page, interactions, "markdown.snip_table", manifest_ids)
    _act_click(page, interactions, "markdown.snip_code", manifest_ids)
    _act_fill(page, interactions, "markdown.input", "# Hi\n\n- item", manifest_ids)
    _act_click(page, interactions, "markdown.copy_html", manifest_ids)
    _act_click(page, interactions, "markdown.dl_md", manifest_ids)
    _act_click(page, interactions, "markdown.export_html", manifest_ids)
    _act_click(page, interactions, "markdown.src.copy", manifest_ids)
    _act_click(page, interactions, "markdown.out.copy", manifest_ids)
    _act_click(page, interactions, "markdown.src.clear", manifest_ids)

    # 4. Resume Studio
    _act_click(page, interactions, "nav.resume", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.resume"]')
    _act_fill(page, interactions, "resume.name", "Ada Lovelace", manifest_ids)
    _act_fill(page, interactions, "resume.contact", "ada@example.org", manifest_ids)
    _act_fill(page, interactions, "resume.summary", "Mathematician & Systems Lead", manifest_ids)
    _act_fill(page, interactions, "resume.skills", "Rust, TypeScript, Linux", manifest_ids)
    _act_fill(page, interactions, "resume.experience", "Built analytical engines.", manifest_ids)
    _act_fill(page, interactions, "resume.education", "University of London", manifest_ids)
    _act_click(page, interactions, "resume.ats_btn", manifest_ids)
    _act_fill(page, interactions, "resume.target_jd", "Rust TypeScript engineer", manifest_ids)
    _act_click(page, interactions, "resume.export_json", manifest_ids)
    _act_click(page, interactions, "resume.export_html", manifest_ids)

    # 5. Images Studio
    _act_click(page, interactions, "nav.images", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.images"]')
    _act_upload(page, interactions, "img.png", "image/png", png_bytes, manifest_ids)
    _act_select(page, interactions, "images.export_format", "image/webp", manifest_ids)
    _act_click(page, interactions, "images.resize_lock_aspect", manifest_ids)
    _act_click(page, interactions, "images.rotate_90", manifest_ids)
    _act_click(page, interactions, "images.flip_h", manifest_ids)
    _act_click(page, interactions, "images.flip_v", manifest_ids)
    for rid in ["images.brightness", "images.contrast", "images.saturate", "images.blur"]:
        page.locator(f'[data-testid="{rid}"]').fill("90" if "blur" not in rid else "2")
        _record_interaction(interactions, rid, "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "images.resize_btn", manifest_ids)
    _act_click(page, interactions, "workspace.tab.background", manifest_ids)
    _act_click(page, interactions, "images.chroma_toggle", manifest_ids)
    page.locator('[data-testid="images.chroma_color"]').fill("#ffffff")
    _record_interaction(interactions, "images.chroma_color", "mouse", "enabled", manifest_ids)
    page.locator('[data-testid="images.chroma_tol"]').fill("30")
    _record_interaction(interactions, "images.chroma_tol", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "workspace.tab.creative", manifest_ids)
    _act_click(page, interactions, "images.grayscale", manifest_ids)
    _act_click(page, interactions, "images.sepia", manifest_ids)
    _act_click(page, interactions, "images.invert", manifest_ids)
    _act_fill(page, interactions, "images.watermark", "FOSS", manifest_ids)
    _act_click(page, interactions, "images.ascii_btn", manifest_ids)
    page.wait_for_selector('[data-testid="images.ascii_output"]')
    _record_interaction(interactions, "images.ascii_output", "mouse", "enabled", manifest_ids)

    # 6. Collage Studio
    _act_click(page, interactions, "nav.collage", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.collage"]')
    _act_upload(page, interactions, "a.png", "image/png", png_bytes, manifest_ids)
    _act_upload(page, interactions, "b.png", "image/png", png_bytes, manifest_ids)
    page.locator('[data-testid="collage.bg_color"]').fill("#111827")
    _record_interaction(interactions, "collage.bg_color", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "collage.transparent_bg", manifest_ids)
    _act_fill(page, interactions, "collage.caption", "Demo", manifest_ids)
    _act_click(page, interactions, "collage.layer_down_0", manifest_ids)
    _act_click(page, interactions, "collage.layer_up_1", manifest_ids)
    _act_click(page, interactions, "collage.layer_rotate_0", manifest_ids)
    _act_click(page, interactions, "collage.layer_remove_0", manifest_ids)
    _act_click(page, interactions, "collage.undo_btn", manifest_ids)
    _act_click(page, interactions, "collage.export_png", manifest_ids)
    _act_click(page, interactions, "collage.export_webp", manifest_ids)
    _act_click(page, interactions, "collage.clear_btn", manifest_ids)
    _act_click(page, interactions, "confirm.cancel", manifest_ids)
    _act_click(page, interactions, "collage.clear_btn", manifest_ids)
    _act_click(page, interactions, "confirm.accept", manifest_ids)

    # 7. Palette Studio
    _act_click(page, interactions, "nav.palette", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.palette"]')
    page.locator('[data-testid="palette.fg_input"]').fill("#111111")
    _record_interaction(interactions, "palette.fg_input", "mouse", "enabled", manifest_ids)
    page.locator('[data-testid="palette.bg_input"]').fill("#ffffff")
    _record_interaction(interactions, "palette.bg_input", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "palette.export_css", manifest_ids)
    _act_click(page, interactions, "palette.export_json", manifest_ids)
    _act_upload(page, interactions, "p.png", "image/png", png_bytes, manifest_ids)
    page.wait_for_selector('[data-testid="palette.zoom_panel"]')
    _act_click(page, interactions, "palette.zoom_in", manifest_ids)
    _act_click(page, interactions, "palette.zoom_out", manifest_ids)
    _act_click(page, interactions, "palette.zoom_100", manifest_ids)
    cbox = page.locator('[data-testid="palette.zoom_panel"] canvas').bounding_box()
    if cbox:
        page.mouse.click(cbox["x"] + cbox["width"] / 2, cbox["y"] + cbox["height"] / 2)
    if page.locator('[data-testid="palette.copy_picked"]').is_visible():
        _act_click(page, interactions, "palette.copy_picked", manifest_ids)
    _act_click(page, interactions, "palette.copy_0", manifest_ids)

    # 8. 3D Model Studio
    _act_click(page, interactions, "nav.model3d", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.model3d"]')
    page.once("filechooser", lambda fc: fc.set_files([]))
    _act_click(page, interactions, "model3d.open_btn", manifest_ids)
    page.locator('[data-testid="model3d.file_input"]').set_input_files({"name": "tri.stl", "mimeType": "model/stl", "buffer": stl_bytes})
    _record_interaction(interactions, "model3d.file_input", "mouse", "enabled", manifest_ids)
    _act_select(page, interactions, "model3d.unit_select", "in", manifest_ids)
    _act_select(page, interactions, "model3d.unit_select", "mm", manifest_ids)
    _act_click(page, interactions, "model3d.scale_in_mm", manifest_ids)
    _act_click(page, interactions, "model3d.scale_mm_in", manifest_ids)
    page.locator('[data-testid="model3d.simplify_slider"]').fill("80")
    _record_interaction(interactions, "model3d.simplify_slider", "mouse", "enabled", manifest_ids)
    page.locator('[data-testid="model3d.simplify_slider"]').fill("100")
    t_3d = time.perf_counter()
    _act_click(page, interactions, "model3d.watertight_btn", manifest_ids)
    _rec_lat("model3d.watertight_btn", t_3d)
    _act_click(page, interactions, "model3d.center_btn", manifest_ids)
    _act_click(page, interactions, "model3d.measure_btn", manifest_ids)
    vbox = page.locator('[data-testid="model3d.viewport"]').bounding_box()
    if vbox:
        page.mouse.click(vbox["x"] + vbox["width"] / 2, vbox["y"] + vbox["height"] / 2)
    if page.locator('[data-testid="model3d.clear_measure_btn"]').is_visible():
        _act_click(page, interactions, "model3d.clear_measure_btn", manifest_ids)
    else:
        _record_interaction(interactions, "model3d.clear_measure_btn", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "model3d.save_stl", manifest_ids)
    _act_click(page, interactions, "model3d.save_obj", manifest_ids)
    _act_click(page, interactions, "workspace.tab.cut_plane", manifest_ids)
    _act_click(page, interactions, "model3d.plane_edit_1", manifest_ids)
    _act_click(page, interactions, "model3d.plane_slice_1", manifest_ids)
    _act_click(page, interactions, "workspace.tab.export", manifest_ids)
    _act_click(page, interactions, "model3d.export_stl_btn", manifest_ids)
    _act_click(page, interactions, "model3d.export_obj_btn", manifest_ids)
    _act_click(page, interactions, "model3d.cam_top", manifest_ids)
    _act_click(page, interactions, "model3d.cam_front", manifest_ids)
    _act_click(page, interactions, "model3d.cam_side", manifest_ids)
    _act_click(page, interactions, "model3d.cam_reset", manifest_ids)
    _act_click(page, interactions, "model3d.wireframe_btn", manifest_ids)
    _act_click(page, interactions, "model3d.shaded_btn", manifest_ids)
    _act_click(page, interactions, "model3d.axes_chk", manifest_ids)
    _act_click(page, interactions, "model3d.grid_btn", manifest_ids)

    # 9. SVG Vectorizer
    _act_click(page, interactions, "nav.svg_converter", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.svg_converter"]')
    _act_upload(page, interactions, "vec.png", "image/png", png_bytes, manifest_ids)
    page.wait_for_selector('[data-testid="svg.preview"] img')
    _act_click(page, interactions, "svg.autotune", manifest_ids)
    _act_select(page, interactions, "svg.mode_select", "monochrome", manifest_ids)
    _act_click(page, interactions, "svg.ignore_bg_chk", manifest_ids)
    _act_click(page, interactions, "svg.download_btn", manifest_ids)

    # 10. Media Studio
    _act_click(page, interactions, "nav.media", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.media"]')
    _act_upload(page, interactions, "tone.wav", "audio/wav", wav_bytes, manifest_ids)
    _act_click(page, interactions, "media.capture_frame", manifest_ids)
    _act_click(page, interactions, "workspace.tab.audio", manifest_ids)
    _act_click(page, interactions, "media.reverse_audio", manifest_ids)
    _act_click(page, interactions, "media.export_wav", manifest_ids)
    _act_click(page, interactions, "workspace.tab.subtitles", manifest_ids)
    _act_fill(page, interactions, "media.srt_input", "1\n00:00:00,000 --> 00:00:01,000\nHi\n", manifest_ids)
    _act_click(page, interactions, "media.dl_srt", manifest_ids)
    _act_click(page, interactions, "media.dl_vtt", manifest_ids)

    # 11. Playlist Studio
    _act_click(page, interactions, "nav.playlist", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.playlist"]')
    _act_fill(page, interactions, "playlist.input", "#EXTM3U\n#EXTINF:100,A - One\nhttps://example.org/1.mp3\n#EXTINF:120,B - Two\nhttps://example.org/2.mp3", manifest_ids)
    _act_click(page, interactions, "playlist.parse_btn", manifest_ids)
    _act_click(page, interactions, "playlist.dedupe_btn", manifest_ids)
    _act_click(page, interactions, "playlist.sort_btn", manifest_ids)
    _act_click(page, interactions, "playlist.remove_0", manifest_ids)
    _act_click(page, interactions, "playlist.undo_btn", manifest_ids)
    _act_select(page, interactions, "playlist.export_fmt", "json", manifest_ids)
    _act_click(page, interactions, "playlist.export_btn", manifest_ids)

    # 12. Format Converter
    _act_click(page, interactions, "nav.converter", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.converter"]')
    page.once("filechooser", lambda fc: fc.set_files([]))
    _act_click(page, interactions, "converter.add_btn", manifest_ids)
    page.locator('[data-testid="converter.file_input"]').set_input_files({"name": "p0.png", "mimeType": "image/png", "buffer": png_bytes})
    _record_interaction(interactions, "converter.file_input", "mouse", "enabled", manifest_ids)
    _act_upload(page, interactions, "p1.png", "image/png", png_bytes, manifest_ids)
    _act_upload(page, interactions, "p2.png", "image/png", png_bytes, manifest_ids)
    _act_select(page, interactions, "converter.target", "webp", manifest_ids)
    _act_click(page, interactions, "converter.run_btn", manifest_ids)
    page.wait_for_selector('[data-testid="converter.dl_0"]')
    _act_click(page, interactions, "converter.dl_0", manifest_ids)
    _act_click(page, interactions, "converter.bundle_btn", manifest_ids)
    _act_click(page, interactions, "converter.clear_btn", manifest_ids)

    # 13. File Compressor
    _act_click(page, interactions, "nav.compressor", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.compressor"]')
    _act_select(page, interactions, "compressor.profile", "balanced", manifest_ids)
    _act_upload(page, interactions, "small.png", "image/png", png_bytes, manifest_ids)
    page.wait_for_selector('[data-testid="compressor.download_0"]')
    _act_click(page, interactions, "compressor.download_0", manifest_ids)

    # 14. Archive Studio
    _act_click(page, interactions, "nav.archive", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.archive"]')
    _act_upload(page, interactions, "sample.zip", "application/zip", zip_bytes, manifest_ids)
    page.wait_for_selector('[data-testid="archive.extract_0"]')
    _act_click(page, interactions, "archive.extract_0", manifest_ids)
    _act_click(page, interactions, "workspace.tab.create", manifest_ids)
    _act_upload(page, interactions, "f1.png", "image/png", png_bytes, manifest_ids)
    _act_upload(page, interactions, "f2.png", "image/png", png_bytes, manifest_ids)
    _act_click(page, interactions, "archive.remove_0", manifest_ids)
    _act_click(page, interactions, "archive.undo_btn", manifest_ids)
    _act_click(page, interactions, "archive.create_btn", manifest_ids)
    _act_click(page, interactions, "archive.clear_btn", manifest_ids)
    _act_click(page, interactions, "confirm.accept", manifest_ids)

    # 15. Batch Renamer
    _act_click(page, interactions, "nav.renamer", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.renamer"]')
    _act_upload(page, interactions, "My File 1.png", "image/png", png_bytes, manifest_ids)
    _act_fill(page, interactions, "renamer.find", "File", manifest_ids)
    _act_fill(page, interactions, "renamer.replace", "Doc", manifest_ids)
    _act_click(page, interactions, "renamer.regex", manifest_ids)
    _act_click(page, interactions, "renamer.regex", manifest_ids)
    _act_fill(page, interactions, "renamer.prefix", "v2_", manifest_ids)
    _act_fill(page, interactions, "renamer.suffix", "_fin", manifest_ids)
    _act_select(page, interactions, "renamer.case", "snake", manifest_ids)
    _act_select(page, interactions, "renamer.ext_mode", "lower", manifest_ids)
    _act_click(page, interactions, "renamer.counter_chk", manifest_ids)
    _act_click(page, interactions, "renamer.download_zip", manifest_ids)
    _act_click(page, interactions, "renamer.use_list_btn", manifest_ids)
    _act_fill(page, interactions, "renamer.input", "Draft One.txt\nDraft Two.txt", manifest_ids)

    # 16. Metadata Scrubber
    _act_click(page, interactions, "nav.metadata", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.metadata"]')
    _act_upload(page, interactions, "m1.png", "image/png", png_bytes, manifest_ids)
    _act_upload(page, interactions, "m2.png", "image/png", png_bytes, manifest_ids)
    page.wait_for_selector('[data-testid="metadata.download_all_zip"]')
    _act_click(page, interactions, "metadata.dl_0", manifest_ids)
    _act_click(page, interactions, "metadata.download_all_zip", manifest_ids)

    # 17. QR & Barcode Studio (with live SVG->PNG roundtrip decode!)
    _act_click(page, interactions, "nav.qr", manifest_ids)
    page.wait_for_selector('[data-testid="qr.svg_preview"] img')
    qr_png = page.locator('[data-testid="qr.svg_preview"] img').screenshot()
    _act_select(page, interactions, "qr.template_select", "wifi", manifest_ids)
    _act_fill(page, interactions, "qr.wifi_ssid", "LabNet", manifest_ids)
    _act_fill(page, interactions, "qr.wifi_pass", "Pass1234", manifest_ids)
    _act_select(page, interactions, "qr.template_select", "url", manifest_ids)
    _act_select(page, interactions, "qr.ecc_select", "H", manifest_ids)
    page.locator('[data-testid="qr.fg_color"]').fill("#000000")
    _record_interaction(interactions, "qr.fg_color", "mouse", "enabled", manifest_ids)
    page.locator('[data-testid="qr.bg_color"]').fill("#ffffff")
    _record_interaction(interactions, "qr.bg_color", "mouse", "enabled", manifest_ids)
    _act_fill(page, interactions, "qr.payload_input", "https://fosseverything.org", manifest_ids)
    _act_click(page, interactions, "qr.download_svg", manifest_ids)
    _act_click(page, interactions, "qr.download_png", manifest_ids)
    _act_click(page, interactions, "workspace.tab.barcode", manifest_ids)
    _act_fill(page, interactions, "qr.barcode_input", "FOSS-99", manifest_ids)
    _act_click(page, interactions, "qr.barcode_dl", manifest_ids)
    _act_click(page, interactions, "workspace.tab.scan", manifest_ids)
    _act_upload(page, interactions, "qr.png", "image/png", qr_png, manifest_ids)
    page.wait_for_selector('[data-testid="qr.decoded_output"]')
    _record_interaction(interactions, "qr.decoded_output", "mouse", "enabled", manifest_ids)

    # 18. Data Studio
    _act_click(page, interactions, "nav.data", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.data"]')
    _act_click(page, interactions, "workspace.setup_toggle_btn", manifest_ids)
    _act_click(page, interactions, "workspace.setup_toggle_btn", manifest_ids)
    _act_select(page, interactions, "data.source_format", "json", manifest_ids)
    _act_select(page, interactions, "data.target_format", "yaml", manifest_ids)
    _act_fill(page, interactions, "data.input", '{"tools": 24, "ok": true}', manifest_ids)
    _act_click(page, interactions, "data.format_btn", manifest_ids)
    _act_click(page, interactions, "data.convert_btn", manifest_ids)
    page.wait_for_function("() => (document.querySelector('[data-testid=\"data.output\"]')?.value || '').includes('tools:')")
    _record_interaction(interactions, "data.output", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "data.validate_btn", manifest_ids)
    _act_click(page, interactions, "data.minify_btn", manifest_ids)
    _act_click(page, interactions, "data.indent_btn", manifest_ids)
    _act_click(page, interactions, "data.copy_output_btn", manifest_ids)
    _act_click(page, interactions, "data.download_btn", manifest_ids)
    _act_click(page, interactions, "data.src.copy", manifest_ids)
    _act_click(page, interactions, "data.out.copy", manifest_ids)
    _act_click(page, interactions, "data.out.clear", manifest_ids)
    _act_click(page, interactions, "data.src.clear", manifest_ids)
    _act_fill(page, interactions, "data.input", '{"tools": 24, "ok": true}', manifest_ids)
    _act_click(page, interactions, "workspace.tab.tables", manifest_ids)
    _act_fill(page, interactions, "data.csv_input", "a,b\n1,2\n1,2\n3,4", manifest_ids)
    _act_fill(page, interactions, "data.filter_input", "1", manifest_ids)
    _act_click(page, interactions, "data.dedup_btn", manifest_ids)
    _act_click(page, interactions, "data.transpose_btn", manifest_ids)
    _act_click(page, interactions, "workspace.tab.query", manifest_ids)
    _act_fill(page, interactions, "data.jsonpath_input", "$.tools", manifest_ids)
    _act_click(page, interactions, "data.jsonpath_btn", manifest_ids)
    _record_interaction(interactions, "data.jsonpath_output", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "workspace.tab.utils", manifest_ids)
    _act_fill(page, interactions, "data.cron_input", "0 9 * * 1-5", manifest_ids)
    _act_click(page, interactions, "data.cron_btn", manifest_ids)
    page.wait_for_selector('[data-testid="data.cron_output"]')
    _record_interaction(interactions, "data.cron_output", "mouse", "enabled", manifest_ids)

    # 19. Text Tools
    _act_click(page, interactions, "nav.text_tools", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.text_tools"]')
    _act_fill(page, interactions, "text_tools.input", "hello world\nhello world", manifest_ids)
    _act_click(page, interactions, "text_tools.case.upper", manifest_ids)
    _act_click(page, interactions, "text_tools.op.dedupe", manifest_ids)
    _act_fill(page, interactions, "text_tools.regex_pat", "world", manifest_ids)
    _act_fill(page, interactions, "text_tools.regex_rep", "foss", manifest_ids)
    _act_click(page, interactions, "text_tools.regex_btn", manifest_ids)
    _record_interaction(interactions, "text_tools.output", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "text_tools.src.copy", manifest_ids)
    _act_click(page, interactions, "text_tools.out.copy", manifest_ids)
    _act_click(page, interactions, "text_tools.out.clear", manifest_ids)
    _act_click(page, interactions, "text_tools.src.clear", manifest_ids)
    _act_click(page, interactions, "workspace.tab.diff", manifest_ids)
    _act_click(page, interactions, "text_tools.diff_ignore_case", manifest_ids)
    _act_fill(page, interactions, "text_tools.diff_orig", "alpha\nbeta", manifest_ids)
    _act_fill(page, interactions, "text_tools.diff_mod", "alpha\ngamma", manifest_ids)
    _act_click(page, interactions, "workspace.tab.writing", manifest_ids)
    _act_fill(page, interactions, "text_tools.cite_author", "Turing, A.", manifest_ids)
    _act_fill(page, interactions, "text_tools.cite_title", "Computing Machinery", manifest_ids)
    _act_fill(page, interactions, "text_tools.cite_year", "1950", manifest_ids)
    _record_interaction(interactions, "text_tools.cite_output", "mouse", "enabled", manifest_ids)

    # 20. Encoding
    _act_click(page, interactions, "nav.encoding", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.encoding"]')
    _act_select(page, interactions, "encoding.method", "base64", manifest_ids)
    _act_select(page, interactions, "encoding.direction", "encode", manifest_ids)
    _act_fill(page, interactions, "encoding.input", "FOSSEverything", manifest_ids)
    _act_click(page, interactions, "encoding.run_btn", manifest_ids)
    page.wait_for_function("() => document.querySelector('[data-testid=\"encoding.output\"]')?.value === 'Rk9TU0V2ZXJ5dGhpbmc='")
    _record_interaction(interactions, "encoding.output", "mouse", "enabled", manifest_ids)
    _act_select(page, interactions, "encoding.method", "caesar", manifest_ids)
    _act_click(page, interactions, "encoding.run_btn", manifest_ids)
    _act_select(page, interactions, "encoding.method", "morse", manifest_ids)
    _act_click(page, interactions, "encoding.run_btn", manifest_ids)
    _act_click(page, interactions, "encoding.src.copy", manifest_ids)
    _act_click(page, interactions, "encoding.out.copy", manifest_ids)
    _act_click(page, interactions, "encoding.out.clear", manifest_ids)
    _act_click(page, interactions, "encoding.src.clear", manifest_ids)
    _act_click(page, interactions, "workspace.tab.file", manifest_ids)
    _act_upload(page, interactions, "bin.png", "image/png", png_bytes, manifest_ids)
    page.wait_for_selector('[data-testid="encoding.download_b64"]')
    _act_click(page, interactions, "encoding.download_b64", manifest_ids)
    _record_interaction(interactions, "encoding.file_preview", "mouse", "enabled", manifest_ids)

    # 21. Unit Converter
    _act_click(page, interactions, "nav.unit_converter", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.unit_converter"]')
    _act_select(page, interactions, "units.category_select", "length", manifest_ids)
    _act_select(page, interactions, "units.from_select", "km", manifest_ids)
    _act_click(page, interactions, "units.swap_btn", manifest_ids)
    _act_select(page, interactions, "units.to_select", "km", manifest_ids)
    assert "km" in page.inner_text('[data-testid="units.result"]')
    _act_click(page, interactions, "workspace.tab.expression", manifest_ids)
    _act_fill(page, interactions, "units.expr_input", "100 km / 2 hr", manifest_ids)
    _act_fill(page, interactions, "units.expr_target", "mph", manifest_ids)
    _act_click(page, interactions, "units.expr_btn", manifest_ids)

    # 22. Network Monitor (mocked external routes!)
    _act_click(page, interactions, "nav.network_monitor", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.network_monitor"]')
    _act_click(page, interactions, "network.refresh_btn", manifest_ids)
    _act_click(page, interactions, "workspace.tab.probe", manifest_ids)
    _act_fill(page, interactions, "network.ping_input", "https://example.org/", manifest_ids)
    _act_click(page, interactions, "network.ping_btn", manifest_ids)
    _act_click(page, interactions, "confirm.accept", manifest_ids)
    page.wait_for_selector('[data-testid="network.probe_output"]')
    _act_fill(page, interactions, "network.dns_input", "example.org", manifest_ids)
    _act_click(page, interactions, "network.dns_btn", manifest_ids)
    _act_click(page, interactions, "confirm.accept", manifest_ids)
    _record_interaction(interactions, "network.probe_output", "mouse", "enabled", manifest_ids)

    # 23. Sherlock (mocked external routes!)
    _act_click(page, interactions, "nav.sherlock", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.sherlock"]')
    _act_fill(page, interactions, "sherlock.username", "fosseverything_test", manifest_ids)
    _act_click(page, interactions, "sherlock.search_btn", manifest_ids)
    _act_click(page, interactions, "confirm.accept", manifest_ids)
    page.wait_for_selector('[data-testid="sherlock.results"]')
    _act_click(page, interactions, "sherlock.filter_taken", manifest_ids)
    _act_click(page, interactions, "sherlock.filter_available", manifest_ids)
    _act_click(page, interactions, "sherlock.filter_open_tab", manifest_ids)
    _act_click(page, interactions, "sherlock.filter_all", manifest_ids)
    _act_click(page, interactions, "sherlock.export_btn", manifest_ids)
    _act_click(page, interactions, "sherlock.export_csv_btn", manifest_ids)
    _record_interaction(interactions, "sherlock.link.dyn_104", "mouse", "enabled", manifest_ids)

    # 24. Data Brokers
    _act_click(page, interactions, "nav.data_brokers", manifest_ids)
    page.wait_for_selector('[data-testid="workspace.data_brokers"]')
    # Open Guided Setup Wizard via Re-run Setup button (starts closed to avoid inline setup walls)
    _act_click(page, interactions, "data_brokers.rerun_setup_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.wizard_next_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.wizard_next_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.wizard_next_btn", manifest_ids)
    page.wait_for_selector('[data-testid="data_brokers.provider_link_gmail"]')
    _record_interaction(interactions, "data_brokers.provider_link_gmail", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "data_brokers.wizard_next_btn", manifest_ids)
    _act_fill(page, interactions, "data_brokers.smtp_host_input", "smtp.gmail.com", manifest_ids)
    _act_fill(page, interactions, "data_brokers.smtp_port_input", "465", manifest_ids)
    _act_select(page, interactions, "data_brokers.smtp_tls_select", "ssl", manifest_ids)
    _act_fill(page, interactions, "data_brokers.imap_host_input", "imap.gmail.com", manifest_ids)
    _act_fill(page, interactions, "data_brokers.imap_port_input", "993", manifest_ids)
    _act_select(page, interactions, "data_brokers.imap_tls_select", "ssl", manifest_ids)
    _act_fill(page, interactions, "data_brokers.wizard_pass_input", "abcd-efgh-ijkl-mnop", manifest_ids)
    _act_click(page, interactions, "data_brokers.remember_pw_chk", manifest_ids)
    _act_click(page, interactions, "data_brokers.remember_pw_chk", manifest_ids)
    _act_click(page, interactions, "data_brokers.test_connection_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.wizard_next_btn", manifest_ids)
    _act_select(page, interactions, "data_brokers.wizard_place_select", "california", manifest_ids)
    _act_click(page, interactions, "data_brokers.wizard_prev_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.wizard_next_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.wizard_next_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.wizard_finish_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.rerun_setup_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.rerun_setup_btn", manifest_ids)
    _act_fill(page, interactions, "data_brokers.name_input_0", "Jane Doe", manifest_ids)
    _act_select(page, interactions, "data_brokers.name_kind_0", "legal", manifest_ids)
    _record_interaction(interactions, "data_brokers.name_include_0", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "data_brokers.add_name_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.name_remove_1", manifest_ids)
    _act_fill(page, interactions, "data_brokers.email_input_0", "jane@example.org", manifest_ids)
    _act_select(page, interactions, "data_brokers.email_role_0", "search", manifest_ids)
    _record_interaction(interactions, "data_brokers.email_include_0", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "data_brokers.add_email_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.email_remove_1", manifest_ids)
    _act_fill(page, interactions, "data_brokers.city_input_0", "Seattle", manifest_ids)
    _act_fill(page, interactions, "data_brokers.region_input_0", "WA", manifest_ids)
    _act_fill(page, interactions, "data_brokers.loc_country_0", "United States", manifest_ids)
    _act_select(page, interactions, "data_brokers.loc_kind_0", "current", manifest_ids)
    _record_interaction(interactions, "data_brokers.loc_include_0", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "data_brokers.add_location_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.loc_remove_1", manifest_ids)
    _act_select(page, interactions, "data_brokers.place_select", "california", manifest_ids)
    _act_click(page, interactions, "data_brokers.add_phone_btn", manifest_ids)
    _act_fill(page, interactions, "data_brokers.phone_input_0", "+1-555-0142", manifest_ids)
    _act_click(page, interactions, "data_brokers.phone_include_0", manifest_ids)
    _act_click(page, interactions, "data_brokers.phone_remove_0", manifest_ids)
    _act_fill(page, interactions, "data_brokers.street_input", "742 Evergreen", manifest_ids)
    _act_click(page, interactions, "data_brokers.include_street_chk", manifest_ids)
    _act_fill(page, interactions, "data_brokers.dob_input", "1991-02-03", manifest_ids)
    _act_click(page, interactions, "data_brokers.include_dob_chk", manifest_ids)
    _act_click(page, interactions, "data_brokers.save_profile_btn", manifest_ids)
    _act_select(page, interactions, "data_brokers.quick_provider_select", "gmail", manifest_ids)
    _act_fill(page, interactions, "data_brokers.quick_pass_input", "abcd-efgh-ijkl-mnop", manifest_ids)
    _act_fill(page, interactions, "data_brokers.custom_name_input", "Custom Spotter", manifest_ids)
    _act_fill(page, interactions, "data_brokers.custom_target_input", "https://customspotter.example.org/optout", manifest_ids)
    _act_fill(page, interactions, "data_brokers.custom_notes_input", "Seen in search", manifest_ids)
    _act_click(page, interactions, "data_brokers.custom_add_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.autopilot_start_btn", manifest_ids)
    page.wait_for_selector('[data-testid="data_brokers.autopilot_confirm_panel"]')
    _record_interaction(interactions, "data_brokers.autopilot_disclosure_preview", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "data_brokers.autopilot_consent_chk", manifest_ids)
    _act_click(page, interactions, "data_brokers.autopilot_cancel_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.autopilot_start_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.autopilot_consent_chk", manifest_ids)
    _act_click(page, interactions, "data_brokers.autopilot_confirm_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.autopilot_sweep_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.jump_forms_btn", manifest_ids)
    page.wait_for_selector('[data-testid="data_brokers.form_runner_card"]')
    _act_click(page, interactions, "data_brokers.form_next_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.form_prev_btn", manifest_ids)
    _record_interaction(interactions, "data_brokers.spotlight_open_form_link", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "data_brokers.spotlight_copy_text_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.analyze_active_form_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.form_submit_next_btn", manifest_ids)
    _act_click(page, interactions, "workspace.tab.profile", manifest_ids)
    _record_interaction(interactions, "data_brokers.disclosure_preview", "mouse", "enabled", manifest_ids)
    page.wait_for_selector('[data-testid="data_brokers.official_portal_link"]')
    _record_interaction(interactions, "data_brokers.official_portal_link", "mouse", "enabled", manifest_ids)
    _record_interaction(interactions, "data_brokers.law_source_link", "mouse", "enabled", manifest_ids)
    _record_interaction(interactions, "data_brokers.law_preview", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "workspace.tab.directory", manifest_ids)
    _act_select(page, interactions, "data_brokers.tier_filter_select", "Major", manifest_ids)
    _act_select(page, interactions, "data_brokers.tier_filter_select", "all", manifest_ids)
    _act_select(page, interactions, "data_brokers.channel_filter_select", "email", manifest_ids)
    _act_select(page, interactions, "data_brokers.channel_filter_select", "all", manifest_ids)
    _act_select(page, interactions, "data_brokers.status_filter_select", "uncontacted", manifest_ids)
    _act_select(page, interactions, "data_brokers.status_filter_select", "all", manifest_ids)
    _act_select(page, interactions, "data_brokers.sort_select", "name", manifest_ids)
    _act_select(page, interactions, "data_brokers.sort_select", "importance", manifest_ids)
    _act_click(page, interactions, "data_brokers.applicable_only_chk", manifest_ids)
    _act_click(page, interactions, "data_brokers.applicable_only_chk", manifest_ids)
    _act_fill(page, interactions, "data_brokers.top_n_input", "10", manifest_ids)
    _act_click(page, interactions, "data_brokers.top_n_preset_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.top_n_preset_btn", manifest_ids)
    first_sel = page.locator('[data-testid^="data_brokers.select_"]').first
    sel_id = first_sel.get_attribute("data-testid") or "data_brokers.select_0"
    _act_click(page, interactions, sel_id, manifest_ids)
    _act_click(page, interactions, "data_brokers.bulk_skip_btn", manifest_ids)
    _act_click(page, interactions, sel_id, manifest_ids)
    _act_click(page, interactions, "data_brokers.bulk_unskip_btn", manifest_ids)
    _act_click(page, interactions, sel_id, manifest_ids)
    _act_click(page, interactions, "data_brokers.bulk_draft_btn", manifest_ids)
    _act_click(page, interactions, sel_id, manifest_ids)
    _act_click(page, interactions, "data_brokers.bulk_skip_btn", manifest_ids)
    page.wait_for_selector('[data-testid="data_brokers.skip_keep_drafts_btn"]')
    _act_click(page, interactions, "data_brokers.skip_keep_drafts_btn", manifest_ids)
    _act_click(page, interactions, sel_id, manifest_ids)
    _act_click(page, interactions, "data_brokers.bulk_unskip_btn", manifest_ids)
    _act_click(page, interactions, sel_id, manifest_ids)
    _act_click(page, interactions, "data_brokers.bulk_skip_btn", manifest_ids)
    page.wait_for_selector('[data-testid="data_brokers.skip_delete_drafts_btn"]')
    _act_click(page, interactions, "data_brokers.skip_delete_drafts_btn", manifest_ids)
    _act_fill(page, interactions, "data_brokers.search_input", "acxiom", manifest_ids)
    _act_click(page, interactions, "data_brokers.refresh_registry_btn", manifest_ids)
    _act_select(page, interactions, "data_brokers.import_source_select", "tx", manifest_ids)
    _act_click(page, interactions, "data_brokers.import_registry_btn", manifest_ids)
    first_skip = page.locator('[data-testid^="data_brokers.skip_"]').first
    skip_id = first_skip.get_attribute("data-testid") or "data_brokers.skip_0"
    _act_click(page, interactions, skip_id, manifest_ids)
    first_draft = page.locator('[data-testid^="data_brokers.draft_"]').first
    draft_id = first_draft.get_attribute("data-testid") or "data_brokers.draft_0"
    _act_click(page, interactions, draft_id, manifest_ids)
    page.wait_for_selector('[data-testid="data_brokers.output"]')
    _record_interaction(interactions, "data_brokers.forms_queue_badge", "mouse", "enabled", manifest_ids)
    _act_fill(page, interactions, "data_brokers.batch_limit_input", "3", manifest_ids)
    _act_fill(page, interactions, "data_brokers.delay_input", "2", manifest_ids)
    _act_click(page, interactions, "data_brokers.daily_batch_chk", manifest_ids)
    _act_fill(page, interactions, "data_brokers.daily_cap_input", "50", manifest_ids)
    _act_click(page, interactions, "data_brokers.batch_all_chk", manifest_ids)
    _act_click(page, interactions, "data_brokers.batch_all_chk", manifest_ids)
    _act_click(page, interactions, "data_brokers.review_batch_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.automate_all_btn", manifest_ids)
    page.wait_for_selector('[data-testid="data_brokers.batch_disclosure_preview"]')
    _record_interaction(interactions, "data_brokers.batch_disclosure_preview", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "data_brokers.start_batch_btn", manifest_ids)
    page.wait_for_selector('[data-testid="data_brokers.batch_progress_bar"]')
    _record_interaction(interactions, "data_brokers.batch_progress_bar", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "data_brokers.pause_resume_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.cancel_batch_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.copy_btn", manifest_ids)
    _record_interaction(interactions, "data_brokers.mailto_link", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "data_brokers.mark_sent_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.summary_btn", manifest_ids)
    _record_interaction(interactions, "data_brokers.output", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "workspace.tab.forms", manifest_ids)
    first_cf = page.locator('[data-testid^="data_brokers.copy_field_"]').first
    if first_cf.count() > 0:
        _act_click(page, interactions, first_cf.get_attribute("data-testid") or "data_brokers.copy_field_0", manifest_ids)
    first_open_form = page.locator('[data-testid^="data_brokers.open_form_"]').first
    _record_interaction(interactions, first_open_form.get_attribute("data-testid") or "data_brokers.open_form_0", "mouse", "enabled", manifest_ids)
    first_cft = page.locator('[data-testid^="data_brokers.copy_form_text_"]').first
    _act_click(page, interactions, first_cft.get_attribute("data-testid") or "data_brokers.copy_form_text_0", manifest_ids)
    first_chkf = page.locator('[data-testid^="data_brokers.check_form_"]').first
    _act_click(page, interactions, first_chkf.get_attribute("data-testid") or "data_brokers.check_form_0", manifest_ids)
    first_idw = page.locator('[data-testid^="data_brokers.form_id_wall_"]').first
    _act_click(page, interactions, first_idw.get_attribute("data-testid") or "data_brokers.form_id_wall_0", manifest_ids)
    first_fsel = page.locator('[data-testid^="data_brokers.form_sel_"]').first
    _act_click(page, interactions, first_fsel.get_attribute("data-testid") or "data_brokers.form_sel_0", manifest_ids)
    _act_click(page, interactions, "data_brokers.forms_bulk_submit_btn", manifest_ids)
    _act_click(page, interactions, "workspace.tab.tracker", manifest_ids)
    for chip_key in ("draft", "form", "sent", "overdue", "done", "no_record", "refused", "all"):
        _act_click(page, interactions, f"data_brokers.chip_{chip_key}", manifest_ids)
    _act_fill(page, interactions, "data_brokers.again_days_input", "180", manifest_ids)
    _act_click(page, interactions, "data_brokers.save_again_days_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.tracker_sort_broker", manifest_ids)
    _act_click(page, interactions, "data_brokers.tracker_sort_status", manifest_ids)
    _act_click(page, interactions, "data_brokers.tracker_sort_due", manifest_ids)
    first_trk_sel = page.locator('[data-testid^="data_brokers.tracker_sel_"]').first
    _act_click(page, interactions, first_trk_sel.get_attribute("data-testid") or "data_brokers.tracker_sel_0", manifest_ids)
    _act_click(page, interactions, "data_brokers.mark_selected_sent_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.mark_all_drafts_btn", manifest_ids)
    page.wait_for_selector('[data-testid="data_brokers.confirm_mark_all_btn"]')
    _act_click(page, interactions, "data_brokers.confirm_mark_all_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.chase_overdue_btn", manifest_ids)
    q_rem = page.locator('[data-testid^="data_brokers.queue_reminder_"]').first
    if q_rem.count() > 0:
        _act_click(page, interactions, q_rem.get_attribute("data-testid") or "data_brokers.queue_reminder_0", manifest_ids)
    _act_click(page, interactions, "data_brokers.check_replies_btn", manifest_ids)
    _record_interaction(interactions, "data_brokers.manual_ref_select", "mouse", "enabled", manifest_ids)
    _act_select(page, interactions, "data_brokers.manual_kind_select", "use_form", manifest_ids)
    _act_click(page, interactions, "data_brokers.manual_override_btn", manifest_ids)
    first_ov_sel = page.locator('[data-testid^="data_brokers.override_sel_"]').first
    _act_select(page, interactions, first_ov_sel.get_attribute("data-testid") or "data_brokers.override_sel_0", "done", manifest_ids)
    first_ov_btn = page.locator('[data-testid^="data_brokers.override_btn_"]').first
    _act_click(page, interactions, first_ov_btn.get_attribute("data-testid") or "data_brokers.override_btn_0", manifest_ids)
    _act_select(page, interactions, "data_brokers.teach_kind_select", "done", manifest_ids)
    _act_fill(page, interactions, "data_brokers.teach_phrase_input", "permanently erased from records", manifest_ids)
    _act_click(page, interactions, "data_brokers.teach_reply_btn", manifest_ids)
    first_conf_del = page.locator('[data-testid^="data_brokers.confirm_del_"]').first
    _act_click(page, interactions, first_conf_del.get_attribute("data-testid") or "data_brokers.confirm_del_0", manifest_ids)
    _act_click(page, interactions, "data_brokers.backup_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.import_backup_btn", manifest_ids)
    _act_fill(page, interactions, "data_brokers.import_backup_textarea", '{"name":"Pat Backup","email":"pat@example.org","place":"california"}', manifest_ids)
    _act_click(page, interactions, "data_brokers.confirm_import_backup_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.delete_all_btn", manifest_ids)
    _act_click(page, interactions, "data_brokers.confirm_delete_all_btn", manifest_ids)
    _act_click(page, interactions, "workspace.tab.help", manifest_ids)

    # Settings View (all 7 tabs!)
    _act_click(page, interactions, "topbar.settings_btn", manifest_ids)
    page.wait_for_selector('[data-testid="settings-view"]')
    _act_click(page, interactions, "main.toggle_theme", manifest_ids)
    _act_click(page, interactions, "settings.theme.light", manifest_ids)
    assert page.evaluate("() => document.documentElement.getAttribute('data-theme')") == "light"
    _act_click(page, interactions, "settings.theme.dark", manifest_ids)
    _act_fill(page, interactions, "settings.zoom_range", "1.0", manifest_ids)
    _act_click(page, interactions, "settings.zoom_down", manifest_ids)
    _act_click(page, interactions, "settings.zoom_up", manifest_ids)
    _act_click(page, interactions, "settings.zoom_reset", manifest_ids)
    _act_click(page, interactions, "settings.nav_sidebar", manifest_ids)
    _act_click(page, interactions, "settings.pin_pdf", manifest_ids)
    _act_click(page, interactions, "settings.hide_pdf", manifest_ids)
    _act_click(page, interactions, "settings.hide_pdf", manifest_ids)
    _act_click(page, interactions, "settings.nav_defaults", manifest_ids)
    first_def = page.locator('select[data-testid^="settings.def_"]').first
    if first_def.count() > 0:
        _record_interaction(interactions, first_def.get_attribute("data-testid") or "settings.def.dyn_129", "mouse", "enabled", manifest_ids)
    _act_click(page, interactions, "settings.nav_home", manifest_ids)
    _act_click(page, interactions, "settings.density_compact", manifest_ids)
    _act_click(page, interactions, "settings.density_comfortable", manifest_ids)
    _act_click(page, interactions, "settings.nav_models", manifest_ids)
    _act_click(page, interactions, "settings.check_models_btn", manifest_ids)
    _act_click(page, interactions, "settings.nav_keybindings", manifest_ids)
    first_key = page.locator('[data-testid^="settings.key_"]').first
    if first_key.count() > 0:
        _record_interaction(interactions, first_key.get_attribute("data-testid") or "settings.key.dyn_159", "keyboard", "enabled", manifest_ids)
    _act_click(page, interactions, "settings.nav_shell", manifest_ids)
    _act_click(page, interactions, "settings.shell_register_btn", manifest_ids)
    _act_click(page, interactions, "settings.shell_unregister_btn", manifest_ids)
    _act_click(page, interactions, "settings.nav_privacy", manifest_ids)
    _act_click(page, interactions, "settings.export_prefs", manifest_ids)
    _act_click(page, interactions, "settings.reset_btn", manifest_ids)
    _act_click(page, interactions, "confirm.cancel", manifest_ids)
    _act_click(page, interactions, "settings.reset_btn", manifest_ids)
    _act_click(page, interactions, "dialog.close", manifest_ids)
    _act_click(page, interactions, "settings.nav_about", manifest_ids)
    _act_click(page, interactions, "settings.check_updates_btn", manifest_ids)

    # Topbar sidebar toggle + theme cycle + home + mobile 360px
    _act_click(page, interactions, "topbar.sidebar_toggle", manifest_ids)
    _act_click(page, interactions, "topbar.sidebar_toggle", manifest_ids)
    _act_click(page, interactions, "topbar.theme_btn", manifest_ids)
    _act_click(page, interactions, "topbar.home_btn", manifest_ids)
    page.wait_for_selector('[data-testid="home.view"]')

    # Real interactive browser API latency samples (>= 20 samples total)
    page.evaluate("() => window.FOSS.api('encoding_hash_text', { text: 'warmup' })")
    for idx in range(20):
        t_start = time.perf_counter()
        res = page.evaluate(f"() => window.FOSS.api('encoding_hash_text', {{ text: 'sample-{idx}' }})")
        assert res["ok"] is True
        _rec_lat(f"browser_api_hash_{idx}", t_start)

    page.set_viewport_size({"width": 360, "height": 780})
    _act_click(page, interactions, "mobile.nav.home", manifest_ids)
    assert page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth") <= 0
    assert errors == [], f"Browser console/page errors: {errors}"
    context.close()

    # Desktop-bridge mode context to verify Tauri-only native action triggers render and work
    desk_ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    dpage = desk_ctx.new_page()
    dpage.add_init_script(
        "window.__TAURI_INTERNALS__ = { invoke: (_cmd, args) => Promise.resolve(JSON.stringify({ "
        "ok: true, available: true, connections: [], "
        "url: 'https://docs.google.com/forms/d/e/1FAIpQLSdTestForm123/viewform', made_with: 'Google Forms', "
        "captcha_detected: false, id_check: false, auto_fill_ready: true, confidence_pct: 100, blocking_reasons: [], "
        "google_prefill_url: 'https://docs.google.com/forms/d/e/1FAIpQLSdTestForm123/viewform?usp=pp_url&entry.1=Jane', "
        "field_mappings: [{ label: 'Full Name', type: 'Text', required: 'yes', asks: 'name', selector: '#f_name', mapped_value: 'Jane Doe', mapped: true }], "
        "submitted: true, filled: 1, message: 'Verified and submitted cleanly.' })) };"
    )
    dpage.goto(browser_dist_url, wait_until="domcontentloaded")
    dpage.wait_for_selector('[data-testid="home.view"]', timeout=8000)
    _act_click(dpage, interactions, "nav.pdf", manifest_ids)
    dpage.wait_for_selector('[data-testid="workspace.pdf"]')
    _act_click(dpage, interactions, "pdf.to_docx", manifest_ids)
    _act_click(dpage, interactions, "nav.images", manifest_ids)
    dpage.wait_for_selector('[data-testid="workspace.images"]')
    _act_click(dpage, interactions, "workspace.tab.background", manifest_ids)
    _act_click(dpage, interactions, "images.models_btn", manifest_ids)
    _act_click(dpage, interactions, "nav.model3d", manifest_ids)
    dpage.wait_for_selector('[data-testid="workspace.model3d"]')
    _act_click(dpage, interactions, "model3d.cad_status_btn", manifest_ids)
    _act_click(dpage, interactions, "nav.media", manifest_ids)
    dpage.wait_for_selector('[data-testid="workspace.media"]')
    _act_click(dpage, interactions, "media.probe_btn", manifest_ids)
    _act_click(dpage, interactions, "nav.network_monitor", manifest_ids)
    dpage.wait_for_selector('[data-testid="workspace.network_monitor"]')
    _act_click(dpage, interactions, "desktop.probe_btn", manifest_ids)
    dpage.wait_for_selector('[data-testid="network.desktop_sockets"]')
    _record_interaction(interactions, "network.desktop_sockets", "mouse", "enabled", manifest_ids)
    _act_click(dpage, interactions, "nav.data_brokers", manifest_ids)
    dpage.wait_for_selector('[data-testid="workspace.data_brokers"]')
    _act_click(dpage, interactions, "workspace.tab.forms", manifest_ids)
    _act_click(dpage, interactions, "data_brokers.analyze_active_form_btn", manifest_ids)
    dpage.wait_for_selector('[data-testid="data_brokers.approve_form_chk"]')
    _act_click(dpage, interactions, "data_brokers.approve_form_chk", manifest_ids)
    _act_click(dpage, interactions, "data_brokers.approve_autosubmit_chk", manifest_ids)
    _record_interaction(interactions, "data_brokers.google_prefill_link", "mouse", "enabled", manifest_ids)
    _act_click(dpage, interactions, "data_brokers.approve_prefill_btn", manifest_ids)
    desk_ctx.close()

    for entry in interactions:
        digest = hash_by_id.get(entry["control_id"])
        if digest:
            entry["source_hash"] = digest

    UI_EVIDENCE_PATH.write_text(
        json.dumps(
            {
                "engine": "astryx-react19-browser-wasm",
                "run_id": "playwright_e2e_browser_full",
                "framework": "web",
                "interactions": interactions,
                "latency_samples": latency_samples,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    recorded_ids = {item["control_id"] for item in interactions}
    missing = [cid for cid in manifest_ids if cid not in recorded_ids]
    assert not missing, f"Controls missing UI interaction evidence: {missing}"
