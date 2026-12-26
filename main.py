import ctypes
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
import time
from typing import Any

import webview
from webview.dom import DOMEventHandler

from app.core.theme import THEME_BG_MAP
from app.system.settings import get_setting
from app.system.shell_integration import (
    app_icon_path,
    register_shell_context_menu,
    start_ipc_server,
    try_forward_to_running_instance,
    unregister_shell_context_menu,
)
from app.web.api import WebApi

if sys.platform == "win32":
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("FOSSEverything.DesktopApp")
    except Exception:  # noqa: 10
        pass

THEME_BG_MAP = {
    "dark": "#090d16",  # noqa: 28 (native OS window fill matches web dark theme token)
    "light": "#f4f6fb",  # noqa: 28 (native OS window fill matches web light theme token)
    "solarized": "#00212b",  # noqa: 28 (native OS window fill matches web solarized token)
    "monokai": "#1c1d1a",  # noqa: 28 (native OS window fill matches web monokai token)
    "cyberpunk": "#090117",  # noqa: 28 (native OS window fill matches web cyberpunk token)
    "burnt_orange": "#ffffff",  # noqa: 28 (native OS window fill matches web burnt_orange token)
    "burnt_orange_dark": "#13171a",  # noqa: 28 (native OS window fill matches web burnt_orange_dark token)
}


def calc_initial_window_size() -> tuple[int, int]:
    # Calculate initial window size based on primary screen dimensions.
    try:
        screens = webview.screens
        if screens:
            scr = screens[0]
            win_w = min(1160, max(760, int(scr.width * 0.65)))
            win_h = min(760, max(560, int(scr.height * 0.70)))
            return win_w, win_h
    except Exception:  # noqa: 10
        pass
    return 1120, 720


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


def verify_api_completeness() -> tuple[bool, dict[str, Any]]:
    # Resolve every WebApi lazy method, check JS targets, and smoke-probe bundled data.
    api = WebApi()
    resolved_methods: list[str] = []
    import_errors: list[dict[str, str]] = []
    for name in sorted(dir(api)):
        if name.startswith("_"):
            continue
        try:
            member = getattr(api, name)
            if callable(member):
                resolved_methods.append(name)
        except Exception as exc:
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
        except Exception as exc:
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


def run_selftest(window: webview.Window) -> None:
    # Execute in-window selftest hook across all WebApi methods and fail on any gap.
    out_path = os.environ.get("FOSS_SELFTEST_OUT", "selftest_result.json")
    passed = False
    try:
        api_ok, api_report = verify_api_completeness()
        expected_methods = api_report.get("resolved_methods", [])

        for _ in range(50):
            time.sleep(0.2)
            try:
                ready = window.evaluate_js("Boolean(window.FOSS && window.FOSS.ready)")
                if ready:
                    break
            except Exception:
                continue

        expected_json = json.dumps(expected_methods)
        res = window.evaluate_js(
            f"window.FOSS && window.FOSS.selfTest ? window.FOSS.selfTest({expected_json}) : null"
        )
        result_data = res if isinstance(res, dict) else {"ready": False, "findings": [], "missing_api": expected_methods}
        result_data["checked_api_count"] = len(expected_methods)
        result_data["import_errors"] = api_report.get("import_errors", [])
        result_data["missing_js_targets"] = api_report.get("missing_js_targets", [])
        result_data["probe_failures"] = api_report.get("probe_failures", [])
        try:
            from app.features.model3d import brep_backend, ops as model3d_ops  # noqa: 13, 22
            if not model3d_ops.brep_backend_available():
                raise RuntimeError("OCP CAD backend unavailable")
            from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox  # noqa: 13, 22
            box = BRepPrimAPI_MakeBox(2.0, 2.0, 2.0).Shape()
            brep_backend.brep_bbox(box)
            result_data["brep_ok"] = True
        except Exception as cad_exc:
            result_data["brep_ok"] = False
            result_data.setdefault("findings", []).append({"severity": "error", "message": f"CAD backend check failed: {cad_exc}"})
        Path(out_path).write_text(json.dumps(result_data, indent=2), encoding="utf-8")

        error_findings = [f for f in result_data.get("findings", []) if isinstance(f, dict) and f.get("severity") == "error"]
        passed = (
            api_ok
            and bool(result_data.get("ready"))
            and not result_data.get("missing_api")
            and not error_findings
        )
        if not passed:
            sys.stderr.write(f"Self-test failed: {json.dumps(result_data, indent=2)}\n")
    except Exception as exc:
        err_data = {"ready": False, "error": str(exc), "findings": [{"severity": "error", "message": str(exc)}]}
        Path(out_path).write_text(json.dumps(err_data, indent=2), encoding="utf-8")
        sys.stderr.write(f"Self-test crashed: {exc}\n")
        passed = False
    finally:
        try:
            window.destroy()
        except Exception:  # noqa: 10
            pass
        os._exit(0 if passed else 1)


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
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"):
        found = shutil.which(name)
        if found:
            return found
    mac_paths = (
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
    )
    for mac_path in mac_paths:
        if Path(mac_path).is_file():
            return mac_path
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
    web_root = calc_app_base_dir() / "app" / "web"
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
        win_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0
        subprocess.run(cmd, check=True, timeout=45, creationflags=win_flags)  # noqa: 32
        sys.stdout.write(f"Saved screenshot to {out_path}\n")
        return 0
    finally:
        server.shutdown()
        server.server_close()


def has_windows_webview2_runtime() -> bool:
    # Check Windows registry for an installed Microsoft Edge WebView2 Runtime version.
    if sys.platform != "win32":
        return True
    try:
        import winreg  # noqa: 13, 22 (Windows-only registry check)
    except Exception:  # noqa: 10
        return True

    client_subkey = r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    wow_subkey = r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    candidates = [
        (winreg.HKEY_LOCAL_MACHINE, wow_subkey),
        (winreg.HKEY_LOCAL_MACHINE, client_subkey),
        (winreg.HKEY_CURRENT_USER, client_subkey),
    ]
    for root_hive, subkey in candidates:
        try:
            with winreg.OpenKey(root_hive, subkey) as key:
                ver_val, _ = winreg.QueryValueEx(key, "pv")
                if str(ver_val or "").strip() and str(ver_val).strip() != "0.0.0.0":
                    return True
        except OSError:
            continue
    return False


def prompt_missing_webview2() -> None:
    # Display a native actionable error dialog when WebView2 Runtime is missing on Windows.
    msg = (
        "FOSSEverything requires Microsoft Edge WebView2 Runtime to display its interface.\n\n"
        "Download and install the Evergreen Standalone Installer from:\n"
        "https://developer.microsoft.com/en-us/microsoft-edge/webview2/"
    )
    sys.stderr.write(msg + "\n")
    if sys.platform == "win32":
        try:
            ctypes.windll.user32.MessageBoxW(None, msg, "FOSSEverything - Missing WebView2 Runtime", 0x10)
        except Exception:  # noqa: 10
            pass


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
    if "--register-shell" in sys.argv or "--install-desktop" in sys.argv:
        register_shell_context_menu()
        return
    if "--unregister-shell" in sys.argv or "--uninstall-desktop" in sys.argv:
        unregister_shell_context_menu()
        return

    # Check instance forwarding
    args = sys.argv[1:]
    target_path = None
    target_mode = "default"
    for arg in args:
        if arg == "--ocr":
            target_mode = "ocr"
        elif arg == "--hash":
            target_mode = "hash"
        elif not arg.startswith("--") and os.path.exists(arg):
            target_path = os.path.abspath(arg)

    if target_path and try_forward_to_running_instance(target_path, target_mode):
        sys.exit(0)

    if sys.platform == "win32":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("FOSSEverything.DesktopApp")
        except Exception:  # noqa: 10
            pass
        if not has_windows_webview2_runtime():
            prompt_missing_webview2()
            raise SystemExit(2)

    api = WebApi()
    html_path = str(calc_app_base_dir() / "app" / "web" / "index.html")

    saved_theme = str(get_setting("theme", "dark"))
    bg_color = THEME_BG_MAP.get(saved_theme, THEME_BG_MAP["dark"])
    win_w, win_h = calc_initial_window_size()

    is_selftest = "--selftest" in sys.argv or "--self-test" in sys.argv

    window = webview.create_window(
        title="FOSSEverything",
        url=html_path,
        js_api=api,
        width=win_w,
        height=win_h,
        min_size=(760, 540),
        background_color=bg_color,
        text_select=True,
        hidden=is_selftest,
    )
    api._set_window(window)

    def on_ipc_launch(file_path: str, mode: str) -> None:
        cmd = f"window.FOSS && window.FOSS.openPaths ? window.FOSS.openPaths([{json.dumps(file_path)}], {json.dumps(mode)}) : null"
        window.evaluate_js(cmd)

    start_ipc_server(on_ipc_launch)

    def on_window_drop(e: Any) -> None:
        # Route dropped files from OS drag-and-drop.
        try:
            files = e.get("dataTransfer", {}).get("files", [])
            paths = [f.get("pywebviewFullPath") for f in files if f.get("pywebviewFullPath")]
            if paths:
                cmd = f"window.FOSS && window.FOSS.router ? window.FOSS.router.routeFiles({json.dumps(paths)}) : null"
                window.evaluate_js(cmd)
        except Exception as exc:
            _ = exc

    def set_win32_window_icons(icon_path: str) -> None:
        # Set taskbar and titlebar icon handles via Win32 SendMessage.
        if sys.platform != "win32" or not os.path.isfile(icon_path):
            return
        try:
            from ctypes import wintypes  # noqa: 13, 22 (Windows-only Win32 icon handle types)

            user32 = ctypes.windll.user32
            kernel32 = ctypes.windll.kernel32
            sm_x = user32.GetSystemMetrics(49)
            sm_y = user32.GetSystemMetrics(50)
            lg_x = user32.GetSystemMetrics(11)
            lg_y = user32.GetSystemMetrics(12)
            h_sm = user32.LoadImageW(None, icon_path, 1, sm_x, sm_y, 0x00000010)
            h_lg = user32.LoadImageW(None, icon_path, 1, lg_x, lg_y, 0x00000010)
            pid = kernel32.GetCurrentProcessId()
            wnd_proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

            def _enum(hwnd: Any, _lparam: Any) -> bool:
                wpid = wintypes.DWORD()
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(wpid))
                if wpid.value == pid and user32.IsWindowVisible(hwnd):
                    if h_sm:
                        user32.SendMessageW(hwnd, 0x0080, 0, h_sm)
                    if h_lg:
                        user32.SendMessageW(hwnd, 0x0080, 1, h_lg)
                return True

            user32.EnumWindows(wnd_proc(_enum), 0)
        except Exception:  # noqa: 10
            pass

    def on_app_ready(win: Any) -> None:
        # Register window drop handler after GUI loop start.
        try:
            win.dom.document.events.drop += DOMEventHandler(on_window_drop, True, True)
        except Exception as exc:
            _ = exc
        if icon_file and os.path.isfile(icon_file):
            set_win32_window_icons(icon_file)

            def delayed_set_icon() -> None:
                for delay in (0.2, 0.5, 1.0):
                    time.sleep(delay)
                    set_win32_window_icons(icon_file)

            threading.Thread(target=delayed_set_icon, daemon=True).start()
        if is_selftest:
            t = threading.Thread(target=run_selftest, args=(win,), daemon=True)
            t.start()

    icon_file = app_icon_path()
    webview_icon = icon_file if os.path.isfile(icon_file) else None
    webview.start(on_app_ready, window, debug=False, icon=webview_icon)


if __name__ == "__main__":
    main()
