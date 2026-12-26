"""Tests for PDF PKCS#12 digital signing, batch CLI, WebView2 check, stream hardening, and packaging."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from http.server import HTTPServer
import io
import json
from pathlib import Path
import threading
import types
import urllib.request

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID
import pymupdf
import pytest

import main as app_main
from app.core.cli_batch import run_cli_batch
from app.features.media.stream_server import MediaStreamServer
from app.features.pdf.ops import sign_pdf_with_pkcs12, verify_pdf_signatures
from scripts.build_appimage import build_appdir
import scripts.build_executable as build_exe


def _make_sample_pdf(path: Path, text: str = "Contract page") -> Path:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    doc.save(str(path))
    doc.close()
    return path


def _make_pfx(path: Path, password: str = "secret123") -> Path:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "FOSSEverything Test Signer")])
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=365))
        .sign(key, hashes.SHA256())
    )
    pfx_bytes = pkcs12.serialize_key_and_certificates(
        name=b"test-signer",
        key=key,
        cert=cert,
        cas=None,
        encryption_algorithm=serialization.BestAvailableEncryption(password.encode("utf-8")),
    )
    path.write_bytes(pfx_bytes)
    return path


def test_pdf_sign_and_verify_roundtrip_and_tamper_detection(tmp_path: Path) -> None:
    pdf_in = _make_sample_pdf(tmp_path / "doc.pdf")
    pfx = _make_pfx(tmp_path / "signer.pfx", "pass-123")
    pdf_signed = tmp_path / "doc_signed.pdf"

    res = sign_pdf_with_pkcs12(
        str(pdf_in),
        str(pdf_signed),
        str(pfx),
        password="pass-123",
        reason="Approved",
    )
    assert Path(res["output_path"]).is_file()
    assert res["signer"] == "FOSSEverything Test Signer"

    ver = verify_pdf_signatures(str(pdf_signed))
    assert ver["signed"] is True
    assert ver["all_valid"] is True
    assert len(ver["signatures"]) == 1
    assert ver["signatures"][0]["integrity_ok"] is True
    assert ver["signatures"][0]["signature_ok"] is True

    # Tamper a signed metadata string outside /Contents and verify failure
    raw = bytearray(pdf_signed.read_bytes())
    target_idx = raw.find(b"Approved")
    assert target_idx >= 0
    raw[target_idx] = ord("X")
    tampered = tmp_path / "tampered.pdf"
    tampered.write_bytes(bytes(raw))
    tampered_ver = verify_pdf_signatures(str(tampered))
    assert tampered_ver["signed"] is True
    assert tampered_ver["all_valid"] is False

    # Same input/output path or wrong certificate password raises ValueError
    with pytest.raises(ValueError):
        sign_pdf_with_pkcs12(str(pdf_in), str(pdf_in), str(pfx), password="pass-123")
    with pytest.raises(ValueError):
        sign_pdf_with_pkcs12(str(pdf_in), str(tmp_path / "bad.pdf"), str(pfx), password="wrong")


def test_cli_batch_mode_merge_split_and_errors(tmp_path: Path) -> None:
    p1 = _make_sample_pdf(tmp_path / "one.pdf", "One")
    p2 = _make_sample_pdf(tmp_path / "two.pdf", "Two")
    merged = tmp_path / "merged.pdf"

    assert run_cli_batch(["--pdf-merge", str(p1), str(p2), "--output", str(merged)]) == 0
    assert merged.is_file()
    with pymupdf.open(str(merged)) as doc:
        assert len(doc) == 2

    split_dir = tmp_path / "split_out"
    assert run_cli_batch(["--pdf-split", str(merged), "--ranges", "1,2", "--output", str(split_dir)]) == 0
    assert len(list(split_dir.glob("*.pdf"))) == 2

    assert run_cli_batch(["--pdf-merge", str(p1)]) == 2
    assert run_cli_batch(["--metadata-strip", str(tmp_path / "missing.pdf"), "--output", str(tmp_path / "out.pdf")]) == 1
    assert run_cli_batch(["--help"]) is None


def test_webview2_detection_and_prompt(monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.setattr(app_main.sys, "platform", "win32")

    class _Key:
        def __init__(self, pv: str) -> None:
            self.pv = pv

        def __enter__(self) -> "_Key":
            return self

        def __exit__(self, *_args: object) -> None:
            return None

    fake_winreg = types.SimpleNamespace(  # noqa: 32 (mocked winreg API namespace)
        HKEY_LOCAL_MACHINE=1,  # noqa: 32 (mocked Windows registry constant)
        HKEY_CURRENT_USER=2,  # noqa: 32 (mocked Windows registry constant)
        OpenKey=lambda *_a: _Key("120.0.1.0"),  # noqa: 32 (mocked winreg API)
        QueryValueEx=lambda k, _n: (k.pv, 1),  # noqa: 32 (mocked winreg API)
    )
    monkeypatch.setitem(app_main.sys.modules, "winreg", fake_winreg)  # noqa: 32 (mocked winreg module)
    assert app_main.has_windows_webview2_runtime() is True

    def _missing(*_a: object) -> None:
        raise OSError("missing")

    fake_winreg_missing = types.SimpleNamespace(  # noqa: 32 (mocked winreg API namespace)
        HKEY_LOCAL_MACHINE=1,  # noqa: 32 (mocked Windows registry constant)
        HKEY_CURRENT_USER=2,  # noqa: 32 (mocked Windows registry constant)
        OpenKey=_missing,  # noqa: 32 (mocked winreg API)
        QueryValueEx=lambda *_a: ("", 1),  # noqa: 32 (mocked winreg API)
    )
    monkeypatch.setitem(app_main.sys.modules, "winreg", fake_winreg_missing)  # noqa: 32 (mocked winreg module)
    assert app_main.has_windows_webview2_runtime() is False

    shown: list[str] = []
    fake_user32 = types.SimpleNamespace(MessageBoxW=lambda _h, msg, _t, _f: shown.append(msg))
    monkeypatch.setattr(app_main.ctypes, "windll", types.SimpleNamespace(user32=fake_user32), raising=False)  # noqa: 32 (mocked windll dialog)
    app_main.prompt_missing_webview2()
    assert len(shown) == 1
    assert "webview2" in capsys.readouterr().err.lower()


def test_media_stream_server_resolves_only_registered_canonical_paths(tmp_path: Path) -> None:
    allowed = tmp_path / "sample.mp3"
    allowed.write_bytes(b"ID3" + b"\x00" * 64)
    server = MediaStreamServer()
    try:
        url = server.register(str(allowed))
        assert server.resolve_registered(str(allowed)) == str(allowed.resolve())
        assert server.resolve_registered(str(tmp_path / "other.mp3")) is None
        with urllib.request.urlopen(url, timeout=5) as resp:  # noqa: S310
            assert resp.status == 200
            assert resp.read().startswith(b"ID3")
    finally:
        server.stop()


def test_bundle_size_breakdown_and_appdir_staging(tmp_path: Path) -> None:
    fake_dist = tmp_path / "dist" / "FOSSEverything"
    internal = fake_dist / "_internal"
    (internal / "heavy").mkdir(parents=True)
    (internal / "heavy" / "big.bin").write_bytes(b"a" * 4096)
    (fake_dist / "FOSSEverything").write_bytes(b"bin")

    breakdown = build_exe.analyze_internal_bundle(str(fake_dist))
    assert breakdown == [("heavy", 4096)]

    appdir = build_appdir(fake_dist, tmp_path / "stage")
    assert (appdir / "AppRun").is_file()
    assert (appdir / "fosseverything.desktop").is_file()
    assert (appdir / "usr" / "bin" / "FOSSEverything").is_file()


def test_js_i18n_and_theme_system_default_catalog() -> None:
    i18n_text = Path("app/web/js/core/i18n.js").read_text(encoding="utf-8")
    theme_text = Path("app/web/js/core/theme.js").read_text(encoding="utf-8")
    assert "prefers-color-scheme: light" in theme_text
    assert "resolveInitialTheme" in theme_text
    assert "registerCatalog" in i18n_text
    assert "window.FOSS.t = t" in i18n_text
