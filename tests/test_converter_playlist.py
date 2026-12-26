"""Unit and API tests for playlist conversion and Spotify/YouTube link import inside File Converter."""
from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

from app.features.converter import ops as converter_ops
from app.features.playlist.ops import build_track
from app.web.api import WebApi
from tests.test_support import TempDirTestCase


class TestConverterPlaylistConversions(TempDirTestCase):
    def test_convert_playlist_across_m3u8_pls_xspf_csv_json(self) -> None:
        base = Path(self.work_dir)
        src_m3u8 = base / "mix.m3u8"
        src_m3u8.write_text("#EXTM3U\n#EXTINF:-1,Queen - Bohemian Rhapsody\nhttps://example.com/1\n", encoding="utf-8")

        pls_out = base / "mix.pls"
        converter_ops.convert_playlist(str(src_m3u8), str(pls_out), "PLS")
        assert "NumberOfEntries=1" in pls_out.read_text(encoding="utf-8")

        xspf_out = base / "mix.xspf"
        converter_ops.convert_playlist(str(pls_out), str(xspf_out), "XSPF")
        assert "<title>Bohemian Rhapsody</title>" in xspf_out.read_text(encoding="utf-8")

        csv_out = base / "mix.csv"
        converter_ops.convert_playlist(str(xspf_out), str(csv_out), "CSV")
        assert "Bohemian Rhapsody" in csv_out.read_text(encoding="utf-8")

        json_out = base / "mix.json"
        converter_ops.convert_playlist(str(csv_out), str(json_out), "JSON")
        parsed = json.loads(json_out.read_text(encoding="utf-8"))
        assert parsed["tracks"][0]["artist"] == "Queen"

    def test_converter_import_playlist_url_and_tracklist(self) -> None:
        api = WebApi()
        res_txt = api.converter_import_playlist({"source": "Daft Punk - One More Time\nLinkin Park - Numb"})
        assert res_txt["ok"] is True
        assert res_txt["count"] == 2
        assert res_txt["item"]["family"] == "Playlist"
        assert "PLS" in res_txt["item"]["targets"]

        with patch("app.features.converter.ops.fetch_playlist_from_url", return_value=[build_track("Artist X", "Track Y")]):
            res_url = api.converter_import_playlist({"source": "https://www.youtube.com/playlist?list=PL123"})
        assert res_url["ok"] is True
        assert res_url["tracks"][0]["title"] == "Track Y"
