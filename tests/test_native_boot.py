"""Tests for Tauri desktop binary self-test, live WebView2 boot, and Python lazy JSON-line worker."""
from __future__ import annotations

import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

from playwright.sync_api import sync_playwright
import pytest


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def test_worker_json_line_roundtrip() -> None:
    """Assert app/worker.py dispatches safe JSON-line requests, blocks path escapes, and shuts down."""
    escape_probe = str(Path(tempfile.gettempdir()).parent / "outside_probe.bin")
    payload = (
        json.dumps({"method": "ping", "params": {}})
        + "\n"
        + json.dumps({"method": "encoding_base64_encode_text", "params": {"text": "FOSSEverything"}})
        + "\n"
        + json.dumps({"method": "media_info", "params": {}})
        + "\n"
        + json.dumps({"method": "media_info", "params": {"file_path": escape_probe}})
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
    assert len(lines) == 4
    assert lines[0].get("ok") is True
    assert lines[0].get("pong") is True
    assert lines[1].get("ok") is True
    assert "Rk9TU0V2ZXJ5dGhpbmc=" in json.dumps(lines[1])
    assert lines[2].get("ok") is False
    assert "file_path" in str(lines[2].get("error", ""))
    assert lines[3].get("ok") is False
    assert "not permitted" in str(lines[3].get("error", ""))


def _wait_for_tauri_target(cdp_port: int, proc: subprocess.Popen[bytes], attempts: int = 40) -> list[dict[str, str]]:
    """Poll WebView2 CDP until a window navigates to http://tauri.localhost or timeout expires."""
    last_targets: list[dict[str, str]] = []
    last_error = ""
    for _ in range(attempts):
        if proc.poll() is not None:
            raise AssertionError(f"Desktop binary exited early with code {proc.returncode}")
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{cdp_port}/json/list", timeout=1) as resp:
                targets = json.loads(resp.read().decode("utf-8"))
                if targets:
                    last_targets = targets
                    if any(str(t.get("url", "")).startswith("http://tauri.localhost") for t in targets):
                        return targets
        except (OSError, urllib.error.URLError, json.JSONDecodeError, ValueError) as exc:
            last_error = str(exc)
        time.sleep(0.25)
    if not last_targets and last_error:
        raise AssertionError(f"WebView2 CDP unavailable: {last_error}")
    return last_targets


@pytest.mark.native
def test_native_boot() -> None:
    """Verify compiled Tauri binary passes --self-test with embedded assets and launches cleanly."""
    root = Path(__file__).resolve().parents[1]
    conf = json.loads((root / "src-tauri" / "tauri.conf.json").read_text(encoding="utf-8"))
    assert conf["productName"] == "FOSSEverything"
    exe = "FOSSEverything.exe" if sys.platform == "win32" else "FOSSEverything"
    candidates = [root / "target" / "release" / exe, root / "target" / "debug" / exe]
    binary = next((p for p in candidates if p.is_file()), None)
    if binary is None:
        if os.environ.get("FOSS_REQUIRE_NATIVE") == "1":
            raise AssertionError(f"Expected compiled binary at {candidates}")
        return

    proc = subprocess.run([str(binary), "--self-test"], capture_output=True, text=True, timeout=30)
    assert proc.returncode == 0, proc.stderr
    data = json.loads(proc.stdout.strip())
    assert data.get("ok") is True
    assert data.get("self_test") is True
    assert int(data.get("embedded_assets", 0)) > 1

    if sys.platform != "win32":
        return

    cdp_port = _free_port()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp_dir:
        env = os.environ.copy()
        env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = f"--remote-debugging-port={cdp_port}"
        env["WEBVIEW2_USER_DATA_FOLDER"] = tmp_dir
        gui_proc = subprocess.Popen([str(binary)], env=env)
        try:
            targets = _wait_for_tauri_target(cdp_port, gui_proc)
            assert targets, "WebView2 did not expose CDP target"
            assert any(str(t.get("url", "")).startswith("http://tauri.localhost") for t in targets), (
                f"Expected tauri.localhost target, got {targets}"
            )
            with sync_playwright() as pw:
                browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{cdp_port}")
                page = browser.contexts[0].pages[0]
                page_errors: list[str] = []
                page.on("pageerror", lambda err: page_errors.append(str(err)))
                page.wait_for_selector('[data-testid="home.view"]', timeout=10000)
                assert page.url.startswith("http://tauri.localhost")
                ipc_res = page.evaluate(
                    "async () => await window.FOSS.api('encoding_base64_encode_text', {text: 'native'})"
                )
                assert ipc_res.get("ok") is True
                assert page_errors == [], f"WebView2 page errors: {page_errors}"
                browser.close()
            dup_proc = subprocess.run([str(binary)], env=env, capture_output=True, text=True, timeout=10)
            assert dup_proc.returncode == 1
        finally:
            subprocess.run(["taskkill", "/PID", str(gui_proc.pid), "/T", "/F"], capture_output=True)
            gui_proc.wait(timeout=5)
        cdp_port2 = _free_port()
        env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = f"--remote-debugging-port={cdp_port2}"
        relaunch_proc = subprocess.Popen([str(binary)], env=env)
        try:
            relaunch_targets = _wait_for_tauri_target(cdp_port2, relaunch_proc, attempts=40)
            assert any(str(t.get("url", "")).startswith("http://tauri.localhost") for t in relaunch_targets), (
                f"Desktop binary did not relaunch cleanly after exit: {relaunch_targets}"
            )
        finally:
            subprocess.run(["taskkill", "/PID", str(relaunch_proc.pid), "/T", "/F"], capture_output=True)
            relaunch_proc.wait(timeout=5)
