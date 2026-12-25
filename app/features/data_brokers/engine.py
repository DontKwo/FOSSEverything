"""Local-first data broker opt-out & deletion engine (wrapping gary23w/f-ck_data_brokers)."""
from __future__ import annotations

import csv
import json
import logging
import os
from pathlib import Path
from typing import Any

from app.features.data_brokers.vendor import (
    addresses as fdb_addresses,
    clock as fdb_clock,
    errors as fdb_errors,
    inbound as fdb_inbound,
    laws as fdb_laws,
    outbound as fdb_outbound,
    pages as fdb_pages,
    person as fdb_person,
    persona as fdb_persona,
    records as fdb_records,
    registry as fdb_registry,
    replies as fdb_replies,
    roster as fdb_roster,
    storage as fdb_storage,
    templates as fdb_templates,
    tracker as fdb_tracker,
)
from app.system.jobs import get_current_job_ctx


def _ensure_brokers_loaded(state: dict[str, Any]) -> None:
    """Populate state['brokers'] from the bundled offline list if not yet loaded."""
    if state.get("brokers"):
        return
    shipped: dict[str, Any] = {}
    if fdb_registry.BUNDLED_LIST.exists():
        shipped = json.loads(fdb_registry.BUNDLED_LIST.read_text(encoding="utf-8"))
    found = fdb_registry.usable(shipped.get("brokers", {}))
    if found:
        fdb_roster.take(state, found)
    # Also merge bundled more_brokers and platforms
    try:
        more = fdb_registry.read_more()
        if more:
            fdb_roster.take(state, more)
    except Exception as exc:
        logging.getLogger(__name__).debug("Optional more_brokers catalog unavailable: %s", exc)


def _state_counts(state: dict[str, Any]) -> dict[str, int]:
    counts: dict[str, int] = {
        "draft": 0,
        "form": 0,
        "sent": 0,
        "acknowledged": 0,
        "answered": 0,
        "done": 0,
        "no_record": 0,
        "refused": 0,
        "bounced": 0,
        "id_wall": 0,
        "overdue": 0,
    }
    now_ts = fdb_clock.now()
    for req in state.get("requests", {}).values():
        st = str(req.get("state", "draft"))
        if st == "draft" and req.get("via") == "form":
            counts["form"] += 1
        elif st in counts:
            counts[st] += 1
        if st in ("sent", "acknowledged", "answered") and req.get("due_at") and req["due_at"] < now_ts:
            counts["overdue"] += 1
    return counts


def get_jurisdictions() -> list[dict[str, Any]]:
    """Return supported privacy jurisdictions with law name, citations, deadline, and verification info."""
    out: list[dict[str, Any]] = []
    for key, (label, law_code) in fdb_laws.PLACES.items():
        reg_name, reg_how = fdb_laws.REGULATOR.get(law_code, ("", ""))
        meta = fdb_laws.law_metadata(law_code)
        out.append({
            "key": key,
            "label": label,
            "law_code": law_code,
            "law_name": fdb_laws.LAW_NAME.get(law_code, ""),
            "law_text": fdb_laws.LAW_TEXT.get(law_code, ""),
            "deadline_days": fdb_laws.DEADLINE_DAYS.get(law_code, 30),
            "regulator": reg_name,
            "regulator_how": reg_how,
            "effective_date": meta.get("effective_date"),
            "deletion_statute": meta.get("deletion_statute", ""),
            "opt_out_statute": meta.get("opt_out_statute", ""),
            "who_may_exercise": meta.get("who_may_exercise", ""),
            "official_registry": meta.get("official_registry"),
            "source_url": meta.get("source_url", ""),
            "last_verified": meta.get("last_verified", ""),
        })
    return out


def get_state_summary() -> dict[str, Any]:
    """Return current profile, broker stats, request counts, citations, and regional tips."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        had_brokers = bool(state.get("brokers"))
        _ensure_brokers_loaded(state)
        if not had_brokers and state.get("brokers"):
            fdb_storage.save(state)

    profile = state.get("profile")
    brokers = state.get("brokers", {})
    skipped = set(state.get("skip", []))
    place = (profile or {}).get("place", "us_other")
    law_code = fdb_laws.PLACES.get(place, fdb_laws.PLACES["us_other"])[1]
    meta = fdb_laws.law_metadata(law_code)

    tips: list[str] = []
    for places_tuple, tip_text in getattr(fdb_person, "MORE", []):
        if place in places_tuple:
            tips.append(tip_text)

    return {
        "home_dir": str(fdb_storage.home()),
        "outbox_dir": str(fdb_storage.home() / "outbox"),
        "profile": profile,
        "business_enabled": bool(state.get("business")),
        "brokers_total": len(brokers),
        "brokers_with_email": sum(1 for b in brokers.values() if b.get("email")),
        "brokers_form_only": sum(1 for b in brokers.values() if not b.get("email") and fdb_addresses.form_url(b)),
        "brokers_skipped": len(skipped),
        "requests_total": len(state.get("requests", {})),
        "counts": _state_counts(state),
        "law_code": law_code,
        "law_name": fdb_laws.LAW_NAME.get(law_code, ""),
        "law_text": fdb_laws.LAW_TEXT.get(law_code, ""),
        "deadline_days": fdb_laws.DEADLINE_DAYS.get(law_code, 30),
        "law_metadata": meta,
        "disclosure_preview": preview_disclosure(profile or {}),
        "regional_tips": tips,
        "jurisdictions": get_jurisdictions(),
        "smtp_help": fdb_outbound.SMTP_HELP,
    }


def preview_disclosure(profile_data: dict[str, Any]) -> dict[str, Any]:
    """Return exact identifier lines and reply-only note that will be disclosed in drafted letters."""
    norm = fdb_person.normalize_profile(profile_data)
    if not norm:
        return {"lines": [], "reply_note": "", "text": "", "search_count": 0}
    lines = fdb_templates.details(norm)
    note = fdb_person.reply_only_note(norm)
    text_parts = ["Details, provided only so that you can locate my records:\n" + "\n".join(lines)]
    if note:
        text_parts.append(note)
    search_count = len(fdb_person.included_names(norm)) + len(fdb_person.lookup_emails(norm)) + len(fdb_person.included_phones(norm)) + len(fdb_person.included_locations(norm)) + (1 if norm.get("include_street_address") else 0)
    return {
        "lines": lines,
        "reply_note": note,
        "text": "\n\n".join(text_parts),
        "lookup_emails": fdb_person.lookup_emails(norm),
        "search_count": search_count,
    }


def save_profile(
    name: str = "",
    email: str = "",
    city: str = "",
    region: str = "",
    country: str = "",
    place: str = "us_other",
    email2: str = "",
    reply_only: bool = False,
    names: list[dict[str, Any]] | None = None,
    emails: list[dict[str, Any]] | None = None,
    locations: list[dict[str, Any]] | None = None,
    phones: list[dict[str, Any]] | None = None,
    street_address: str = "",
    include_street_address: bool = False,
    date_of_birth: str = "",
    include_date_of_birth: bool = False,
) -> dict[str, Any]:
    """Validate and save user profile, redrafting any unsent drafts."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        profile = fdb_person.set_profile(
            state,
            name=name,
            email=email,
            city=city,
            region=region,
            country=country,
            place=place,
            email2=email2,
            reply_only=bool(reply_only),
            names=names,
            emails=emails,
            locations=locations,
            phones=phones,
            street_address=street_address,
            include_street_address=bool(include_street_address),
            date_of_birth=date_of_birth,
            include_date_of_birth=bool(include_date_of_birth),
        )
        redrafted = fdb_tracker.redraft(state) if state.get("requests") else []
        fdb_storage.save(state)
    return {"profile": profile, "redrafted_count": len(redrafted), "disclosure_preview": preview_disclosure(profile)}


def list_brokers(
    query: str = "",
    kind: str = "all",
    include_business: bool = False,
    only_applicable: bool = True,
    limit: int = 200,
) -> dict[str, Any]:
    """Return filterable broker directory with status and opt-out channel."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
    profile = state.get("profile") or {}
    place = profile.get("place", "us_other")
    skipped = set(state.get("skip", []))
    req_by_broker: dict[str, dict[str, Any]] = {}
    for req in state.get("requests", {}).values():
        req_by_broker[req["broker"]] = req

    q_lower = str(query or "").strip().lower()
    show_business = bool(include_business or state.get("business"))
    rows: list[dict[str, Any]] = []
    for key, broker in sorted(state.get("brokers", {}).items(), key=lambda item: item[1].get("name", "").lower()):
        if broker.get("same_as"):
            continue
        if q_lower and q_lower not in broker.get("name", "").lower() and q_lower not in key.lower():
            continue
        if only_applicable and profile and not fdb_laws.applies_to_place(broker.get("only"), place):
            continue
        if broker.get("business") and not show_business and q_lower != broker.get("name", "").lower():
            continue
        has_email = bool(broker.get("email"))
        form_url = fdb_addresses.form_url(broker)
        is_skipped = key in skipped
        if kind == "email" and not has_email:
            continue
        if kind == "form" and (has_email or not form_url):
            continue
        if kind == "skipped" and not is_skipped:
            continue
        if kind == "platform" and not key.startswith("app-"):
            continue

        req = req_by_broker.get(key)
        rows.append({
            "key": key,
            "name": broker.get("name", key),
            "email": broker.get("email", ""),
            "website": broker.get("website", ""),
            "form_url": form_url or "",
            "source": broker.get("source", ""),
            "business": bool(broker.get("business")),
            "skipped": is_skipped,
            "request_ref": req.get("ref", "") if req else "",
            "request_state": req.get("state", "") if req else "",
        })
    return {"total": len(rows), "brokers": rows[: max(1, int(limit))]}


def toggle_broker_skip(broker_key: str, skip: bool | None = None) -> dict[str, Any]:
    """Skip or unskip a broker so it is excluded/included from future drafts."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        if broker_key not in state.get("brokers", {}):
            raise fdb_errors.Oops(f"Unknown broker: {broker_key}")
        skipped_list: list[str] = list(state.get("skip", []))
        currently = broker_key in skipped_list
        new_skip = (not currently) if skip is None else bool(skip)
        if new_skip and not currently:
            skipped_list.append(broker_key)
        elif not new_skip and currently:
            skipped_list = [k for k in skipped_list if k != broker_key]
        state["skip"] = skipped_list
        fdb_storage.save(state)
    return {"broker_key": broker_key, "skipped": new_skip}


def set_business_mode(enabled: bool) -> dict[str, Any]:
    """Enable or disable B2B work-contact data brokers."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        state["business"] = bool(enabled)
        if not enabled:
            fdb_roster.unwanted_business(state)
        fdb_storage.save(state)
    return {"business_enabled": bool(enabled)}


def generate_letters(
    limit: int = 20,
    match: str = "",
    forms: bool = False,
    everything: bool = False,
) -> dict[str, Any]:
    """Draft legal deletion emails or web-form sheets for uncontacted brokers."""
    ctx = get_current_job_ctx()
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        if ctx:
            ctx.update(10, "Drafting legal deletion requests...")
        made = fdb_tracker.prepare(state, limit=max(1, int(limit)), match=match, forms=bool(forms), everything=bool(everything))
        fdb_storage.save(state)
        if ctx:
            ctx.update(100, f"Created {len(made)} request(s)")
    return {"created": len(made), "requests": made}


def list_requests(status: str = "all", query: str = "") -> dict[str, Any]:
    """List drafted, sent, replied, and confirmed requests."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
    brokers = state.get("brokers", {})
    q_lower = str(query or "").strip().lower()
    now_ts = fdb_clock.now()
    items: list[dict[str, Any]] = []
    for ref, req in reversed(list(state.get("requests", {}).items())):
        broker = brokers.get(req.get("broker", ""), {})
        b_name = broker.get("name", req.get("broker", ""))
        st = str(req.get("state", "draft"))
        is_overdue = st in ("sent", "acknowledged", "answered") and bool(req.get("due_at")) and req["due_at"] < now_ts
        if status == "overdue" and not is_overdue:
            continue
        elif status == "form" and not fdb_records.form_waiting(req):
            continue
        elif status not in ("all", "overdue", "form") and st != status:
            continue
        if q_lower and q_lower not in b_name.lower() and q_lower not in ref.lower():
            continue
        items.append({
            "ref": ref,
            "broker_key": req.get("broker", ""),
            "broker_name": b_name,
            "to": broker.get("email", ""),
            "form_url": fdb_addresses.form_url(broker) or "",
            "via": req.get("via", "email"),
            "law": req.get("law", ""),
            "state": st,
            "state_label": fdb_tracker.STATE_WORDS.get(st, st),
            "overdue": is_overdue,
            "subject": req.get("subject", ""),
            "body": req.get("body", ""),
            "draft_path": req.get("draft", ""),
            "sent_at": req.get("sent_at", 0),
            "sent_day": fdb_clock.day(req["sent_at"]) if req.get("sent_at") else "",
            "due_at": req.get("due_at", 0),
            "due_day": fdb_clock.day(req["due_at"]) if req.get("due_at") else "",
            "log": list(req.get("log", [])),
        })
    return {"total": len(items), "requests": items}


def get_request_detail(ref: str) -> dict[str, Any]:
    """Return full subject, letter body, and history log for one request."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
    req = state.get("requests", {}).get(ref)
    if not req:
        raise fdb_errors.Oops(f"Request not found: {ref}")
    broker = state.get("brokers", {}).get(req.get("broker", ""), {})
    return {
        "ref": ref,
        "broker_name": broker.get("name", req.get("broker", "")),
        "to": broker.get("email", ""),
        "form_url": fdb_addresses.form_url(broker) or "",
        "state": req.get("state", ""),
        "subject": req.get("subject", ""),
        "body": req.get("body", ""),
        "log": list(req.get("log", [])),
    }


def mark_request_state(ref: str, new_state: str, note: str = "") -> dict[str, Any]:
    """Manually mark a request as sent, done, no_record, refused, or bounced."""
    valid_states = {"sent", "done", "no_record", "refused", "bounced", "acknowledged"}
    if new_state not in valid_states:
        raise fdb_errors.Oops(f"Unsupported state '{new_state}'. Choose from: {', '.join(sorted(valid_states))}")
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        if ref not in state.get("requests", {}):
            raise fdb_errors.Oops(f"Request not found: {ref}")
        if new_state == "sent":
            fdb_tracker.mark_sent(state, [ref])
        else:
            req = state["requests"][ref]
            req["state"] = new_state
            fdb_records.log(req, note.strip() or f"Marked as {fdb_tracker.STATE_WORDS.get(new_state, new_state)} in GUI.")
        fdb_storage.save(state)
    return {"ref": ref, "state": new_state}


def build_send_page() -> dict[str, Any]:
    """Generate the standalone local HTML Send Page in outbox/send.html."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        path = fdb_pages.write_send_page(state)
    return {"path": path}


def build_forms_page() -> dict[str, Any]:
    """Generate the standalone local HTML Forms Page in outbox/forms.html."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        path = fdb_pages.write_forms_page(state)
    return {"path": path}


def send_drafts_smtp(
    limit: int = 20,
    password: str = "",
    smtp_host: str = "",
    smtp_port: int | None = None,
) -> dict[str, Any]:
    """Send queued drafts through the user's own mailbox. Password is never saved."""
    if not password:
        raise fdb_errors.Oops("App password is required to send via SMTP (it is never saved).")
    ctx = get_current_job_ctx()
    prev_host = os.environ.get("FDB_SMTP_HOST")
    prev_port = os.environ.get("FDB_SMTP_PORT")
    try:
        if smtp_host:
            os.environ["FDB_SMTP_HOST"] = smtp_host.strip()
        if smtp_port:
            os.environ["FDB_SMTP_PORT"] = str(int(smtp_port))
        with fdb_storage.one_at_a_time():
            state = fdb_storage.load()
            if ctx:
                ctx.update(15, "Connecting to your mail server...")
            sent_refs = fdb_tracker.send_all(state, limit=max(1, int(limit)), password=password)
            fdb_storage.save(state)
            if ctx:
                ctx.update(100, f"Sent {len(sent_refs)} email(s)")
        return {"sent": sent_refs, "count": len(sent_refs)}
    finally:
        if prev_host is None:
            os.environ.pop("FDB_SMTP_HOST", None)
        else:
            os.environ["FDB_SMTP_HOST"] = prev_host
        if prev_port is None:
            os.environ.pop("FDB_SMTP_PORT", None)
        else:
            os.environ["FDB_SMTP_PORT"] = prev_port


def check_replies_imap(password: str = "", imap_host: str = "") -> dict[str, Any]:
    """Read broker replies from the user's mailbox via IMAP. Password is never saved."""
    if not password:
        raise fdb_errors.Oops("App password is required to check replies via IMAP (it is never saved).")
    ctx = get_current_job_ctx()
    prev_host = os.environ.get("FDB_IMAP_HOST")
    try:
        if imap_host:
            os.environ["FDB_IMAP_HOST"] = imap_host.strip()
        with fdb_storage.one_at_a_time():
            state = fdb_storage.load()
            if ctx:
                ctx.update(20, "Checking mailbox for broker replies...")
            found = fdb_inbound.inbox(state, password=password)
            fdb_storage.save(state)
            if ctx:
                ctx.update(100, f"Processed {len(found)} reply(s)")
        return {"replies": found, "count": len(found)}
    finally:
        if prev_host is None:
            os.environ.pop("FDB_IMAP_HOST", None)
        else:
            os.environ["FDB_IMAP_HOST"] = prev_host


def generate_chases() -> dict[str, Any]:
    """Generate reminder letters and regulator complaint summaries for overdue brokers."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        chased = fdb_tracker.chase(state)
        fdb_storage.save(state)
    return {
        "reminders": chased.get("reminders", []),
        "complaints": chased.get("complaints", []),
        "reminders_count": len(chased.get("reminders", [])),
        "complaints_count": len(chased.get("complaints", [])),
    }


def list_personas() -> list[dict[str, Any]]:
    """Return built-in and user-created noise personas."""
    return list(fdb_persona.everyone().values())


def refresh_broker_registry(confirm: bool = False) -> dict[str, Any]:
    """Opt-in network refresh of public government data broker registries."""
    if not confirm:
        raise ValueError("confirm=True is required to fetch public registries from the network.")
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        res = fdb_roster.load_brokers(state)
        fdb_storage.save(state)
    return res


def export_report(output_path: str = "", fmt: str = "csv") -> dict[str, Any]:
    """Export all requests and statuses to CSV or JSON."""
    data = list_requests(status="all", query="")
    rows = data["requests"]
    clean_fmt = "json" if str(fmt).lower() == "json" else "csv"
    if not output_path:
        output_path = str(fdb_storage.home() / f"data_brokers_report.{clean_fmt}")
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    if clean_fmt == "json":
        out.write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")
    else:
        fieldnames = ["ref", "broker_name", "to", "via", "law", "state", "state_label", "sent_day", "due_day", "form_url"]
        with open(out, "w", encoding="utf-8", newline="") as fh:
            writer = csv.DictWriter(fh, fieldnames=fieldnames)
            writer.writeheader()
            for r in rows:
                writer.writerow({k: r.get(k, "") for k in fieldnames})
    return {"output_path": str(out), "count": len(rows), "format": clean_fmt}
