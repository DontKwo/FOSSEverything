from pathlib import Path
from typing import Any

from playwright.sync_api import Page, expect

FIXTURES_DIR = Path("tests/ui/_fixtures")


def test_media_empty_state_and_action_cards(page: Page, api: Any) -> None:
    # Empty media tab shows the dropzone and four action cards; a card routes to its tab after picking a file.
    api._dialog_answers.clear()
    page.evaluate("window.FOSS.router.open('media', 'trim')")
    expect(page.locator("[data-testid='media-dropzone']")).to_be_visible()
    for testid in ("media-action-trim", "media-action-audio", "media-action-subtitles", "media-action-gif"):
        expect(page.locator(f"[data-testid='{testid}']")).to_be_visible()
    expect(page.locator("[data-testid='media-video-player']")).to_be_hidden()

    api._dialog_answers.append(str(FIXTURES_DIR / "clip.mp4"))
    page.click("[data-testid='media-action-gif']")
    expect(page.locator("[data-testid='media-gif-btn']")).to_be_visible()
    expect(page.locator("[data-testid='media-empty-state']")).to_be_hidden()
    expect(page.locator("[data-testid='media-file-badge']")).to_have_text("clip.mp4")
    assert page.locator("[data-testid='media-file-badge']").inner_text() == "clip.mp4"
    api._dialog_answers.clear()
    assert page.locator("#view-root > *").count() > 0


def test_media_video_streams_over_http(page: Page, api: Any) -> None:
    # Loaded clip is served from the loopback HTTP server and the player reads its duration.
    api._dialog_answers.clear()
    api._dialog_answers.append(str(FIXTURES_DIR / "clip.mp4"))
    page.evaluate("window.FOSS.router.open('media', 'trim')")
    page.click("[data-testid='media-open-btn']")
    page.wait_for_function(
        "() => { const v = document.querySelector(\"[data-testid='media-video-player']\"); return v && v.src.startsWith('http://127.0.0.1:') && v.readyState >= 1; }",
        timeout=8000,
    )
    assert page.evaluate("document.querySelector(\"[data-testid='media-video-player']\").duration") > 0
    api._dialog_answers.clear()


def test_media_defaults_button_and_values(page: Page, api: Any) -> None:
    # Media defaults persist and drive the audio format, bitrate, and fast-copy controls.
    page.evaluate("window.FOSS.router.open('media', 'audio')")
    expect(page.locator("[data-testid='media-defaults-btn']")).to_be_visible()
    page.evaluate("window.FOSS.toolDefaults.save('media', {audio_format: 'wav', bitrate: '256k', fast_copy: false})")
    page.evaluate("window.FOSS.router.open('media', 'trim')")
    assert page.locator("[data-testid='media-trim-fast-copy-input']").is_checked() is False
    page.evaluate("window.FOSS.router.open('media', 'audio')")
    assert page.locator("[data-testid='media-audio-format-select']").input_value() == "wav"
    assert page.locator("[data-testid='media-audio-bitrate-select']").input_value() == "256k"
    page.evaluate("window.FOSS.toolDefaults.save('media', {audio_format: 'mp3', bitrate: '192k', fast_copy: true})")


def test_model3d_top_setup_and_zero_windowed_overlap(page: Page, api: Any) -> None:
    # Top setup sits above viewport and windowed sizes (800x600 & 1024x768) show zero overlap.
    orig_vp = page.viewport_size
    try:
        for width, height in ((800, 600), (1024, 768)):
            page.set_viewport_size({"width": width, "height": height})
            page.evaluate("window.FOSS.router.open('model3d', 'inspector')")
            page.wait_for_timeout(150)

            setup_panel = page.locator("[data-testid='model3d-setup-panel']")
            viewport_wrap = page.locator("[data-testid='model3d-viewport-container']")
            toolbar = page.locator("[data-testid='model3d-viewport-toolbar']")
            canvas_el = page.locator("[data-testid='model3d-canvas']")
            footer = page.locator("[data-testid='model3d-viewport-footer']")

            expect(setup_panel).to_be_visible()
            expect(viewport_wrap).to_be_visible()
            expect(toolbar).to_be_visible()
            expect(footer).to_be_visible()

            setup_box = setup_panel.bounding_box()
            vp_box = viewport_wrap.bounding_box()
            tb_box = toolbar.bounding_box()
            cv_box = canvas_el.bounding_box()
            ft_box = footer.bounding_box()
            assert setup_box and vp_box and tb_box and cv_box and ft_box
            assert setup_box["y"] + setup_box["height"] <= vp_box["y"] + 4
            assert tb_box["y"] + tb_box["height"] <= cv_box["y"] + 2
            assert cv_box["y"] + cv_box["height"] <= ft_box["y"] + 2

            overlaps = page.evaluate(
                """() => {
                  const btns = Array.from(document.querySelectorAll("[data-testid='model3d-viewport-toolbar'] button, [data-testid='model3d-viewport-toolbar'] select, [data-testid='model3d-viewport-toolbar'] label"));
                  const rects = btns.map(el => ({ el: el.textContent.trim(), r: el.getBoundingClientRect() })).filter(x => x.r.width > 0 && x.r.height > 0);
                  const bad = [];
                  for (let i = 0; i < rects.length; i++) {
                    for (let j = i + 1; j < rects.length; j++) {
                      const a = rects[i].r, b = rects[j].r;
                      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
                          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) {
                        bad.push([rects[i].el, rects[j].el]);
                      }
                    }
                  }
                  return bad;
                }"""
            )
            assert overlaps == [], f"Toolbar overlaps at {width}x{height}: {overlaps}"

            # Verify output stage and viewport footer are reachable by scrolling at compact heights
            scroll_info = page.evaluate(
                """() => {
                  const st = document.querySelector('.tool-stack-workbench');
                  if (!st) return { ok: false };
                  st.scrollTop = st.scrollHeight;
                  const ft = document.querySelector("[data-testid='model3d-viewport-footer']");
                  const ftRect = ft ? ft.getBoundingClientRect() : null;
                  return {
                    ok: Boolean(ftRect && ftRect.bottom <= window.innerHeight + 4),
                    footerBottom: ftRect ? Math.round(ftRect.bottom) : -1,
                    winH: window.innerHeight
                  };
                }"""
            )
            assert scroll_info["ok"], f"Viewport footer cut off or unscrollable at {width}x{height}: {scroll_info}"
    finally:
        if orig_vp:
            page.set_viewport_size(orig_vp)


def test_model3d_defaults_apply_render_mode_and_unit(page: Page, api: Any) -> None:
    # Saved model3d defaults update the render mode select and the unit select.
    page.evaluate("window.FOSS.router.open('model3d', 'inspector')")
    expect(page.locator("[data-testid='model3d-defaults-btn']")).to_be_visible()
    page.evaluate("window.FOSS.toolDefaults.save('model3d', {render_mode: 'wireframe', unit: 'inch', show_grid: false})")
    assert page.locator("[data-testid='model3d-render-mode']").input_value() == "wireframe"
    assert page.locator("[data-testid='model3d-unit-select']").input_value() == "inch"
    assert page.locator("[data-testid='model3d-view-scales']").is_checked() is False
    page.evaluate("window.FOSS.toolDefaults.save('model3d', {render_mode: 'shaded', unit: 'mm', show_grid: true})")


def test_playlist_track_table_scrolls_horizontally(page: Page, api: Any) -> None:
    # Track table sits inside a horizontal scroll wrapper and shows track durations.
    page.evaluate("window.FOSS.router.open('playlist', 'paste')")
    page.fill("[data-testid='playlist-paste-input']", "Queen - Bohemian Rhapsody\nThe Beatles - Hey Jude\n")
    page.click("[data-testid='playlist-parse-btn']")
    expect(page.locator("[data-testid='playlist-tracks-table']")).to_be_visible()
    overflow_x = page.evaluate(
        "getComputedStyle(document.querySelector(\"[data-testid='playlist-table-scroll']\")).overflowX"
    )
    assert overflow_x in ("auto", "scroll")
    for fmt in ("csv", "m3u8", "json"):
        expect(page.locator(f"[data-testid='playlist-export-{fmt}-btn']")).to_be_visible()


def test_playlist_json_export_follows_path_extension(page: Page, api: Any, tmp_path: Path) -> None:
    # Export CSV button writes JSON when the chosen path has a .json extension.
    page.evaluate("window.FOSS.router.open('playlist', 'paste')")
    page.fill("[data-testid='playlist-paste-input']", "Queen - Bohemian Rhapsody\n")
    page.click("[data-testid='playlist-parse-btn']")
    expect(page.locator("[data-testid='playlist-tracks-table']")).to_be_visible()
    out_json = tmp_path / "out_pl.json"
    api._dialog_answers.clear()
    api._dialog_answers.append(str(out_json))
    page.click("[data-testid='playlist-export-csv-btn']")
    page.wait_for_timeout(400)
    assert out_json.exists()
    assert out_json.read_text(encoding="utf-8").lstrip().startswith("{")


def test_playlist_fetch_failure_shows_reason_toast(page: Page, api: Any) -> None:
    # A rejected URL surfaces its reason in an error toast and the banner.
    page.evaluate("window.FOSS.router.open('playlist', 'import')")
    details = page.locator("[data-testid='playlist-online-sync-details']")
    if details.count() > 0 and details.get_attribute("open") is None:
        page.click("[data-testid='playlist-online-sync-summary']")
    page.fill("[data-testid='playlist-url-input']", "https://example.com/not-a-playlist")
    page.click("[data-testid='playlist-fetch-btn']")
    expect(page.locator("[data-testid='toast-item']").first).to_contain_text("not recognized")
    expect(page.locator("[data-testid='playlist-error-banner']")).to_be_visible()
    assert page.locator("[data-testid='playlist-error-banner']").is_visible()
