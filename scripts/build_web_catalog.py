"""Generate app/web/data/web_catalog.json from canonical Python catalogs for browser/offline sessions."""
from __future__ import annotations

import json
from pathlib import Path

from app.core.tooltips import TOOLTIP_DICTIONARY
from app.features.data_brokers import engine as db_engine
from app.features.data_brokers.vendor import (
    addresses as fdb_addresses,
    laws as fdb_laws,
    person as fdb_person,
    storage as fdb_storage,
    templates as fdb_templates,
)

ROOT = Path(__file__).resolve().parent.parent


def build_catalog() -> dict[str, object]:
    # Build static JSON catalog snapshot for standalone browser sessions.
    tooltips = {key: entry.description for key, entry in TOOLTIP_DICTIONARY.items()}
    jurisdictions = db_engine.get_jurisdictions()
    for jur in jurisdictions:
        place = str(jur.get("key") or "us_other")
        jur["tips"] = [tip for places, tip in getattr(fdb_person, "MORE", []) if place in places]
        jur["registry_note"] = fdb_templates.REGISTRY_OBLIGATIONS.get(str(jur.get("law_code") or ""), "")

    shipped = json.loads((fdb_storage.DATA / "brokers.json").read_text(encoding="utf-8"))
    brokers_raw = dict(shipped.get("brokers") or {})
    reg_counts = db_engine._registry_presence_counts(brokers_raw)
    brokers_lite = []
    for key, broker in brokers_raw.items():
        if broker.get("same_as"):
            continue
        prio = db_engine.broker_priority_info(broker, reg_counts)
        brokers_lite.append({
            "key": key,
            "name": str(broker.get("name") or key),
            "brands": db_engine.broker_brand_aliases(str(broker.get("name") or key)),
            "email": str(broker.get("email") or ""),
            "form_url": str(fdb_addresses.form_url(broker) or ""),
            "only": broker.get("only"),
            "business": bool(broker.get("business")),
            "source": str(broker.get("source") or ""),
            "priority": prio["priority"],
            "priority_rank": prio["priority_rank"],
            "priority_reason": prio["priority_reason"],
            "priority_source_url": prio["priority_source_url"],
            "priority_last_verified": prio["priority_last_verified"],
        })

    sherlock_path = ROOT / "app" / "features" / "sherlock" / "data.json"
    sherlock_sites = []
    if sherlock_path.is_file():
        raw_sites = json.loads(sherlock_path.read_text(encoding="utf-8"))
        for site_name, site_meta in raw_sites.items():
            if isinstance(site_meta, dict):
                sherlock_sites.append({
                    "name": site_name,
                    "url": str(site_meta.get("urlMain") or site_meta.get("url") or ""),
                    "nsfw": bool(site_meta.get("isNSFW", False)),
                })

    return {
        "tooltips": tooltips,
        "jurisdictions": jurisdictions,
        "us_places": sorted(fdb_laws.US_PLACES),
        "brokers": brokers_lite,
        "provider_guides": db_engine.MAIL_PROVIDER_GUIDES,
        "keyring_warning": db_engine._KEYRING_WARNING,
        "sherlock_sites": sherlock_sites,
    }


def main() -> None:
    out_path = ROOT / "app" / "web" / "data" / "web_catalog.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = build_catalog()
    content = json.dumps(payload, separators=(",", ":"), ensure_ascii=True)
    out_path.write_text(content, encoding="utf-8")
    print(f"Wrote {out_path} ({len(content)} bytes)")


if __name__ == "__main__":
    main()
