"""WebApi mixin for the local-first Data Broker Remover tool."""
from __future__ import annotations

from typing import Any

from app.web.api.result import api_method, fail, ok, require


class DataBrokersApiMixin:
    @api_method
    def data_brokers_summary(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return profile, broker directory counts, request metrics, and legal summary.
        from app.features.data_brokers import engine  # noqa: 13

        summary = engine.get_state_summary()
        return ok(**summary)

    @api_method
    def data_brokers_save_profile(self, params: dict[str, Any]) -> dict[str, Any]:
        # Validate and store user details locally for deletion letter drafting.
        from app.features.data_brokers import engine  # noqa: 13

        require(params, "name", "email")
        res = engine.save_profile(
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
        from app.features.data_brokers import engine  # noqa: 13

        res = engine.list_brokers(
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
        from app.features.data_brokers import engine  # noqa: 13

        require(params, "broker_key")
        skip_val = params.get("skip")
        res = engine.toggle_broker_skip(
            str(params["broker_key"]),
            None if skip_val is None else bool(skip_val),
        )
        return ok(**res)

    @api_method
    def data_brokers_set_business(self, params: dict[str, Any]) -> dict[str, Any]:
        # Enable or disable B2B work-contact brokers.
        from app.features.data_brokers import engine  # noqa: 13

        require(params, "enabled")
        res = engine.set_business_mode(bool(params["enabled"]))
        return ok(**res)

    @api_method
    def data_brokers_generate_letters(self, params: dict[str, Any]) -> dict[str, Any]:
        # Generate deletion letters or form sheets for uncontacted brokers.
        from app.features.data_brokers import engine  # noqa: 13

        require(params, "limit")
        res = engine.generate_letters(
            limit=int(params.get("limit", 20) or 20),
            match=str(params.get("match", "")),
            forms=bool(params.get("forms", False)),
            everything=bool(params.get("everything", False)),
        )
        return ok(**res)

    @api_method
    def data_brokers_list_requests(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return drafted, sent, replied, and confirmed deletion requests.
        from app.features.data_brokers import engine  # noqa: 13

        res = engine.list_requests(
            status=str(params.get("status", "all")),
            query=str(params.get("query", "")),
        )
        return ok(**res)

    @api_method
    def data_brokers_mark_state(self, params: dict[str, Any]) -> dict[str, Any]:
        # Manually update request tracking status.
        from app.features.data_brokers import engine  # noqa: 13

        require(params, "ref", "state")
        res = engine.mark_request_state(
            ref=str(params["ref"]),
            new_state=str(params["state"]),
            note=str(params.get("note", "")),
        )
        return ok(**res)

    @api_method
    def data_brokers_build_send_page(self, params: dict[str, Any]) -> dict[str, Any]:
        # Generate standalone local HTML send/forms page in outbox.
        from app.features.data_brokers import engine  # noqa: 13

        require(params, "kind")
        if str(params.get("kind")) == "forms" or params.get("forms"):
            return ok(**engine.build_forms_page())
        return ok(**engine.build_send_page())

    @api_method
    def data_brokers_send_smtp(self, params: dict[str, Any]) -> dict[str, Any]:
        # Send queued drafts via user's own SMTP server without saving password.
        from app.features.data_brokers import engine  # noqa: 13

        require(params, "password")
        res = engine.send_drafts_smtp(
            limit=int(params.get("limit", 20) or 20),
            password=str(params["password"]),
            smtp_host=str(params.get("smtp_host", "")),
            smtp_port=int(params["smtp_port"]) if params.get("smtp_port") else None,
        )
        return ok(**res)

    @api_method
    def data_brokers_check_replies(self, params: dict[str, Any]) -> dict[str, Any]:
        # Check user's mailbox via IMAP for broker replies without saving password.
        from app.features.data_brokers import engine  # noqa: 13

        require(params, "password")
        res = engine.check_replies_imap(
            password=str(params["password"]),
            imap_host=str(params.get("imap_host", "")),
        )
        return ok(**res)

    @api_method
    def data_brokers_generate_chases(self, params: dict[str, Any]) -> dict[str, Any]:
        # Draft reminder letters and regulator complaints for overdue requests.
        from app.features.data_brokers import engine  # noqa: 13

        if not params.get("confirm"):
            return fail("Parameter 'confirm' is required to generate overdue chase drafts.", code="ParamError")
        return ok(**engine.generate_chases())

    @api_method
    def data_brokers_export_report(self, params: dict[str, Any]) -> dict[str, Any]:
        # Export deletion request tracker log to CSV or JSON.
        from app.features.data_brokers import engine  # noqa: 13

        require(params, "output_path")
        return ok(**engine.export_report(
            output_path=str(params.get("output_path", "")),
            fmt=str(params.get("format", "csv")),
        ))

    @api_method
    def data_brokers_refresh_registry(self, params: dict[str, Any]) -> dict[str, Any]:
        # Refresh broker directory from public government registries (requires confirm).
        from app.features.data_brokers import engine  # noqa: 13

        if not params.get("confirm"):
            return fail(
                "Confirmation required before fetching public broker registries from the network.",
                code="ParamError",
            )
        return ok(**engine.refresh_broker_registry(confirm=True))
