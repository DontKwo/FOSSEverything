"""Headless raster-to-vector tracer & multi-format vector exporter (SVG, PDF, EPS, AI, DXF)."""
from __future__ import annotations

import base64
import io
import math
import os
import re
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image
import pymupdf

from app.core.output_naming import resolve_batch_output_path
from app.system.jobs import get_current_job_ctx

SUPPORTED_INPUT_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff", ".gif", ".ico",
    ".avif", ".heic", ".heif", ".psd", ".dng", ".cr2", ".nef", ".arw", ".pdf",
}
VECTOR_EXPORT_FORMATS = ("SVG", "AI", "EPS", "PDF", "DXF")

_DETAIL_PRESETS: dict[str, dict[str, float]] = {
    "very_low": {"eps": 0.0085, "min_area": 48.0, "min_ratio": 0.00045, "max_dim": 640},
    "low": {"eps": 0.0050, "min_area": 28.0, "min_ratio": 0.00020, "max_dim": 850},
    "medium": {"eps": 0.0025, "min_area": 16.0, "min_ratio": 0.00009, "max_dim": 1100},
    "high": {"eps": 0.0012, "min_area": 8.0, "min_ratio": 0.00003, "max_dim": 1400},
}


_HEIF_READY = False


def _ensure_heif_registered() -> None:
    global _HEIF_READY
    if _HEIF_READY:
        return
    try:
        import pillow_heif  # noqa: 13, 22 (optional HEIC/AVIF codec registered on demand)
        pillow_heif.register_heif_opener()
    except Exception:
        _HEIF_READY = False
    else:
        _HEIF_READY = True


def _load_rgba(path: str, max_dim: int = 1200) -> tuple[np.ndarray, int, int]:
    """Load any supported raster image, RAW, PSD, or PDF page 1 as RGBA uint8."""
    ext = os.path.splitext(path)[1].lower()
    if not os.path.exists(path):
        raise FileNotFoundError(f"Input file not found: {path}")

    if ext == ".pdf":
        import pymupdf  # noqa: 13 (heavy native PDF rasterizer loaded on demand)
        with pymupdf.open(path) as doc:
            if doc.page_count == 0:
                raise ValueError("PDF has no pages to vectorize.")
            page = doc.load_page(0)
            pix = page.get_pixmap(dpi=180, alpha=True)
            img = Image.frombytes("RGBA", (pix.width, pix.height), pix.samples)
    elif ext == ".psd":
        from psd_tools import PSDImage  # noqa: 13 (heavy PSD parser loaded on demand)
        psd = PSDImage.open(path)
        img = psd.composite().convert("RGBA")
    elif ext in {".dng", ".cr2", ".nef", ".arw"}:
        import rawpy  # noqa: 13 (heavy camera RAW demosaic library loaded on demand)
        with rawpy.imread(path) as raw:
            rgb = raw.postprocess()
        img = Image.fromarray(rgb).convert("RGBA")
    else:
        _ensure_heif_registered()
        with Image.open(path) as im:
            img = im.convert("RGBA")

    orig_w, orig_h = img.size
    if max(orig_w, orig_h) > max_dim:
        scale = max_dim / float(max(orig_w, orig_h))
        new_w = max(1, int(round(orig_w * scale)))
        new_h = max(1, int(round(orig_h * scale)))
        img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)

    return np.array(img, dtype=np.uint8), orig_w, orig_h


def _rgb_to_hex(rgb: tuple[int, int, int] | np.ndarray) -> str:
    r, g, b = int(rgb[0]), int(rgb[1]), int(rgb[2])
    return f"#{max(0, min(255, r)):02x}{max(0, min(255, g)):02x}{max(0, min(255, b)):02x}"


def _hex_to_rgb(color_hex: str) -> tuple[int, int, int]:
    default_hex = _rgb_to_hex((0, 0, 0))
    clean = str(color_hex or default_hex).strip().lstrip("#")
    if len(clean) == 3:
        clean = "".join(ch * 2 for ch in clean)
    if len(clean) != 6:
        return (0, 0, 0)
    try:
        return (int(clean[0:2], 16), int(clean[2:4], 16), int(clean[4:6], 16))
    except ValueError:
        return (0, 0, 0)


def _auto_tune_options(rgba: np.ndarray) -> dict[str, Any]:
    """Automatically infer optimal vectorization settings from image color & noise characteristics."""
    alpha = rgba[:, :, 3]
    fg_mask = alpha >= 24
    fg_rgb = rgba[:, :, :3][fg_mask]
    if len(fg_rgb) == 0:
        fg_rgb = rgba[:, :, :3].reshape(-1, 3)

    # Measure color saturation/chroma to detect monochrome / B&W line art vs color artwork.
    max_ch = np.max(fg_rgb, axis=1).astype(np.int32)
    min_ch = np.min(fg_rgb, axis=1).astype(np.int32)
    chroma_p95 = float(np.percentile(max_ch - min_ch, 95))

    # Measure high-frequency local grain/noise vs clean flat art.
    gray = cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_RGB2GRAY)
    med = cv2.medianBlur(gray, 3)
    noise_mad = float(np.mean(np.abs(gray.astype(np.float32) - med.astype(np.float32))))
    is_noisy = noise_mad > 5.5

    # Check if opaque image has a uniform solid outer border (auto-suppress background clutter in logos).
    has_alpha = bool(np.any(alpha < 250))

    if chroma_p95 <= 16.0:
        # Monochrome / grayscale / line art
        fg_gray = gray[fg_mask] if np.any(fg_mask) else gray.reshape(-1)
        extremes_ratio = float(np.mean((fg_gray < 55) | (fg_gray > 200)))
        if extremes_ratio >= 0.72:
            return {
                "details": "high",
                "edges": "blurry" if is_noisy else "sharp",
                "smoothness": "high",
                "curve_fitting": "tight",
                "layer_type": "unstack",
                "color_mode": "bw",
                "palette_mode": "unlimited",
                "color_count": 2,
                "bg_transparency": True,
                "white_lines": False,
                "invert": False,
            }
        return {
            "details": "high" if not is_noisy else "medium",
            "edges": "blurry" if is_noisy else "sharp",
            "smoothness": "high",
            "curve_fitting": "tight",
            "layer_type": "stack",
            "color_mode": "grayscale",
            "palette_mode": "unlimited",
            "color_count": 10,
            "bg_transparency": has_alpha,
            "white_lines": False,
            "invert": False,
        }

    # Quantize to 5-bit RGB to estimate true unique palette richness.
    quant = (fg_rgb >> 3).astype(np.uint8)
    if len(quant) > 30000:
        idx = np.linspace(0, len(quant) - 1, 30000, dtype=np.int32)
        quant = quant[idx]
    unique_buckets = len(np.unique(quant, axis=0))

    if unique_buckets <= 48 and not is_noisy:
        # Clean graphic, logo, icon, or flat vector illustration
        est_colors = max(4, min(16, unique_buckets))
        return {
            "details": "high",
            "edges": "sharp",
            "smoothness": "high",
            "curve_fitting": "tight",
            "layer_type": "unstack",
            "color_mode": "color",
            "palette_mode": "unlimited",
            "color_count": est_colors,
            "bg_transparency": True,
            "white_lines": True,
            "invert": False,
        }

    # Rich illustration or photograph: stack largest-to-smallest so adjacent shapes never leave white seams.
    return {
        "details": "medium" if is_noisy else "high",
        "edges": "blurry" if is_noisy else "sharp",
        "smoothness": "high",
        "curve_fitting": "tight",
        "layer_type": "stack",
        "color_mode": "color",
        "palette_mode": "unlimited",
        "color_count": 18 if is_noisy else 24,
        "bg_transparency": has_alpha,
        "white_lines": True,
        "invert": False,
    }


def _rgb_to_lab_flat(rgb_pixels: np.ndarray) -> np.ndarray:
    """Convert (N, 3) uint8 RGB pixels into float32 CIE Lab for perceptual clustering."""
    if len(rgb_pixels) == 0:
        return np.zeros((0, 3), dtype=np.float32)
    lab = cv2.cvtColor(rgb_pixels.reshape(-1, 1, 3).astype(np.uint8), cv2.COLOR_RGB2LAB)
    return lab.reshape(-1, 3).astype(np.float32)


def _kmeans_palette(rgb_pixels: np.ndarray, k: int) -> np.ndarray:
    """Compute *k* dominant perceptual RGB centroids via CIE Lab k-means++."""
    if len(rgb_pixels) == 0:
        return np.array([[0, 0, 0]], dtype=np.uint8)
    unique_count = len(np.unique(rgb_pixels.reshape(-1, 3), axis=0))
    eff_k = max(1, min(int(k), unique_count, len(rgb_pixels)))
    if eff_k == 1:
        mean_col = np.mean(rgb_pixels, axis=0).astype(np.uint8)
        return mean_col.reshape(1, 3)

    sample = rgb_pixels
    if len(sample) > 40000:
        idx = np.linspace(0, len(sample) - 1, 40000, dtype=np.int32)
        sample = sample[idx]

    lab_data = _rgb_to_lab_flat(sample)
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 25, 0.8)
    _compactness, labels, _lab_centers = cv2.kmeans(lab_data, eff_k, None, criteria, 3, cv2.KMEANS_PP_CENTERS)
    flat_labels = labels.reshape(-1)
    rgb_centers: list[np.ndarray] = []
    for cid in range(eff_k):
        members = sample[flat_labels == cid]
        if len(members) > 0:
            # Median RGB per perceptual cluster preserves crisp flat graphic colors without muddying.
            rgb_centers.append(np.median(members, axis=0).astype(np.uint8))
    if not rgb_centers:
        return np.array([[0, 0, 0]], dtype=np.uint8)
    return np.array(rgb_centers, dtype=np.uint8)


def analyze_image(path: str) -> dict[str, Any]:
    """Inspect an image/PDF and return preview data URL, suggested palettes, and auto options."""
    rgba, orig_w, orig_h = _load_rgba(path, max_dim=480)
    alpha_mask = rgba[:, :, 3] >= 24
    fg_pixels = rgba[:, :, :3][alpha_mask]
    if len(fg_pixels) == 0:
        fg_pixels = rgba[:, :, :3].reshape(-1, 3)

    suggested: list[dict[str, Any]] = []
    for k in (4, 8, 16):
        centers = _kmeans_palette(fg_pixels, k)
        order = np.argsort(0.299 * centers[:, 0] + 0.587 * centers[:, 1] + 0.114 * centers[:, 2])
        colors = [_rgb_to_hex(c) for c in centers[order]]
        deduped: list[str] = []
        for hx in colors:
            if hx not in deduped:
                deduped.append(hx)
        suggested.append({"label": f"{k} Colors", "colors": deduped})

    auto_opts = _auto_tune_options(rgba)
    pil_preview = Image.fromarray(rgba, mode="RGBA")
    buf = io.BytesIO()
    pil_preview.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return {
        "file_path": path,
        "width": orig_w,
        "height": orig_h,
        "has_alpha": bool(np.any(rgba[:, :, 3] < 250)),
        "preview_data_url": f"data:image/png;base64,{b64}",
        "suggested_palettes": suggested,
        "auto_options": auto_opts,
    }


def _merge_similar_centers(centers: np.ndarray, flat_rgb: np.ndarray, min_dist: float = 24.0) -> np.ndarray:
    """Merge nearly identical centroids in unlimited auto-palette mode to prevent blotchy regions."""
    if len(centers) <= 1 or min_dist <= 0.0:
        return centers
    c_int = centers.astype(np.int32)
    dists = np.sum((flat_rgb[:, None, :].astype(np.int32) - c_int[None, :, :]) ** 2, axis=2)
    nearest = np.argmin(dists, axis=1)
    counts = np.bincount(nearest, minlength=len(centers))
    order = np.argsort(-counts)
    kept: list[np.ndarray] = []
    thresh_sq = min_dist * min_dist
    for idx in order:
        if counts[idx] == 0:
            continue
        cand = centers[idx].astype(np.float64)
        if any(float(np.sum((cand - k.astype(np.float64)) ** 2)) < thresh_sq for k in kept):
            continue
        kept.append(centers[idx])
    if not kept:
        return centers[:1]
    return np.array(kept, dtype=np.uint8)


def _contour_to_svg_subpath(
    pts: np.ndarray,
    scale_x: float,
    scale_y: float,
    eps_factor: float,
    smooth_level: str,
    curve_fitting: str,
) -> str:
    """Convert an OpenCV contour into a smooth SVG subpath string."""
    if len(pts) < 3:
        return ""
    pts_2d = pts.reshape(-1, 2).astype(np.float64)
    peri = float(cv2.arcLength(pts_2d.astype(np.float32), True))
    if peri <= 0.0:
        return ""

    fit_mult = 1.65 if curve_fitting == "loose" else 0.75
    eps = max(0.35, peri * eps_factor * fit_mult)
    approx = cv2.approxPolyDP(pts_2d.astype(np.float32), eps, True).reshape(-1, 2).astype(np.float64)
    if len(approx) < 3:
        approx = pts_2d

    scaled = [(float(p[0]) * scale_x, float(p[1]) * scale_y) for p in approx]
    n = len(scaled)
    if n < 3:
        return ""

    # Preserve sharp corners while smoothing gentle segments via quadratic Bezier midpoints
    if smooth_level == "medium" and n <= 4:
        parts = [f"M{scaled[0][0]:.2f} {scaled[0][1]:.2f}"]
        for x, y in scaled[1:]:
            parts.append(f"L{x:.2f} {y:.2f}")
        parts.append("Z")
        return "".join(parts)

    corner_cos = 0.25 if smooth_level == "high" else 0.55
    mids = [((scaled[i][0] + scaled[(i + 1) % n][0]) * 0.5, (scaled[i][1] + scaled[(i + 1) % n][1]) * 0.5) for i in range(n)]

    parts = [f"M{mids[-1][0]:.2f} {mids[-1][1]:.2f}"]
    for i in range(n):
        prev_pt = scaled[(i - 1) % n]
        cur_pt = scaled[i]
        next_pt = scaled[(i + 1) % n]
        v1x, v1y = prev_pt[0] - cur_pt[0], prev_pt[1] - cur_pt[1]
        v2x, v2y = next_pt[0] - cur_pt[0], next_pt[1] - cur_pt[1]
        l1 = math.hypot(v1x, v1y)
        l2 = math.hypot(v2x, v2y)
        is_sharp = False
        if l1 > 0.0 and l2 > 0.0:
            cos_ang = (v1x * v2x + v1y * v2y) / (l1 * l2)
            if cos_ang > corner_cos:
                is_sharp = True

        end_pt = mids[i]
        if is_sharp:
            parts.append(f"L{cur_pt[0]:.2f} {cur_pt[1]:.2f}L{end_pt[0]:.2f} {end_pt[1]:.2f}")
        else:
            parts.append(f"Q{cur_pt[0]:.2f} {cur_pt[1]:.2f} {end_pt[0]:.2f} {end_pt[1]:.2f}")
    parts.append("Z")
    return "".join(parts)


def _absorb_small_label_islands(label_map: np.ndarray, min_island_px: int) -> np.ndarray:
    """Absorb noisy micro-islands in *label_map* into surrounding dominant color labels."""
    if min_island_px <= 1:
        return label_map
    cleaned = label_map.copy()
    valid_labels = [int(v) for v in np.unique(cleaned) if v >= 0]
    if len(valid_labels) <= 1:
        return cleaned

    absorb = np.zeros(cleaned.shape, dtype=bool)
    for lbl in valid_labels:
        mask = (cleaned == lbl).astype(np.uint8)
        n_comp, comp_ids, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
        if n_comp <= 1:
            continue
        areas = stats[:, cv2.CC_STAT_AREA]
        small_ids = np.where((np.arange(n_comp) > 0) & (areas < min_island_px))[0]
        if len(small_ids) > 0:
            absorb |= np.isin(comp_ids, small_ids)

    if not np.any(absorb):
        return cleaned

    # Preserve non-absorbed foreground pixels and propagate nearest valid neighbor labels in
    cleaned[absorb] = -2
    fg_valid = cleaned >= 0
    if not np.any(fg_valid):
        return label_map

    max_iters = max(4, min(18, int(math.sqrt(min_island_px)) + 2))
    h, w = cleaned.shape
    for _ in range(max_iters):
        pending = cleaned == -2
        if not np.any(pending):
            break
        filled = cleaned.copy()
        # Shift 4-neighbors first then diagonals
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
            ys = slice(max(0, dy), h + min(0, dy))
            xs = slice(max(0, dx), w + min(0, dx))
            yt = slice(max(0, -dy), h - max(0, dy))
            xt = slice(max(0, -dx), w - max(0, dx))
            src = cleaned[ys, xs]
            dst = filled[yt, xt]
            take = (dst == -2) & (src >= 0)
            if np.any(take):
                dst[take] = src[take]
        cleaned = filled

    # Restore original label for any unreached border pixels
    still_unset = cleaned == -2
    if np.any(still_unset):
        cleaned[still_unset] = label_map[still_unset]
    return cleaned


def _fill_small_holes(mask: np.ndarray, min_hole_area: float) -> np.ndarray:
    """Seal tiny interior pinholes inside a binary mask while keeping genuine cutouts."""
    if min_hole_area <= 1.0:
        return mask
    inv = (mask == 0).astype(np.uint8)
    n_comp, comp_ids, stats, _ = cv2.connectedComponentsWithStats(inv, connectivity=8)
    if n_comp <= 1:
        return mask
    h, w = mask.shape
    border_ids = set(comp_ids[0, :].tolist()) | set(comp_ids[h - 1, :].tolist()) | set(comp_ids[:, 0].tolist()) | set(comp_ids[:, w - 1].tolist())
    out = mask.copy()
    areas = stats[:, cv2.CC_STAT_AREA]
    fill_ids = [
        cid for cid in range(1, n_comp)
        if cid not in border_ids and float(areas[cid]) < min_hole_area
    ]
    if fill_ids:
        out[np.isin(comp_ids, fill_ids)] = 255
    return out


def _trace_mask_paths(
    mask: np.ndarray,
    scale_x: float,
    scale_y: float,
    eps_factor: float,
    min_area: float,
    smooth_level: str,
    curve_fitting: str,
    use_holes: bool,
) -> tuple[list[str], list[np.ndarray]]:
    """Extract SVG path strings (handling holes via RETR_CCOMP when use_holes=True)."""
    clean_mask = _fill_small_holes(mask, max(6.0, min_area))
    mode = cv2.RETR_CCOMP if use_holes else cv2.RETR_EXTERNAL
    contours, hierarchy = cv2.findContours(clean_mask, mode, cv2.CHAIN_APPROX_NONE)
    if not contours:
        return [], []

    d_list: list[str] = []
    raw_contours: list[np.ndarray] = []
    hier = hierarchy[0] if hierarchy is not None and len(hierarchy) > 0 else None

    for idx, cnt in enumerate(contours):
        area = abs(cv2.contourArea(cnt))
        if area < min_area:
            continue
        if use_holes and hier is not None:
            # Top-level outer contour has parent == -1
            if hier[idx][3] != -1:
                continue
            subpaths = []
            outer_d = _contour_to_svg_subpath(cnt, scale_x, scale_y, eps_factor, smooth_level, curve_fitting)
            if not outer_d:
                continue
            subpaths.append(outer_d)
            raw_contours.append(cnt)
            # Collect genuine interior child holes above threshold
            child_idx = int(hier[idx][2])
            min_hole = max(12.0, min_area * 1.1)
            while child_idx != -1:
                hole_cnt = contours[child_idx]
                if abs(cv2.contourArea(hole_cnt)) >= min_hole:
                    hd = _contour_to_svg_subpath(hole_cnt, scale_x, scale_y, eps_factor, smooth_level, curve_fitting)
                    if hd:
                        subpaths.append(hd)
                child_idx = int(hier[child_idx][0])
            d_list.append("".join(subpaths))
        else:
            d = _contour_to_svg_subpath(cnt, scale_x, scale_y, eps_factor, smooth_level, curve_fitting)
            if d:
                d_list.append(d)
                raw_contours.append(cnt)

    return d_list, raw_contours


def vectorize_image(path: str, options: dict[str, Any] | None = None) -> dict[str, Any]:
    """Trace *path* into clean SVG markup and contour metadata."""
    opts = dict(options or {})
    if opts.get("auto"):
        probe_rgba, _, _ = _load_rgba(path, max_dim=480)
        tuned = _auto_tune_options(probe_rgba)
        # Apply auto-detected defaults while respecting explicit user overrides like bg_transparency/bg_color
        for k, v in tuned.items():
            if k not in opts or opts.get("auto") is True:
                if k in ("bg_transparency", "bg_color") and k in opts:
                    continue
                opts[k] = v

    details = str(opts.get("details", "high")).lower()
    preset = _DETAIL_PRESETS.get(details, _DETAIL_PRESETS["high"])

    edges = str(opts.get("edges", "sharp")).lower()
    smoothness = str(opts.get("smoothness", "high")).lower()
    curve_fitting = str(opts.get("curve_fitting", "tight")).lower()
    layer_type = str(opts.get("layer_type", "unstack")).lower()
    bg_transparency = bool(opts.get("bg_transparency", True))
    bg_default = _rgb_to_hex((255, 255, 255))
    bg_color = str(opts.get("bg_color", bg_default)).strip() or bg_default
    white_lines = bool(opts.get("white_lines", layer_type == "unstack"))

    color_mode = str(opts.get("color_mode", "color")).lower()
    palette_mode = str(opts.get("palette_mode", "unlimited")).lower()
    custom_palette = opts.get("custom_palette") or []
    color_count = int(opts.get("color_count", 16) or 16)
    color_count = max(2, min(512, color_count))
    invert_bw = bool(opts.get("invert", False))
    bw_threshold = int(opts.get("bw_threshold", -1))

    rgba, orig_w, orig_h = _load_rgba(path, max_dim=int(preset["max_dim"]))
    work_h, work_w = rgba.shape[:2]
    scale_x = orig_w / float(work_w)
    scale_y = orig_h / float(work_h)

    rgb = rgba[:, :, :3].copy()
    alpha = rgba[:, :, 3]
    fg_mask = alpha >= 24

    if not bg_transparency:
        # Composite onto solid bg_color when transparency is turned off
        bg_rgb = np.array(_hex_to_rgb(bg_color), dtype=np.float32)
        a_norm = (alpha.astype(np.float32) / 255.0)[:, :, None]
        rgb = np.clip(rgb.astype(np.float32) * a_norm + bg_rgb * (1.0 - a_norm), 0, 255).astype(np.uint8)
        fg_mask = np.ones((work_h, work_w), dtype=bool)

    work_area = float(work_w * work_h)
    gray_probe = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    noise_mad = float(np.mean(np.abs(gray_probe.astype(np.float32) - cv2.medianBlur(gray_probe, 3).astype(np.float32))))
    if edges == "blurry":
        rgb = cv2.GaussianBlur(rgb, (7, 7), 1.6)
        if work_area >= 40000:
            rgb = cv2.medianBlur(rgb, 3)
    elif noise_mad > 4.5 and work_area >= 40000:
        # Only denoise genuinely grainy images; preserve crisp corners on clean logos/diagrams.
        rgb = cv2.pyrMeanShiftFiltering(rgb, sp=max(5, min(14, work_w // 90)), sr=24)
        rgb = cv2.medianBlur(rgb, 3)
        rgb = cv2.bilateralFilter(rgb, 7, 50, 50)
    elif noise_mad > 4.5:
        rgb = cv2.bilateralFilter(rgb, 5, 42, 42)

    eps_factor = float(preset["eps"])
    min_area = max(float(preset["min_area"]), work_area * float(preset["min_ratio"]))

    # Determine quantized label map + palette RGBs
    fg_coords = np.where(fg_mask)
    if len(fg_coords[0]) == 0:
        empty_svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {orig_w} {orig_h}" '
            f'width="{orig_w}" height="{orig_h}"></svg>'
        )
        return {
            "svg": empty_svg,
            "outline_svg": empty_svg,
            "width": orig_w,
            "height": orig_h,
            "colors": [],
            "path_count": 0,
            "contours_scaled": [],
        }

    if color_mode == "bw":
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        if 0 <= bw_threshold <= 255:
            thresh_mask = gray < bw_threshold
        else:
            _t, otsu = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
            thresh_mask = otsu > 0
        if invert_bw:
            thresh_mask = ~thresh_mask
        active_mask = (thresh_mask & fg_mask).astype(np.uint8) * 255
        d_list, raw_cnts = _trace_mask_paths(
            active_mask, scale_x, scale_y, eps_factor, min_area, smoothness, curve_fitting, use_holes=(layer_type != "stack")
        )
        fg_hex = _rgb_to_hex((255, 255, 255)) if invert_bw else _rgb_to_hex((0, 0, 0))
        layers = [{"color": fg_hex, "paths": d_list, "area": int(np.sum(active_mask > 0))}]
        used_colors = [fg_hex] if d_list else []
    else:
        if color_mode == "grayscale":
            gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
            rgb_work = np.stack([gray, gray, gray], axis=-1)
            target_k = min(color_count if palette_mode == "custom" else 10, 64)
            centers = _kmeans_palette(rgb_work[fg_mask], target_k)
        elif palette_mode == "custom" and custom_palette:
            centers = np.array([_hex_to_rgb(c) for c in custom_palette], dtype=np.uint8)
        else:
            target_k = color_count if palette_mode == "custom" else min(24, max(6, len(np.unique(rgb[fg_mask].reshape(-1, 3), axis=0))))
            centers = _kmeans_palette(rgb[fg_mask], target_k)
            if palette_mode != "custom":
                merge_dist = 28.0 if details in ("very_low", "low") else (22.0 if details == "medium" else 14.0)
                centers = _merge_similar_centers(centers, rgb[fg_mask], min_dist=merge_dist)

        # Assign every foreground pixel to nearest perceptual CIE Lab centroid
        fg_lab = _rgb_to_lab_flat(rgb[fg_mask])
        c_lab = _rgb_to_lab_flat(centers)
        dists = np.sum((fg_lab[:, None, :] - c_lab[None, :, :]) ** 2, axis=2)
        nearest = np.argmin(dists, axis=1)

        label_map = np.full((work_h, work_w), -1, dtype=np.int32)
        label_map[fg_mask] = nearest
        label_map = _absorb_small_label_islands(label_map, int(max(6, min_area)))

        # Order colors by pixel count descending so stack mode layers largest -> smallest
        counts = [(idx, int(np.sum(label_map == idx))) for idx in range(len(centers))]
        counts = [(idx, cnt) for idx, cnt in counts if cnt > 0]
        counts.sort(key=lambda item: item[1], reverse=True)

        layers = []
        used_colors = []
        raw_cnts = []
        for idx, px_count in counts:
            col_hex = _rgb_to_hex(centers[idx])
            c_mask = (label_map == idx).astype(np.uint8) * 255
            if noise_mad > 4.5:
                c_mask = cv2.morphologyEx(c_mask, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8), iterations=1)
                c_mask = cv2.morphologyEx(c_mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8), iterations=1)
            if layer_type == "stack" and len(counts) > 1:
                c_mask = cv2.dilate(c_mask, np.ones((2, 2), np.uint8), iterations=1)
            d_list, cnts = _trace_mask_paths(
                c_mask,
                scale_x,
                scale_y,
                eps_factor,
                min_area,
                smoothness,
                curve_fitting,
                use_holes=(layer_type != "stack"),
            )
            if d_list:
                layers.append({"color": col_hex, "paths": d_list, "area": px_count})
                used_colors.append(col_hex)
                raw_cnts.extend(cnts)

    path_elements: list[str] = []
    outline_elements: list[str] = []
    if not bg_transparency:
        path_elements.append(f'<rect width="{orig_w}" height="{orig_h}" fill="{bg_color}"/>')

    path_count = 0
    for layer in layers:
        col = layer["color"]
        combined_d = " ".join(layer["paths"])
        if not combined_d:
            continue
        path_count += len(layer["paths"])
        if layer_type == "stroke":
            path_elements.append(
                f'<path d="{combined_d}" fill="none" stroke="{col}" stroke-width="1.5" '
                f'stroke-linecap="round" stroke-linejoin="round"/>'
            )
        else:
            stroke_attr = f' stroke="{col}" stroke-width="0.65" stroke-linejoin="round"' if (white_lines and layer_type == "unstack") else ""
            path_elements.append(
                f'<path d="{combined_d}" fill="{col}" fill-rule="evenodd"{stroke_attr}/>'
            )
        outline_elements.append(
            f'<path d="{combined_d}" fill="none" stroke="#1e293b" stroke-width="0.8" stroke-linejoin="round"/>'
        )

    svg_body = "\n  ".join(path_elements)
    outline_body = "\n  ".join(outline_elements)
    svg_text = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {orig_w} {orig_h}" '
        f'width="{orig_w}" height="{orig_h}">\n  {svg_body}\n</svg>'
    )
    outline_svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {orig_w} {orig_h}" '
        f'width="{orig_w}" height="{orig_h}">\n  {outline_body}\n</svg>'
    )

    scaled_polylines: list[list[tuple[float, float]]] = []
    for cnt in raw_cnts:
        scaled_polylines.append([(float(pt[0][0]) * scale_x, float(orig_h - pt[0][1] * scale_y)) for pt in cnt])

    return {
        "svg": svg_text,
        "outline_svg": outline_svg,
        "width": orig_w,
        "height": orig_h,
        "colors": used_colors,
        "color_count": len(used_colors),
        "path_count": path_count,
        "byte_size": len(svg_text.encode("utf-8")),
        "contours_scaled": scaled_polylines,
    }


def _export_eps_bytes(
    svg_text: str,
    width: int,
    height: int,
    contours_scaled: list[list[tuple[float, float]]] | None = None,
) -> bytes:
    """Serialize vector geometry into a portable EPSF-3.0 document without system Cairo."""
    w = max(1, int(width))
    h = max(1, int(height))
    lines = [
        "%!PS-Adobe-3.0 EPSF-3.0",
        f"%%BoundingBox: 0 0 {w} {h}",
        "%%EndComments",
        "0 setgray",
        "1 setlinewidth",
    ]
    polys = list(contours_scaled or [])
    if not polys:
        coords = re.findall(r"(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)", svg_text)
        if coords:
            polys = [[(float(x), float(y)) for x, y in coords]]
    for poly in polys:
        if len(poly) < 2:
            continue
        lines.append("newpath")
        x0, y0 = poly[0]
        lines.append(f"{x0:.4f} {h - y0:.4f} moveto")
        for px, py in poly[1:]:
            lines.append(f"{px:.4f} {h - py:.4f} lineto")
        lines.append("closepath stroke")
    lines.append("showpage")
    lines.append("%%EOF")
    return ("\n".join(lines) + "\n").encode("latin-1", errors="replace")


def _export_dxf(contours_scaled: list[list[tuple[float, float]]], output_path: str) -> None:
    """Write a minimal valid AutoCAD R12 DXF containing vector polylines."""
    lines = ["0", "SECTION", "2", "ENTITIES"]
    for poly in contours_scaled:
        if len(poly) < 2:
            continue
        lines.extend([
            "0", "POLYLINE",
            "8", "0",
            "66", "1",
            "70", "1",
        ])
        for x, y in poly:
            lines.extend([
                "0", "VERTEX",
                "8", "0",
                "10", f"{x:.4f}",
                "20", f"{y:.4f}",
                "30", "0.0",
            ])
        lines.extend(["0", "SEQEND"])
    lines.extend(["0", "ENDSEC", "0", "EOF"])
    Path(output_path).write_text("\n".join(lines) + "\n", encoding="ascii")


def export_vector(
    svg_text: str,
    output_path: str,
    fmt: str = "SVG",
    width: int = 800,
    height: int = 600,
    contours_scaled: list[list[tuple[float, float]]] | None = None,
) -> str:
    """Export vectorized artwork to SVG, AI, EPS, PDF, or DXF."""
    target_fmt = str(fmt or Path(output_path).suffix.lstrip(".") or "SVG").strip().upper()
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)

    if target_fmt == "SVG":
        out.write_text(svg_text, encoding="utf-8")
        return str(out)

    if target_fmt == "DXF":
        if contours_scaled:
            _export_dxf(contours_scaled, str(out))
        else:
            # Fallback: extract M/L/Q numbers from SVG paths
            coords = re.findall(r"(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)", svg_text)
            pts = [(float(x), float(height) - float(y)) for x, y in coords]
            _export_dxf([pts] if pts else [], str(out))
        return str(out)

    svg_bytes = svg_text.encode("utf-8")
    if target_fmt in ("PDF", "AI"):
        # Modern Adobe Illustrator (.ai) files use a PDF-compatible vector stream
        with pymupdf.open(stream=svg_bytes, filetype="svg") as svg_doc:
            pdf_bytes = svg_doc.convert_to_pdf()
        out.write_bytes(pdf_bytes)
        return str(out)

    if target_fmt == "EPS":
        out.write_bytes(_export_eps_bytes(svg_text, width=width, height=height, contours_scaled=contours_scaled))
        return str(out)

    raise ValueError(f"Unsupported vector format: {target_fmt}")


def batch_vectorize(
    paths: list[str],
    output_dir: str,
    fmt: str = "SVG",
    options: dict[str, Any] | None = None,
    naming: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Batch-vectorize multiple images into *output_dir* using *naming* scheme."""
    ctx = get_current_job_ctx()
    target_fmt = str(fmt or "SVG").strip().upper()
    target_ext = target_fmt.lower()
    total = len(paths)
    used_paths: set[str] = set()
    results: list[dict[str, Any]] = []
    errors = 0

    for idx, src in enumerate(paths):
        if ctx:
            if ctx.is_cancelled():
                break
            ctx.update(int((idx / max(1, total)) * 100), f"Vectorizing {Path(src).name}...")
        try:
            vec = vectorize_image(src, options=options)
            out_path = resolve_batch_output_path(
                source_path=src,
                output_dir=output_dir,
                target_ext=target_ext,
                index=idx,
                total=total,
                naming=naming,
                used_paths=used_paths,
            )
            export_vector(
                svg_text=vec["svg"],
                output_path=out_path,
                fmt=target_fmt,
                width=vec["width"],
                height=vec["height"],
                contours_scaled=vec.get("contours_scaled"),
            )
            results.append({
                "input_path": src,
                "output_path": out_path,
                "status": "done",
                "colors": vec["color_count"],
                "paths": vec["path_count"],
            })
        except Exception as exc:
            errors += 1
            results.append({
                "input_path": src,
                "output_path": "",
                "status": "error",
                "error": str(exc),
            })

    if ctx:
        ctx.update(100, f"Vectorized {total - errors} of {total} file(s)")
    return {"total": total, "processed": total - errors, "errors": errors, "results": results}
