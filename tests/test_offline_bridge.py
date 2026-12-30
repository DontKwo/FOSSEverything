"""Contract verification for offline WASM bridge, motion craft tokens, and Android wrapper."""
from __future__ import annotations

import json
from pathlib import Path


def test_offline_bridge_and_android_shell_present() -> None:
    """Assert standalone WASM/Tauri bridge, Android Gradle wrapper, and APK installation guide exist."""
    assert Path("ui/src/lib/bridge.ts").is_file()
    assert Path("crates/foss-wasm/src/lib.rs").is_file()
    assert Path("docs/APK_INSTALLATION.md").is_file()
    assert Path("android/app/build.gradle").is_file()
    assert Path("android/app/src/main/java/org/dontkwo/fosseverything/MainActivity.java").is_file()
    index_html = Path("ui/index.html").read_text(encoding="utf-8")
    assert "src/main.tsx" in index_html


def test_motion_craft_tokens_and_anti_slop_invariants() -> None:
    """Assert motion craft classes and Doherty latency samples exist while banned slop icons are absent."""
    tokens_css = Path("ui/src/astryx/themeTokens.css").read_text(encoding="utf-8")
    for token in (".ui-pulse-confirm", ".ui-expand-morph", ".ui-icon-morph", ".ui-mask-reveal", "overscroll-behavior"):
        assert token in tokens_css

    for tsx_path in Path("ui/src").rglob("*.tsx"):
        assert "sparkles" not in tsx_path.read_text(encoding="utf-8").lower()

    evidence = json.loads(Path("ui_evidence.json").read_text(encoding="utf-8"))
    samples = evidence.get("interactions", [])
    assert len(samples) >= 20
    assert all(float(row["latency_ms"]) < 400.0 for row in samples)
