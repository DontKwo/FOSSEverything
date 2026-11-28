import os
from pathlib import Path
import threading

import pytest
from PIL import Image

from app.features.image.ops import (
    BACKGROUND_REMOVAL_MODELS,
    REMBG_MODEL_CATALOG,
    ModelDownloadCancelledError,
    delete_rembg_model,
    download_rembg_model_with_progress,
    get_rembg_models_dir,
    list_rembg_models_status,
    rembg_runtime_available,
)
from app.system.jobs import JobContext
from app.web.api.tool_images import ImagesApiMixin


class MockApiServer(ImagesApiMixin):
    # Test harness implementing ImagesApiMixin for RPC contract testing.
    pass


def test_rembg_models_dir(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    # Verify unified rembg storage directory resolution and environment variable wiring.
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    unified_dir = get_rembg_models_dir()
    expected_dir = str(tmp_path / ".u2net")
    assert Path(unified_dir) == Path(expected_dir)
    assert os.environ.get("REMBG_HOME") == unified_dir
    assert os.environ.get("U2NET_HOME") == unified_dir
    assert os.path.isdir(unified_dir)


def test_rembg_model_status_and_delete(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    # Verify model presence detection and cleanup behavior in unified storage.
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    models_dir = get_rembg_models_dir()

    initial_status = list_rembg_models_status()
    u2netp_status = next(item for item in initial_status["models"] if item["id"] == "u2netp")
    assert not u2netp_status["downloaded"]
    assert u2netp_status["status"] == "pending"
    assert u2netp_status["disk_bytes"] == 0

    dummy_onnx = Path(models_dir) / "u2netp.onnx"
    dummy_payload = b"FAKE_ONNX_MODEL_BYTES_FOR_TESTING"
    dummy_onnx.write_bytes(dummy_payload)

    updated_status = list_rembg_models_status()
    u2netp_updated = next(item for item in updated_status["models"] if item["id"] == "u2netp")
    assert u2netp_updated["downloaded"]
    assert u2netp_updated["status"] == "downloaded"
    assert u2netp_updated["disk_bytes"] == len(dummy_payload)

    after_delete = delete_rembg_model("u2netp")
    u2netp_deleted = next(item for item in after_delete["models"] if item["id"] == "u2netp")
    assert not u2netp_deleted["downloaded"]
    assert u2netp_deleted["disk_bytes"] == 0
    assert not dummy_onnx.exists()


def test_rembg_catalog_entries() -> None:
    # Verify completeness and validity of model catalog definitions.
    assert len(REMBG_MODEL_CATALOG) >= 15
    for catalog_entry in REMBG_MODEL_CATALOG:
        assert isinstance(catalog_entry["id"], str)
        assert len(catalog_entry["id"]) > 0
        assert isinstance(catalog_entry["label"], str)
        assert len(catalog_entry["label"]) > 0
        assert catalog_entry["size_mb"] > 0
        assert catalog_entry["expected_bytes"] > 0
        assert isinstance(catalog_entry["filenames"], list)
        assert len(catalog_entry["filenames"]) >= 1


def test_images_flip_vertical(tmp_path: Path) -> None:
    # Verify vertical flipping transforms pixels vertically rather than horizontally.
    test_image = Image.new("RGBA", (10, 20), (0, 0, 0, 255))
    for pixel_x in range(10):
        test_image.putpixel((pixel_x, 0), (255, 0, 0, 255))

    input_path = tmp_path / "top_red.png"
    output_path = tmp_path / "flipped.png"
    test_image.save(input_path)

    api_harness = MockApiServer()
    api_result = api_harness.images_flip({
        "file_path": str(input_path),
        "direction": "vertical",
        "output_path": str(output_path),
    })

    assert api_result["ok"]
    assert output_path.exists()

    flipped_image = Image.open(output_path)
    assert flipped_image.size == (10, 20)
    assert flipped_image.getpixel((0, 0)) == (0, 0, 0, 255)
    assert flipped_image.getpixel((0, 19)) == (255, 0, 0, 255)


def test_images_save_preview_follows_extension(tmp_path: Path) -> None:
    # Verify the preview data URL is saved in the format of the chosen extension.
    import base64
    import io

    source = Image.new("RGBA", (12, 8), (10, 200, 30, 255))
    buffer = io.BytesIO()
    source.save(buffer, format="PNG")
    data_url = "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")

    api_harness = MockApiServer()
    for ext, expected in (("webp", "WEBP"), ("jpg", "JPEG"), ("png", "PNG")):
        out_path = tmp_path / f"transformed.{ext}"
        result = api_harness.images_save_preview({"data_url": data_url, "output_path": str(out_path), "quality": 70})
        assert result["ok"]
        with Image.open(out_path) as saved:
            assert saved.format == expected
            assert saved.size == (12, 8)


def test_rembg_runtime_and_non_conflicting_defaults(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    # Verify lazy runtime probe, consistent default labels, and summary status fields.
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))

    status = list_rembg_models_status()
    assert isinstance(status["runtime_available"], bool)
    assert status["total_downloaded_mb"] == 0.0
    assert "Default" in BACKGROUND_REMOVAL_MODELS["u2net"][0]
    assert "Default" not in BACKGROUND_REMOVAL_MODELS["bria-rmbg"][0]
    assert "Default" not in BACKGROUND_REMOVAL_MODELS["isnet-general-use"][0]
    u2net_entry = next(item for item in REMBG_MODEL_CATALOG if item["id"] == "u2net")
    isnet_entry = next(item for item in REMBG_MODEL_CATALOG if item["id"] == "isnet-general-use")
    assert "Default" in u2net_entry["label"]
    assert "Default" not in isnet_entry["label"]

    monkeypatch.setattr("importlib.util.find_spec", lambda name: None)
    assert rembg_runtime_available() is False
    monkeypatch.setattr("importlib.util.find_spec", lambda name: object())
    assert rembg_runtime_available() is True


def test_download_rembg_model_with_progress_and_cancel(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    # Verify offline mocked chunked progress updates, cancellation, and ParamError handling.
    import pooch
    import rembg

    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    models_dir = Path(get_rembg_models_dir())

    def fake_new_session(model_name: str, **kwargs: object) -> object:
        dl = pooch.HTTPDownloader(timeout=10)
        dl.progressbar.reset(100)
        dl.progressbar.update(50)
        dl.progressbar.update(50)
        dl.progressbar.close()
        (models_dir / f"{model_name}.onnx").write_bytes(b"FAKE_ONNX")
        return {"session": model_name}

    monkeypatch.setattr(rembg, "new_session", fake_new_session)
    updates: list[tuple[float, str]] = []
    status = download_rembg_model_with_progress("u2netp", progress_cb=lambda f, m: updates.append((f, m)))
    assert any(item["id"] == "u2netp" and item["downloaded"] for item in status["models"])
    assert len(updates) >= 3
    assert updates[-1][0] == 1.0

    # Verify cancellation cleans up .tmp artifacts and raises ModelDownloadCancelledError.
    leftover_tmp = models_dir / "partial.onnx.tmp"
    leftover_tmp.write_bytes(b"PARTIAL")

    def fake_cancelled_session(model_name: str, **kwargs: object) -> object:
        dl = pooch.HTTPDownloader(timeout=10)
        dl.progressbar.reset(100)
        dl.progressbar.update(25)
        return {}

    monkeypatch.setattr(rembg, "new_session", fake_cancelled_session)
    with pytest.raises(ModelDownloadCancelledError):
        download_rembg_model_with_progress("silueta", cancel_check=lambda: True)
    assert not leftover_tmp.exists()

    # Verify API contract on empty params and cancel response via JobContext.
    api = MockApiServer()
    bad_res = api.images_download_model({})
    assert bad_res["ok"] is False
    assert bad_res["code"] == "ParamError"

    cancel_flag = threading.Event()
    cancel_flag.set()
    job_ctx = JobContext("job-test", cancel_flag)
    monkeypatch.setattr("app.system.jobs.get_current_job_ctx", lambda: job_ctx)
    cancelled_res = api.images_download_model({"model": "silueta"})
    assert cancelled_res["ok"] is False
    assert cancelled_res["code"] == "Cancelled"



def test_images_models_status_reports_badges(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    # Verify every catalog model reports a downloaded or pending status and a size label.
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    (tmp_path / ".u2net").mkdir()
    (tmp_path / ".u2net" / "u2net.onnx").write_bytes(b"FAKE")
    result = MockApiServer().images_models_status({})
    assert result["ok"]
    by_id = {item["id"]: item for item in result["models"]}
    assert by_id["u2net"]["status"] == "downloaded"
    assert by_id["u2netp"]["status"] == "pending"
    assert by_id["u2netp"]["download_size"].endswith("MB")
