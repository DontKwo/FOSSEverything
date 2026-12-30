from __future__ import annotations

import base64
import json
from pathlib import Path
import sys
import tempfile
from typing import Any


_ALLOWED_METHODS: frozenset[str] = frozenset(
    {
        "ping",
        "ocr_recognize_image",
        "ocr_image",
        "ocr_recognize_pdf",
        "ocr_recognize_file",
        "ocr_inspect_file",
        "ocr_languages",
        "ocr_create_searchable_pdf",
        "images_remove_background",
        "media_get_info",
        "media_info",
        "media_trim",
        "media_extract_audio",
        "media_convert",
        "media_compress",
        "media_mute_video",
        "media_mute",
        "media_extract_frame",
        "media_capture_frame",
        "media_speed_reverse",
        "media_video_to_gif",
        "media_transcribe",
        "pdf_protect",
        "pdf_unlock",
        "pdf_to_docx",
        "pdf_verify_signatures",
        "data_hdf5_open",
        "data_hdf5_children",
        "data_hdf5_node",
        "data_hdf5_preview",
        "data_hdf5_search",
        "data_hdf5_export_slice",
        "converter_convert_file",
        "encoding_base64_encode_text",
        "encoding_base64_decode_text",
    }
)

_CALLER_PATH_KEYS: frozenset[str] = frozenset(
    {
        "file_path",
        "input_path",
        "output_path",
        "output_dir",
        "video_path",
        "audio_path",
        "pfx_path",
        "image_path",
        "paths",
        "file_paths",
    }
)

_TEXT_ONLY_OCR_METHODS: frozenset[str] = frozenset(
    {"ocr_recognize_image", "ocr_image", "ocr_recognize_pdf", "ocr_recognize_file", "ocr_inspect_file"}
)


class _WorkerSession:
    def __init__(self) -> None:
        self._api: Any = None

    def _get_api(self) -> Any:
        if self._api is None:
            from app.web.api import WebApi  # noqa: 13
            self._api = WebApi()
        return self._api

    def dispatch(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        if method == "ping":
            return {"ok": True, "pong": True}
        if method not in _ALLOWED_METHODS:
            return {"ok": False, "error": f"Method not permitted in worker: {method}"}

        # Reject caller-supplied filesystem paths from the renderer to enforce staging confinement.
        for bad_key in _CALLER_PATH_KEYS:
            if bad_key in params:
                return {"ok": False, "error": f"Direct filesystem parameter '{bad_key}' is not permitted"}
        if "path" in params and not method.startswith("data_hdf5_"):
            return {"ok": False, "error": "Direct filesystem parameter 'path' is not permitted"}

        api = self._get_api()
        handler = getattr(api, method, None)
        if handler is None or not callable(handler):
            return {"ok": False, "error": f"Unknown worker method: {method}"}

        if "bytes_b64" not in params:
            return handler(params)

        clean_b64 = str(params["bytes_b64"]).split(",")[-1].strip()
        raw_bytes = base64.b64decode(clean_b64)
        src_name = Path(str(params.get("filename") or "input.bin")).name or "input.bin"
        raw_ext = str(params.get("output_ext") or params.get("format") or Path(src_name).suffix.lstrip(".") or "bin")
        safe_ext = "".join(ch for ch in raw_ext if ch.isalnum()) or "bin"
        with tempfile.TemporaryDirectory(prefix="foss-worker-") as tmp_dir:
            stage_dir = Path(tmp_dir).resolve()
            in_path = (stage_dir / src_name).resolve()
            if not in_path.is_relative_to(stage_dir):
                in_path = stage_dir / "input.bin"
            in_path.write_bytes(raw_bytes)
            out_path = stage_dir / f"{in_path.stem}_processed.{safe_ext}"

            staged = dict(params)
            staged["file_path"] = str(in_path)
            staged["input_path"] = str(in_path)
            if not method.startswith("data_hdf5_"):
                staged["path"] = str(in_path)
            if method not in _TEXT_ONLY_OCR_METHODS:
                staged["output_path"] = str(out_path)
            if "start" in staged and "start_time" not in staged:
                staged["start_time"] = staged["start"]
            if "end" in staged and "end_time" not in staged:
                staged["end_time"] = staged["end"]
            if method == "media_video_to_gif" and "duration" not in staged:
                start_val = float(staged.get("start_time") or 0.0)
                end_val = float(staged.get("end_time") or 10.0)
                staged["duration"] = max(0.5, end_val - start_val)
            if method == "media_extract_audio" and "audio_format" not in staged:
                staged["audio_format"] = safe_ext

            target_handler = handler
            if method in ("ocr_recognize_image", "ocr_image") and (
                in_path.suffix.lower() == ".pdf" or raw_bytes.startswith(b"%PDF-")
            ):
                target_handler = getattr(api, "ocr_recognize_pdf", handler)

            result = target_handler(staged)
            if isinstance(result, dict):
                result = dict(result)
                if method == "media_transcribe" and "text" in result and "transcript" not in result:
                    result["transcript"] = result["text"]
                if method not in _TEXT_ONLY_OCR_METHODS:
                    produced = Path(str(result.get("output_path") or out_path)).resolve()
                    if produced.is_relative_to(stage_dir) and produced.is_file() and "bytes_b64" not in result:
                        result["bytes_b64"] = base64.b64encode(produced.read_bytes()).decode("ascii")
            return result


def main() -> int:
    session = _WorkerSession()
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            req_id = req.get("id")
            method = str(req.get("method", ""))
            if method == "__shutdown__":
                break
            params = req.get("params") or {}
            res = session.dispatch(method, params)
            if not isinstance(res, dict):
                res = {"ok": False, "error": "Invalid handler response"}
            res["id"] = req_id
        except Exception as exc:
            res = {"ok": False, "error": str(exc)}
        sys.stdout.write(json.dumps(res) + "\n")
        sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
