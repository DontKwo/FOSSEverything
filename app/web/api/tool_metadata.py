import os
from pathlib import Path
from typing import Any

from app.features.metadata.ops import (
    batch_metadata_cleanup,
    camera_field_presets,
    compare_metadata,
    create_xmp_sidecar,
    editable_keys,
    export_metadata,
    gps_preview_for_metadata,
    inspect_metadata,
    inspect_paired_metadata,
    metadata_support_report,
    save_edited_metadata,
    save_paired_metadata,
    strip_sidecar_metadata,
    strip_with_backup,
)
from app.web.api.result import api_method, fail, ok, require


class MetadataApiMixin:
    @api_method
    def metadata_inspect(self, params: dict[str, Any]) -> dict[str, Any]:
        # Inspect and extract EXIF, document, and paired XMP/XML sidecar metadata.
        paths = params.get("file_paths")
        if isinstance(paths, list) and paths:
            data = inspect_paired_metadata([str(p) for p in paths])
            return ok(**data, file_path=data.get("primary_path") or data.get("sidecar_path") or "")
        require(params, "file_path")
        file_path = str(params["file_path"])
        data = inspect_metadata(file_path)
        return ok(metadata=data, file_path=file_path)

    @api_method
    def metadata_inspect_pair(self, params: dict[str, Any]) -> dict[str, Any]:
        # Inspect 1 or 2 files, automatically pairing images with .xmp/.xml sidecars.
        raw_paths = params.get("file_paths") or ([params["file_path"]] if params.get("file_path") else [])
        if not isinstance(raw_paths, list) or not raw_paths:
            return fail("Parameter 'file_paths' or 'file_path' is required", code="MissingParameter")
        data = inspect_paired_metadata([str(p) for p in raw_paths])
        return ok(**data)

    @api_method
    def metadata_strip(self, params: dict[str, Any]) -> dict[str, Any]:
        # Remove identifying metadata from a file (and optionally its paired sidecar).
        require(params, "file_path")
        file_path = str(params["file_path"])
        p = Path(file_path)
        out_path = str(params["output_path"]) if params.get("output_path") else str(p.parent / f"{p.stem}_clean{p.suffix}")
        backup = bool(params.get("backup", False))
        res = strip_with_backup(file_path, out_path, backup=backup)
        sidecar_out = ""
        sidecar_path = str(params.get("sidecar_path") or "").strip()
        if sidecar_path and bool(params.get("strip_sidecar", False)) and os.path.exists(sidecar_path):
            sp = Path(sidecar_path)
            s_out = str(params.get("sidecar_output_path") or (sp.parent / f"{sp.stem}_clean{sp.suffix}"))
            sidecar_out = strip_sidecar_metadata(sidecar_path, s_out)
        return ok(
            output_path=res["output_path"],
            removed_fields_count=res["removed_fields_count"],
            backup_path=res["backup_path"],
            sidecar_output_path=sidecar_out,
        )

    @api_method
    def metadata_strip_any(self, params: dict[str, Any]) -> dict[str, Any]:
        # Universal metadata stripper returning count and output path.
        return self.metadata_strip(params)

    @api_method
    def metadata_save(self, params: dict[str, Any]) -> dict[str, Any]:
        # Save edited metadata tag values back to file.
        require(params, "file_path", "updates")
        file_path = str(params["file_path"])
        updates = dict(params["updates"])
        p = Path(file_path)
        out_path = str(params["output_path"]) if params.get("output_path") else str(p.parent / f"{p.stem}_edited{p.suffix}")
        result_path = save_edited_metadata(file_path, out_path, updates)
        return ok(output_path=result_path)

    @api_method
    def metadata_save_pair(self, params: dict[str, Any]) -> dict[str, Any]:
        # Save edits and deletions to embedded metadata, sidecar XMP/XML, or both.
        primary = str(params.get("primary_path") or "")
        sidecar = str(params.get("sidecar_path") or "")
        if not primary and not sidecar:
            return fail("Parameter 'primary_path' or 'sidecar_path' is required", code="MissingParameter")
        res = save_paired_metadata(
            primary_path=primary,
            sidecar_path=sidecar,
            embedded_updates=dict(params.get("embedded_updates") or {}),
            embedded_deletions=list(params.get("embedded_deletions") or []),
            sidecar_updates=dict(params.get("sidecar_updates") or {}) if params.get("sidecar_updates") is not None else None,
            sidecar_deletions=list(params.get("sidecar_deletions") or []),
            primary_output_path=str(params.get("primary_output_path") or ""),
            sidecar_output_path=str(params.get("sidecar_output_path") or ""),
            create_sidecar=bool(params.get("create_sidecar", False)),
        )
        return ok(**res)

    @api_method
    def metadata_create_sidecar(self, params: dict[str, Any]) -> dict[str, Any]:
        # Create a new Adobe XMP sidecar paired with a primary image/file.
        require(params, "primary_path")
        primary = str(params["primary_path"])
        sidecar_path = str(params.get("sidecar_path") or f"{os.path.splitext(primary)[0]}.xmp")
        updates = dict(params.get("updates") or {})
        out_path = create_xmp_sidecar(sidecar_path, updates)
        return ok(sidecar_path=out_path, output_path=out_path)

    @api_method
    def metadata_editable_keys(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return list of modifiable metadata fields for file kind.
        require(params, "file_path")
        file_path = str(params["file_path"])
        keys = editable_keys(file_path)
        return ok(keys=list(keys), file_path=file_path)

    @api_method
    def metadata_batch_cleanup(self, params: dict[str, Any]) -> dict[str, Any]:
        # Batch strip or clean metadata across directory.
        require(params, "input_dir")
        in_dir = str(params["input_dir"])
        out_dir = str(params["output_dir"]) if params.get("output_dir") else f"{in_dir}_clean"
        if os.path.abspath(in_dir) == os.path.abspath(out_dir):
            out_dir = f"{in_dir}_clean"
        recursive = bool(params.get("recursive", True))
        preview = bool(params.get("preview", False))
        results = batch_metadata_cleanup(in_dir, out_dir, recursive=recursive, preview=preview)
        return ok(results=results)

    @api_method
    def metadata_export(self, params: dict[str, Any]) -> dict[str, Any]:
        # Export metadata report to JSON or text file.
        require(params, "file_path", "output_path")
        file_path = str(params["file_path"])
        out_path = str(params["output_path"])
        export_metadata(file_path, out_path)
        return ok(output_path=out_path)

    @api_method
    def metadata_compare(self, params: dict[str, Any]) -> dict[str, Any]:
        # Compare before and after metadata records.
        require(params, "before", "after")
        diff = compare_metadata(params["before"], params["after"])
        return ok(**diff)

    @api_method
    def metadata_gps_preview(self, params: dict[str, Any]) -> dict[str, Any]:
        # Compute GPS location readout from metadata map or file path.
        fpath = str(params.get("file_path", ""))
        if "metadata" in params:
            meta = dict(params["metadata"])
        elif fpath:
            meta = inspect_metadata(fpath)
        else:
            meta = {}
        gps = gps_preview_for_metadata(meta, file_path=fpath)
        return ok(gps=gps)

    @api_method
    def metadata_presets(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return standard camera field presets.
        return ok(presets=camera_field_presets())

    @api_method
    def metadata_support_report(self, params: dict[str, Any]) -> dict[str, Any]:
        # Return format capability and backend safety report for file.
        require(params, "file_path")
        rep = metadata_support_report(str(params["file_path"]))
        return ok(**rep)
