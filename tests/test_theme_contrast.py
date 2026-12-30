"""WCAG AA contrast verification across every Astryx theme preset in ui/src/lib/themes.ts."""
from __future__ import annotations

from pathlib import Path
import re

from app.core.theme import THEME_BG_MAP


def calc_hex_to_rgb(hex_str: str) -> tuple[float, float, float]:
    """Convert hex color string to float RGB tuple."""
    h = hex_str.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return float(int(h[0:2], 16)), float(int(h[2:4], 16)), float(int(h[4:6], 16))


def calc_luminance(rgb: tuple[float, float, float]) -> float:
    """Compute relative luminance from RGB 0-255 tuple."""
    chan: list[float] = []
    for channel_val in rgb:
        norm = channel_val / 255.0
        linear_channel = norm / 12.92 if norm <= 0.03928 else ((norm + 0.055) / 1.055) ** 2.4
        chan.append(linear_channel)
    lum_red = 0.2126 * chan[0]
    lum_green = 0.7152 * chan[1]
    lum_blue = 0.0722 * chan[2]
    return lum_red + lum_green + lum_blue


def calc_contrast_ratio(c1_str: str, c2_str: str) -> float:
    """Compute WCAG contrast ratio between two hex color strings."""
    l1 = calc_luminance(calc_hex_to_rgb(c1_str))
    l2 = calc_luminance(calc_hex_to_rgb(c2_str))
    return (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05)


def calc_load_themes() -> dict[str, dict[str, str]]:
    """Parse THEME_PRESETS from ui/src/lib/themes.ts into per-preset hex token maps."""
    themes_ts = Path("ui/src/lib/themes.ts").read_text(encoding="utf-8")
    blocks = re.findall(
        r"id:\s*'([a-z0-9_]+)'[^}]*?tokens:\s*\{([^}]+)\}",
        themes_ts,
        re.DOTALL,
    )
    presets: dict[str, dict[str, str]] = {}
    for preset_id, body in blocks:
        tokens = dict(re.findall(r"([a-zA-Z0-9]+):\s*'(#[0-9a-fA-F]{6})'", body))
        presets[preset_id] = tokens
    return presets


def test_theme_contrast() -> None:
    """Assert all 10 Astryx theme presets satisfy WCAG AA contrast ratios."""
    themes = calc_load_themes()
    assert len(themes) >= 10, f"Expected 10 presets, found {list(themes.keys())}"

    violations: list[str] = []
    for preset_id, tokens in themes.items():
        for bg_key in ("bg", "surface", "surface2"):
            cr = calc_contrast_ratio(tokens["text"], tokens[bg_key])
            if cr < 7.0:
                violations.append(f"[{preset_id}] text on {bg_key}: {cr:.2f} < 7.0")
            cr_muted = calc_contrast_ratio(tokens["muted"], tokens[bg_key])
            if cr_muted < 4.5:
                violations.append(f"[{preset_id}] muted on {bg_key}: {cr_muted:.2f} < 4.5")
        cr_acc = calc_contrast_ratio(tokens["accentText"], tokens["accent"])
        if cr_acc < 4.5:
            violations.append(f"[{preset_id}] accentText on accent: {cr_acc:.2f} < 4.5")

    assert not violations, f"Theme contrast violations ({len(violations)}):\n" + "\n".join(violations[:30])


def test_theme_bg_map_matches_css_themes() -> None:
    """Ensure dark/light core theme background map and Astryx CSS tokens stay valid."""
    assert "dark" in THEME_BG_MAP
    assert "light" in THEME_BG_MAP
    css_text = Path("ui/src/astryx/themeTokens.css").read_text(encoding="utf-8")
    assert "color-scheme: dark;" in css_text
    assert '[data-color-scheme="light"]' in css_text
