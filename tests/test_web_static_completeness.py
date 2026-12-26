from pathlib import Path


def test_web_static_completeness() -> None:
    # Assert all required files exist and are valid UTF-8.
    expected_tools = [
        "archive.js", "collage.js", "compressor.js", "converter.js",
        "data.js", "data_brokers.js", "encoding.js", "images.js", "markdown.js",
        "media.js", "metadata.js", "model3d.js", "network_monitor.js",
        "ocr.js", "palette.js", "pdf.js",
        "qr.js", "renamer.js", "resume.js", "sherlock.js", "svg_converter.js",
        "text_tools.js", "unit_converter.js"
    ]
    expected_css = [
        "tokens.css", "themes.css", "base.css",
        "layout.css", "components.css", "tools.css"
    ]

    web_dir = Path("app/web")
    assert (web_dir / "js" / "core" / "offline_bridge_tools.js").is_file()
    assert (web_dir / "data" / "web_catalog.json").is_file()

    for tool in expected_tools:
        p = web_dir / "js" / "tools" / tool
        assert p.exists(), f"Tool JS missing: {p}"
        p.read_text(encoding="utf-8")

    for css in expected_css:
        p = web_dir / "css" / css
        assert p.exists(), f"CSS missing: {p}"
        p.read_text(encoding="utf-8")

    icons_p = web_dir / "js" / "core" / "icons.js"
    assert icons_p.exists(), f"Icons missing: {icons_p}"
    icons_p.read_text(encoding="utf-8")
