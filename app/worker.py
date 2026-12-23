"""Slim headless Python worker sidecar for native-heavy FOSSEverything capabilities."""
from __future__ import annotations

import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any


def _load_web_api() -> Any:
    from app.web.api import WebApi  # noqa: 13 (lazy worker startup)

    return WebApi()


def _dispatch_request(api: Any, method: str, params: dict[str, Any]) -> dict[str, Any]:
    """Execute one named WebApi method and return a standardized result dictionary."""
    target = getattr(api, method, None)
    if not callable(target):
        return {"ok": False, "code": "UnknownMethod", "error": f"Unknown worker method '{method}'"}
    try:
        res = target(params)
        if isinstance(res, dict):
            return res
        return {"ok": True, "result": res}
    except (ValueError, KeyError, TypeError, OSError, RuntimeError) as exc:
        return {"ok": False, "code": type(exc).__name__, "error": str(exc)}


def serve_stdio() -> int:
    """Serve line-delimited JSON-RPC requests over stdin/stdout until EOF."""
    api = _load_web_api()
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            payload = json.loads(line)
        except json.JSONDecodeError as exc:
            response = {"id": None, "ok": False, "code": "InvalidJson", "error": str(exc)}
            sys.stdout.write(json.dumps(response, default=str) + "\n")
            sys.stdout.flush()
            continue

        req_id = payload.get("id")
        method = str(payload.get("method", "")).strip()
        raw_params = payload.get("params")
        params = raw_params if isinstance(raw_params, dict) else {}
        if method == "__shutdown__":
            sys.stdout.write(json.dumps({"id": req_id, "ok": True}) + "\n")
            sys.stdout.flush()
            return 0
        body = _dispatch_request(api, method, params)
        body["id"] = req_id
        sys.stdout.write(json.dumps(body, default=str) + "\n")
        sys.stdout.flush()
    return 0


def serve_http(port: int = 0) -> int:
    """Serve HTTP JSON requests on loopback for Tauri v2 background sidecar IPC."""
    api = _load_web_api()

    class _WorkerHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            _ = (format, args)

        def _send_json(self, status: int, data: dict[str, Any]) -> None:
            encoded = json.dumps(data, default=str).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(encoded)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(encoded)

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()

        def do_GET(self) -> None:
            if self.path == "/health":
                self._send_json(200, {"ok": True, "worker": "foss-python-sidecar"})
                return
            self._send_json(404, {"ok": False, "error": "Not found"})

        def do_POST(self) -> None:
            if self.path != "/rpc":
                self._send_json(404, {"ok": False, "error": "Not found"})
                return
            length = int(self.headers.get("Content-Length", "0") or 0)
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                payload = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                self._send_json(400, {"ok": False, "code": "InvalidJson", "error": str(exc)})
                return
            method = str(payload.get("method", "")).strip()
            raw_params = payload.get("params")
            params = raw_params if isinstance(raw_params, dict) else {}
            result = _dispatch_request(api, method, params)
            self._send_json(200, result)

    server = ThreadingHTTPServer(("127.0.0.1", port), _WorkerHandler)
    bound_port = int(server.server_address[1])
    sys.stdout.write(json.dumps({"ok": True, "port": bound_port}) + "\n")
    sys.stdout.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        return 0
    finally:
        server.server_close()
    return 0
