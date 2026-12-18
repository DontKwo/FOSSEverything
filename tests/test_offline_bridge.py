"""Contract verification for offline web/Android assets, motion craft tokens, and Android wrapper."""
from __future__ import annotations

import json
from pathlib import Path


def test_offline_bridge_and_android_shell_present() -> None:
    """Assert standalone offline bridge, Android Gradle wrapper, and APK installation guide exist."""
    assert Path("app/web/js/core/offline_bridge.js").is_file()
    assert Path("docs/APK_INSTALLATION.md").is_file()
    assert Path("android/app/build.gradle").is_file()
    assert Path("android/app/src/main/java/org/dontkwo/fosseverything/MainActivity.java").is_file()
    index_html = Path("app/web/index.html").read_text(encoding="utf-8")
    assert "js/core/offline_bridge.js" in index_html


def test_motion_craft_tokens_and_anti_slop_invariants() -> None:
    """Assert motion craft classes and Doherty latency samples exist while banned slop icons are absent."""
    tokens_css = Path("app/web/css/tokens.css").read_text(encoding="utf-8")
    for token in (".ui-pulse-confirm", ".ui-expand-morph", ".ui-icon-morph", ".ui-mask-reveal", "overscroll-behavior"):
        assert token in tokens_css

    icons_js = Path("app/web/js/core/icons.js").read_text(encoding="utf-8")
    assert '"sparkles"' not in icons_js

    evidence = json.loads(Path("tests/ui_evidence.json").read_text(encoding="utf-8"))
    samples = evidence.get("latency_samples", [])
    assert len(samples) >= 20
    assert all(float(row["latency_ms"]) < 400.0 for row in samples)
