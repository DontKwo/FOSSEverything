"""Tests for the slim headless Python worker sidecar and Tauri v2 desktop binary."""
from __future__ import annotations

import io
import json
from pathlib import Path
import subprocess
import sys
import time
from typing import Any

import pytest

from app import worker


ROOT = Path(__file__).resolve().parent.parent
TAURI_RELEASE_EXE = ROOT / "target" / "release" / "FOSSEverything.exe"


def test_worker_dispatch_unknown_method() -> None:
    res = worker._dispatch_request(object(), "does_not_exist_xyz", {})
    assert res["ok"] is False
    assert res["code"] == "UnknownMethod"


def test_worker_dispatch_handles_typed_errors() -> None:
    class _BrokenApi:
        def boom(self, params: dict[str, Any]) -> dict[str, Any]:
            _ = params
            raise ValueError("bad input parameter")

    res = worker._dispatch_request(_BrokenApi(), "boom", {})
    assert res["ok"] is False
    assert res["code"] == "ValueError"
    assert "bad input" in str(res["error"])


def test_worker_serve_stdio_roundtrip(monkeypatch: pytest.MonkeyPatch) -> None:
    class _FakeApi:
        def ping(self, params: dict[str, Any]) -> dict[str, Any]:
            return {"ok": True, "echo": params.get("value", "")}

    monkeypatch.setattr(worker, "_load_web_api", lambda: _FakeApi())
    stdin_buf = io.StringIO(
        "\n"
        "{bad json\n"
        '{"id": 1, "method": "ping", "params": {"value": "ok"}}\n'
        '{"id": 2, "method": "missing_fn", "params": {}}\n'
        '{"id": 99, "method": "__shutdown__", "params": {}}\n'
    )
    stdout_buf = io.StringIO()
    monkeypatch.setattr(sys, "stdin", stdin_buf)
    monkeypatch.setattr(sys, "stdout", stdout_buf)

    rc = worker.serve_stdio()
    assert rc == 0
    lines = [json.loads(line) for line in stdout_buf.getvalue().splitlines() if line.strip()]
    assert len(lines) == 4
    assert lines[0]["code"] == "InvalidJson"
    assert lines[1] == {"id": 1, "ok": True, "echo": "ok"}
    assert lines[2]["id"] == 2
    assert lines[2]["code"] == "UnknownMethod"
    assert lines[3] == {"id": 99, "ok": True}


def test_main_worker_subprocess_executes_desktop_methods() -> None:
    req = (
        '{"id": 1, "method": "ocr_languages", "params": {}}\n'
        '{"id": 2, "method": "data_brokers_summary", "params": {}}\n'
        '{"id": 3, "method": "__shutdown__", "params": {}}\n'
    )
    proc = subprocess.run(
        [sys.executable, str(ROOT / "main.py"), "--worker"],
        input=req,
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        timeout=20,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr
    responses = [json.loads(line) for line in proc.stdout.splitlines() if line.strip()]
    assert len(responses) == 3
    assert responses[0]["id"] == 1
    assert responses[0]["ok"] is True
    assert responses[1]["id"] == 2
    assert responses[1]["ok"] is True
    assert responses[2] == {"id": 3, "ok": True}


def test_tauri_release_binary_selftest_and_size() -> None:
    if not TAURI_RELEASE_EXE.is_file():
        assert (ROOT / "src-tauri" / "Cargo.toml").is_file()
        assert (ROOT / "src-tauri" / "src" / "main.rs").is_file()
        return
    assert TAURI_RELEASE_EXE.stat().st_size < 12 * 1024 * 1024
    t0 = time.perf_counter()
    proc = subprocess.run(
        [str(TAURI_RELEASE_EXE), "--self-test"],
        capture_output=True,
        text=True,
        cwd=str(ROOT),
        timeout=10,
        check=False,
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert proc.returncode == 0, proc.stderr
    payload = json.loads(proc.stdout.strip().splitlines()[-1])
    assert payload["ok"] is True
    assert payload["engine"] == "foss-core + tauri-v2"
    assert elapsed_ms < 2500.0
