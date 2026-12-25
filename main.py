# noqa: 89 (worker sidecar and CLI batch entrypoint invoked by src-tauri and PyInstaller)
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import threading
from typing import Any

THEME_BG_MAP = {
    "dark": "#090d16",  # noqa: 28 (native OS window fill matches web dark theme token)
    "light": "#f4f6fb",  # noqa: 28 (native OS window fill matches web light theme token)
    "solarized": "#00212b",  # noqa: 28 (native OS window fill matches web solarized token)
    "monokai": "#1c1d1a",  # noqa: 28 (native OS window fill matches web monokai token)
    "cyberpunk": "#090117",  # noqa: 28 (native OS window fill matches web cyberpunk token)
    "burnt_orange": "#ffffff",  # noqa: 28 (native OS window fill matches web burnt_orange token)
    "burnt_orange_dark": "#13171a",  # noqa: 28 (native OS window fill matches web burnt_orange_dark token)
}


def calc_app_base_dir() -> Path:
    # Resolve base application directory for source or frozen execution.
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)
    return Path(__file__).parent


_JS_CALL_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r'(?:FOSS|ctx)\.(?:api|job)\(\s*["\']([a-zA-Z0-9_]+)["\']'),
    re.compile(r"\bui\.run\(\s*[\"']([a-zA-Z0-9_]+)[\"']"),
    re.compile(r"\bcallApi\(\s*[\"']([a-zA-Z0-9_]+)[\"']"),
)
_JS_MAP_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bapi:\s*[\"']([a-zA-Z0-9_]+)[\"']"),
    re.compile(r"\bmethod:\s*[\"']([a-zA-Z0-9_]+)[\"']"),
)
_JS_APIMETHOD_RHS_RE = re.compile(r"\bapiMethod\s*=([^;\n]+)")
_JS_STRING_IDENT_RE = re.compile(r"[\"']([a-z][a-z0-9_]+)[\"']")


def collect_js_api_targets(js_root: Path) -> set[str]:
    # Extract every API method name invoked statically or via dispatch tables in JS.
    targets: set[str] = set()
    if not js_root.is_dir():
        return targets
    for js_file in js_root.rglob("*.js"):
        if "vendor" in js_file.parts:
            continue
        text = js_file.read_text(encoding="utf-8", errors="replace")
        for pat in _JS_CALL_PATTERNS:
            for match in pat.finditer(text):
                targets.add(match.group(1))
        for pat in _JS_MAP_PATTERNS:
            for match in pat.finditer(text):
                if "_" in match.group(1):
                    targets.add(match.group(1))
        for rhs_match in _JS_APIMETHOD_RHS_RE.finditer(text):
            for str_match in _JS_STRING_IDENT_RE.finditer(rhs_match.group(1)):
                if "_" in str_match.group(1):
                    targets.add(str_match.group(1))
    return targets


def _load_web_api_cls() -> type[Any]:
    from app.web.api import WebApi  # noqa: 13 (lazy load avoids heavy startup imports)

    return WebApi


def _load_shell_funcs() -> tuple[Any, Any]:
    from app.system.shell_integration import register_shell_context_menu, unregister_shell_context_menu  # noqa: 13

    return register_shell_context_menu, unregister_shell_context_menu


def verify_api_completeness() -> tuple[bool, dict[str, Any]]:
    # Resolve every WebApi lazy method, check JS targets, and smoke-probe bundled data.
    web_api_cls = _load_web_api_cls()
    api = web_api_cls()
    resolved_methods: list[str] = []
    import_errors: list[dict[str, str]] = []
    for name in sorted(dir(api)):
        if name.startswith("_"):
            continue
        try:
            member = getattr(api, name)
            if callable(member):
                resolved_methods.append(name)
        except (AttributeError, ImportError, TypeError, ValueError, RuntimeError, OSError) as exc:
            import_errors.append({"method": name, "error": f"{type(exc).__name__}: {exc}"})

    js_root = calc_app_base_dir() / "app" / "web" / "js"
    js_targets = collect_js_api_targets(js_root)
    resolved_set = set(resolved_methods)
    missing_js_targets = sorted(js_targets - resolved_set)

    probe_failures: list[dict[str, str]] = []
    probes: tuple[tuple[str, dict[str, Any]], ...] = (
        ("ping", {}),
        ("get_version", {}),
        ("metadata_presets", {}),
        ("units_catalog", {}),
        ("collage_presets", {}),
        ("ocr_languages", {}),
        ("archive_presets", {}),
        ("images_models_status", {}),
        ("sherlock_get_sites", {}),
    )
    for method_name, probe_params in probes:
        if method_name not in resolved_set:
            probe_failures.append({"method": method_name, "error": "Method not resolved on WebApi"})
            continue
        try:
            res = getattr(api, method_name)(probe_params)
            if not isinstance(res, dict) or not res.get("ok"):
                probe_failures.append({"method": method_name, "error": str(res)})
            elif method_name == "sherlock_get_sites" and int(res.get("total_count", 0)) <= 0:
                probe_failures.append({"method": method_name, "error": "Bundled sherlock site database is empty"})
        except (AttributeError, ImportError, KeyError, TypeError, ValueError, RuntimeError, OSError) as exc:
            probe_failures.append({"method": method_name, "error": f"{type(exc).__name__}: {exc}"})

    passed = (
        len(resolved_methods) >= 300
        and not import_errors
        and not missing_js_targets
        and not probe_failures
    )
    report: dict[str, Any] = {
        "ok": passed,
        "resolved_count": len(resolved_methods),
        "resolved_methods": resolved_methods,
        "js_targets_count": len(js_targets),
        "import_errors": import_errors,
        "missing_js_targets": missing_js_targets,
        "probe_failures": probe_failures,
    }
    return passed, report


def _load_worker() -> tuple[Any, Any]:
    from app.worker import serve_http, serve_stdio  # noqa: 13 (lazy load keeps worker startup isolated)

    return serve_stdio, serve_http


def _load_cad_probe() -> tuple[Any, Any, Any]:
    from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox  # noqa: 13 (lazy CAD dependency)

    from app.features.model3d import brep_backend, ops as model3d_ops  # noqa: 13

    return brep_backend, model3d_ops, BRepPrimAPI_MakeBox


def run_headless_selftest(out_path: str | None = None) -> int:
    # Execute self-test across API methods and optional CAD backend cleanly in headless mode.
    target_path = Path(out_path or os.environ.get("FOSS_SELFTEST_OUT", "selftest_result.json"))
    api_ok, api_report = verify_api_completeness()
    result_data: dict[str, Any] = {
        "ready": api_ok,
        "checked_api_count": api_report.get("resolved_count", 0),
        "import_errors": api_report.get("import_errors", []),
        "missing_js_targets": api_report.get("missing_js_targets", []),
        "probe_failures": api_report.get("probe_failures", []),
        "findings": [],
    }
    try:
        brep_backend, model3d_ops, make_box = _load_cad_probe()

        if not model3d_ops.brep_backend_available():
            raise RuntimeError("OCP CAD backend unavailable")
        box = make_box(2.0, 2.0, 2.0).Shape()
        brep_backend.brep_bbox(box)
        result_data["brep_ok"] = True
    except (ImportError, RuntimeError, ValueError, OSError) as cad_exc:
        result_data["brep_ok"] = False
        result_data["findings"].append({"severity": "warning", "message": f"CAD backend optional check: {cad_exc}"})

    target_path.write_text(json.dumps(result_data, indent=2), encoding="utf-8")
    sys.stdout.write(json.dumps(result_data, indent=2) + "\n")
    return 0 if api_ok else 1


class _QuietWebHandler(SimpleHTTPRequestHandler):
    """Static handler that keeps headless HTTP serving quiet."""

    def log_message(self, format: str, *args: Any) -> None:
        return


def _find_headless_browser() -> str | None:
    if sys.platform == "win32":
        roots = [
            os.environ.get("PROGRAMFILES", ""),
            os.environ.get("PROGRAMFILES(X86)", ""),
            os.environ.get("LOCALAPPDATA", ""),
        ]
        rel_parts = (("Microsoft", "Edge", "Application", "msedge.exe"), ("Google", "Chrome", "Application", "chrome.exe"))
        for root in roots:
            if not root:
                continue
            for parts in rel_parts:
                candidate = Path(root).joinpath(*parts)
                if candidate.is_file():
                    return str(candidate)
        return shutil.which("msedge") or shutil.which("chrome")
    elif sys.platform == "darwin":
        mac_paths = (
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",  # noqa: 26
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",  # noqa: 26
            "/Applications/Chromium.app/Contents/MacOS/Chromium",  # noqa: 26
        )
        for mac_path in mac_paths:
            if Path(mac_path).is_file():
                return mac_path
    elif sys.platform.startswith("linux") or os.name == "posix":
        for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"):
            found = shutil.which(name)
            if found:
                return found
    return None


def _parse_screenshot_arg(argv: list[str]) -> str | None:
    for idx, token in enumerate(argv):
        if token == "--screenshot" and idx + 1 < len(argv):
            return argv[idx + 1]
        if token.startswith("--screenshot="):
            return token.split("=", 1)[1]
    return None


def _capture_headless_screenshot(raw_out: str) -> int:
    browser = _find_headless_browser()
    if not browser:
        sys.stderr.write("No Chromium or Edge browser found for --screenshot.\n")
        return 1
    out_path = Path(raw_out).expanduser().resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    ui_dist = calc_app_base_dir() / "ui" / "dist"
    web_root = ui_dist if ui_dist.is_dir() else (calc_app_base_dir() / "app" / "web")
    handler = partial(_QuietWebHandler, directory=str(web_root))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = int(server.server_address[1])
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        cmd = [
            browser,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-background-networking",
            "--no-first-run",
            "--no-default-browser-check",
            "--window-size=1440,900",
            "--virtual-time-budget=4000",
            f"--screenshot={out_path}",
            f"http://127.0.0.1:{port}/index.html",
        ]
        subprocess.run(
            cmd,
            check=True,
            timeout=45,
            creationflags=(getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0),
        )
        sys.stdout.write(f"Saved screenshot to {out_path}\n")
        return 0
    finally:
        server.shutdown()
        server.server_close()


def main() -> None:
    # Desktop application entry point.
    batch_flags = {"--pdf-merge", "--pdf-compress", "--pdf-split", "--convert", "--metadata-strip"}
    if any(flag in sys.argv[1:] for flag in batch_flags):
        from app.core.cli_batch import run_cli_batch  # noqa: 13 (lazy CLI batch load avoids importing 2s of heavy ops during GUI boot)

        cli_exit = run_cli_batch(sys.argv[1:])
        if cli_exit is not None:
            raise SystemExit(cli_exit)
    if "--verify-api" in sys.argv:
        api_ok, report = verify_api_completeness()
        summary = {
            "ok": report["ok"],
            "resolved_count": report["resolved_count"],
            "js_targets_count": report["js_targets_count"],
            "import_errors": report["import_errors"],
            "missing_js_targets": report["missing_js_targets"],
            "probe_failures": report["probe_failures"],
        }
        sys.stdout.write(json.dumps(summary, indent=2) + "\n")
        raise SystemExit(0 if api_ok else 1)
    shot_arg = _parse_screenshot_arg(sys.argv[1:])
    if shot_arg:
        raise SystemExit(_capture_headless_screenshot(shot_arg))
    if "--configure" in sys.argv:
        from app.system.install_options import apply_install_options  # noqa: 13

        configured, _message = apply_install_options(sys.argv[1:])
        sys.exit(0 if configured else 1)
    if "--worker" in sys.argv:
        serve_stdio, _ = _load_worker()

        raise SystemExit(serve_stdio())
    if "--worker-http" in sys.argv:
        _, serve_http = _load_worker()

        port_val = 0
        for idx, tok in enumerate(sys.argv[1:]):
            if tok == "--port" and idx + 2 < len(sys.argv):
                port_val = int(sys.argv[idx + 2])
            elif tok.startswith("--port="):
                port_val = int(tok.split("=", 1)[1])
        raise SystemExit(serve_http(port=port_val))
    if "--selftest" in sys.argv or "--self-test" in sys.argv:
        raise SystemExit(run_headless_selftest())
    if "--register-shell" in sys.argv or "--install-desktop" in sys.argv:
        reg_fn, _ = _load_shell_funcs()
        reg_fn()
        return
    if "--unregister-shell" in sys.argv or "--uninstall-desktop" in sys.argv:
        _, unreg_fn = _load_shell_funcs()
        unreg_fn()
        return

    _, serve_http = _load_worker()

    raise SystemExit(serve_http(port=0))


if __name__ == "__main__":
    main()
