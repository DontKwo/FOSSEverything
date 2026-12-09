"""Tests for the Data Broker Remover integration (gary23w/f-ck_data_brokers)."""
from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import pytest

from app.features.data_brokers import engine
from app.web.api import WebApi


def test_summary_loads_bundled_brokers_offline(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    summary = engine.get_state_summary()
    assert summary["brokers_total"] > 400
    assert summary["brokers_with_email"] > 100
    assert len(summary["jurisdictions"]) >= 20


def test_profile_letter_generation_send_page_and_export(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))

    prof = engine.save_profile(
        name="Alex Example",
        email="burner@example.com",
        email2="real@example.com",
        reply_only=True,
        city="Austin",
        region="Texas",
        country="US",
        place="california",
    )
    assert prof["profile"]["reply_only"] is True

    brokers = engine.list_brokers(kind="email", limit=20)
    assert brokers["total"] > 0
    first_key = brokers["brokers"][0]["key"]

    toggled = engine.toggle_broker_skip(first_key, True)
    assert toggled["skipped"] is True

    drafts = engine.generate_letters(limit=3)
    assert drafts["created"] == 3
    for req in drafts["requests"]:
        assert req["broker"] != first_key
        assert "burner@example.com" in req["body"]
        assert "real@example.com" in req["body"]
        assert Path(req["draft"]).is_file()

    send_page = engine.build_send_page()
    assert Path(send_page["path"]).is_file()
    assert "Letters to send" in Path(send_page["path"]).read_text(encoding="utf-8")

    # Mark sent and export CSV/JSON
    ref0 = drafts["requests"][0]["ref"]
    engine.mark_request_state(ref0, "sent")
    reqs = engine.list_requests(status="sent")
    assert reqs["total"] == 1

    csv_out = tmp_path / "report.csv"
    engine.export_report(str(csv_out), fmt="csv")
    assert csv_out.is_file()
    assert ref0 in csv_out.read_text(encoding="utf-8")


def test_data_brokers_api_empty_and_network_guards(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    api = WebApi()
    # Empty {} calls must never hit network or raise
    with patch("urllib.request.urlopen", side_effect=AssertionError("network must not be called")):
        res = api.data_brokers_refresh_registry({})
        assert res["ok"] is False
        assert res["code"] == "ParamError"
        for m in (
            "data_brokers_summary",
            "data_brokers_save_profile",
            "data_brokers_list_brokers",
            "data_brokers_toggle_skip",
            "data_brokers_set_business",
            "data_brokers_generate_letters",
            "data_brokers_list_requests",
            "data_brokers_mark_state",
            "data_brokers_build_send_page",
            "data_brokers_send_smtp",
            "data_brokers_check_replies",
            "data_brokers_generate_chases",
            "data_brokers_export_report",
        ):
            out = getattr(api, m)({})
            assert isinstance(out, dict)
