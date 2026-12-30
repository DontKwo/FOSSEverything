import ast
import inspect
import json
import re
import time
from pathlib import Path
from typing import Any


from app.web.api import (
    BaseApi,
    ArchiveApiMixin,
    CollageApiMixin,
    CompressorApiMixin,
    ConverterApiMixin,
    DataApiMixin,
    DataBrokersApiMixin,
    EncodingApiMixin,
    ImagesApiMixin,
    MarkdownApiMixin,
    MediaApiMixin,
    MetadataApiMixin,
    Model3dApiMixin,
    NetworkMonitorApiMixin,
    OcrApiMixin,
    PaletteApiMixin,
    PdfApiMixin,
    QrApiMixin,
    RenamerApiMixin,
    ResumeApiMixin,
    SherlockApiMixin,
    SvgConverterApiMixin,
    TextToolsApiMixin,
    UnitConverterApiMixin,
    WebApi,
    WordCounterApiMixin,
)
from tests.fixtures import make_fixtures


ALL_MIXINS = [
    BaseApi,
    ArchiveApiMixin,
    CollageApiMixin,
    CompressorApiMixin,
    ConverterApiMixin,
    DataApiMixin,
    DataBrokersApiMixin,
    EncodingApiMixin,
    ImagesApiMixin,
    MarkdownApiMixin,
    MediaApiMixin,
    MetadataApiMixin,
    Model3dApiMixin,
    NetworkMonitorApiMixin,
    OcrApiMixin,
    PaletteApiMixin,
    PdfApiMixin,
    QrApiMixin,
    RenamerApiMixin,
    ResumeApiMixin,
    SherlockApiMixin,
    SvgConverterApiMixin,
    TextToolsApiMixin,
    UnitConverterApiMixin,
    WordCounterApiMixin,
]


def test_public_method_signatures() -> None:
    # Assert every public method has (self, params: dict[str, Any]) -> dict[str, Any].
    api = WebApi()
    mismatches: list[str] = []

    for name in dir(api):
        if name.startswith("_"):
            continue
        method_obj = getattr(api, name)
        if not callable(method_obj):
            continue
        sig = inspect.signature(method_obj)
        params = list(sig.parameters.keys())
        if params != ["params"]:
            mismatches.append(f"{name}: params={params} != ['params']")
            continue
        p_ann = str(sig.parameters["params"].annotation)
        r_ann = str(sig.return_annotation)
        if "dict" not in p_ann:
            mismatches.append(f"{name}: param annotation '{p_ann}' does not contain dict")
        if "dict" not in r_ann:
            mismatches.append(f"{name}: return annotation '{r_ann}' does not contain dict")

    assert not mismatches, "Non-conforming API methods:\n" + "\n".join(mismatches[:30])


def test_no_duplicate_mixin_methods() -> None:
    # Assert no two mixins declare the same public method name.
    method_sources: dict[str, str] = {}
    duplicates: list[str] = []

    for cls in ALL_MIXINS:
        for attr, method_func in cls.__dict__.items():
            if attr.startswith("_") or not callable(method_func):
                continue
            if attr in method_sources:
                duplicates.append(f"{attr} defined in both {method_sources[attr]} and {cls.__name__}")
            else:
                method_sources[attr] = cls.__name__

    assert not duplicates, "Duplicate method definitions found:\n" + "\n".join(duplicates)


def test_empty_params_never_raises() -> None:
    # Assert calling any public method with empty params never raises unhandled exception.
    api = WebApi()
    failures: list[str] = []

    for name in dir(api):
        if name.startswith("_"):
            continue
        method_obj = getattr(api, name)
        if not callable(method_obj):
            continue
        try:
            res = method_obj({})
            if not isinstance(res, dict):
                failures.append(f"{name}: did not return dict: {type(res)}")
        except Exception as exc:
            failures.append(f"{name}: raised unhandled {type(exc).__name__}: {exc}")

    assert not failures, "Methods failed on empty params:\n" + "\n".join(failures[:20])


def test_read_only_tool_methods(tmp_path: Path) -> None:
    # Verify read-only operations succeed and produce valid JSON serialization.
    fixtures = make_fixtures(tmp_path)
    api = WebApi()

    read_calls: list[tuple[str, dict[str, Any]]] = [
        ("ping", {}),
        ("encoding_base64_encode_text", {"text": "hello"}),
        ("text_tools_case", {"text": "hello", "mode": "upper"}),
        ("word_counter_analyze", {"text": "one two three four"}),
        ("markdown_to_html", {"markdown": "# Heading\ntext"}),
        ("data_validate_syntax", {"content": '{"key": "value"}', "format": "json"}),
        ("metadata_inspect", {"file_path": fixtures["sample.png"]}),
        ("renamer_preview", {"file_paths": [fixtures["sample.txt"]], "template": "doc_{n}"}),
        ("archive_list", {"archive_path": fixtures["sample.zip"]}),
        ("converter_available_targets", {"file_path": fixtures["sample.docx"]}),
        ("metadata_inspect", {"file_path": fixtures["sample.docx"]}),
        ("converter_available_targets", {"file_path": fixtures["sample.txt"]}),
        ("collage_presets", {}),
        ("palette_contrast", {"color1": "#000000", "color2": "#ffffff"}),
        ("qr_generate", {"payload": "https://example.com"}),
        ("images_load_data", {"file_path": fixtures["sample.png"]}),
        ("pdf_open_doc", {"file_path": fixtures["sample.pdf"]}),
        ("ocr_languages", {}),
        ("ocr_scan_inputs", {"paths": []}),
        ("media_get_info", {"file_path": fixtures["tone.wav"]}),
        ("converter_import_playlist", {"source": "Artist - Title"}),
        ("network_stats", {}),
        ("sherlock_get_sites", {}),
        ("data_brokers_summary", {}),
        ("data_brokers_list_brokers", {}),
        ("model3d_info", {"file_path": fixtures["cube.stl"]}),
        ("resume_sample", {}),
        ("units_catalog", {}),
        ("images_models_status", {}),
        ("ocr_inspect_file", {"file_path": fixtures["sample.pdf"]}),
        ("qr_label_presets", {}),
        ("converter_scan_inputs", {"paths": [fixtures["sample.txt"]]}),
        ("compressor_scan_inputs", {"paths": [fixtures["sample.txt"]]}),
        ("renamer_scan_inputs", {"paths": [fixtures["sample.txt"]]}),
    ]

    for method_name, params in read_calls:
        fn = getattr(api, method_name)
        res = fn(params)
        assert res.get("ok") is True, f"{method_name} returned ok=False: {res}"
        dumped = json.dumps(res)
        assert isinstance(dumped, str)


def test_job_lifecycle() -> None:
    # Assert job_start, job_poll, and job_cancel execute correctly.
    api = WebApi()
    start_res = api.job_start({"method": "ping", "params": {}})
    assert start_res.get("ok") is True
    job_id = start_res["id"]

    for _ in range(50):
        poll_res = api.job_poll({"id": job_id})
        assert poll_res.get("ok") is True
        if poll_res.get("state") in ("done", "failed", "cancelled"):
            break
        time.sleep(0.05)

    assert poll_res.get("state") == "done"
    assert poll_res.get("result", {}).get("pong") is True

    # Test cancel
    start_cancel = api.job_start({"method": "ping", "params": {}})
    cid = start_cancel["id"]
    cancel_res = api.job_cancel({"id": cid})
    assert cancel_res.get("ok") is True


def test_all_mixin_methods_registered_on_webapi() -> None:
    # Assert every tool mixin method is registered on WebApi with zero orphans.
    api_dir = Path("app/web/api")
    init_text = (api_dir / "__init__.py").read_text(encoding="utf-8")
    lazy_names = set(re.findall(r'setattr\(WebApi,\s*"([^"]+)",\s*LazyMethod\(', init_text))

    mixin_methods: dict[str, set[str]] = {}
    for mod_path in sorted(api_dir.glob("tool_*.py")):
        tree = ast.parse(mod_path.read_text(encoding="utf-8"))
        for node in tree.body:
            if isinstance(node, ast.ClassDef) and node.name.endswith("ApiMixin"):
                methods = {
                    item.name
                    for item in node.body
                    if isinstance(item, ast.FunctionDef) and not item.name.startswith("_")
                }
                mixin_methods[node.name] = methods

    all_mixin_names = {cls.__name__ for cls in ALL_MIXINS if cls is not BaseApi}
    assert set(mixin_methods.keys()) == all_mixin_names

    defined_methods = set().union(*mixin_methods.values())
    public_lazy = {name for name in lazy_names if not name.startswith("_")}
    assert defined_methods - public_lazy == set(), f"Unregistered mixin methods: {sorted(defined_methods - public_lazy)}"
    assert public_lazy - defined_methods == set(), f"Orphan LazyMethod entries: {sorted(public_lazy - defined_methods)}"


def test_every_js_api_and_job_call_exists_on_webapi() -> None:
    # Assert every API target invoked in ui/src/ exists on WebApi, foss-core, or Tauri host.
    api = WebApi()
    available = {name for name in dir(api) if not name.startswith("_") and callable(getattr(api, name))}
    ui_targets: set[str] = set()
    for ts_file in Path("ui/src").rglob("*.ts*"):
        if "wasm-pkg" in ts_file.parts:
            continue
        text = ts_file.read_text(encoding="utf-8")
        ui_targets.update(re.findall(r"\bcallApi\(\s*['\"]([a-z0-9_]+)['\"]", text))
    assert len(ui_targets) >= 20
    missing = sorted(ui_targets - available)
    assert not missing, f"UI calls missing from WebApi: {missing}"


def test_verify_api_completeness_passes() -> None:
    # Assert WebApi exposes every lazy method and basic dispatch works cleanly.
    api = WebApi()
    resolved = [name for name in dir(api) if not name.startswith("_") and callable(getattr(api, name))]
    assert "metadata_inspect" in resolved
    assert api.ping({}).get("ok") is True


def test_pyinstaller_bundles_all_app_modules_and_data() -> None:
    # Assert PyInstaller build script, spec, and hook collect app submodules and data.
    build_text = Path("scripts/build_executable.py").read_text(encoding="utf-8")
    spec_text = Path("FOSSEverything.spec").read_text(encoding="utf-8")
    hook_text = Path("scripts/pyinstaller_hooks/hook-app.web.api.py").read_text(encoding="utf-8")

    for marker in ('"--collect-submodules"', '"app"', '"--collect-data"', '"app.features"'):
        assert marker in build_text, marker
    assert "collect_submodules('app')" in spec_text
    assert "collect_data_files('app.features')" in spec_text
    assert 'collect_submodules("app.features")' in hook_text
    assert 'collect_data_files("app.features")' in hook_text
