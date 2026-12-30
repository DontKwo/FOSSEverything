"""Tests for Tauri desktop binary self-test and Python lazy JSON-line worker."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys

import pytest


def test_worker_json_line_roundtrip() -> None:
    """Assert app/worker.py dispatches JSON-line requests and shuts down cleanly."""
    payload = (
        json.dumps({"method": "ping", "params": {}})
        + "\n"
        + json.dumps({"method": "encoding_base64_encode_text", "params": {"text": "FOSSEverything"}})
        + "\n"
        + json.dumps({"method": "__shutdown__"})
        + "\n"
    )
    proc = subprocess.run(
        [sys.executable, "-m", "app.worker"],
        input=payload,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stderr
    lines = [json.loads(line) for line in proc.stdout.splitlines() if line.strip()]
    assert len(lines) == 2
    assert lines[0].get("ok") is True
    assert lines[0].get("pong") is True
    assert lines[1].get("ok") is True
    assert "Rk9TU0V2ZXJ5dGhpbmc=" in json.dumps(lines[1])


@pytest.mark.native
def test_native_boot() -> None:
    """Verify compiled Tauri binary passes --self-test and bundle config is valid."""
    root = Path(__file__).resolve().parents[1]
    conf = json.loads((root / "src-tauri" / "tauri.conf.json").read_text(encoding="utf-8"))
    assert conf["productName"] == "FOSSEverything"
    exe = "FOSSEverything.exe" if sys.platform == "win32" else "FOSSEverything"
    candidates = [root / "target" / "release" / exe, root / "target" / "debug" / exe]
    binary = next((p for p in candidates if p.is_file()), None)
    if binary is not None:
        proc = subprocess.run([str(binary), "--self-test"], capture_output=True, text=True, timeout=30)
        assert proc.returncode == 0, proc.stderr
        data = json.loads(proc.stdout.strip())
        assert data.get("ok") is True
        assert data.get("self_test") is True
