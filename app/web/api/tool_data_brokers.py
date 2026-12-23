"""WebApi mixin for the local-first Data Broker Remover tool."""
from __future__ import annotations

from functools import lru_cache
from typing import Any

from app.web.api.result import api_method, fail, ok, require


@lru_cache(maxsize=1)
def _load_data_brokers_engine() -> Any:
    from app.features.data_brokers import engine  # noqa: 13 (lazy load)

    return engine


class DataBrokersApiMixin:
    @api_method
    def data_brokers_summary(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return profile, broker directory counts, request metrics, and legal summary.
        _ = params
        summary = _load_data_brokers_engine().get_state_summary()
        return ok(**summary)

    @api_method
    def data_brokers_save_profile(self, params: dict[str, Any]) -> dict[str, Any]:
        # Validate and store user details locally for deletion letter drafting.
        require(params, "name", "email")
        res = _load_data_brokers_engine().save_profile(
            name=str(params["name"]),
            email=str(params["email"]),
            city=str(params.get("city", "")),
            region=str(params.get("region", "")),
            country=str(params.get("country", "")),
            place=str(params.get("place", "us_other")),
            email2=str(params.get("email2", "")),
            reply_only=bool(params.get("reply_only", False)),
        )
        return ok(**res)

    @api_method
    def data_brokers_list_brokers(self, params: dict[str, Any]) -> dict[str, Any]:
        # List known data brokers filtered by query, channel, and business class.
        res = _load_data_brokers_engine().list_brokers(
            query=str(params.get("query", "")),
            kind=str(params.get("kind", "all")),
            include_business=bool(params.get("include_business", False)),
            only_applicable=bool(params.get("only_applicable", True)),
            limit=int(params.get("limit", 200) or 200),
        )
        return ok(**res)

    @api_method
    def data_brokers_toggle_skip(self, params: dict[str, Any]) -> dict[str, Any]:
        # Skip or unskip a broker for deletion requests.
        require(params, "broker_key")
        skip_val = params.get("skip")
        res = _load_data_brokers_engine().toggle_broker_skip(
            str(params["broker_key"]),
            None if skip_val is None else bool(skip_val),
        )
        return ok(**res)

    @api_method
    def data_brokers_set_business(self, params: dict[str, Any]) -> dict[str, Any]:
        # Enable or disable B2B work-contact brokers.
        require(params, "enabled")
        res = _load_data_brokers_engine().set_business_mode(bool(params["enabled"]))
        return ok(**res)

    @api_method
    def data_brokers_generate_letters(self, params: dict[str, Any]) -> dict[str, Any]:
        # Generate deletion letters or form sheets for uncontacted brokers.
        require(params, "limit")
        res = _load_data_brokers_engine().generate_letters(
            limit=int(params.get("limit", 20) or 20),
            match=str(params.get("match", "")),
            forms=bool(params.get("forms", False)),
            everything=bool(params.get("everything", False)),
        )
        return ok(**res)

    @api_method
    def data_brokers_list_requests(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return drafted, sent, replied, and confirmed deletion requests.
        res = _load_data_brokers_engine().list_requests(
            status=str(params.get("status", "all")),
            query=str(params.get("query", "")),
        )
        return ok(**res)

    @api_method
    def data_brokers_mark_state(self, params: dict[str, Any]) -> dict[str, Any]:
        # Manually update request tracking status.
        require(params, "ref", "state")
        res = _load_data_brokers_engine().mark_request_state(
            ref=str(params["ref"]),
            new_state=str(params["state"]),
            note=str(params.get("note", "")),
        )
        return ok(**res)

    @api_method
    def data_brokers_build_send_page(self, params: dict[str, Any]) -> dict[str, Any]:
        # Generate standalone local HTML send/forms page in outbox.
        require(params, "kind")
        engine = _load_data_brokers_engine()
        if str(params.get("kind")) == "forms" or params.get("forms"):
            return ok(**engine.build_forms_page())
        return ok(**engine.build_send_page())

    @api_method
    def data_brokers_send_smtp(self, params: dict[str, Any]) -> dict[str, Any]:
        # Send queued drafts via user's own SMTP server without saving password.
        require(params, "password")
        res = _load_data_brokers_engine().send_drafts_smtp(
            limit=int(params.get("limit", 20) or 20),
            password=str(params["password"]),
            smtp_host=str(params.get("smtp_host", "")),
            smtp_port=int(params["smtp_port"]) if params.get("smtp_port") else None,
        )
        return ok(**res)

    @api_method
    def data_brokers_check_replies(self, params: dict[str, Any]) -> dict[str, Any]:
        # Check user's mailbox via IMAP for broker replies without saving password.
        require(params, "password")
        res = _load_data_brokers_engine().check_replies_imap(
            password=str(params["password"]),
            imap_host=str(params.get("imap_host", "")),
        )
        return ok(**res)

    @api_method
    def data_brokers_generate_chases(self, params: dict[str, Any]) -> dict[str, Any]:
        # Draft reminder letters and regulator complaints for overdue requests.
        if not params.get("confirm"):
            return fail("Parameter 'confirm' is required to generate overdue chase drafts.", code="ParamError")
        return ok(**_load_data_brokers_engine().generate_chases())

    @api_method
    def data_brokers_export_report(self, params: dict[str, Any]) -> dict[str, Any]:
        # Export deletion request tracker log to CSV or JSON.
        require(params, "output_path")
        return ok(**_load_data_brokers_engine().export_report(
            output_path=str(params.get("output_path", "")),
            fmt=str(params.get("format", "csv")),
        ))

    @api_method
    def data_brokers_refresh_registry(self, params: dict[str, Any]) -> dict[str, Any]:
        # Refresh broker directory from public government registries (requires confirm).
        if not params.get("confirm"):
            return fail(
                "Confirmation required before fetching public broker registries from the network.",
                code="ParamError",
            )
        return ok(**_load_data_brokers_engine().refresh_broker_registry(confirm=True))
