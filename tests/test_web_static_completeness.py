"""Contract tests for pure-Rust + Astryx React/TS + Tauri v2 workspace completeness."""
from __future__ import annotations

from pathlib import Path


def test_web_static_completeness() -> None:
    """Assert all Rust engine modules, Tauri host, UI studios, and Astryx primitives exist and decode as UTF-8."""
    required_files = [
        "crates/foss-core/src/lib.rs",
        "crates/foss-wasm/src/lib.rs",
        "src-tauri/src/main.rs",
        "app/worker.py",
        "ui/index.html",
        "ui/src/main.tsx",
        "ui/src/App.tsx",
        "ui/src/astryx/MotionPrimitives.tsx",
        "ui/src/astryx/themeTokens.css",
        "ui/src/lib/bridge.ts",
        "ui/src/lib/catalog.ts",
        "ui/src/lib/store.ts",
        "ui/src/lib/themes.ts",
        "ui/src/components/CommandPalette.tsx",
        "ui/src/components/CustomizeModal.tsx",
        "ui/src/components/ThreeViewport.tsx",
        "ui/src/components/ToolHeader.tsx",
        "ui/src/studios/HomeHub.tsx",
        "ui/src/studios/DocumentStudios.tsx",
        "ui/src/studios/VisualStudios.tsx",
        "ui/src/studios/FileMediaStudios.tsx",
        "ui/src/studios/DataTextStudios.tsx",
        "ui/src/studios/SecurityQrStudios.tsx",
    ]
    for rel in required_files:
        p = Path(rel)
        assert p.is_file(), f"Missing v2 workspace file: {rel}"
        p.read_text(encoding="utf-8")
