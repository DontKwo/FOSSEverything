"""Local-first data broker opt-out & deletion engine (wrapping gary23w/f-ck_data_brokers)."""
from __future__ import annotations

import csv
import ctypes
from functools import lru_cache
import hashlib
import html as html_lib
import importlib
import importlib.util
import json
import logging
import os
import re
import shutil
import threading
import urllib.parse
from pathlib import Path
from typing import Any

from app.features.data_brokers.vendor import (
    addresses as fdb_addresses,
    clock as fdb_clock,
    errors as fdb_errors,
    formcheck as fdb_formcheck,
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


@lru_cache(maxsize=1)
def _load_broker_tiers() -> dict[str, Any]:
    path = fdb_storage.DATA / "broker_tiers.json"
    if not path.exists():
        return {"last_verified": "2026-12-25", "major_rules": [], "source_tiers": {}}
    return json.loads(path.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def _load_more_brokers_evidence() -> dict[str, tuple[str, str]]:
    path = fdb_storage.DATA / "more_brokers.json"
    if not path.exists():
        return {}
    raw = json.loads(path.read_text(encoding="utf-8"))
    out: dict[str, tuple[str, str]] = {}
    for entry in raw.get("brokers", []):
        name = str(entry.get("name") or "").strip().lower()
        ev = str(entry.get("evidence") or "").strip()
        chk = str(entry.get("checked") or "2026-12-25").strip()
        if name and ev:
            out[name] = (ev, chk)
    return out


@lru_cache(maxsize=1)
def _bundled_registry_presence_counts() -> dict[str, int]:
    """Count distinct official state registries per normalized company name across bundled data."""
    if not fdb_registry.BUNDLED_LIST.exists():
        return {}
    shipped = json.loads(fdb_registry.BUNDLED_LIST.read_text(encoding="utf-8"))
    by_name: dict[str, set[str]] = {}
    for broker in (shipped.get("brokers") or {}).values():
        src = str(broker.get("source") or "")
        if "registry" not in src:
            continue
        nk = fdb_registry.name_key(str(broker.get("name") or ""))
        if nk:
            by_name.setdefault(nk, set()).add(src)
    return {nk: len(srcs) for nk, srcs in by_name.items()}


def _registry_presence_counts(brokers: dict[str, Any]) -> dict[str, int]:
    counts = dict(_bundled_registry_presence_counts())
    by_name: dict[str, set[str]] = {}
    for broker in brokers.values():
        src = str(broker.get("source") or "")
        if "registry" not in src:
            continue
        nk = fdb_registry.name_key(str(broker.get("name") or ""))
        if nk:
            by_name.setdefault(nk, set()).add(src)
    for nk, srcs in by_name.items():
        if len(srcs) > counts.get(nk, 0):
            counts[nk] = len(srcs)
    return counts


def broker_priority_info(broker: dict[str, Any], registry_counts: dict[str, int]) -> dict[str, Any]:
    """Return evidence-backed importance tier, reason, verified source URL, and date for one broker."""
    tiers_data = _load_broker_tiers()
    name = str(broker.get("name") or "")
    lower_name = name.lower()
    for rule in tiers_data.get("major_rules", []):
        if any(term in lower_name for term in rule.get("match_terms", [])):
            return {
                "priority": str(rule.get("tier") or "Major"),
                "priority_rank": int(rule.get("rank") or 1),
                "priority_reason": str(rule.get("reason") or ""),
                "priority_source_url": str(rule.get("source_url") or ""),
                "priority_last_verified": str(rule.get("last_verified") or tiers_data.get("last_verified") or "2026-12-25"),
            }
    source_tiers = tiers_data.get("source_tiers") or {}
    nk = fdb_registry.name_key(name)
    reg_count = registry_counts.get(nk, 0)
    if reg_count >= 2:
        meta = source_tiers.get("multi_registry") or {}
        return {
            "priority": str(meta.get("tier") or "Large"),
            "priority_rank": int(meta.get("rank") or 2),
            "priority_reason": f"Registered simultaneously across {reg_count} official US state data-broker registries.",
            "priority_source_url": str(meta.get("source_url") or "https://cppa.ca.gov/data_broker_registry/"),
            "priority_last_verified": str(meta.get("last_verified") or "2026-12-25"),
        }
    source = str(broker.get("source") or "california registry")
    base = source_tiers.get(source) or source_tiers.get("california registry") or {}
    src_url = str(base.get("source_url") or "https://cppa.ca.gov/data_broker_registry/")
    verified = str(base.get("last_verified") or "2026-12-25")
    if source == "reported, with evidence":
        ev_map = _load_more_brokers_evidence()
        if lower_name in ev_map:
            src_url, verified = ev_map[lower_name]
    elif source == "platform, read on its own pages":
        direct = str(broker.get("rights_url") or broker.get("website") or "").strip()
        if direct.startswith(("http://", "https://")):
            src_url = direct
    return {
        "priority": str(base.get("tier") or "Standard"),
        "priority_rank": int(base.get("rank") or 3),
        "priority_reason": str(base.get("reason") or f"Listed under {source}."),
        "priority_source_url": src_url,
        "priority_last_verified": verified,
    }


@lru_cache(maxsize=1)
def _bundled_registry_sources() -> dict[str, Any]:
    if not fdb_registry.BUNDLED_LIST.exists():
        return {}
    shipped = json.loads(fdb_registry.BUNDLED_LIST.read_text(encoding="utf-8"))
    return dict(shipped.get("sources") or {})


def _get_registry_sources(state: dict[str, Any]) -> dict[str, Any]:
    saved = state.get("registry_sources")
    if isinstance(saved, dict) and saved:
        return saved
    return _bundled_registry_sources()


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
        "registry_sources": _get_registry_sources(state),
        "data_safety": get_data_safety_info(),
        "scorecard": _compute_scorecard(state),
        **_get_wizard_summary_fields(state),
    }


_KEYRING_SERVICE = "FOSSEverything:data_brokers"
_KEYRING_WARNING = (
    "Off by default. When disabled, passwords stay in memory only for this session and are never written anywhere. "
    "Enabling Remember Password stores your app password only in your operating system keyring (Windows Credential "
    "Manager, macOS Keychain, or Linux Secret Service) — never in state.json — but any process running under your OS user account may query it."
)

MAIL_PROVIDER_GUIDES: list[dict[str, Any]] = [
    {
        "id": "gmail",
        "name": "Gmail (Recommended free burner or dedicated inbox)",
        "supported": True,
        "smtp_host": "smtp.gmail.com",
        "smtp_port": 587,
        "smtp_tls": "starttls",
        "alt_smtp_port": 465,
        "imap_host": "imap.gmail.com",
        "imap_port": 993,
        "imap_tls": "ssl",
        "source_url": "https://support.google.com/accounts/answer/185833",
        "limits_note": "Personal Gmail accounts allow up to 500 recipients per rolling 24 hours (https://support.google.com/mail/answer/22839).",
        "steps": [
            "Create a dedicated free Gmail address used only for privacy requests so brokers cannot harvest your main email.",
            "Enable 2-Step Verification in Google Account Security.",
            "Open myaccount.google.com/apppasswords, name the app 'FOSSEverything', and generate a 16-character App Password.",
            "Enter that 16-character App Password (spaces optional). Use SMTP smtp.gmail.com port 587 (STARTTLS) or 465 (SSL/TLS) and IMAP imap.gmail.com port 993 (SSL/TLS).",
        ],
    },
    {
        "id": "yahoo",
        "name": "Yahoo Mail",
        "supported": True,
        "smtp_host": "smtp.mail.yahoo.com",
        "smtp_port": 465,
        "smtp_tls": "ssl",
        "alt_smtp_port": 587,
        "imap_host": "imap.mail.yahoo.com",
        "imap_port": 993,
        "imap_tls": "ssl",
        "source_url": "https://help.yahoo.com/kb/SLN15241.html",
        "limits_note": "Yahoo uses dynamic anti-spam rate throttling and does not publish a fixed daily quota.",
        "steps": [
            "Sign in at login.yahoo.com/account/security using a trusted browser.",
            "Turn on two-step verification if prompted.",
            "Under External connections / App passwords, click Generate app password, name it, and copy the 16-character password without spaces.",
            "Use SMTP smtp.mail.yahoo.com port 465 (SSL/TLS) or 587 (STARTTLS) and IMAP imap.mail.yahoo.com port 993 (SSL/TLS).",
        ],
    },
    {
        "id": "icloud",
        "name": "iCloud Mail",
        "supported": True,
        "smtp_host": "smtp.mail.me.com",
        "smtp_port": 587,
        "smtp_tls": "starttls",
        "alt_smtp_port": 587,
        "imap_host": "imap.mail.me.com",
        "imap_port": 993,
        "imap_tls": "ssl",
        "source_url": "https://support.apple.com/en-us/102654",
        "limits_note": "Apple limits iCloud Mail to 1,000 messages and 1,000 recipients per day (https://support.apple.com/en-us/102568).",
        "steps": [
            "Turn on Two-Factor Authentication for your Apple Account.",
            "Sign in at account.apple.com, open Sign-In and Security, and select App-Specific Passwords.",
            "Generate a new app-specific password (formatted xxxx-xxxx-xxxx-xxxx).",
            "Use SMTP smtp.mail.me.com port 587 (STARTTLS) with your full @icloud.com address and IMAP imap.mail.me.com port 993 (SSL/TLS).",
        ],
    },
    {
        "id": "outlook",
        "name": "Outlook.com / Hotmail / Live (Not supported for SMTP or IMAP)",
        "supported": False,
        "source_url": "https://support.microsoft.com/en-us/outlook/pop-imap-and-smtp-settings-for-outlook-com",
        "limits_note": "Microsoft disabled basic password and app-password SMTP/IMAP authentication on consumer Outlook/Hotmail/Live mailboxes.",
        "steps": [
            "Microsoft Outlook.com, Hotmail, and Live block app passwords for SMTP and IMAP in favor of Modern Authentication (OAuth2).",
            "Recommended alternative: create a dedicated free Gmail burner mailbox, or keep Outlook/Hotmail and send letters manually via the local Send Page.",
        ],
    },
]


def _win32_cred_target(account: str) -> str:
    return f"{_KEYRING_SERVICE}:{account.strip().lower()}"


if os.name == "nt":
    from ctypes import wintypes  # noqa: 13 (platform-specific Windows Credential Manager struct)

    class _CREDENTIALW(ctypes.Structure):
        _fields_ = [
            ("Flags", wintypes.DWORD),
            ("Type", wintypes.DWORD),
            ("TargetName", wintypes.LPWSTR),
            ("Comment", wintypes.LPWSTR),
            ("LastWritten", wintypes.FILETIME),
            ("CredentialBlobSize", wintypes.DWORD),
            ("CredentialBlob", ctypes.POINTER(ctypes.c_byte)),
            ("Persist", wintypes.DWORD),
            ("AttributeCount", wintypes.DWORD),
            ("Attributes", ctypes.c_void_p),
            ("TargetAlias", wintypes.LPWSTR),
            ("UserName", wintypes.LPWSTR),
        ]


def _load_optional_keyring() -> Any | None:
    if importlib.util.find_spec("keyring") is None:
        return None
    return importlib.import_module("keyring")


def _os_keyring_get(account: str) -> str:
    """Read an opted-in mailbox password from the OS keyring, returning '' when absent or unavailable."""
    acct = account.strip().lower()
    if not acct:
        return ""
    if os.name == "nt":
        advapi32 = ctypes.windll.advapi32
        pcred = ctypes.POINTER(_CREDENTIALW)()
        if advapi32.CredReadW(_win32_cred_target(acct), 1, 0, ctypes.byref(pcred)):
            try:
                blob = ctypes.string_at(pcred.contents.CredentialBlob, pcred.contents.CredentialBlobSize)
                return blob.decode("utf-16-le", errors="ignore")
            finally:
                advapi32.CredFree(pcred)
        return ""
    kr = _load_optional_keyring()
    return str(kr.get_password(_KEYRING_SERVICE, acct) or "") if kr is not None else ""


def _os_keyring_set(account: str, password: str) -> bool:
    """Store an opted-in mailbox password strictly in the OS keyring (never in files)."""
    acct = account.strip().lower()
    if not acct or not password:
        return False
    if os.name == "nt":
        raw = password.encode("utf-16-le")
        buf = (ctypes.c_byte * len(raw))(*raw)
        cred = _CREDENTIALW(
            Flags=0,
            Type=1,
            TargetName=_win32_cred_target(acct),
            Comment="FOSSEverything Data Broker Remover optional mailbox password",
            CredentialBlobSize=len(raw),
            CredentialBlob=buf,
            Persist=2,
            AttributeCount=0,
            Attributes=None,
            TargetAlias=None,
            UserName=acct,
        )
        return bool(ctypes.windll.advapi32.CredWriteW(ctypes.byref(cred), 0))
    kr = _load_optional_keyring()
    if kr is None:
        return False
    kr.set_password(_KEYRING_SERVICE, acct, password)
    return True


def _os_keyring_delete(account: str) -> bool:
    acct = account.strip().lower()
    if not acct:
        return False
    if os.name == "nt":
        return bool(ctypes.windll.advapi32.CredDeleteW(_win32_cred_target(acct), 1, 0))
    kr = _load_optional_keyring()
    if kr is None:
        return False
    kr.delete_password(_KEYRING_SERVICE, acct)
    return True


_SEND_LOCK = threading.Lock()
_SEND_CONTROL: dict[str, Any] = {
    "active": False,
    "paused": False,
    "cancelled": False,
    "sent": 0,
    "total": 0,
    "current_broker": "",
}


def control_smtp_batch(action: str = "status") -> dict[str, Any]:
    """Pause, resume, cancel, or inspect an active SMTP batch send."""
    act = str(action or "status").strip().lower()
    with _SEND_LOCK:
        if act == "pause":
            _SEND_CONTROL["paused"] = True
        elif act == "resume":
            _SEND_CONTROL["paused"] = False
        elif act == "cancel":
            _SEND_CONTROL["cancelled"] = True
            _SEND_CONTROL["paused"] = False
        return dict(_SEND_CONTROL)


def _provider_limit_note(from_email: str, count: int) -> str:
    domain = fdb_addresses.email_domain(from_email)
    if domain in ("gmail.com", "googlemail.com"):
        note = MAIL_PROVIDER_GUIDES[0]["limits_note"]
        if count > 450:
            note += f" Selecting {count} recipients at once may hit Gmail's 500/24h cap; use Daily Batches."
        return note
    if "yahoo" in domain:
        return MAIL_PROVIDER_GUIDES[1]["limits_note"]
    if domain in ("icloud.com", "me.com", "mac.com"):
        note = MAIL_PROVIDER_GUIDES[2]["limits_note"]
        if count > 900:
            note += f" Selecting {count} recipients may exceed iCloud's daily allowance."
        return note
    return "Mail providers enforce daily sending limits; use a 2s+ delay or split large runs across daily batches."


def save_mail_settings(
    smtp_host: str = "",
    smtp_port: int = 587,
    smtp_tls: str = "starttls",
    imap_host: str = "",
    imap_port: int = 993,
    imap_tls: str = "ssl",
    wizard_completed: bool | None = None,
    remember_password: bool = False,
    password: str = "",
    delay_seconds: float | None = None,
    daily_batch_limit: int | None = None,
    again_days: int | None = None,
) -> dict[str, Any]:
    """Save non-secret mailbox transport settings & wizard state, plus optional opt-in OS keyring password."""
    clean_smtp_tls = "ssl" if str(smtp_tls).strip().lower() == "ssl" else "starttls"
    clean_imap_tls = "starttls" if str(imap_tls).strip().lower() == "starttls" else "ssl"
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        settings = dict(state.get("mail_settings") or {})
        new_delay = float(settings.get("delay_seconds", 2.0)) if delay_seconds is None else max(0.0, min(60.0, float(delay_seconds)))
        new_daily = int(settings.get("daily_batch_limit", 0)) if daily_batch_limit is None else max(0, min(2000, int(daily_batch_limit)))
        new_again = int(settings.get("again_days", fdb_tracker.AGAIN_DAYS)) if again_days is None else max(1, min(3650, int(again_days)))
        settings.update({
            "smtp_host": str(smtp_host or "").strip(),
            "smtp_port": max(1, min(65535, int(smtp_port or (465 if clean_smtp_tls == "ssl" else 587)))),
            "smtp_tls": clean_smtp_tls,
            "imap_host": str(imap_host or "").strip(),
            "imap_port": max(1, min(65535, int(imap_port or (143 if clean_imap_tls == "starttls" else 993)))),
            "imap_tls": clean_imap_tls,
            "remember_password": bool(remember_password),
            "delay_seconds": new_delay,
            "daily_batch_limit": new_daily,
            "again_days": new_again,
        })
        state["mail_settings"] = settings
        if wizard_completed is not None:
            state["wizard_completed"] = bool(wizard_completed)
        acct = str((state.get("profile") or {}).get("email") or "").strip()
        if acct:
            if bool(remember_password) and password:
                _os_keyring_set(acct, password)
            elif not bool(remember_password):
                _os_keyring_delete(acct)
        fdb_storage.save(state)
    return {
        "mail_settings": settings,
        "wizard_completed": bool(state.get("wizard_completed")),
        "has_keyring_password": bool(settings["remember_password"] and acct and _os_keyring_get(acct)),
    }


def _resolve_password(state: dict[str, Any], explicit_password: str) -> str:
    if explicit_password:
        return explicit_password
    settings = state.get("mail_settings") or {}
    acct = str((state.get("profile") or {}).get("email") or "").strip()
    if settings.get("remember_password") is True and acct:
        return _os_keyring_get(acct)
    return ""


def test_mail_connection(
    email: str = "",
    password: str = "",
    smtp_host: str = "",
    smtp_port: int | None = None,
    smtp_tls: str = "",
    imap_host: str = "",
    imap_port: int | None = None,
    imap_tls: str = "",
) -> dict[str, Any]:
    """Verify both SMTP and IMAP credentials over encrypted channels without sending or changing mail."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
    profile = dict(state.get("profile") or {})
    if email.strip():
        profile["email"] = email.strip()
    if not profile.get("email"):
        raise fdb_errors.Oops("Enter an email address first to test SMTP and IMAP login.")
    settings = dict(state.get("mail_settings") or {})
    pw = password or _resolve_password(state, "")
    if not pw:
        raise fdb_errors.Oops("App password is required to test SMTP and IMAP connection.")
    s_host = smtp_host.strip() or str(settings.get("smtp_host") or "")
    s_port = smtp_port or int(settings.get("smtp_port") or 587)
    s_tls = smtp_tls.strip() or str(settings.get("smtp_tls") or "starttls")
    i_host = imap_host.strip() or str(settings.get("imap_host") or "")
    i_port = imap_port or int(settings.get("imap_port") or 993)
    i_tls = imap_tls.strip() or str(settings.get("imap_tls") or "ssl")

    smtp_res = fdb_outbound.test_smtp_connection(profile, pw, host_override=s_host, port_override=s_port, tls_mode=s_tls)
    imap_res = fdb_inbound.test_imap_connection(profile, pw, host_override=i_host, port_override=i_port, tls_mode=i_tls)
    return {"smtp": smtp_res, "imap": imap_res, "email": profile["email"]}


def get_data_safety_info() -> dict[str, Any]:
    """Return exact local data storage path, files containing personal details, and Windows permission notice."""
    home_dir = fdb_storage.home()
    return {
        "data_dir": str(home_dir),
        "is_windows": os.name == "nt",
        "personal_data_files": [
            {"file": "state.json", "contains": "Search identifiers, request statuses, broker reply logs, non-secret mail settings"},
            {"file": "state.bak", "contains": "Previous state.json snapshot written before save"},
            {"file": "outbox/*.eml", "contains": "Locally drafted request and reminder email bodies"},
            {"file": "outbox/send.html & outbox/forms.html", "contains": "Standalone browser send/form sheets with selected identifiers"},
        ],
        "windows_warning": (
            "Windows permission notice: Windows does not isolate files via POSIX 0700/0600 permissions like macOS or Linux. "
            "Standard OS user-account separation applies; do not sync this folder to shared cloud/SMB drives, and enable device encryption if sharing the PC."
        ),
    }


_BACKUP_SECRET_KEYS: frozenset[str] = frozenset({
    "password",
    "smtp_password",
    "passphrase",
    "secret",
    "token",
    "api_key",
})


def _scrub_backup_secrets(value: Any) -> Any:
    """Return a copy of value with credential fields stripped."""
    if isinstance(value, dict):
        return {
            key: _scrub_backup_secrets(item)
            for key, item in value.items()
            if str(key).lower() not in _BACKUP_SECRET_KEYS
        }
    if isinstance(value, list):
        return [_scrub_backup_secrets(item) for item in value]
    return value


def export_backup(output_path: str = "") -> dict[str, Any]:
    """Export complete migrated state.json (minus any password secrets) as portable JSON backup."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
    clean = _scrub_backup_secrets(state)
    payload = json.dumps(clean, indent=2, ensure_ascii=False)
    if output_path.strip():
        out = Path(output_path.strip())
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(payload, encoding="utf-8")
        fdb_storage.only_you(out, 0o600)
        return {"output_path": str(out), "bytes": len(payload.encode("utf-8")), "backup_json": payload}
    return {"output_path": "", "bytes": len(payload.encode("utf-8")), "backup_json": payload}


def import_backup(
    backup_json: str = "",
    file_path: str = "",
    confirm: bool = False,
) -> dict[str, Any]:
    """Validate and restore state.json from a JSON backup file or payload (requires confirm=True)."""
    if not confirm:
        raise fdb_errors.Oops("Confirmation is required before overwriting local Data Broker state with a backup.")
    raw_text = backup_json
    if file_path.strip():
        p = Path(file_path.strip())
        if not p.exists():
            raise fdb_errors.Oops(f"Backup file not found: {p}")
        raw_text = p.read_text(encoding="utf-8")
    try:
        parsed = json.loads(raw_text)
    except ValueError as exc:
        raise fdb_errors.Oops(f"Invalid backup JSON: {exc}") from None
    if not isinstance(parsed, dict):
        raise fdb_errors.Oops("Backup JSON must contain a top-level object.")
    with fdb_storage.one_at_a_time():
        migrated = fdb_storage.migrate_state(parsed)
        _ensure_brokers_loaded(migrated)
        fdb_storage.save(migrated)
    return {
        "imported": True,
        "requests_total": len(migrated.get("requests", {})),
        "brokers_total": len(migrated.get("brokers", {})),
        "state_version": migrated.get("state_version"),
    }


def delete_all_data(confirm: bool = False) -> dict[str, Any]:
    """Delete local state.json, state.bak, and outbox/ directory on explicit user confirmation."""
    if not confirm:
        raise fdb_errors.Oops("Explicit confirmation is required to delete all local Data Broker data.")
    with fdb_storage.one_at_a_time():
        home_dir = fdb_storage.home()
        removed: list[str] = []
        state_file = home_dir / "state.json"
        if state_file.exists():
            try:
                old_state = json.loads(state_file.read_text(encoding="utf-8"))
                acct = str(((old_state or {}).get("profile") or {}).get("email") or "").strip()
                if acct:
                    _os_keyring_delete(acct)
            except Exception as exc:
                logging.getLogger(__name__).debug("Skipping corrupted state cleanup lookup: %s", exc)
        for fname in ("state.json", "state.bak", "state.tmp"):
            target = home_dir / fname
            if target.exists():
                target.unlink()
                removed.append(str(target))
        outbox_dir = home_dir / "outbox"
        if outbox_dir.exists():
            shutil.rmtree(outbox_dir)
            removed.append(str(outbox_dir))
    return {"deleted": True, "removed": removed, "data_dir": str(home_dir)}


def _get_wizard_summary_fields(state: dict[str, Any]) -> dict[str, Any]:
    settings = dict(state.get("mail_settings") or fdb_storage.DEFAULT_MAIL_SETTINGS)
    acct = str((state.get("profile") or {}).get("email") or "").strip()
    return {
        "wizard_completed": bool(state.get("wizard_completed", False)),
        "mail_settings": settings,
        "has_keyring_password": bool(settings.get("remember_password") and acct and _os_keyring_get(acct)),
        "keyring_warning": _KEYRING_WARNING,
        "provider_guides": MAIL_PROVIDER_GUIDES,
    }


def preview_disclosure(profile_data: dict[str, Any]) -> dict[str, Any]:
    """Return exact identifier lines, Smart-gated sensitive fields, and reply-only note for drafted letters."""
    norm = fdb_person.normalize_profile(profile_data)
    if not norm:
        return {"lines": [], "standard_lines": [], "smart_only_lines": [], "reply_note": "", "text": "", "search_count": 0}
    lines = fdb_templates.details(norm)
    standard_lines = fdb_templates.details(norm, broker={"name": "Generic Broker"})
    smart_only_lines = [ln for ln in lines if ln not in standard_lines]
    note = fdb_person.reply_only_note(norm)
    text_parts = ["Standard outreach letters receive:\n" + ("\n".join(standard_lines) if standard_lines else "  (None yet)")]
    if smart_only_lines:
        text_parts.append("Smart-gated verification (shared ONLY when a broker/form requires it):\n" + "\n".join(smart_only_lines))
    if note:
        text_parts.append(note)
    search_count = len(fdb_person.included_names(norm)) + len(fdb_person.lookup_emails(norm)) + len(fdb_person.included_phones(norm)) + len(fdb_person.included_locations(norm)) + len(fdb_person.included_street_addresses(norm))
    return {
        "lines": lines,
        "standard_lines": standard_lines,
        "smart_only_lines": smart_only_lines,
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
    include_street_address: bool | None = None,
    street_addresses: list[dict[str, Any]] | None = None,
    street_mode: str = "",
    date_of_birth: str = "",
    include_date_of_birth: bool | None = None,
    dob_mode: str = "",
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
            include_street_address=include_street_address,
            street_addresses=street_addresses,
            street_mode=street_mode,
            date_of_birth=date_of_birth,
            include_date_of_birth=include_date_of_birth,
            dob_mode=dob_mode,
        )
        redrafted = fdb_tracker.redraft(state) if state.get("requests") else []
        fdb_storage.save(state)
    return {"profile": profile, "redrafted_count": len(redrafted), "disclosure_preview": preview_disclosure(profile)}


_BROKER_BRAND_ALIASES: dict[str, tuple[str, ...]] = {
    "mississippi tornado alley": ("FastPeopleSearch", "USPhoneBook", "CyberBackgroundChecks", "SearchPeopleFree", "USA-People-Search"),
    "free data services": ("TruePeopleSearch",),
    "beenverified": ("NeighborWho", "PeopleSmart", "Ownerly"),
    "intelius": ("ZabaSearch", "US Search"),
    "peopleconnect": ("ZabaSearch", "US Search", "Intelius", "TruthFinder", "Instant Checkmate"),
    "spokeo": ("That'sThem", "AnyWho"),
    "insightbridge": ("MyLife",),
    "infopay": ("InfoTracer", "CourtRegistry"),
    "atdata": ("TowerData",),
    "hubspot": ("Clearbit",),
    "lexisnexis": ("Accurint",),
}


def broker_brand_aliases(name: str) -> list[str]:
    low = str(name or "").lower()
    out: list[str] = []
    for k, brands in _BROKER_BRAND_ALIASES.items():
        if k in low:
            for b in brands:
                if b not in out:
                    out.append(b)
    return out


def list_brokers(
    query: str = "",
    kind: str = "all",
    include_business: bool = False,
    only_applicable: bool = True,
    limit: int = 200,
    tier: str = "all",
    status: str = "all",
    sort_by: str = "importance",
    sort_dir: str = "asc",
    top_n: int = 0,
) -> dict[str, Any]:
    """Return filterable, sortable broker directory with verified importance tier, status, and opt-out channel."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
    profile = state.get("profile") or {}
    place = profile.get("place", "us_other")
    skipped = set(state.get("skip", []))
    brokers_map = state.get("brokers", {})
    reg_counts = _registry_presence_counts(brokers_map)
    req_by_broker: dict[str, dict[str, Any]] = {}
    for req in state.get("requests", {}).values():
        req_by_broker[req["broker"]] = req

    q_lower = str(query or "").strip().lower()
    tier_filter = str(tier or "all").strip().lower()
    status_filter = str(status or "all").strip().lower()
    show_business = bool(include_business or state.get("business"))
    rows: list[dict[str, Any]] = []
    for key, broker in brokers_map.items():
        if broker.get("same_as"):
            continue
        aliases = broker_brand_aliases(broker.get("name", ""))
        alias_blob = " ".join(aliases).lower()
        if q_lower and q_lower not in broker.get("name", "").lower() and q_lower not in key.lower() and q_lower not in alias_blob:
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
        if kind == "b2b" and not broker.get("business"):
            continue
        if kind == "skipped" and not is_skipped:
            continue
        if kind == "platform" and not key.startswith("app-"):
            continue

        prio = broker_priority_info(broker, reg_counts)
        if tier_filter != "all" and prio["priority"].lower() != tier_filter:
            continue

        req = req_by_broker.get(key)
        req_state = "skipped" if is_skipped else (str(req.get("state") or "draft") if req else "uncontacted")
        if req and not is_skipped and fdb_records.form_waiting(req):
            req_state = "form"
        if status_filter != "all" and req_state != status_filter:
            continue

        channel_label = "email" if has_email else ("form" if form_url else "site")
        due_at = int(req.get("due_at") or 0) if req else 0
        rows.append({
            "key": key,
            "name": broker.get("name", key),
            "brands": aliases,
            "email": broker.get("email", ""),
            "website": broker.get("website", ""),
            "form_url": form_url or "",
            "channel": channel_label,
            "source": broker.get("source", ""),
            "business": bool(broker.get("business")),
            "skipped": is_skipped,
            "request_ref": req.get("ref", "") if req else "",
            "request_state": req.get("state", "") if req else "",
            "effective_status": req_state,
            "due_at": due_at,
            "due_day": fdb_clock.day(due_at) if due_at else "",
            **prio,
        })

    reverse = str(sort_dir or "asc").strip().lower() == "desc"
    sort_field = str(sort_by or "importance").strip().lower()
    if sort_field == "name":
        rows.sort(key=lambda r: r["name"].lower(), reverse=reverse)
    elif sort_field == "channel":
        rows.sort(key=lambda r: (r["channel"], r["name"].lower()), reverse=reverse)
    elif sort_field == "status":
        rows.sort(key=lambda r: (r["effective_status"], r["name"].lower()), reverse=reverse)
    elif sort_field == "due_date":
        rows.sort(key=lambda r: (r["due_at"] == 0, r["due_at"] or 9_999_999_999, r["name"].lower()), reverse=reverse)
    else:
        rows.sort(key=lambda r: (-r["priority_rank"] if reverse else r["priority_rank"], r["name"].lower()))

    eff_limit = max(1, int(top_n)) if top_n and int(top_n) > 0 else max(1, int(limit))
    return {"total": len(rows), "brokers": rows[:eff_limit]}


def bulk_broker_action(
    broker_keys: list[str],
    action: str = "draft",
    delete_unsent_drafts: bool = False,
) -> dict[str, Any]:
    """Perform bulk Draft, Skip, or Unskip across a selected list of broker keys."""
    clean_action = str(action or "draft").strip().lower()
    keys = [str(k).strip() for k in broker_keys if str(k).strip()]
    if not keys:
        return {"action": clean_action, "affected": 0, "refs": []}
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        brokers = state.get("brokers", {})
        if clean_action == "skip":
            skipped = list(state.get("skip", []))
            key_set = set(keys)
            for k in keys:
                if k in brokers and k not in skipped:
                    skipped.append(k)
            state["skip"] = skipped
            removed_drafts = 0
            if delete_unsent_drafts:
                for ref, req in list(state.get("requests", {}).items()):
                    if req.get("broker") in key_set and fdb_tracker.not_gone_out(req):
                        fdb_records.clear_mail(state, lambda m, r=ref: m["ref"] == r, sent=False)
                        del state["requests"][ref]
                        removed_drafts += 1
            fdb_storage.save(state)
            return {"action": "skip", "affected": len(keys), "removed_drafts": removed_drafts, "refs": []}
        if clean_action == "unskip":
            key_set = set(keys)
            state["skip"] = [k for k in state.get("skip", []) if k not in key_set]
            fdb_storage.save(state)
            return {"action": "unskip", "affected": len(key_set), "refs": []}
        if clean_action == "draft":
            profile = fdb_person.need_profile(state)
            law = fdb_person.law_of(state)
            existing = {r["broker"] for r in state.get("requests", {}).values() if r.get("state") not in ("done", "no_record")}
            refs: list[str] = []
            for k in keys:
                broker = brokers.get(k)
                if not broker or k in existing:
                    continue
                forms = not broker.get("email") and bool(fdb_addresses.form_url(broker))
                if not broker.get("email") and not forms:
                    continue
                ref = fdb_records.new_ref()
                subject, body = fdb_tracker.write_letter(profile, broker, k, law, ref, forms=forms)
                request = {"ref": ref, "broker": k, "law": law, "state": "draft", "subject": subject, "body": body, "sent_at": 0, "due_at": 0, "answers": []}
                request.update({"via": "form"} if forms else {"draft": fdb_outbound.write_draft(profile, broker["email"], subject, body, ref, "request")})
                fdb_records.log(request, "Form sheet written." if forms else "Letter written.")
                state["requests"][ref] = request
                existing.add(k)
                refs.append(ref)
            fdb_storage.save(state)
            return {"action": "draft", "affected": len(refs), "refs": refs}
    raise fdb_errors.Oops(f"Unsupported bulk action: {action}")


def toggle_broker_skip(
    broker_key: str,
    skip: bool | None = None,
    delete_unsent_drafts: bool | None = None,
) -> dict[str, Any]:
    """Skip or unskip a broker, optionally cleaning up already-written unsent drafts."""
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
        matching_unsent = [
            ref for ref, req in list(state.get("requests", {}).items())
            if req.get("broker") == broker_key and fdb_tracker.not_gone_out(req)
        ]
        removed_drafts = 0
        if new_skip and delete_unsent_drafts:
            for ref in matching_unsent:
                fdb_records.clear_mail(state, lambda m, r=ref: m["ref"] == r, sent=False)
                del state["requests"][ref]
                removed_drafts += 1
        fdb_storage.save(state)
    return {
        "broker_key": broker_key,
        "skipped": new_skip,
        "unsent_drafts_count": len(matching_unsent) - removed_drafts,
        "removed_drafts": removed_drafts,
    }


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
    send_all: bool = False,
    include_forms_queue: bool = False,
) -> dict[str, Any]:
    """Draft legal deletion emails or web-form sheets for uncontacted brokers."""
    ctx = get_current_job_ctx()
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        if ctx:
            ctx.update(10, "Drafting legal deletion requests...")
        if include_forms_queue:
            email_made = fdb_tracker.prepare(state, limit=0, match=match, forms=False, everything=bool(everything))
            forms_made = fdb_tracker.prepare_forms(state, limit=0, match=match)
            made = email_made + forms_made
        else:
            eff_limit = 0 if send_all else max(1, int(limit))
            made = fdb_tracker.prepare(state, limit=eff_limit, match=match, forms=bool(forms), everything=bool(everything))
            email_made = made if not forms else []
            forms_made = made if forms else []
        fdb_storage.save(state)
        forms_pending_total = sum(1 for r in state.get("requests", {}).values() if fdb_records.form_waiting(r))
        if ctx:
            ctx.update(100, f"Created {len(made)} request(s)")
    return {
        "created": len(made),
        "email_created": len(email_made),
        "forms_created": len(forms_made),
        "forms_pending_total": forms_pending_total,
        "requests": made,
    }


def preview_smtp_batch(
    limit: int = 20,
    send_all: bool = False,
    daily_limit: int | None = None,
) -> dict[str, Any]:
    """Return pre-send confirmation details: recipient count, From address, disclosed fields, and quota warning."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
    profile = state.get("profile") or {}
    settings = dict(state.get("mail_settings") or {})
    all_unsent = fdb_records.unsent(state)
    followups = [i for i in all_unsent if i["label"] != "request"]
    firsts = [i for i in all_unsent if i["label"] == "request"]
    selected = followups + (firsts if send_all else firsts[:max(1, int(limit))])
    eff_daily = int(settings.get("daily_batch_limit", 0)) if daily_limit is None else max(0, int(daily_limit))
    today = fdb_clock.day(fdb_clock.now())
    sent_today = int((state.get("daily_send_log") or {}).get(today, 0))
    remaining_today = max(0, eff_daily - sent_today) if eff_daily > 0 else len(selected)
    planned = selected[:remaining_today] if eff_daily > 0 else selected
    from_addr = str(profile.get("email") or "")
    disclosure = preview_disclosure(profile)
    forms_pending = sum(1 for r in state.get("requests", {}).values() if fdb_records.form_waiting(r))
    return {
        "recipient_count": len(planned),
        "total_unsent": len(all_unsent),
        "daily_limit": eff_daily,
        "sent_today": sent_today,
        "remaining_today": remaining_today if eff_daily > 0 else None,
        "from_address": from_addr,
        "disclosed_identifiers": disclosure,
        "provider_limit_warning": _provider_limit_note(from_addr, len(planned)),
        "forms_pending_total": forms_pending,
        "recipients_preview": [
            {"ref": item["ref"], "to": item["to"], "subject": item["subject"]}
            for item in planned[:10]
        ],
    }


def list_requests(
    status: str = "all",
    query: str = "",
    sort_by: str = "created",
    sort_dir: str = "desc",
) -> dict[str, Any]:
    """List drafted, sent, acknowledged, answered, replied, and confirmed requests with counts and sorting."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
    brokers = state.get("brokers", {})
    counts = _state_counts(state)
    counts["sent_waiting"] = counts["sent"] + counts["acknowledged"] + counts["answered"]
    counts["all"] = len(state.get("requests", {}))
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
        elif status == "sent" and st not in ("sent", "acknowledged", "answered"):
            continue
        elif status not in ("all", "overdue", "form", "sent") and st != status:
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

    reverse = str(sort_dir or "desc").strip().lower() == "desc"
    sort_field = str(sort_by or "created").strip().lower()
    if sort_field == "broker_name":
        items.sort(key=lambda r: r["broker_name"].lower(), reverse=reverse)
    elif sort_field == "ref":
        items.sort(key=lambda r: r["ref"], reverse=reverse)
    elif sort_field == "state":
        items.sort(key=lambda r: (r["state"], r["broker_name"].lower()), reverse=reverse)
    elif sort_field == "sent_at":
        items.sort(key=lambda r: (int(r["sent_at"] or 0), r["broker_name"].lower()), reverse=reverse)
    elif sort_field == "due_at":
        items.sort(key=lambda r: (int(r["due_at"] or 9_999_999_999), r["broker_name"].lower()), reverse=reverse)
    return {
        "total": len(items),
        "requests": items,
        "counts": counts,
        "last_replies": list(state.get("last_replies") or []),
        "learned_rules": fdb_replies.share(state),
    }


def bulk_mark_sent(refs: list[str] | None = None, all_drafts: bool = False) -> dict[str, Any]:
    """Mark selected requests or all unsent drafts as sent and start their statutory clock."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        target_refs: list[str] = []
        if all_drafts:
            for ref, req in state.get("requests", {}).items():
                if fdb_tracker.not_gone_out(req):
                    target_refs.append(ref)
        else:
            target_refs = [str(r).strip() for r in (refs or []) if str(r).strip()]
        done = fdb_tracker.mark_sent(state, target_refs) if target_refs else []
        fdb_storage.save(state)
    return {"marked": len(done), "refs": done}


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
    smtp_tls: str = "",
    delay_seconds: float | None = None,
    daily_limit: int | None = None,
    send_all: bool = False,
    automate_everything: bool = False,
) -> dict[str, Any]:
    """Send queued drafts through the user's own mailbox. Password is never saved to disk."""
    ctx = get_current_job_ctx()
    prev_host = os.environ.get("FDB_SMTP_HOST")
    prev_port = os.environ.get("FDB_SMTP_PORT")
    prev_ssl = os.environ.get("FDB_SMTP_SSL")
    try:
        with _SEND_LOCK:
            _SEND_CONTROL.update({
                "active": True,
                "paused": False,
                "cancelled": False,
                "sent": 0,
                "total": 0,
                "current_broker": "",
            })
        with fdb_storage.one_at_a_time():
            state = fdb_storage.load()
            _ensure_brokers_loaded(state)
            if automate_everything:
                fdb_tracker.prepare(state, limit=0, forms=False)
                fdb_tracker.prepare_forms(state, limit=0)
                fdb_storage.save(state)
            settings = dict(state.get("mail_settings") or {})
            pw = password or _resolve_password(state, "")
            if not pw:
                raise fdb_errors.Oops("App password is required to send via SMTP (never written to state.json).")
            eff_host = smtp_host.strip() or str(settings.get("smtp_host") or "")
            eff_port = smtp_port or int(settings.get("smtp_port") or 587)
            eff_tls = (smtp_tls.strip() or str(settings.get("smtp_tls") or "")).lower()
            eff_delay = float(settings.get("delay_seconds", 2.0)) if delay_seconds is None else max(0.0, float(delay_seconds))
            eff_daily = int(settings.get("daily_batch_limit", 0)) if daily_limit is None else max(0, int(daily_limit))
            if eff_host:
                os.environ["FDB_SMTP_HOST"] = eff_host
            if eff_port:
                os.environ["FDB_SMTP_PORT"] = str(int(eff_port))
            if eff_tls == "ssl":
                os.environ["FDB_SMTP_SSL"] = "1"
            elif eff_tls == "starttls":
                os.environ["FDB_SMTP_SSL"] = "0"
            if ctx:
                ctx.update(10, "Connecting to your mail server...")

            def _should_pause() -> bool:
                with _SEND_LOCK:
                    return bool(_SEND_CONTROL["paused"])

            def _should_cancel() -> bool:
                with _SEND_LOCK:
                    return bool(_SEND_CONTROL["cancelled"])

            def _on_progress(index: int, total: int, item: dict[str, Any]) -> None:
                with _SEND_LOCK:
                    _SEND_CONTROL["sent"] = index + 1
                    _SEND_CONTROL["total"] = total
                    _SEND_CONTROL["current_broker"] = str(item.get("to") or item.get("ref") or "")
                if ctx and total > 0:
                    pct = 15 + int(80 * (index + 1) / total)
                    ctx.update(min(95, pct), f"Sending {index + 1}/{total}: {item.get('to', '')}")

            eff_limit = 0 if (send_all or automate_everything) else max(1, int(limit))
            sent_refs = fdb_tracker.send_all(
                state,
                limit=eff_limit,
                password=pw,
                delay_seconds=eff_delay,
                daily_limit=eff_daily,
                should_pause=_should_pause,
                should_cancel=_should_cancel,
                on_progress=_on_progress,
            )
            fdb_storage.save(state)
            today = fdb_clock.day(fdb_clock.now())
            sent_today = int((state.get("daily_send_log") or {}).get(today, 0))
            remaining_unsent = len(fdb_records.unsent(state))
            forms_pending_total = sum(1 for r in state.get("requests", {}).values() if fdb_records.form_waiting(r))
            with _SEND_LOCK:
                was_cancelled = bool(_SEND_CONTROL["cancelled"])
            if ctx:
                ctx.update(100, f"Sent {len(sent_refs)} email(s)")
        return {
            "sent": sent_refs,
            "count": len(sent_refs),
            "cancelled": was_cancelled,
            "remaining_unsent": remaining_unsent,
            "daily_cap_reached": bool(eff_daily > 0 and sent_today >= eff_daily and remaining_unsent > 0),
            "forms_pending_total": forms_pending_total,
            "sent_today": sent_today,
            "daily_limit": eff_daily,
        }
    finally:
        with _SEND_LOCK:
            _SEND_CONTROL["active"] = False
            _SEND_CONTROL["paused"] = False
        if prev_host is None:
            os.environ.pop("FDB_SMTP_HOST", None)
        else:
            os.environ["FDB_SMTP_HOST"] = prev_host
        if prev_port is None:
            os.environ.pop("FDB_SMTP_PORT", None)
        else:
            os.environ["FDB_SMTP_PORT"] = prev_port
        if prev_ssl is None:
            os.environ.pop("FDB_SMTP_SSL", None)
        else:
            os.environ["FDB_SMTP_SSL"] = prev_ssl


def _decorate_reply_result(item: dict[str, Any]) -> dict[str, Any]:
    kind = str(item.get("kind") or "unclear")
    highlight_kinds = {"click_link", "use_form", "wants_id", "unclear", "moved", "wants_details"}
    next_actions = {
        "click_link": "Open the confirmation link yourself only if it points to the broker's official domain.",
        "use_form": "Open the broker's web form in the Forms queue and paste your details manually.",
        "wants_id": "Do not send ID. Review the drafted refusal answer or use Form Demands ID.",
        "unclear": "Read the reply and choose 'This reply means...' below or teach a phrase rule.",
        "moved": "Review the new privacy address; future mail targets that updated domain.",
        "wants_details": "Decide whether to answer without extra exposure or check your selected details.",
        "done": "Request complete. Confirm it stays deleted.",
        "no_record": "Broker reported no matching records held.",
        "refused": "Review drafted final notice or regulator complaint instructions.",
        "received": "Automated acknowledgement; deadline clock remains running.",
        "bounced": "Address bounced; check web form URL or broker privacy page.",
    }
    return {
        **item,
        "highlight": kind in highlight_kinds,
        "next_action": next_actions.get(kind, "Review request details in Tracker."),
    }


def check_replies_imap(
    password: str = "",
    imap_host: str = "",
    imap_port: int | None = None,
    imap_tls: str = "",
) -> dict[str, Any]:
    """Read broker replies from the user's mailbox via IMAP. Password is never saved to disk."""
    ctx = get_current_job_ctx()
    prev_host = os.environ.get("FDB_IMAP_HOST")
    prev_port = os.environ.get("FDB_IMAP_PORT")
    prev_tls = os.environ.get("FDB_IMAP_TLS")
    try:
        with fdb_storage.one_at_a_time():
            state = fdb_storage.load()
            settings = dict(state.get("mail_settings") or {})
            pw = password or _resolve_password(state, "")
            if not pw:
                raise fdb_errors.Oops("App password is required to check replies via IMAP (never written to state.json).")
            eff_host = imap_host.strip() or str(settings.get("imap_host") or "")
            eff_port = imap_port or int(settings.get("imap_port") or 993)
            eff_tls = (imap_tls.strip() or str(settings.get("imap_tls") or "ssl")).lower()
            if eff_host:
                os.environ["FDB_IMAP_HOST"] = eff_host
            if eff_port:
                os.environ["FDB_IMAP_PORT"] = str(int(eff_port))
            if eff_tls:
                os.environ["FDB_IMAP_TLS"] = eff_tls
            if ctx:
                ctx.update(20, "Checking INBOX, Spam/Junk, and All Mail read-only...")
            raw_found = fdb_inbound.inbox(state, password=pw)
            found = [_decorate_reply_result(r) for r in raw_found]
            if found:
                existing = list(state.get("last_replies") or [])
                state["last_replies"] = (found + existing)[:100]
            fdb_storage.save(state)
            if ctx:
                ctx.update(100, f"Processed {len(found)} reply(s)")
        return {"replies": found, "count": len(found), "learned_rules": fdb_replies.share(state)}
    finally:
        if prev_host is None:
            os.environ.pop("FDB_IMAP_HOST", None)
        else:
            os.environ["FDB_IMAP_HOST"] = prev_host
        if prev_port is None:
            os.environ.pop("FDB_IMAP_PORT", None)
        else:
            os.environ["FDB_IMAP_PORT"] = prev_port
        if prev_tls is None:
            os.environ.pop("FDB_IMAP_TLS", None)
        else:
            os.environ["FDB_IMAP_TLS"] = prev_tls


def override_reply(ref: str, kind: str, note: str = "") -> dict[str, Any]:
    """Manually override how a reply is classified ('This reply means...') and update request state."""
    clean_kind = str(kind or "").strip().lower()
    if clean_kind not in fdb_replies.MEANING or clean_kind == "unclear":
        raise fdb_errors.Oops(f"Unsupported reply meaning '{kind}'.")
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        req = state.get("requests", {}).get(ref)
        if not req:
            raise fdb_errors.Oops(f"Request not found: {ref}")
        broker = state["brokers"].get(req.get("broker", ""), {"name": req.get("broker", "")})
        profile = fdb_person.need_profile(state)
        if clean_kind in ("done", "no_record", "bounced"):
            req["state"] = clean_kind
        elif clean_kind == "received":
            req["state"] = "acknowledged"
        elif clean_kind == "use_form":
            req.update(state="form", via="form", body=fdb_templates.form_text(profile, req["law"], ref))
        elif clean_kind in ("wants_id", "wants_details", "refused"):
            if clean_kind in req.get("answers", []) or "final_notice" in req.get("answers", []):
                req["state"] = "refused"
            else:
                subj, body = fdb_templates.answer_letter(profile, broker, req["law"], req, clean_kind)
                req.setdefault("answers", []).append(clean_kind)
                req["state"] = "answered"
                if broker.get("email"):
                    fdb_records.queue(state, profile, broker, ref, f"answer-{clean_kind}", subj, body)
        fdb_records.log(req, f"Reply classified manually as {clean_kind}" + (f": {note.strip()}" if note.strip() else "."))
        for entry in state.get("last_replies") or []:
            if entry.get("ref") == ref:
                entry.update(_decorate_reply_result({**entry, "kind": clean_kind, "meaning": fdb_replies.MEANING[clean_kind]}))
        fdb_storage.save(state)
    return {"ref": ref, "kind": clean_kind, "state": req["state"], "meaning": fdb_replies.MEANING[clean_kind]}


def teach_reply(kind: str, phrase: str) -> dict[str, Any]:
    """Teach the local reply classifier a short reusable phrase rule (2-12 words, no secrets)."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        res = fdb_replies.teach(state, str(kind or "").strip().lower(), str(phrase or ""))
        fdb_storage.save(state)
    return res


def queue_reminder(ref: str) -> dict[str, Any]:
    """Queue a follow-up reminder draft for sending via email or forms queue."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        req = state.get("requests", {}).get(ref)
        if not req:
            raise fdb_errors.Oops(f"Request not found: {ref}")
        broker = state["brokers"].get(req.get("broker", ""))
        if not broker:
            raise fdb_errors.Oops(f"Unknown broker for {ref}")
        profile = fdb_person.need_profile(state)
        subject, body = fdb_templates.reminder_letter(profile, broker, req["law"], req)
        if broker.get("email"):
            req["reminded"] = req.get("reminded") or fdb_clock.now()
            path = fdb_records.queue(state, profile, broker, ref, "reminder", subject, body)
            fdb_records.log(req, "Reminder queued for sending.")
            fdb_storage.save(state)
            return {"ref": ref, "queued": True, "channel": "email", "draft_path": path}
        if fdb_addresses.form_url(broker):
            req.update(state="form", via="form", body=body, reminded=req.get("reminded") or fdb_clock.now())
            fdb_records.log(req, "Reminder placed in web forms queue.")
            fdb_storage.save(state)
            return {"ref": ref, "queued": True, "channel": "form", "draft_path": ""}
    raise fdb_errors.Oops(f"No email address or form URL available for {ref}.")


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


def get_forms_queue() -> dict[str, Any]:
    """Return active web-form requests with one-click copyable profile fields and inspected form results."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
    profile = state.get("profile") or {}
    brokers = state.get("brokers", {})
    names = fdb_person.included_names(profile) if profile else []
    emails = fdb_person.lookup_emails(profile) if profile else []
    locations = fdb_person.included_locations(profile) if profile else []
    phones = fdb_person.included_phones(profile) if profile else []
    primary_loc = locations[0] if locations else {}
    copy_fields: list[dict[str, str]] = []
    for idx, n in enumerate(names):
        copy_fields.append({"label": f"Name ({n.get('kind', 'legal')})" if idx else "Name", "value": str(n.get("value") or "")})
    for idx, em in enumerate(emails):
        copy_fields.append({"label": f"Search Email #{idx + 1}" if idx else "Search Email", "value": em})
    for idx, ph in enumerate(phones):
        copy_fields.append({"label": f"Phone #{idx + 1}" if idx else "Phone", "value": ph})
    if primary_loc:
        if primary_loc.get("city"):
            copy_fields.append({"label": "City", "value": str(primary_loc["city"])})
        if primary_loc.get("region"):
            copy_fields.append({"label": "State / Region", "value": str(primary_loc["region"])})
        if primary_loc.get("country"):
            copy_fields.append({"label": "Country", "value": str(primary_loc["country"])})
    streets = fdb_person.included_street_addresses(profile) if profile else []
    if not streets and profile.get("include_street_address") and profile.get("street_address"):
        streets = [str(profile["street_address"])]
    for idx, addr in enumerate(streets):
        copy_fields.append({"label": f"Street Address #{idx + 1}" if idx else "Street Address", "value": addr})
    if profile.get("include_date_of_birth") and profile.get("date_of_birth"):
        copy_fields.append({"label": "Date of Birth", "value": str(profile["date_of_birth"])})

    forms: list[dict[str, Any]] = []
    for ref, req in state.get("requests", {}).items():
        if not fdb_records.form_waiting(req):
            continue
        broker = brokers.get(req.get("broker", ""), {})
        form_url = fdb_formcheck.request_form(state, req) or ""
        forms.append({
            "ref": ref,
            "broker_key": req.get("broker", ""),
            "broker_name": broker.get("name", req.get("broker", "")),
            "form_url": form_url,
            "reminded": bool(req.get("reminded")),
            "request_text": req.get("body", ""),
            "form_check": req.get("form_check"),
            "form_plan": req.get("form_plan"),
        })
    return {"total": len(forms), "forms": forms, "profile_fields": [f for f in copy_fields if f["value"]]}


def check_form_fields(ref: str, url: str = "") -> dict[str, Any]:
    """Fetch a broker's form page over the network (explicitly user-triggered) and summarize requested fields."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        res = fdb_formcheck.form_check(state, ref, url=url)
        fdb_storage.save(state)
    return res


def handle_form_demands_id(ref: str) -> dict[str, Any]:
    """Record that a broker's form demanded government ID and switch/escalate cleanly."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        res = fdb_tracker.form_demands_id(state, ref)
        fdb_storage.save(state)
    return res


def refresh_broker_registry(confirm: bool = False) -> dict[str, Any]:
    """Opt-in network refresh of public government data broker registries."""
    if not confirm:
        raise ValueError("confirm=True is required to fetch public registries from the network.")
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        res = fdb_roster.load_brokers(state)
        fdb_storage.save(state)
    return res


def import_registry_file(
    source_key: str,
    file_path: str = "",
    csv_text: str = "",
) -> dict[str, Any]:
    """Import an official registry CSV file downloaded by the user (ca, or, or tx)."""
    clean_key = str(source_key or "").strip().lower()
    src = next((s for s in fdb_registry.SOURCES if s["key"] == clean_key), None)
    if not src:
        raise fdb_errors.Oops("Source must be 'ca', 'or', or 'tx'.")
    if file_path.strip():
        p = Path(file_path.strip())
        if not p.exists():
            raise fdb_errors.Oops(f"Registry file not found: {p}")
        with fdb_storage.one_at_a_time():
            state = fdb_storage.load()
            _ensure_brokers_loaded(state)
            res = fdb_roster.load_brokers(state, files={clean_key: str(p)})
            fdb_storage.save(state)
        return {"source_key": clean_key, **res}
    if not csv_text.strip():
        raise fdb_errors.Oops("Provide either a registry CSV file path or CSV contents.")
    found = src["read"](csv_text)
    if not found:
        raise fdb_errors.Oops("No matching broker rows were parsed from that CSV file.")
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        taken = fdb_roster.take(state, found)
        sources = dict(_get_registry_sources(state))
        sources[clean_key] = {
            **dict(sources.get(clean_key) or {}),
            "name": src["name"],
            "page": src["page"],
            "brokers": len(found),
            "captured": fdb_clock.day(fdb_clock.now()),
        }
        state["registry_sources"] = sources
        fdb_storage.save(state)
    return {"source_key": clean_key, **taken, "sources": sources, "problems": []}


def _build_html_compliance_report(state: dict[str, Any], rows: list[dict[str, Any]]) -> str:
    """Build a self-contained printable privacy compliance report (DeleteMe/Optery style)."""
    sc = _compute_scorecard(state)
    funnel = sc.get("funnel") or {}
    profile = state.get("profile") or {}
    day_now = fdb_clock.day(fdb_clock.now())
    law_name = fdb_laws.LAW_NAME.get(fdb_laws.PLACES.get(profile.get("place", "us_other"), ("", "us_other"))[1], "")
    row_html = []
    for r in rows:
        row_html.append(
            "<tr>"
            f"<td><code>{html_lib.escape(str(r.get('ref', '')))}</code></td>"
            f"<td><strong>{html_lib.escape(str(r.get('broker_name', '')))}</strong></td>"
            f"<td>{html_lib.escape(str(r.get('via', 'email')))}</td>"
            f"<td>{html_lib.escape(str(r.get('state_label', r.get('state', ''))))}</td>"
            f"<td>{html_lib.escape(str(r.get('sent_day') or '-'))}</td>"
            f"<td>{html_lib.escape(str(r.get('due_day') or '-'))}</td>"
            "</tr>"
        )
    return (
        "<!doctype html><html><head><meta charset='utf-8'>"
        "<title>FOSSEverything Privacy Removal Compliance Report</title>"
        "<style>:root{color-scheme:light dark}body{font-family:system-ui,-apple-system,sans-serif;max-width:960px;margin:2rem auto;padding:0 1rem;color:CanvasText;background:Canvas;line-height:1.5}"
        "h1{margin-bottom:0.25rem} .meta{color:GrayText;font-size:0.9rem;margin-bottom:1.5rem}"
        ".kpis{display:flex;gap:1rem;flex-wrap:wrap;margin-bottom:1.5rem}.kpi{border:1px solid ButtonBorder;border-radius:8px;padding:0.75rem 1rem;min-width:140px}"
        ".kpi strong{display:block;font-size:1.35rem} table{width:100%;border-collapse:collapse;font-size:0.85rem}"
        "th,td{border-bottom:1px solid ButtonBorder;padding:0.5rem;text-align:left} th{background:ButtonFace}</style></head><body>"
        f"<h1>Data Broker Removal Report</h1>"
        f"<div class='meta'>Generated {html_lib.escape(day_now)} &mdash; Jurisdiction: {html_lib.escape(law_name)}</div>"
        "<div class='kpis'>"
        f"<div class='kpi'><strong>{sc.get('applicable_total', 0)}</strong>Covered Brokers</div>"
        f"<div class='kpi'><strong>{funnel.get('removed_clean', 0)}</strong>Removed / No Record</div>"
        f"<div class='kpi'><strong>{funnel.get('in_progress', 0)}</strong>Waiting on Broker</div>"
        f"<div class='kpi'><strong>{funnel.get('action_needed', 0)}</strong>Forms / Action Needed</div>"
        "</div>"
        "<table><thead><tr><th>Ref</th><th>Broker</th><th>Channel</th><th>Status</th><th>Sent</th><th>Deadline</th></tr></thead>"
        f"<tbody>{''.join(row_html)}</tbody></table></body></html>"
    )


def export_report(output_path: str = "", fmt: str = "csv") -> dict[str, Any]:
    """Export all requests and statuses to CSV, JSON, or printable HTML compliance report."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
    data = list_requests(status="all", query="")
    rows = data["requests"]
    raw_fmt = str(fmt or "csv").strip().lower()
    clean_fmt = "html" if raw_fmt == "html" else ("json" if raw_fmt == "json" else "csv")
    if not output_path:
        output_path = str(fdb_storage.home() / f"data_brokers_report.{clean_fmt}")
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    if clean_fmt == "json":
        out.write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")
    elif clean_fmt == "html":
        out.write_text(_build_html_compliance_report(state, rows), encoding="utf-8")
    else:
        fieldnames = ["ref", "broker_name", "to", "via", "law", "state", "state_label", "sent_day", "due_day", "form_url"]
        with open(out, "w", encoding="utf-8", newline="") as fh:
            writer = csv.DictWriter(fh, fieldnames=fieldnames)
            writer.writeheader()
            for r in rows:
                writer.writerow({k: r.get(k, "") for k in fieldnames})
    return {"output_path": str(out), "count": len(rows), "format": clean_fmt}


def _load_playwright() -> Any | None:
    """Lazily load Playwright sync API only when explicit verified form prefill runs."""
    if importlib.util.find_spec("playwright.sync_api") is None:
        return None
    return importlib.import_module("playwright.sync_api")


def _compute_scorecard(state: dict[str, Any]) -> dict[str, Any]:
    """Compute real local-only removal funnel and re-check schedule metrics (zero invented stats)."""
    profile = state.get("profile") or {}
    place = str(profile.get("place") or "us_other")
    brokers = state.get("brokers", {})
    skipped = set(state.get("skip", []))
    show_business = bool(state.get("business"))
    now = fdb_clock.now()
    again_days = max(1, int((state.get("mail_settings") or {}).get("again_days") or fdb_tracker.AGAIN_DAYS))

    applicable_keys = {
        key for key, b in brokers.items()
        if not b.get("same_as")
        and key not in skipped
        and not (b.get("business") and not show_business)
        and (not profile or fdb_laws.applies_to_place(b.get("only"), place))
    }

    requests_map = state.get("requests", {})
    req_brokers = {r.get("broker") for r in requests_map.values()}
    funnel = {
        "not_started": len(applicable_keys - req_brokers),
        "draft_or_queued": 0,
        "in_progress": 0,
        "action_needed": 0,
        "removed_clean": 0,
    }
    due_rechecks_count = 0
    upcoming_rechecks: list[dict[str, Any]] = []
    overdue_count = 0
    custom_count = sum(1 for k, b in brokers.items() if b.get("custom") and k not in skipped)

    for ref, req in requests_map.items():
        broker_key = req.get("broker", "")
        if broker_key in skipped:
            continue
        st = str(req.get("state") or "draft")
        if fdb_records.form_waiting(req) or st in ("id_wall", "refused", "bounced"):
            funnel["action_needed"] += 1
        elif st in ("draft", "answer_waiting"):
            funnel["draft_or_queued"] += 1
        elif st in ("sent", "acknowledged", "answered"):
            funnel["in_progress"] += 1
            if req.get("due_at") and int(req["due_at"]) < now:
                overdue_count += 1
        elif st in ("done", "no_record"):
            funnel["removed_clean"] += 1
            sent_at = int(req.get("sent_at") or now)
            recheck_at = sent_at + again_days * fdb_clock.DAY
            days_left = max(0, (recheck_at - now + fdb_clock.DAY - 1) // fdb_clock.DAY)
            if recheck_at <= now:
                due_rechecks_count += 1
            upcoming_rechecks.append({
                "ref": ref,
                "broker_name": brokers.get(broker_key, {}).get("name", broker_key),
                "recheck_at": recheck_at,
                "recheck_day": fdb_clock.day(recheck_at),
                "days_remaining": days_left,
            })

    upcoming_rechecks.sort(key=lambda item: item["recheck_at"])
    applicable_total = len(applicable_keys)
    covered = funnel["in_progress"] + funnel["action_needed"] + funnel["removed_clean"]
    ap_meta = dict(state.get("autopilot") or {})
    return {
        "applicable_total": applicable_total,
        "requests_total": len(requests_map),
        "overdue_count": overdue_count,
        "due_rechecks_count": due_rechecks_count,
        "custom_requests_count": custom_count,
        "again_days": again_days,
        "coverage_pct": round((covered / applicable_total) * 100) if applicable_total > 0 else 0,
        "removal_pct": round((funnel["removed_clean"] / applicable_total) * 100) if applicable_total > 0 else 0,
        "funnel": funnel,
        "recheck_schedule": upcoming_rechecks[:8],
        "autopilot": {
            "last_run_at": int(ap_meta.get("last_run_at") or 0),
            "last_run_day": fdb_clock.day(int(ap_meta["last_run_at"])) if ap_meta.get("last_run_at") else "",
            "interval_days": int(ap_meta.get("interval_days") or 30),
            "last_summary": dict(ap_meta.get("last_summary") or {}),
        },
    }


def get_executive_scorecard() -> dict[str, Any]:
    """Return real local removal funnel metrics, re-check schedule, and autopilot metadata."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
    return _compute_scorecard(state)


def analyze_form_for_request(ref: str, url: str = "") -> dict[str, Any]:
    """Inspect a web form once and verify whether 100% deterministic non-CAPTCHA field fill is safe."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        req = state.get("requests", {}).get(str(ref or "").strip())
        if not req:
            raise fdb_errors.Oops(f"No request with reference {ref}.")
        broker = state["brokers"][req["broker"]]
        profile = state.get("profile") or {}
        given = str(url or "").strip()
        target_url = given or fdb_formcheck.request_form(state, req)
        if not target_url:
            raise fdb_errors.Oops(f"{broker['name']} has no form page URL on record.")
        try:
            plan = fdb_formcheck.analyze_and_map_form(
                target_url,
                broker,
                profile,
                request_text=str(req.get("body") or ""),
                read=lambda page, whose: fdb_formcheck.read_page(page, whose, given),
            )
        except Exception as exc:
            if isinstance(exc, fdb_errors.Oops):
                raise
            raise fdb_errors.Oops(f"Form analysis failed: {str(exc)[:160]}") from None
        req["form_check"] = {
            k: plan[k]
            for k in ("url", "made_with", "needs", "may_need", "optional", "checked", "meaning")
            if k in plan
        }
        req["form_plan"] = {
            k: plan[k]
            for k in (
                "url",
                "made_with",
                "captcha_detected",
                "id_check",
                "auto_fill_ready",
                "confidence_pct",
                "blocking_reasons",
                "field_mappings",
                "google_prefill_url",
                "checked",
            )
        }
        fdb_records.log(
            req,
            f"Form analyzed: {plan['confidence_pct']}% confidence (auto_fill_ready={plan['auto_fill_ready']}).",
        )
        fdb_storage.save(state)
    return {"ref": req["ref"], "broker": broker["name"], **plan}


def _launch_visible_browser(playwright_ctx: Any) -> Any:
    """Launch visible Chromium or installed Edge/Chrome for explicit user-assisted form pre-fill."""
    for launch_kwargs in ({"headless": False}, {"channel": "msedge", "headless": False}, {"channel": "chrome", "headless": False}):
        try:
            return playwright_ctx.chromium.launch(**launch_kwargs)
        except Exception as launch_exc:
            logging.getLogger(__name__).debug("Playwright launch fallback (%s): %s", launch_kwargs, launch_exc)
    raise fdb_errors.Oops("No compatible Chromium, Edge, or Chrome browser available for automated form fill.")


def _runtime_live_dom_prefill(
    url: str,
    profile: dict[str, Any],
    request_text: str,
) -> dict[str, Any]:
    """Open a visible browser window and safely pre-fill matching visible inputs for human review & manual submission."""
    pw_mod = _load_playwright()
    if pw_mod is None:
        return {"mode": "unavailable", "submitted": False, "filled": 0}
    values = fdb_formcheck._profile_field_values(profile or {}, request_text=request_text)
    with pw_mod.sync_playwright() as playwright_ctx:
        browser = _launch_visible_browser(playwright_ctx)
        try:
            context = browser.new_context()
            page = context.new_page()
            page.goto(url, wait_until="domcontentloaded", timeout=30000)
            try:
                page.wait_for_load_state("networkidle", timeout=5000)
            except Exception as idle_exc:
                logging.getLogger(__name__).debug("SPA settle wait completed early: %s", idle_exc)

            captcha_loc = page.locator(
                ".g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*='recaptcha'], iframe[src*='hcaptcha'], iframe[src*='turnstile'], input[name*='captcha']"
            )
            has_captcha = captcha_loc.count() > 0

            # Query visible editable text/email/tel/date/textarea controls without touching hidden honeypots or files
            candidates = page.evaluate(
                """() => {
                    const controls = Array.from(document.querySelectorAll('input, textarea'));
                    return controls.map((ctrl, idx) => {
                        const rect = ctrl.getBoundingClientRect();
                        const kind = (ctrl.type || ctrl.tagName || '').toLowerCase();
                        if (!rect.width || !rect.height || ctrl.disabled || ctrl.readOnly) return null;
                        if (['hidden', 'submit', 'button', 'reset', 'image', 'search', 'file', 'checkbox', 'radio'].includes(kind)) return null;
                        let lbl = '';
                        if (ctrl.id) {
                            const forLbl = document.querySelector(`label[for="${CSS.escape(ctrl.id)}"]`);
                            if (forLbl) lbl = forLbl.innerText || '';
                        }
                        if (!lbl && ctrl.closest('label')) lbl = ctrl.closest('label').innerText || '';
                        const hint = [lbl, ctrl.getAttribute('aria-label'), ctrl.placeholder, ctrl.name, ctrl.id].filter(Boolean).join(' ').trim();
                        return { index: idx, hint: hint, type: kind };
                    }).filter(Boolean);
                }"""
            )
            filled_labels: list[str] = []
            for control_meta in candidates or []:
                asks = fdb_formcheck._asks_extended(control_meta.get("hint", ""), "Text")
                field_value = values.get(asks, "")
                if not asks or not field_value:
                    continue
                input_loc = page.locator("input, textarea").nth(int(control_meta["index"]))
                try:
                    input_loc.fill(field_value, timeout=3000)
                    if input_loc.input_value(timeout=1000) == field_value:
                        filled_labels.append(asks)
                except Exception as fill_exc:
                    logging.getLogger(__name__).debug("Skipping non-fillable control %s: %s", asks, fill_exc)

            # Never submit automatically in live-DOM SPA/CAPTCHA assist mode; leave window open for user verification & submit
            try:
                page.wait_for_event("close", timeout=180000)
            except Exception as close_exc:
                logging.getLogger(__name__).debug("Pre-fill browser window closed or timed out cleanly: %s", close_exc)

            return {
                "mode": "playwright_prefill_review",
                "filled": len(filled_labels),
                "filled_fields": filled_labels,
                "captcha_detected": has_captcha,
                "submitted": False,
                "message": (
                    f"Pre-filled {len(filled_labels)} matching field(s). "
                    + ("CAPTCHA detected: solve CAPTCHA & click Submit in browser, then mark Submitted." if has_captcha else "Review & click Submit in the browser window, then mark Submitted.")
                ),
            }
        finally:
            browser.close()


def open_form_prefill(
    ref: str,
    confirm_each: bool = False,
    _runner: Any | None = None,
) -> dict[str, Any]:
    """Open a form page in a visible browser and pre-fill matching profile fields for human verification & submission."""
    if not confirm_each:
        raise fdb_errors.Oops("Explicit per-form confirmation (confirm_each=True) is required before pre-filling any form.")
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        req = state.get("requests", {}).get(str(ref or "").strip())
        if not req:
            raise fdb_errors.Oops(f"No request with reference {ref}.")
        broker = state["brokers"][req["broker"]]
        profile = state.get("profile") or {}
        target_url = fdb_formcheck.request_form(state, req)
        if not target_url:
            raise fdb_errors.Oops(f"{broker['name']} has no form page URL on record.")
        runner = _runner or _runtime_live_dom_prefill
        outcome = runner(target_url, profile, str(req.get("body") or ""))
        if outcome.get("mode") == "unavailable":
            return {
                "ref": req["ref"],
                "mode": "guided_copy_only",
                "form_url": target_url,
                "submitted": False,
                "message": "Playwright desktop runtime unavailable; opening URL in your browser so you can use 1-click Copy buttons.",
            }
        fdb_records.log(req, f"Guided browser pre-fill opened ({outcome.get('filled', 0)} field(s) filled for user review).")
        fdb_storage.save(state)
    return {"ref": req["ref"], "form_url": target_url, **outcome}


def _runtime_playwright_fill(
    url: str,
    mappings: list[dict[str, Any]],
    auto_submit: bool,
) -> dict[str, Any]:
    """Launch an ephemeral visible browser window to fill verified non-CAPTCHA fields."""
    pw_mod = _load_playwright()
    if pw_mod is None:
        return {"mode": "unavailable"}
    with pw_mod.sync_playwright() as playwright_ctx:
        browser = _launch_visible_browser(playwright_ctx)
        try:
            context = browser.new_context()
            page = context.new_page()
            page.goto(url, wait_until="domcontentloaded", timeout=30000)
            captcha_loc = page.locator(
                ".g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*='recaptcha'], iframe[src*='hcaptcha'], iframe[src*='turnstile'], input[name*='captcha']"
            )
            if captcha_loc.count() > 0:
                return {
                    "mode": "captcha_blocked",
                    "filled": 0,
                    "submitted": False,
                    "message": "CAPTCHA or anti-bot gate appeared on page; automated fill stopped cleanly.",
                }
            filled_pairs: list[dict[str, str]] = []
            for mapping in mappings:
                css_selector = str(mapping.get("selector") or "").strip()
                field_value = str(mapping.get("mapped_value") or "")
                if not css_selector or not field_value:
                    continue
                field_locator = page.locator(css_selector).first
                field_locator.fill(field_value)
                observed_value = field_locator.input_value()
                if observed_value != field_value:
                    return {
                        "mode": "mismatch_blocked",
                        "filled": len(filled_pairs),
                        "submitted": False,
                        "message": f"Field readback verification failed for '{mapping.get('label', css_selector)}'; stopped before submit.",
                    }
                filled_pairs.append({"label": str(mapping.get("label") or css_selector), "selector": css_selector, "value": observed_value})
            submitted = False
            if auto_submit and filled_pairs:
                submit_btn = page.locator("button[type='submit'], input[type='submit']").first
                if submit_btn.count() > 0:
                    submit_btn.click()
                    page.wait_for_timeout(1200)
                    submitted = True
            elif not auto_submit and filled_pairs:
                # Keep visible window open so the human can review and submit or solve any post-load step.
                try:
                    page.wait_for_event("close", timeout=120000)
                except Exception as close_exc:
                    logging.getLogger(__name__).debug("Assisted form window wait ended cleanly: %s", close_exc)
            return {
                "mode": "playwright_filled",
                "filled": len(filled_pairs),
                "filled_pairs": filled_pairs,
                "submitted": submitted,
                "message": (
                    f"Verified and submitted {len(filled_pairs)} approved field(s)."
                    if submitted
                    else f"Pre-filled {len(filled_pairs)} approved field(s) in browser for your final review."
                ),
            }
        finally:
            browser.close()


def execute_assisted_form(
    ref: str,
    confirm_each: bool = False,
    approved_selectors: list[str] | None = None,
    auto_submit: bool = False,
    _runner: Any | None = None,
) -> dict[str, Any]:
    """Execute explicit per-form verified prefill (or honest guided prefill when no CAPTCHA and 100% confident)."""
    if not confirm_each:
        raise fdb_errors.Oops("Explicit per-form agreement (confirm_each=True) is required before filling any form.")
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        req = state.get("requests", {}).get(str(ref or "").strip())
        if not req:
            raise fdb_errors.Oops(f"No request with reference {ref}.")
        plan = req.get("form_plan")
        if not isinstance(plan, dict):
            raise fdb_errors.Oops("Analyze this form first so field accuracy and CAPTCHA safety can be verified.")
        if plan.get("captcha_detected") or plan.get("id_check") or not plan.get("auto_fill_ready"):
            reasons = "; ".join(plan.get("blocking_reasons") or ["Form is not 100% deterministically verifiable."])
            raise fdb_errors.Oops(f"Blocked from automatic form fill: {reasons}")

        allowed_sel = set(approved_selectors) if approved_selectors is not None else None
        approved = [
            m for m in (plan.get("field_mappings") or [])
            if m.get("mapped") and m.get("selector") and m.get("mapped_value")
            and (allowed_sel is None or m["selector"] in allowed_sel)
        ]
        if not approved:
            raise fdb_errors.Oops("No approved verified fields matched to fill.")
        target_url = str(plan.get("url") or "")
        runner = _runner or _runtime_playwright_fill
        outcome = runner(target_url, approved, bool(auto_submit))
        if outcome.get("mode") == "unavailable":
            return {
                "ref": req["ref"],
                "mode": "guided_prefill",
                "form_url": target_url,
                "google_prefill_url": str(plan.get("google_prefill_url") or ""),
                "approved_pairs": approved,
                "submitted": False,
                "message": "Desktop Playwright runtime unavailable; use the verified Google pre-fill link or 1-click Copy buttons.",
            }
        if outcome.get("submitted"):
            fdb_tracker.mark_sent(state, [req["ref"]])
        fdb_records.log(req, f"Assisted form session ({outcome.get('mode')}): submitted={bool(outcome.get('submitted'))}.")
        fdb_storage.save(state)
    return {"ref": req["ref"], "form_url": target_url, "approved_pairs": approved, **outcome}


def add_custom_request(
    name: str,
    url: str = "",
    email: str = "",
    notes: str = "",
) -> dict[str, Any]:
    """Add a custom people-search or broker listing target and queue an email or form request immediately."""
    clean_name = " ".join(str(name or "").split())[:120]
    clean_url = str(url or "").strip()
    clean_email = str(email or "").strip()
    if not clean_name:
        raise fdb_errors.Oops("Enter the site or broker name for a custom removal request.")
    if not clean_url and not clean_email:
        raise fdb_errors.Oops("Provide either an opt-out/listing HTTPS URL or a privacy email address.")
    if clean_url:
        parsed = urllib.parse.urlsplit(clean_url)
        if parsed.scheme.lower() not in ("https", "http") or not parsed.hostname:
            raise fdb_errors.Oops("Custom listing URL must be a valid https:// or http:// URL.")
    if clean_email and "@" not in clean_email:
        raise fdb_errors.Oops("Custom contact email must include '@'.")

    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        profile = fdb_person.need_profile(state)
        law = fdb_person.law_of(state)
        slug = re.sub(r"[^a-z0-9]+", "-", clean_name.lower()).strip("-")[:24] or "site"
        digest = hashlib.sha256(f"{clean_name}|{clean_url}|{clean_email}".encode("utf-8")).hexdigest()[:6]
        broker_key = f"custom-{slug}-{digest}"
        broker_rec: dict[str, Any] = {
            "name": clean_name,
            "email": clean_email,
            "website": clean_url if not clean_email else "",
            "rights_url": clean_url,
            "notes": str(notes or "").strip(),
            "custom": True,
            "source": "custom",
        }
        state["brokers"][broker_key] = broker_rec
        ref = fdb_records.new_ref()
        use_form = not clean_email and bool(clean_url)
        subject, body = fdb_tracker.write_letter(profile, broker_rec, broker_key, law, ref, use_form, False)
        if notes.strip():
            body = body + f"\n\nListing / custom context noted by consumer: {notes.strip()}"
        req: dict[str, Any] = {
            "ref": ref,
            "broker": broker_key,
            "law": law,
            "state": "form" if use_form else "draft",
            "subject": subject,
            "body": body,
            "sent_at": 0,
            "due_at": 0,
            "answers": [],
        }
        if use_form:
            req["via"] = "form"
        else:
            req["draft"] = fdb_outbound.write_draft(profile, clean_email, subject, body, ref, "request")
        fdb_records.log(req, f"Custom takedown queued ({'web form' if use_form else 'email draft'}).")
        state["requests"][ref] = req
        fdb_storage.save(state)
    return {
        "ref": ref,
        "broker_key": broker_key,
        "broker_name": clean_name,
        "channel": "form" if use_form else "email",
        "form_url": clean_url,
        "to": clean_email,
    }


def run_autopilot_cycle(
    password: str = "",
    smtp_host: str = "",
    smtp_port: int | None = None,
    smtp_tls: str = "",
    imap_host: str = "",
    imap_port: int | None = None,
    imap_tls: str = "",
    daily_limit: int | None = None,
    delay_seconds: float | None = None,
    check_replies: bool = True,
    send_emails: bool = True,
    refresh_registries: bool = False,
    interval_days: int | None = None,
) -> dict[str, Any]:
    """Run one full local Autopilot sweep: drafts, overdue chases, optional IMAP/SMTP, and scorecard update."""
    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        fdb_person.need_profile(state)
        if interval_days is not None:
            ap = dict(state.get("autopilot") or {})
            ap["interval_days"] = max(7, min(365, int(interval_days)))
            state["autopilot"] = ap
        pw = password or _resolve_password(state, "")
        relisted_rechecks = sum(
            1 for r in state.get("requests", {}).values()
            if r.get("state") in ("done", "no_record")
            and int(r.get("sent_at") or 0) <= fdb_clock.now() - max(1, int((state.get("mail_settings") or {}).get("again_days") or fdb_tracker.AGAIN_DAYS)) * fdb_clock.DAY
        )
        fdb_storage.save(state)

    registry_new = 0
    if refresh_registries:
        reg_res = refresh_broker_registry(confirm=True)
        registry_new = int(reg_res.get("new", 0))

    draft_res = generate_letters(include_forms_queue=True)
    replies_count = 0
    mail_notes: list[str] = []
    if check_replies and pw:
        try:
            rep_res = check_replies_imap(password=pw, imap_host=imap_host, imap_port=imap_port, imap_tls=imap_tls)
            replies_count = int(rep_res.get("count", 0))
        except Exception as exc:
            mail_notes.append(f"IMAP scan note: {str(exc)[:140]}")

    chase_res = generate_chases()
    sent_count = 0
    daily_cap_reached = False
    remaining_unsent = 0
    if send_emails and pw:
        try:
            send_res = send_drafts_smtp(
                password=pw,
                smtp_host=smtp_host,
                smtp_port=smtp_port,
                smtp_tls=smtp_tls,
                delay_seconds=delay_seconds,
                daily_limit=daily_limit,
                send_all=True,
            )
            sent_count = int(send_res.get("count", 0))
            daily_cap_reached = bool(send_res.get("daily_cap_reached", False))
            remaining_unsent = int(send_res.get("remaining_unsent", 0))
        except Exception as exc:
            mail_notes.append(f"SMTP dispatch note: {str(exc)[:140]}")
    else:
        with fdb_storage.one_at_a_time():
            state = fdb_storage.load()
            remaining_unsent = len(fdb_records.unsent(state))
        if send_emails and not pw:
            mail_notes.append("No app password entered: all emails drafted locally for Export / Send Page.")

    send_page_path = build_send_page().get("path", "")
    forms_page_path = build_forms_page().get("path", "")

    with fdb_storage.one_at_a_time():
        state = fdb_storage.load()
        _ensure_brokers_loaded(state)
        summary_data = {
            "registry_new": registry_new,
            "email_drafts_created": int(draft_res.get("email_created", 0)),
            "forms_queued_created": int(draft_res.get("forms_created", 0)),
            "forms_pending_total": int(draft_res.get("forms_pending_total", 0)),
            "replies_processed": replies_count,
            "reminders_generated": int(chase_res.get("reminders_count", 0)),
            "complaints_ready": int(chase_res.get("complaints_count", 0)),
            "emails_sent": sent_count,
            "remaining_unsent": remaining_unsent,
            "daily_cap_reached": daily_cap_reached,
            "relisted_rechecks": relisted_rechecks,
            "notes": mail_notes,
            "send_page": send_page_path,
            "forms_page": forms_page_path,
        }
        ap_meta = dict(state.get("autopilot") or {})
        ap_meta["last_run_at"] = fdb_clock.now()
        ap_meta["last_summary"] = summary_data
        state["autopilot"] = ap_meta
        fdb_storage.save(state)
        scorecard = _compute_scorecard(state)

    return {**summary_data, "scorecard": scorecard}
