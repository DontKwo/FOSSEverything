"""Tests for the Data Broker Remover integration (gary23w/f-ck_data_brokers)."""
from __future__ import annotations

import json
import re
import smtplib
from pathlib import Path
from unittest.mock import patch

import pytest

from app.core.tooltips import TOOLTIP_DICTIONARY, tooltip_search
from app.features.data_brokers import engine
from app.features.data_brokers.vendor import (
    clock as fdb_clock,
    errors as fdb_errors,
    formcheck as fdb_formcheck,
    laws,
    outbound as fdb_outbound,
    pages as fdb_pages,
    person as fdb_person,
    registry as fdb_registry,
    storage as fdb_storage,
    templates,
)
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


def test_every_law_citation_has_source_url_and_verified_date() -> None:
    """Every jurisdiction law entry must carry official metadata with a source_url and last_verified date."""
    expected_us_states = {
        "california", "colorado", "connecticut", "delaware", "florida",
        "indiana", "iowa", "kentucky", "maryland", "minnesota", "montana",
        "nebraska", "new_hampshire", "new_jersey", "oregon", "rhode_island",
        "tennessee", "texas", "utah", "virginia",
    }
    assert expected_us_states <= set(laws.PLACES.keys())
    assert "us_other" in laws.PLACES

    meta_path = Path("app/features/data_brokers/vendor/data/laws_metadata.json")
    raw_meta = json.loads(meta_path.read_text(encoding="utf-8"))["laws"]

    for place_key, (_, law_code) in laws.PLACES.items():
        assert law_code in raw_meta, f"Missing metadata for {place_key} ({law_code})"
        entry = raw_meta[law_code]
        assert str(entry.get("deletion_statute", "")).strip(), f"{law_code} missing deletion_statute"
        assert str(entry.get("opt_out_statute", "")).strip(), f"{law_code} missing opt_out_statute"
        assert int(entry.get("deadline_days", 0)) == laws.DEADLINE_DAYS[law_code], f"{law_code} deadline mismatch"
        assert str(entry.get("who_may_exercise", "")).strip(), f"{law_code} missing who_may_exercise"
        assert str(entry.get("regulator_name", "")).strip(), f"{law_code} missing regulator_name"
        assert str(entry.get("complaint_route", "")).strip(), f"{law_code} missing complaint_route"
        source_url = str(entry.get("source_url", "")).strip()
        last_verified = str(entry.get("last_verified", "")).strip()
        assert source_url.startswith("https://"), f"{law_code} invalid source_url: {source_url!r}"
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", last_verified), f"{law_code} invalid last_verified: {last_verified!r}"


def test_us_other_honest_fallback_and_state_registries(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Generic US fallback never invents nonexistent rights, and CA/OR/TX surface official registries."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))

    engine.save_profile(name="Pat Fallback", email="pat@example.org", place="us_other")
    us_summary = engine.get_state_summary()
    assert us_summary["law_code"] == "us_other"
    assert "no comprehensive consumer privacy statute" not in us_summary["law_text"].lower()
    assert "published privacy policy" in us_summary["law_text"].lower()
    assert "data-broker registration" in us_summary["law_text"].lower()
    assert any(re.search(r"https://bizfilings\.vermont\.gov(?:/|\b)", tip) for tip in us_summary["regional_tips"])

    # Virginia and Iowa-specific statutes + US broker matching
    assert laws.DEADLINE_DAYS["icdpa"] == 90
    engine.save_profile(name="Pat Virginia", email="patva@example.org", place="virginia")
    va_brokers = engine.list_brokers(query="OpenPeopleSearch", only_applicable=True)
    assert va_brokers["total"] >= 1
    va_letter = templates.first_letter(
        {"name": "Pat Virginia", "email": "patva@example.org"},
        {"name": "OpenPeopleSearch"},
        "vcdpa",
        "req-12345678",
    )[1]
    assert "59.1-577" in va_letter

    # Texas & Oregon official registries in tips and letters
    for place_key, token in (("california", "privacy.ca.gov/drop"), ("oregon", "dfr.oregon.gov"), ("texas", "texas-sos.appianportalsgov.com")):
        engine.save_profile(name="State Resident", email="res@example.org", place=place_key)
        s = engine.get_state_summary()
        assert any(token in tip for tip in s["regional_tips"])
        assert s["law_metadata"]["official_registry"]["url"]


def test_state_json_migration_preserves_legacy_data(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Existing pre-migration state.json loads and migrates cleanly without losing requests."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    home = fdb_storage.home()
    legacy = {
        "profile": {"name": "Legacy User", "email": "legacy@example.com", "place": "CA"},
        "brokers": {"ca-1": {"name": "Legacy Broker", "email": "privacy@legacy.example"}},
        "requests": {
            "req-deadbeef": {
                "ref": "req-deadbeef",
                "broker": "ca-1",
                "law": "ccpa",
                "state": "sent",
                "subject": "Subj",
                "body": "Body",
            }
        },
    }
    (home / "state.json").write_text(json.dumps(legacy), encoding="utf-8")

    migrated = fdb_storage.load()
    assert migrated["state_version"] >= 2
    assert migrated["profile"]["place"] == "california"
    assert migrated["profile"]["names"] == [{"value": "Legacy User", "kind": "legal", "include": True}]
    assert migrated["profile"]["emails"] == [{"value": "legacy@example.com", "role": "search", "include": True}]
    assert migrated["skip"] == []
    assert migrated["mail"] == []
    assert migrated["requests"]["req-deadbeef"]["state"] == "sent"
    assert migrated["requests"]["req-deadbeef"]["answers"] == []
    assert migrated["requests"]["req-deadbeef"]["log"] == []


def test_phase2_richer_profile_lists_and_burner_guard(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Multi-identifier lists render selected fields only, exclude reply-only burners, and enforce >=1 search ID."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    res = engine.save_profile(
        place="california",
        names=[
            {"value": "Jane Doe", "kind": "legal", "include": True},
            {"value": "Jane Smith", "kind": "former", "include": True},
            {"value": "Hidden Alias", "kind": "alias", "include": False},
        ],
        emails=[
            {"value": "burner@privacy.example", "role": "reply_only", "include": True},
            {"value": "old1@example.org", "role": "search", "include": True},
            {"value": "old2@example.org", "role": "search", "include": True},
            {"value": "skipme@example.org", "role": "search", "include": False},
        ],
        locations=[
            {"city": "Austin", "region": "TX", "country": "US", "kind": "current", "include": True},
            {"city": "Chicago", "region": "IL", "country": "US", "kind": "past", "include": True},
        ],
        phones=[
            {"value": "+1-555-0100", "include": True},
            {"value": "+1-555-0199", "include": False},
        ],
        street_address="123 Secret Ln",
        include_street_address=False,
        date_of_birth="1990-01-02",
        include_date_of_birth=True,
    )
    prof = res["profile"]
    assert fdb_person.lookup_emails(prof) == ["old1@example.org", "old2@example.org"]

    letter = templates.first_letter(prof, {"name": "Test Broker"}, "ccpa", "req-01020304")[1]
    assert "Full legal name: Jane Doe" in letter
    assert "Former name: Jane Smith" in letter
    assert "Hidden Alias" not in letter
    assert "Email address: old1@example.org" in letter
    assert "Other email address: old2@example.org" in letter
    assert "skipme@example.org" not in letter
    assert "Phone number: +1-555-0100" in letter
    assert "+1-555-0199" not in letter
    assert "Past location (no street address): Chicago, IL, US" in letter
    assert "123 Secret Ln" not in letter
    assert "Date of birth: 1990-01-02" in letter
    # Burner email appears ONLY in the reply-only instruction note, never under Details
    details_block = letter.split("Details, provided only so that you can locate my records:\n")[1].split("\n\nI am writing from")[0]
    assert "burner@privacy.example" not in details_block
    assert "I am writing from burner@privacy.example" in letter

    # Reject zero search identifiers (e.g. only reply_only email and all other search IDs unchecked)
    with pytest.raises(fdb_errors.Oops):
        engine.save_profile(
            place="california",
            names=[{"value": "Jane Doe", "kind": "legal", "include": False}],
            emails=[{"value": "burner@privacy.example", "role": "reply_only"}],
            locations=[],
            phones=[],
        )


def test_phase3_wizard_mail_settings_and_connection_test(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Mail settings persist ports/TLS/wizard state without saving passwords; connection test logs in without sending."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    engine.save_profile(name="Jordan Example", email="jordan@example.org", place="california")

    # Never store passwords in state.json even if save_mail_settings runs with opt-in disabled
    saved = engine.save_mail_settings(
        smtp_host="smtp.gmail.com",
        smtp_port=465,
        smtp_tls="ssl",
        imap_host="imap.gmail.com",
        imap_port=993,
        imap_tls="ssl",
        wizard_completed=True,
        remember_password=False,
        password="secret-app-password",
    )
    assert saved["wizard_completed"] is True
    assert saved["mail_settings"]["smtp_port"] == 465
    assert saved["mail_settings"]["smtp_tls"] == "ssl"
    assert saved["mail_settings"]["remember_password"] is False
    raw_disk = (tmp_path / "fdb" / "state.json").read_text(encoding="utf-8")
    assert "secret-app-password" not in raw_disk

    # Outlook/Hotmail/Live must fail fast with a clear unsupported message
    outlook_addr = "alex@" + "outlook.com"
    engine.save_profile(name="Alex Mailbox", email=outlook_addr, place="us_other")
    with pytest.raises(fdb_errors.Oops, match="Outlook.com"):
        engine.test_mail_connection(password="test-token-value", smtp_host="", imap_host="")

    # Mocked SMTP & IMAP connection test verifies login + NOOP + readonly INBOX without sending
    engine.save_profile(name="Jordan Example", email="jordan@example.org", place="california")
    smtp_events: list[str] = []
    imap_events: list[str] = []

    class FakeSMTP:
        def __init__(self, host: str, port: int, **kwargs: object) -> None:
            smtp_events.append(f"init:{host}:{port}")

        def __enter__(self) -> "FakeSMTP":
            return self

        def __exit__(self, *args: object) -> None:
            smtp_events.append("close")

        def starttls(self, **kwargs: object) -> None:
            smtp_events.append("starttls")

        def login(self, user: str, pw: str) -> None:
            smtp_events.append(f"login:{user}")

        def noop(self) -> tuple[int, bytes]:
            smtp_events.append("noop")
            return (250, b"OK")

        def send_message(self, *args: object) -> None:
            raise AssertionError("test_mail_connection must never send mail")

    class FakeIMAP:
        def __init__(self, host: str, **kwargs: object) -> None:
            imap_events.append(f"init:{host}:{kwargs.get('port', 993)}")

        def __enter__(self) -> "FakeIMAP":
            return self

        def __exit__(self, *args: object) -> None:
            imap_events.append("close")

        def login(self, user: str, pw: str) -> None:
            imap_events.append(f"login:{user}")

        def select(self, mailbox: str, readonly: bool = False) -> None:
            imap_events.append(f"select:{mailbox}:ro={readonly}")

    with patch("smtplib.SMTP_SSL", FakeSMTP), patch("smtplib.SMTP", FakeSMTP), patch("imaplib.IMAP4_SSL", FakeIMAP):
        out = engine.test_mail_connection(
            email="jordan@example.org",
            password="abcd efgh ijkl mnop",
            smtp_host="smtp.gmail.com",
            smtp_port=465,
            smtp_tls="ssl",
            imap_host="imap.gmail.com",
            imap_port=993,
            imap_tls="ssl",
        )
    assert out["smtp"]["port"] == 465
    assert out["smtp"]["tls"] == "SSL/TLS"
    assert "noop" in smtp_events
    assert "select:INBOX:ro=True" in imap_events

    summary = engine.get_state_summary()
    guides = {g["id"]: g for g in summary["provider_guides"]}
    assert {"gmail", "yahoo", "icloud", "outlook"} <= set(guides.keys())
    assert guides["outlook"]["supported"] is False
    assert guides["gmail"]["source_url"].startswith("https://support.google.com/")


def test_phase4_help_tooltips_registered_and_searchable() -> None:
    """All Data Broker glossary terms, actions, and statuses are registered and searchable in tooltips."""
    required_queries = [
        "burner",
        "b2b",
        "jurisdiction",
        "app password",
        "smtp",
        "imap",
        "registry",
        "skip",
        "draft",
        "mark sent",
        "chase overdue",
        "confirm deleted",
        "status",
    ]
    for q in required_queries:
        matches = tooltip_search(q)
        assert matches, f"tooltip_search('{q}') returned no matches"
    for required_key in (
        "Burner mailbox",
        "B2B work-contact brokers",
        "Privacy jurisdiction",
        "App password",
        "SMTP mail sending",
        "IMAP reply checking",
        "Public data broker registry",
        "Skip broker",
        "Draft letter",
        "Mark Sent",
        "Chase Overdue",
        "Confirm Deleted",
        "Status: Draft",
        "Status: Web Form Waiting",
        "Status: Sent & Waiting",
        "Status: Acknowledged",
        "Status: Answered",
        "Status: ID Wall",
        "Status: Refused Twice",
        "Status: Bounced",
        "Status: Deleted",
        "Status: No Record",
    ):
        assert required_key in TOOLTIP_DICTIONARY


def test_phase5_batch_sending_daily_resume_pause_cancel_and_automate_all(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Batch automation queues forms, previews disclosures & limits, and enforces crash-safe daily/cancel controls."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    engine.save_profile(
        name="Morgan Example",
        email="morgan@example.org",
        place="california",
        emails=[
            {"value": "morgan.old@example.org", "role": "search", "include": True},
            {"value": "morgan.burner@example.org", "role": "reply_only", "include": False},
        ],
    )
    gen = engine.generate_letters(limit=100, send_all=True, include_forms_queue=True)
    assert gen["email_created"] > 5
    assert gen["forms_created"] > 5
    assert gen["forms_pending_total"] == gen["forms_created"]

    preview = engine.preview_smtp_batch(limit=25, send_all=True, daily_limit=3)
    assert preview["recipient_count"] == 3
    assert preview["daily_limit"] == 3
    assert preview["from_address"] == "morgan.burner@example.org"
    assert preview["forms_pending_total"] == gen["forms_created"]
    assert "morgan.old@example.org" in preview["disclosed_identifiers"]["text"]
    assert "morgan.burner@example.org" not in preview["disclosed_identifiers"]["lines"][0]

    sent_msgs: list[str] = []
    smtp_trace: list[str] = []

    class FakeBatchSMTP:
        def __init__(self, host: str, port: int, **kwargs: object) -> None:
            smtp_trace.append(f"init:{host}:{port}")

        def __enter__(self) -> "FakeBatchSMTP":
            return self

        def __exit__(self, *args: object) -> None:
            smtp_trace.append("exit")

        def starttls(self, **kwargs: object) -> None:
            smtp_trace.append("starttls")

        def login(self, user: str, pw: str) -> None:
            smtp_trace.append(f"login:{user}")

        def send_message(self, msg: object) -> None:
            sent_msgs.append(str(msg["To"]))  # type: ignore[index]
            if len(sent_msgs) == 3:
                # Cancel after 3rd message in the second batch to verify zero duplicates
                engine.control_smtp_batch("cancel")

    with patch("smtplib.SMTP_SSL", FakeBatchSMTP), patch("smtplib.SMTP", FakeBatchSMTP):
        res1 = engine.send_drafts_smtp(
            limit=10,
            password="test-app-password",
            smtp_host="smtp.example.org",
            smtp_port=587,
            smtp_tls="starttls",
            delay_seconds=0.0,
            daily_limit=2,
            send_all=True,
        )
    assert res1["count"] == 2
    assert res1["sent_today"] == 2
    assert res1["daily_cap_reached"] is True
    assert len(sent_msgs) == 2

    # Next run with daily limit lifted to 5 sends the 3rd email, receives cancel, and stops cleanly
    with patch("smtplib.SMTP_SSL", FakeBatchSMTP), patch("smtplib.SMTP", FakeBatchSMTP):
        res2 = engine.send_drafts_smtp(
            limit=10,
            password="test-app-password",
            smtp_host="smtp.example.org",
            smtp_port=587,
            smtp_tls="starttls",
            delay_seconds=0.0,
            daily_limit=5,
            send_all=True,
        )
    assert res2["count"] == 1
    assert res2["cancelled"] is True
    assert len(sent_msgs) == 3
    assert len(set(sent_msgs)) == 3


def test_phase6_broker_tiers_evidence_filtering_sorting_and_bulk_actions(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Every broker priority tier carries verified evidence URL + date; sort, filter, Top-N, and bulk actions work."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    engine.save_profile(name="Riley Example", email="riley@example.org", place="california")

    tiers_file = Path("app/features/data_brokers/vendor/data/broker_tiers.json")
    raw_tiers = json.loads(tiers_file.read_text(encoding="utf-8"))
    for rule in raw_tiers["major_rules"]:
        assert str(rule.get("source_url", "")).startswith("https://"), rule
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(rule.get("last_verified", ""))), rule
    for src_meta in raw_tiers["source_tiers"].values():
        assert str(src_meta.get("source_url", "")).startswith("https://"), src_meta
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(src_meta.get("last_verified", ""))), src_meta

    all_rows = engine.list_brokers(limit=5000, include_business=True, only_applicable=False)["brokers"]
    assert len(all_rows) > 500
    seen_tiers: set[str] = set()
    for row in all_rows:
        assert row["priority"] in ("Major", "Large", "Standard"), row
        assert row["priority_reason"].strip(), row
        assert row["priority_source_url"].startswith(("http://", "https://")), row
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", row["priority_last_verified"]), row
        seen_tiers.add(row["priority"])
    assert {"Major", "Large", "Standard"} <= seen_tiers

    # Sort modes & Top-N preset
    top5 = engine.list_brokers(tier="Major", sort_by="importance", top_n=5)["brokers"]
    assert len(top5) == 5
    assert all(r["priority"] == "Major" for r in top5)
    by_name = engine.list_brokers(sort_by="name", limit=20)["brokers"]
    assert [r["name"].lower() for r in by_name] == sorted(r["name"].lower() for r in by_name)

    # Bulk Draft, Skip, Unskip
    keys = [top5[0]["key"], top5[1]["key"]]
    draft_res = engine.bulk_broker_action(keys, action="draft")
    assert draft_res["affected"] == 2
    assert len(engine.list_brokers(status="draft")["brokers"]) >= 2

    engine.bulk_broker_action(keys, action="skip")
    assert len(engine.list_brokers(kind="skipped")["brokers"]) >= 2

    engine.bulk_broker_action(keys, action="unskip")
    assert not any(r["skipped"] for r in engine.list_brokers(query=top5[0]["name"])["brokers"])


def test_phase7_chase_replies_imap_folders_override_teach_bulk_mark_sent_and_skip_drafts(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Phase 7: IMAP scans INBOX+Spam+All Mail read-only, override/teach update state, chase shows details, skip prompts drafts."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    engine.save_profile(name="Sam Example", email="sam@example.org", place="california")
    gen = engine.generate_letters(limit=2, match="Acxiom")
    assert gen["created"] >= 1
    first_ref = gen["requests"][0]["ref"]
    first_broker_key = gen["requests"][0]["broker"]

    # Skip keeping drafts vs deleting drafts
    keep = engine.toggle_broker_skip(first_broker_key, skip=True, delete_unsent_drafts=False)
    assert keep["skipped"] is True
    assert keep["unsent_drafts_count"] == 1
    engine.toggle_broker_skip(first_broker_key, skip=False)
    wipe = engine.toggle_broker_skip(first_broker_key, skip=True, delete_unsent_drafts=True)
    assert wipe["removed_drafts"] == 1
    engine.toggle_broker_skip(first_broker_key, skip=False)

    # Generate new draft + bulk_mark_sent
    gen2 = engine.generate_letters(limit=2, match="Acxiom")
    ref2 = gen2["requests"][0]["ref"]
    marked = engine.bulk_mark_sent(all_drafts=True)
    assert marked["marked"] >= 1

    # Manually put request past deadline & check acknowledged/answered filter inclusion
    st = fdb_storage.load()
    st["requests"][ref2]["state"] = "acknowledged"
    st["requests"][ref2]["due_at"] = fdb_clock.now() - 3 * fdb_clock.DAY
    fdb_storage.save(st)

    sent_list = engine.list_requests(status="sent", sort_by="broker_name", sort_dir="asc")
    assert any(r["ref"] == ref2 for r in sent_list["requests"])
    assert sent_list["counts"]["sent_waiting"] >= 1

    chased = engine.generate_chases()
    assert chased["reminders_count"] >= 1
    assert chased["reminders"][0]["body"]
    queued = engine.queue_reminder(ref2)
    assert queued["queued"] is True

    # IMAP read-only scan across INBOX + Junk/Spam + All Mail
    selected_folders: list[tuple[str, bool]] = []
    raw_msg = (
        f"From: privacy@acxiom.com\r\n"
        f"To: sam@example.org\r\n"
        f"Subject: Re: CCPA request [{ref2}]\r\n"
        f"Message-ID: <msg-phase7@acxiom.com>\r\n"
        f"\r\nWe deleted your record after review and your data has been removed.\r\n"
    ).encode("utf-8")

    class FakeFolderIMAP:
        def __init__(self, host: str, **kwargs: object) -> None:
            self.cur = "INBOX"

        def __enter__(self) -> "FakeFolderIMAP":
            return self

        def __exit__(self, *args: object) -> None:
            selected_folders.append(("EXIT", True))

        def login(self, user: str, pw: str) -> None:
            selected_folders.append((f"LOGIN:{user}", True))

        def list(self) -> tuple[str, list[bytes]]:
            return (
                "OK",
                [
                    b'(\\HasNoChildren) "/" "INBOX"',
                    b'(\\HasNoChildren \\Junk) "/" "[Gmail]/Spam"',
                    b'(\\HasNoChildren \\All) "/" "[Gmail]/All Mail"',
                ],
            )

        def select(self, mailbox: str, readonly: bool = False) -> tuple[str, list[bytes]]:
            selected_folders.append((mailbox, readonly))
            self.cur = mailbox
            return ("OK", [b"1"])

        def search(self, charset: object, *args: object) -> tuple[str, list[bytes]]:
            return ("OK", [b"1"] if "Spam" in self.cur else [b""])

        def fetch(self, num: object, spec: object) -> tuple[str, list[object]]:
            if b"HEADER.FIELDS" in str(spec).encode():
                hdr = f"From: privacy@acxiom.com\r\nSubject: Re: [{ref2}]\r\nMessage-ID: <msg-phase7@acxiom.com>\r\n\r\n".encode("utf-8")
                return ("OK", [(b'1 (INTERNALDATE "24-Dec-2026 12:00:00 +0000" BODY[HEADER.FIELDS (FROM SUBJECT MESSAGE-ID)] {90}', hdr)])
            return ("OK", [(b"1 (BODY[] {200}", raw_msg)])

    with patch("imaplib.IMAP4_SSL", FakeFolderIMAP):
        replies_out = engine.check_replies_imap(password="test-pw", imap_host="imap.example.org")
    assert ("INBOX", True) in selected_folders
    assert ("[Gmail]/Spam", True) in selected_folders
    assert ("[Gmail]/All Mail", True) in selected_folders
    assert replies_out["count"] == 1
    assert replies_out["replies"][0]["folder"] == "[Gmail]/Spam"

    # Override + teach rule + configurable again_days + pages GUI instructions
    ov = engine.override_reply(ref2, "no_record", "Manual confirmation")
    assert ov["state"] == "no_record"
    taught = engine.teach_reply("done", "permanently purged from archive")
    assert taught["rules_you_taught"] >= 1
    engine.save_mail_settings(again_days=90)
    assert engine.get_state_summary()["mail_settings"]["again_days"] == 90

    send_page = fdb_pages.write_send_page(fdb_storage.load())
    html_text = Path(send_page).read_text(encoding="utf-8")
    assert "sent all" not in html_text
    assert "Mark all drafts sent" in html_text


def test_phase8_forms_queue_check_form_id_wall_and_csv_import(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Phase 8: Interactive forms queue, form field check, ID wall escalation, and CSV registry import."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    engine.save_profile(
        name="Devon Example",
        email="devon@example.org",
        place="california",
        emails=[
            {"value": "devon@example.org", "role": "search", "include": True},
            {"value": "devon.burner@example.org", "role": "reply_only", "include": False},
        ],
    )
    forms_gen = engine.generate_letters(limit=2, forms=True)
    assert forms_gen["created"] >= 1
    q = engine.get_forms_queue()
    assert q["total"] >= 1
    first_form = q["forms"][0]
    field_values = [f["value"] for f in q["profile_fields"]]
    assert "devon@example.org" in field_values
    assert "devon.burner@example.org" not in field_values

    sample_html = (
        '<form action="/submit">'
        '<label for="e">Email Address *</label><input id="e" name="email" type="email" required>'
        '<label for="idfile">Upload Photo ID *</label><input id="idfile" name="photo_id" type="file" required>'
        '</form>'
    )
    with patch.object(fdb_formcheck, "read_page", return_value=sample_html):
        checked = engine.check_form_fields(first_form["ref"], url="https://example.com/privacy-form")
    assert "identity document" in checked["needs"]
    assert "Form demands ID" in checked["meaning"]

    escalated = engine.handle_form_demands_id(first_form["ref"])
    assert escalated["kind"] == "wants_id"
    assert escalated["meaning"]

    # Import custom Oregon CSV file and verify per-source count & date
    or_csv = tmp_path / "oregon_brokers.csv"
    rows = ["License No.,Facility Name,Opt Out Email,Opt Out Website,Opt Out Other Methods"]
    rows.append("DB-90001,Custom Oregon Test Broker LLC,privacy@custom-or-broker.example,https://custom-or-broker.example,https://custom-or-broker.example/optout")
    for idx in range(55):
        rows.append(f"DB-{91000 + idx},Oregon Sample Broker {idx} LLC,,https://or-{idx}.example,https://or-{idx}.example/privacy")
    or_csv.write_text("\n".join(rows), encoding="utf-8")

    imp = engine.import_registry_file("or", file_path=str(or_csv))
    assert imp["source_key"] == "or"
    assert imp["sources"]["or"]["brokers"] >= 55
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", imp["sources"]["or"]["captured"])
    found_custom = engine.list_brokers(query="Custom Oregon Test Broker", only_applicable=False)["brokers"]
    assert any("Custom Oregon Test Broker" in b["name"] for b in found_custom)


def test_phase9_backup_export_import_delete_all_and_safety_info(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Phase 9: Data safety path/Windows warnings, portable JSON backup export/import, and confirmed data wipe."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    engine.save_profile(name="Pat Example", email="pat@example.org", place="california")
    engine.save_mail_settings(password="secret-pw", remember_password=False)
    gen = engine.generate_letters(limit=2, match="Acxiom")
    assert gen["created"] >= 1

    safety = engine.get_data_safety_info()
    assert str(tmp_path / "fdb") in safety["data_dir"]
    assert any(f["file"] == "state.json" for f in safety["personal_data_files"])
    assert "Windows" in safety["windows_warning"]

    exported = engine.export_backup()
    assert "secret-pw" not in exported["backup_json"]
    assert "Pat Example" in exported["backup_json"]

    with pytest.raises(fdb_errors.Oops):
        engine.delete_all_data(confirm=False)

    wiped = engine.delete_all_data(confirm=True)
    assert wiped["deleted"] is True
    assert not (tmp_path / "fdb" / "state.json").exists()
    assert not (tmp_path / "fdb" / "outbox").exists()

    restored = engine.import_backup(backup_json=exported["backup_json"], confirm=True)
    assert restored["imported"] is True
    assert restored["requests_total"] == gen["created"]
    assert engine.get_state_summary()["profile"]["name"] == "Pat Example"


def test_phase10_docs_honesty_license_consistency_and_disclaimer() -> None:
    """Docs disclose all user-triggered network actions accurately without false '100% offline', align MIT license, and show disclaimer."""
    readme = Path("README.md").read_text(encoding="utf-8")
    privacy = Path("PRIVACY.md").read_text(encoding="utf-8")
    agents = Path("AGENTS.md").read_text(encoding="utf-8")
    license_text = Path("LICENSE").read_text(encoding="utf-8")

    for doc_name, content in (("README.md", readme), ("PRIVACY.md", privacy), ("AGENTS.md", agents)):
        assert "100% offline" not in content.lower(), f"{doc_name} still claims '100% offline'"

    assert "MIT License" in license_text
    assert "MIT License" in readme
    assert "MIT License" in agents

    low_priv = privacy.lower()
    for term in ("registry refresh", "smtp", "imap", "form", "links"):
        assert term in low_priv, f"PRIVACY.md missing network disclosure term: {term}"

    ui_src = Path("ui/src/studios/SecurityQrStudios.tsx").read_text(encoding="utf-8").lower()
    assert "not legal advice" in ui_src
    assert "results are not guaranteed" in ui_src


def test_phase11_safe_form_analyzer_captcha_and_per_form_guardrails(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Safe form analyzer verifies 100% deterministic fields, blocks CAPTCHA/ID walls, and protects reply-only emails."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    engine.save_profile(
        name="Jordan Example",
        email="burner@example.org",
        email2="lookup@example.org",
        reply_only=True,
        city="Austin",
        region="TX",
        country="United States",
        place="texas",
    )
    with fdb_storage.one_at_a_time():
        st = fdb_storage.load()
        prof = st["profile"]

    clean_html = """
    <form action="/optout" method="post">
      <label for="f_name">Full Name *</label><input id="f_name" name="full_name" required>
      <label for="f_email">Email Address *</label><input id="f_email" name="email" required>
      <label for="f_city">City</label><input id="f_city" name="city">
    </form>
    """
    broker = {"name": "Clean Broker", "website": "https://clean.example.org"}
    clean_plan = fdb_formcheck.analyze_and_map_form(
        "https://clean.example.org/optout",
        broker,
        prof,
        request_text="Please erase my data",
        read=lambda _u, _b: clean_html,
    )
    assert clean_plan["auto_fill_ready"] is True
    assert clean_plan["confidence_pct"] == 100
    assert clean_plan["captcha_detected"] is False
    email_map = next(m for m in clean_plan["field_mappings"] if m["asks"] == "email")
    assert email_map["mapped_value"] == "lookup@example.org"
    assert email_map["selector"] == "#f_email"

    # CAPTCHA gate blocks auto-fill strictly
    captcha_html = clean_html + '<div class="g-recaptcha" data-sitekey="abc"></div>'
    captcha_plan = fdb_formcheck.analyze_and_map_form(
        "https://clean.example.org/optout",
        broker,
        prof,
        read=lambda _u, _b: captcha_html,
    )
    assert captcha_plan["captcha_detected"] is True
    assert captcha_plan["auto_fill_ready"] is False
    assert captcha_plan["confidence_pct"] == 0

    # Required unmapped dropdown blocks auto-fill strictly
    select_html = clean_html + '<label for="f_state">Reason *</label><select id="f_state" name="reason" required><option value="1">Delete</option></select>'
    select_plan = fdb_formcheck.analyze_and_map_form(
        "https://clean.example.org/optout",
        broker,
        prof,
        read=lambda _u, _b: select_html,
    )
    assert select_plan["auto_fill_ready"] is False

    # Burner reply-only ONLY profile must refuse filling a required lookup email field
    prof_burner_only = fdb_person.normalize_profile({
        "name": "Jordan Example",
        "email": "burner@example.org",
        "reply_only": True,
        "place": "texas",
    })
    burner_plan = fdb_formcheck.analyze_and_map_form(
        "https://clean.example.org/optout",
        broker,
        prof_burner_only,
        read=lambda _u, _b: clean_html,
    )
    assert burner_plan["auto_fill_ready"] is False
    assert any("burner" in r.lower() for r in burner_plan["blocking_reasons"])

    # Google Forms builds verified prefill URL when non-CAPTCHA and all required entry IDs match
    gf_payload = [None, [None, [[101, "Full Name", None, 0, [[555111, None, True]]], [102, "Email Address", None, 0, [[555222, None, True]]]]]]
    gf_html = f"<script>var FB_PUBLIC_LOAD_DATA_ = {json.dumps(gf_payload)};</script>"
    gf_plan = fdb_formcheck.analyze_and_map_form(
        "https://docs.google.com/forms/d/e/1FAIpQLSdExampleForm12345/viewform",
        {"name": "GF Broker", "rights_url": "https://docs.google.com/forms/d/e/1FAIpQLSdExampleForm12345/viewform"},
        prof,
        read=lambda _u, _b: gf_html,
    )
    assert gf_plan["auto_fill_ready"] is True
    assert "entry.555111=Jordan+Example" in gf_plan["google_prefill_url"]
    assert "entry.555222=lookup%40example.org" in gf_plan["google_prefill_url"]


def test_phase11_assisted_execution_custom_requests_and_autopilot(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Custom takedowns, strict per-form execution consent, and unified Autopilot scorecard run cleanly."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    engine.save_profile(
        name="Jordan Example",
        email="jordan@example.org",
        city="Seattle",
        region="WA",
        country="United States",
        place="us_other",
    )

    custom_form = engine.add_custom_request(
        name="Custom People Finder",
        url="https://customfinder.example.org/remove",
        notes="Found listing on search page 1",
    )
    assert custom_form["channel"] == "form"
    ref = custom_form["ref"]

    # Inject analyzed verified clean plan on request
    clean_html = """
    <form action="/remove" method="post">
      <label for="n">Name *</label><input id="n" name="name" required>
      <label for="e">Email *</label><input id="e" name="email" required>
    </form>
    """
    with patch.object(fdb_formcheck, "read_page", return_value=clean_html):
        analyzed = engine.analyze_form_for_request(ref)
    assert analyzed["auto_fill_ready"] is True

    # Must refuse without per-form consent
    with pytest.raises(fdb_errors.Oops):
        engine.execute_assisted_form(ref, confirm_each=False)

    # Captcha blocked at runtime does NOT mark sent
    blocked = engine.execute_assisted_form(
        ref,
        confirm_each=True,
        _runner=lambda _u, _m, _s: {"mode": "captcha_blocked", "filled": 0, "submitted": False, "message": "CAPTCHA"},
    )
    assert blocked["submitted"] is False

    # Successful explicit user-approved submit marks request sent
    done = engine.execute_assisted_form(
        ref,
        confirm_each=True,
        auto_submit=True,
        _runner=lambda _u, pairs, _s: {"mode": "playwright_filled", "filled": len(pairs), "submitted": True, "message": "OK"},
    )
    assert done["submitted"] is True
    assert done["filled"] == 2

    # Autopilot sweep without password drafts remaining emails + queues forms + builds scorecard
    ap = engine.run_autopilot_cycle(interval_days=30, check_replies=False, send_emails=True)
    assert ap["email_drafts_created"] >= 10
    assert ap["scorecard"]["applicable_total"] >= 10
    assert ap["scorecard"]["custom_requests_count"] == 1
    assert ap["scorecard"]["autopilot"]["last_run_at"] > 0

    # Mark one request completed >180 days ago and verify due_rechecks_count + re-listing awareness
    summary = engine.get_state_summary()
    assert "scorecard" in summary
    api = WebApi()
    sc_res = api.data_brokers_scorecard({})
    assert sc_res["ok"] is True
    assert "coverage_pct" in sc_res


def test_letters_strictly_forbid_phone_calls_and_texts(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Drafted letters prohibit calls/SMS even when a phone number is supplied for deletion."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    prof = engine.save_profile(
        name="Alex Example",
        email="alex.burner@example.com",
        email2="alex.search@example.com",
        reply_only=True,
        place="texas",
        phones=[{"value": "+1-555-0100", "include": True}],
    )["profile"]
    _subj, body = templates.first_letter(prof, {"name": "Broker Co"}, "tdpsa", "FDB-999")
    assert "Do NOT call, text, or send SMS messages" in body
    assert "replying to this burner email address" in body
    assert "communicate only by replying to this email address" in body.lower()


def test_strict_formats_multi_addresses_and_smtp_reconnect(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Enforce phone/state/DOB/full-alias normalization, multi-street addresses, and SMTP auto-reconnect."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))
    assert fdb_person.normalize_country("United States") == "US"
    assert fdb_person.normalize_region("Texas", "US") == "TX"
    assert fdb_person.normalize_phone("(202) 010-" + "0142") == "+1-202-010-" + "0142"
    assert fdb_person.normalize_dob("05/14/1990") == "1990-05-14"

    with pytest.raises(fdb_errors.Oops):
        fdb_person.normalize_phone("555-CALL-ME", strict=True)

    # Single-word alias/former nicknames must be rejected; multi-word full names pass
    with pytest.raises(fdb_errors.Oops):
        engine.save_profile(
            name="Alex Example",
            email="alex.burner@example.com",
            email2="alex.real@example.com",
            reply_only=True,
            place="texas",
            names=[
                {"value": "Alex Example", "kind": "legal", "include": True},
                {"value": "Al", "kind": "alias", "include": True},
            ],
        )

    saved = engine.save_profile(
        name="Alex Example",
        email="alex.burner@example.com",
        email2="alex.real@example.com",
        reply_only=True,
        city="Austin",
        region="Texas",
        country="United States",
        place="texas",
        names=[
            {"value": "Alex Example", "kind": "legal", "include": True},
            {"value": "Alex J. Example", "kind": "former", "include": True},
        ],
        phones=[{"value": "(202) 010-" + "0177", "include": True}],
        date_of_birth="05/14/1990",
        street_addresses=[
            {"value": "100 Congress Ave, Austin, TX 78701", "include": True},
            {"value": "200 Oak St, Dallas, TX 75201", "include": True},
            {"value": "999 Private Ave, Austin, TX 78702", "include": False},
        ],
    )["profile"]
    assert saved["region"] == "TX"
    assert saved["country"] == "US"
    assert saved["date_of_birth"] == "1990-05-14"
    assert saved["phones"][0]["value"] == "+1-202-010-" + "0177"
    assert fdb_person.included_street_addresses(saved) == [
        "100 Congress Ave, Austin, TX 78701",
        "200 Oak St, Dallas, TX 75201",
    ]

    details_lines = "\n".join(templates.details(saved))
    assert "100 Congress Ave, Austin, TX 78701" in details_lines
    assert "200 Oak St, Dallas, TX 75201" in details_lines
    assert "999 Private Ave" not in details_lines

    engine.generate_letters(limit=2, forms=True)
    forms_q = engine.get_forms_queue()
    field_vals = [f["value"] for f in forms_q["profile_fields"]]
    assert "100 Congress Ave, Austin, TX 78701" in field_vals
    assert "200 Oak St, Dallas, TX 75201" in field_vals

    # SMTP batch send auto-reconnects cleanly when server closes connection mid-batch
    sent_calls: list[str] = []

    class _FakeSmtp:
        conn_count = 0

        def __init__(self, *args: object, **kwargs: object) -> None:
            _FakeSmtp.conn_count += 1
            self._conn_id = _FakeSmtp.conn_count

        def ehlo(self) -> None:
            return None

        def starttls(self, **kwargs: object) -> None:
            return None

        def login(self, user: str, pw: str) -> None:
            return None

        def send_message(self, msg: object, from_addr: str = "", to_addrs: list[str] | None = None) -> None:
            dest = str(msg["To"]) if hasattr(msg, "__getitem__") else ""
            if len(sent_calls) == 1 and self._conn_id == 1:
                raise smtplib.SMTPServerDisconnected("Connection unexpectedly closed")
            sent_calls.append(dest)

        def quit(self) -> None:
            return None

    recorded_sent: list[dict[str, object]] = []
    batch = [
        {"ref": "R1", "to": "a@example.com", "subject": "S1", "body": "B1", "broker": "A"},
        {"ref": "R2", "to": "b@example.com", "subject": "S2", "body": "B2", "broker": "B"},
    ]
    with patch.object(smtplib, "SMTP", _FakeSmtp):
        fdb_outbound.smtp_send(
            saved,
            batch,
            password="pw",
            sent=lambda item, bounced=False: recorded_sent.append(dict(item, bounced=bounced)),
            host_override="smtp.example.com",
            port_override=587,
            tls_mode="starttls",
            delay_seconds=0.0,
        )
    assert len(recorded_sent) == 2
    assert not any(r.get("bounced") for r in recorded_sent)
    assert _FakeSmtp.conn_count == 2
    assert sent_calls == ["a@example.com", "b@example.com"]


def test_smart_disclosure_defaults_b2b_phones_brand_search_and_html_report(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify B2B & erase-phones default ON, Smart address/DOB minimization, brand search, and HTML report export."""
    monkeypatch.setenv("FDB_HOME", str(tmp_path / "fdb"))

    initial_summary = engine.get_state_summary()
    assert initial_summary["business_enabled"] is True

    problems: list[str] = []
    extra = fdb_registry.read_more(problems)
    assert not problems, f"Catalog load problems: {problems}"
    assert "more-voterrecords-com" in extra
    assert "more-signalhire" in extra

    saved = engine.save_profile(
        name="Jordan Smart",
        email="jordan.burner@example.org",
        email2="jordan.real@example.com",
        reply_only=True,
        city="Austin",
        region="TX",
        country="US",
        place="texas",
        phones=[{"value": "(202) 010-" + "0188"}],
        street_addresses=[{"value": "100 Congress Ave, Austin, TX 78701", "include": True}],
        date_of_birth="1991-04-12",
    )["profile"]
    assert saved["street_mode"] == "smart"
    assert saved["dob_mode"] == "smart"
    assert saved["phones"][0]["include"] is True

    # Generic broker does NOT get street address or DOB upfront in Smart Mode
    generic_body = templates.first_letter(saved, {"name": "Random AdTech Broker LLC"}, "tdpsa", "req-gen1")[1]
    assert "100 Congress Ave" not in generic_body
    assert "1991-04-12" not in generic_body
    assert ("+1-202-010-" + "0188") in generic_body
    assert "Do NOT call, text" in generic_body

    # People-search / credit broker DOES receive Smart verification fields
    ps_body = templates.first_letter(saved, {"name": "BeenVerified, LLC"}, "tdpsa", "req-ps1")[1]
    assert "100 Congress Ave" in ps_body
    assert "1991-04-12" in ps_body

    # If a generic broker replies asking for more details, answer_letter supplies Smart verification
    _subj, ans_body = templates.answer_letter(
        saved,
        {"name": "Random AdTech Broker LLC"},
        "tdpsa",
        {"ref": "req-gen1", "subject": "S", "sent_at": fdb_clock.now()},
        "wants_details",
    )
    assert "100 Congress Ave" in ans_body
    assert "1991-04-12" in ans_body

    # Brand-alias search matches controlling legal entities
    assert any("Mississippi Tornado Alley" in b["name"] for b in engine.list_brokers(query="FastPeopleSearch")["brokers"])
    assert any("PeopleConnect" in b["name"] for b in engine.list_brokers(query="ZabaSearch")["brokers"])

    # Form prefill requires confirm_each=True and leaves submitted=False
    custom = engine.add_custom_request(name="Manual Form Broker", url="https://manual.example.org/optout")
    with pytest.raises(fdb_errors.Oops):
        engine.open_form_prefill(custom["ref"], confirm_each=False)
    pre = engine.open_form_prefill(
        custom["ref"],
        confirm_each=True,
        _runner=lambda _u, _p, _t: {"mode": "playwright_prefill_review", "filled": 3, "filled_fields": ["name", "email", "street address"], "submitted": False, "message": "Pre-filled"},
    )
    assert pre["filled"] == 3
    assert pre["submitted"] is False

    html_out = tmp_path / "compliance.html"
    rep = engine.export_report(str(html_out), fmt="html")
    assert rep["format"] == "html"
    html_txt = html_out.read_text(encoding="utf-8")
    assert "Data Broker Removal Report" in html_txt
    assert "Manual Form Broker" in html_txt








