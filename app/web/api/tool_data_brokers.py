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
        # Validate and store user details (single or multi-identifier lists) locally for deletion letter drafting.
        has_lists = isinstance(params.get("names"), list) or isinstance(params.get("emails"), list)
        if not has_lists:
            require(params, "name", "email")
        res = _load_data_brokers_engine().save_profile(
            name=str(params.get("name", "")),
            email=str(params.get("email", "")),
            city=str(params.get("city", "")),
            region=str(params.get("region", "")),
            country=str(params.get("country", "")),
            place=str(params.get("place", "us_other")),
            email2=str(params.get("email2", "")),
            reply_only=bool(params.get("reply_only", False)),
            names=params.get("names") if isinstance(params.get("names"), list) else None,
            emails=params.get("emails") if isinstance(params.get("emails"), list) else None,
            locations=params.get("locations") if isinstance(params.get("locations"), list) else None,
            phones=params.get("phones") if isinstance(params.get("phones"), list) else None,
            street_address=str(params.get("street_address", "")),
            include_street_address=params.get("include_street_address") if "include_street_address" in params else None,
            street_addresses=params.get("street_addresses") if isinstance(params.get("street_addresses"), list) else None,
            street_mode=str(params.get("street_mode", "")),
            date_of_birth=str(params.get("date_of_birth", "")),
            include_date_of_birth=params.get("include_date_of_birth") if "include_date_of_birth" in params else None,
            dob_mode=str(params.get("dob_mode", "")),
        )
        return ok(**res)

    @api_method
    def data_brokers_preview_profile(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return live disclosure preview for a draft profile payload without modifying saved state.
        preview = _load_data_brokers_engine().preview_disclosure(params)
        return ok(**preview)

    @api_method
    def data_brokers_list_brokers(self, params: dict[str, Any]) -> dict[str, Any]:
        # List known data brokers filtered by query, channel, tier, status, applicability, and sort order.
        res = _load_data_brokers_engine().list_brokers(
            query=str(params.get("query", "")),
            kind=str(params.get("kind", "all")),
            include_business=bool(params.get("include_business", False)),
            only_applicable=bool(params.get("only_applicable", True)),
            limit=int(params.get("limit", 200) or 200),
            tier=str(params.get("tier", "all")),
            status=str(params.get("status", "all")),
            sort_by=str(params.get("sort_by", "importance")),
            sort_dir=str(params.get("sort_dir", "asc")),
            top_n=int(params.get("top_n", 0) or 0),
        )
        return ok(**res)

    @api_method
    def data_brokers_bulk_action(self, params: dict[str, Any]) -> dict[str, Any]:
        # Execute bulk Draft, Skip, or Unskip across selected broker keys.
        require(params, "broker_keys", "action")
        raw_keys = params.get("broker_keys")
        keys = [str(k) for k in raw_keys] if isinstance(raw_keys, list) else []
        res = _load_data_brokers_engine().bulk_broker_action(
            broker_keys=keys,
            action=str(params.get("action", "draft")),
            delete_unsent_drafts=bool(params.get("delete_unsent_drafts", False)),
        )
        return ok(**res)

    @api_method
    def data_brokers_toggle_skip(self, params: dict[str, Any]) -> dict[str, Any]:
        # Skip or unskip a broker for deletion requests, optionally deleting unsent drafts.
        require(params, "broker_key")
        skip_val = params.get("skip")
        del_val = params.get("delete_unsent_drafts")
        res = _load_data_brokers_engine().toggle_broker_skip(
            str(params["broker_key"]),
            None if skip_val is None else bool(skip_val),
            None if del_val is None else bool(del_val),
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
        send_all = bool(params.get("all", False))
        automate_everything = bool(params.get("automate_everything", False))
        if not send_all and not automate_everything:
            require(params, "limit")
        res = _load_data_brokers_engine().generate_letters(
            limit=int(params.get("limit", 20) or 20),
            match=str(params.get("match", "")),
            forms=bool(params.get("forms", False)),
            everything=bool(params.get("everything", False)),
            send_all=send_all,
            include_forms_queue=automate_everything,
        )
        return ok(**res)

    @api_method
    def data_brokers_list_requests(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return drafted, sent, acknowledged, answered, replied, and confirmed requests with counts and sorting.
        res = _load_data_brokers_engine().list_requests(
            status=str(params.get("status", "all")),
            query=str(params.get("query", "")),
            sort_by=str(params.get("sort_by", "created")),
            sort_dir=str(params.get("sort_dir", "desc")),
        )
        return ok(**res)

    @api_method
    def data_brokers_bulk_mark_sent(self, params: dict[str, Any]) -> dict[str, Any]:
        # Mark selected drafted requests or all unsent drafts as sent and start deadlines.
        raw_refs = params.get("refs")
        refs = [str(r) for r in raw_refs] if isinstance(raw_refs, list) else None
        res = _load_data_brokers_engine().bulk_mark_sent(
            refs=refs,
            all_drafts=bool(params.get("all_drafts", False)),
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
    def data_brokers_save_mail_settings(self, params: dict[str, Any]) -> dict[str, Any]:
        # Persist non-secret SMTP/IMAP transport configuration and wizard completion status.
        res = _load_data_brokers_engine().save_mail_settings(
            smtp_host=str(params.get("smtp_host", "")),
            smtp_port=int(params.get("smtp_port", 587) or 587),
            smtp_tls=str(params.get("smtp_tls", "starttls")),
            imap_host=str(params.get("imap_host", "")),
            imap_port=int(params.get("imap_port", 993) or 993),
            imap_tls=str(params.get("imap_tls", "ssl")),
            wizard_completed=params.get("wizard_completed") if "wizard_completed" in params else None,
            remember_password=bool(params.get("remember_password", False)),
            password=str(params.get("password", "")),
            delay_seconds=float(params["delay_seconds"]) if "delay_seconds" in params and params["delay_seconds"] is not None else None,
            daily_batch_limit=int(params["daily_batch_limit"]) if "daily_batch_limit" in params and params["daily_batch_limit"] is not None else None,
            again_days=int(params["again_days"]) if "again_days" in params and params["again_days"] is not None else None,
        )
        return ok(**res)

    @api_method
    def data_brokers_preview_batch(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return recipient count, disclosed fields, From address, and provider quota warning before sending.
        res = _load_data_brokers_engine().preview_smtp_batch(
            limit=int(params.get("limit", 20) or 20),
            send_all=bool(params.get("all", False)),
            daily_limit=int(params["daily_limit"]) if "daily_limit" in params and params["daily_limit"] is not None else None,
        )
        return ok(**res)

    @api_method
    def data_brokers_send_control(self, params: dict[str, Any]) -> dict[str, Any]:
        # Pause, resume, cancel, or check progress of an active SMTP batch send.
        res = _load_data_brokers_engine().control_smtp_batch(action=str(params.get("action", "status")))
        return ok(**res)

    @api_method
    def data_brokers_test_connection(self, params: dict[str, Any]) -> dict[str, Any]:
        # Test authenticated SMTP + IMAP connectivity without sending any message.
        res = _load_data_brokers_engine().test_mail_connection(
            email=str(params.get("email", "")),
            password=str(params.get("password", "")),
            smtp_host=str(params.get("smtp_host", "")),
            smtp_port=int(params["smtp_port"]) if params.get("smtp_port") else None,
            smtp_tls=str(params.get("smtp_tls", "")),
            imap_host=str(params.get("imap_host", "")),
            imap_port=int(params["imap_port"]) if params.get("imap_port") else None,
            imap_tls=str(params.get("imap_tls", "")),
        )
        return ok(**res)

    @api_method
    def data_brokers_send_smtp(self, params: dict[str, Any]) -> dict[str, Any]:
        # Send queued drafts via user's own SMTP server without saving password to disk.
        res = _load_data_brokers_engine().send_drafts_smtp(
            limit=int(params.get("limit", 20) or 20),
            password=str(params.get("password", "")),
            smtp_host=str(params.get("smtp_host", "")),
            smtp_port=int(params["smtp_port"]) if params.get("smtp_port") else None,
            smtp_tls=str(params.get("smtp_tls", "")),
            delay_seconds=float(params["delay_seconds"]) if "delay_seconds" in params and params["delay_seconds"] is not None else None,
            daily_limit=int(params["daily_limit"]) if "daily_limit" in params and params["daily_limit"] is not None else None,
            send_all=bool(params.get("all", False)),
            automate_everything=bool(params.get("automate_everything", False)),
        )
        return ok(**res)

    @api_method
    def data_brokers_check_replies(self, params: dict[str, Any]) -> dict[str, Any]:
        # Check user's mailbox via IMAP for broker replies without saving password to disk.
        res = _load_data_brokers_engine().check_replies_imap(
            password=str(params.get("password", "")),
            imap_host=str(params.get("imap_host", "")),
            imap_port=int(params["imap_port"]) if params.get("imap_port") else None,
            imap_tls=str(params.get("imap_tls", "")),
        )
        return ok(**res)

    @api_method
    def data_brokers_generate_chases(self, params: dict[str, Any]) -> dict[str, Any]:
        # Draft reminder letters and regulator complaints for overdue requests.
        if not params.get("confirm"):
            return fail("Parameter 'confirm' is required to generate overdue chase drafts.", code="ParamError")
        return ok(**_load_data_brokers_engine().generate_chases())

    @api_method
    def data_brokers_queue_reminder(self, params: dict[str, Any]) -> dict[str, Any]:
        # Queue an overdue reminder letter for sending.
        require(params, "ref")
        return ok(**_load_data_brokers_engine().queue_reminder(ref=str(params["ref"])))

    @api_method
    def data_brokers_override_reply(self, params: dict[str, Any]) -> dict[str, Any]:
        # Manually set the classification of a reply ("This reply means...") and update request state.
        require(params, "ref", "kind")
        return ok(**_load_data_brokers_engine().override_reply(
            ref=str(params["ref"]),
            kind=str(params["kind"]),
            note=str(params.get("note", "")),
        ))

    @api_method
    def data_brokers_teach_reply(self, params: dict[str, Any]) -> dict[str, Any]:
        # Add a local classifier phrase rule (2-12 words) for future inbox scans.
        require(params, "kind", "phrase")
        return ok(**_load_data_brokers_engine().teach_reply(
            kind=str(params["kind"]),
            phrase=str(params["phrase"]),
        ))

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

    @api_method
    def data_brokers_forms_queue(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return interactive web-form queue items with one-click copyable profile fields.
        _ = params
        return ok(**_load_data_brokers_engine().get_forms_queue())

    @api_method
    def data_brokers_check_form(self, params: dict[str, Any]) -> dict[str, Any]:
        # Inspect a broker's form page over the network to see what fields it requests.
        require(params, "ref")
        return ok(**_load_data_brokers_engine().check_form_fields(
            ref=str(params["ref"]),
            url=str(params.get("url", "")),
        ))

    @api_method
    def data_brokers_form_demands_id(self, params: dict[str, Any]) -> dict[str, Any]:
        # Record that a broker's form demanded ID and escalate to email or regulator complaint.
        require(params, "ref")
        return ok(**_load_data_brokers_engine().handle_form_demands_id(ref=str(params["ref"])))

    @api_method
    def data_brokers_import_registry(self, params: dict[str, Any]) -> dict[str, Any]:
        # Import a downloaded California, Oregon, or Texas CSV registry file locally.
        require(params, "source_key")
        return ok(**_load_data_brokers_engine().import_registry_file(
            source_key=str(params["source_key"]),
            file_path=str(params.get("file_path", "")),
            csv_text=str(params.get("csv_text", "")),
        ))

    @api_method
    def data_brokers_export_backup(self, params: dict[str, Any]) -> dict[str, Any]:
        # Export full local state.json backup cleanly without passwords.
        return ok(**_load_data_brokers_engine().export_backup(
            output_path=str(params.get("output_path", "")),
        ))

    @api_method
    def data_brokers_import_backup(self, params: dict[str, Any]) -> dict[str, Any]:
        # Restore state.json from a backup JSON payload or file after user confirmation.
        if not params.get("confirm"):
            return fail("Confirmation is required before importing a backup.", code="ParamError")
        return ok(**_load_data_brokers_engine().import_backup(
            backup_json=str(params.get("backup_json", "")),
            file_path=str(params.get("file_path", "")),
            confirm=True,
        ))

    @api_method
    def data_brokers_delete_all_data(self, params: dict[str, Any]) -> dict[str, Any]:
        # Delete state.json, state.bak, and outbox/ after explicit user confirmation.
        if not params.get("confirm"):
            return fail("Explicit confirmation is required to delete all saved Data Broker data.", code="ParamError")
        return ok(**_load_data_brokers_engine().delete_all_data(confirm=True))

    @api_method
    def data_brokers_scorecard(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return local removal funnel, coverage percentages, and upcoming re-check schedule.
        _ = params
        return ok(**_load_data_brokers_engine().get_executive_scorecard())

    @api_method
    def data_brokers_analyze_form(self, params: dict[str, Any]) -> dict[str, Any]:
        # Inspect a web form once and verify CAPTCHA safety and 100% deterministic field mapping.
        require(params, "ref")
        return ok(**_load_data_brokers_engine().analyze_form_for_request(
            ref=str(params["ref"]),
            url=str(params.get("url", "")),
        ))

    @api_method
    def data_brokers_execute_assisted_form(self, params: dict[str, Any]) -> dict[str, Any]:
        # Pre-fill verified non-CAPTCHA form fields only after explicit per-form user agreement.
        require(params, "ref")
        if not params.get("confirm_each"):
            return fail("Explicit per-form agreement (confirm_each=True) is required.", code="ParamError")
        raw_sel = params.get("approved_selectors")
        sel_list = [str(s) for s in raw_sel] if isinstance(raw_sel, list) else None
        return ok(**_load_data_brokers_engine().execute_assisted_form(
            ref=str(params["ref"]),
            confirm_each=True,
            approved_selectors=sel_list,
            auto_submit=bool(params.get("auto_submit", False)),
        ))

    @api_method
    def data_brokers_open_form_prefill(self, params: dict[str, Any]) -> dict[str, Any]:
        # Open a broker's form page in a visible browser window with safe pre-filled fields for human review/CAPTCHA/submit.
        require(params, "ref")
        if not params.get("confirm_each"):
            return fail("Explicit per-form confirmation (confirm_each=True) is required.", code="ParamError")
        return ok(**_load_data_brokers_engine().open_form_prefill(
            ref=str(params["ref"]),
            confirm_each=True,
        ))

    @api_method
    def data_brokers_add_custom_request(self, params: dict[str, Any]) -> dict[str, Any]:
        # Queue a custom people-search or broker listing takedown target by URL or email.
        require(params, "name")
        return ok(**_load_data_brokers_engine().add_custom_request(
            name=str(params["name"]),
            url=str(params.get("url", "")),
            email=str(params.get("email", "")),
            notes=str(params.get("notes", "")),
        ))

    @api_method
    def data_brokers_run_autopilot(self, params: dict[str, Any]) -> dict[str, Any]:
        # Execute a complete local Autopilot cycle (drafts, optional IMAP/SMTP, chases, scorecard).
        return ok(**_load_data_brokers_engine().run_autopilot_cycle(
            password=str(params.get("password", "")),
            smtp_host=str(params.get("smtp_host", "")),
            smtp_port=int(params["smtp_port"]) if params.get("smtp_port") else None,
            smtp_tls=str(params.get("smtp_tls", "")),
            imap_host=str(params.get("imap_host", "")),
            imap_port=int(params["imap_port"]) if params.get("imap_port") else None,
            imap_tls=str(params.get("imap_tls", "")),
            daily_limit=int(params["daily_limit"]) if "daily_limit" in params and params["daily_limit"] is not None else None,
            delay_seconds=float(params["delay_seconds"]) if "delay_seconds" in params and params["delay_seconds"] is not None else None,
            check_replies=bool(params.get("check_replies", True)),
            send_emails=bool(params.get("send_emails", True)),
            refresh_registries=bool(params.get("refresh_registries", False)),
            interval_days=int(params["interval_days"]) if "interval_days" in params and params["interval_days"] is not None else None,
        ))
