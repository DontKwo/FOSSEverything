from __future__ import annotations

import base64
from pathlib import Path
import json
import sys
import tempfile
from typing import Any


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
        allowed_prefixes = (
            "ocr_",
            "network_",
            "images_remove_background",
            "audio_",
            "video_",
            "compressor_",
            "converter_",
            "model3d_step",
            "pdf_protect",
            "pdf_unlock",
            "encoding_base64_",
        )
        if method.startswith("_") or not any(method.startswith(p) for p in allowed_prefixes):
            return {"ok": False, "error": f"Method not permitted in worker: {method}"}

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
            staged["path"] = str(in_path)
            staged["output_path"] = str(out_path)
            if "start" in staged and "start_time" not in staged:
                staged["start_time"] = staged["start"]
            if "end" in staged and "end_time" not in staged:
                staged["end_time"] = staged["end"]

            result = handler(staged)
            if isinstance(result, dict):
                produced = Path(str(result.get("output_path") or out_path)).resolve()
                if produced.is_relative_to(stage_dir) and produced.is_file() and "bytes_b64" not in result:
                    result = dict(result)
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
