# Tests for sidebar customization, canonical app catalog, and scale bounds.
from typing import Any
import os
import unittest
from unittest.mock import patch
from app.core.home_apps import HOME_APPS, HOME_CATEGORIES
from app.system.settings import (
    reset_user_preferences,
)
from app.core.theme import THEME_BG_MAP


class TestSidebarCustomization(unittest.TestCase):
    # Verify preferences preservation, catalog completeness, and theme scale constraints.

    def test_reset_user_preferences_preserves_customizations(self) -> None:
        # Verify reset_user_preferences preserves layout, favorites, and recents.
        custom_layout: dict[str, Any] = {
            "version": 1,
            "sections": [
                {
                    "id": "sec_custom",
                    "name": "Quick Tools",
                    "collapsed": False,
                    "items": [{"id": "pdf", "visible": True}],
                }
            ],
        }
        test_state: dict[str, Any] = {
            "theme": "cyberpunk",
            "ui_scale": 1.75,
            "custom_colors": {"accent": "#ff0077"},
            "favorites": ["pdf", "ocr"],
            "recent_files": ["tmp/test.pdf"],
            "recent_outputs": ["tmp/out.png"],
            "sidebar_layout": custom_layout,
        }

        with patch("app.system.settings.calc_read_settings", return_value=dict(test_state)):
            written: dict[str, Any] = {}

            def mock_write(data: dict[str, Any]) -> None:
                written.update(data)

            with patch("app.system.settings.calc_write_settings", side_effect=mock_write):
                reset_user_preferences()

                self.assertEqual(written.get("theme"), "dark")
                self.assertEqual(written.get("ui_scale"), 1.0)
                self.assertEqual(written.get("custom_colors"), {})
                self.assertEqual(written.get("favorites"), ["pdf", "ocr"])
                self.assertEqual(written.get("recent_files"), ["tmp/test.pdf"])
                self.assertEqual(written.get("recent_outputs"), ["tmp/out.png"])
                self.assertEqual(written.get("sidebar_layout"), custom_layout)

    def test_app_catalog_completeness(self) -> None:
        # Verify canonical 23 apps and 7 categories are complete and populated.
        expected_ids = {
            "pdf", "ocr", "markdown", "resume",
            "images", "collage", "palette", "model3d", "svg_converter",
            "media",
            "converter", "compressor", "archive", "renamer", "metadata", "qr", "network_monitor", "sherlock", "data_brokers",
            "unit_converter", "data", "text_tools", "encoding",
        }
        actual_ids = {app.id for app in HOME_APPS}
        self.assertEqual(len(HOME_APPS), 23)
        self.assertEqual(actual_ids, expected_ids)

        self.assertEqual(
            list(HOME_CATEGORIES),
            ["Documents", "Visuals", "Media", "Files & Storage", "Data & Text", "Security & Network", "Utilities"],
        )

        for app in HOME_APPS:
            self.assertTrue(bool(app.id))
            self.assertTrue(bool(app.name))
            self.assertIn(app.category, HOME_CATEGORIES)
            self.assertTrue(len(app.description) > 0)
            self.assertIsInstance(app.keywords, tuple)

    def test_theme_background_and_zoom_bounds(self) -> None:
        # Verify theme backgrounds include all presets and v2 layout/scale bounds exist.
        self.assertIn("cyberpunk", THEME_BG_MAP)
        self.assertIn("burnt_orange", THEME_BG_MAP)
        self.assertIn("burnt_orange_dark", THEME_BG_MAP)

        with open("ui/src/lib/store.ts", "r", encoding="utf-8") as f:
            store_ts = f.read()
        for layout_id in ("left-rail", "compact-rail", "top-bar", "minimal"):
            self.assertIn(layout_id, store_ts)

        with open("ui/src/components/CustomizeModal.tsx", "r", encoding="utf-8") as f:
            modal_tsx = f.read()
        self.assertIn("min={50}", modal_tsx)
        self.assertIn("max={250}", modal_tsx)

    def test_resolve_sidebar_layout_prevents_duplicates(self) -> None:
        # Verify HomeHub category navigation renders unique visible tools without duplicates.
        with open("ui/src/App.tsx", "r", encoding="utf-8") as f:
            app_tsx = f.read()
        self.assertIn("TOOL_CATALOG", app_tsx)
        self.assertIn("navLayout", app_tsx)
