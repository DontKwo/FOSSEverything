"""WebApi mixin for the offline SVG Vectorizer & Generator tool."""
from __future__ import annotations

from typing import Any

from app.web.api.result import api_method, fail, ok, require


class SvgConverterApiMixin:
    @api_method
    def svg_converter_analyze(self, params: dict[str, Any]) -> dict[str, Any]:
        # Load image preview and compute suggested color palettes.
        from app.features.svg_converter.ops import analyze_image  # noqa: 13

        require(params, "file_path")
        res = analyze_image(str(params["file_path"]))
        return ok(**res)

    @api_method
    def svg_converter_vectorize(self, params: dict[str, Any]) -> dict[str, Any]:
        # Trace an image or PDF into SVG vector artwork using svgconverter.app options.
        from app.features.svg_converter.ops import vectorize_image  # noqa: 13

        require(params, "file_path")
        opts = dict(params.get("options") or {})
        res = vectorize_image(str(params["file_path"]), options=opts)
        # Drop large raw contour arrays from RPC payload to keep bridge fast
        res.pop("contours_scaled", None)
        return ok(**res)

    @api_method
    def svg_converter_export(self, params: dict[str, Any]) -> dict[str, Any]:
        # Export vectorized SVG (or vectorize on the fly from file_path) to SVG, AI, EPS, PDF, or DXF.
        from app.features.svg_converter.ops import export_vector, vectorize_image  # noqa: 13

        require(params, "output_path")
        out_path = str(params["output_path"])
        fmt = str(params.get("format", "SVG"))
        svg_text = str(params.get("svg", "") or "")
        width = int(params.get("width", 800) or 800)
        height = int(params.get("height", 600) or 600)
        contours = None

        if params.get("file_path") and (fmt.upper() == "DXF" or not svg_text):
            vec = vectorize_image(str(params["file_path"]), options=dict(params.get("options") or {}))
            svg_text = vec["svg"]
            width = vec["width"]
            height = vec["height"]
            contours = vec.get("contours_scaled")

        if not svg_text:
            return fail("Either 'svg' or 'file_path' is required for export.", code="MissingParameter")

        saved_path = export_vector(
            svg_text=svg_text,
            output_path=out_path,
            fmt=fmt,
            width=width,
            height=height,
            contours_scaled=contours,
        )
        return ok(output_path=saved_path, format=fmt.upper())

    @api_method
    def svg_converter_batch(self, params: dict[str, Any]) -> dict[str, Any]:
        # Batch-vectorize multiple images to SVG/AI/EPS/PDF/DXF using output naming scheme.
        from app.features.svg_converter.ops import batch_vectorize  # noqa: 13

        require(params, "paths", "output_dir")
        paths = [str(p) for p in list(params["paths"]) if str(p).strip()]
        if not paths:
            return fail("No input files provided for batch vectorization.", code="MissingParameter")
        res = batch_vectorize(
            paths=paths,
            output_dir=str(params["output_dir"]),
            fmt=str(params.get("format", "SVG")),
            options=dict(params.get("options") or {}),
            naming=dict(params.get("naming") or {}),
        )
        return ok(**res)
