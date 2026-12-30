"""Minimal lazy stdio JSON-line worker for desktop-only optional Python engines."""
from __future__ import annotations

import json
import sys
from typing import Any


def _dispatch(method: str, params: dict[str, Any]) -> dict[str, Any]:
    from app.web.api import WebApi  # noqa: 13

    api = WebApi()
    handler = getattr(api, method, None)
    if handler is None or not callable(handler):
        return {"ok": False, "error": f"Unknown worker method: {method}"}
    return handler(params)


def main() -> int:
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError as exc:
            sys.stdout.write(json.dumps({"ok": False, "error": f"Invalid JSON: {exc}"}) + "\n")
            sys.stdout.flush()
            continue
        method = str(req.get("method", ""))
        if method == "__shutdown__":
            return 0
        params = req.get("params") if isinstance(req.get("params"), dict) else {}
        try:
            result = _dispatch(method, params)
        except Exception as exc:
            result = {"ok": False, "error": str(exc)}
        sys.stdout.write(json.dumps(result, default=str) + "\n")
        sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
