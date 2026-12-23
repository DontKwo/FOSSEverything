//! Color quantization (k-means++), WCAG 2.1 contrast calculation, and nearest CSS color matching.

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::{json, Value};

use crate::{req_str, CoreError, CoreResult};

pub fn parse_hex_rgb(input: &str) -> CoreResult<[u8; 3]> {
    let clean = input.trim().trim_start_matches('#');
    let expanded = if clean.len() == 3 {
        let mut hex_str = String::with_capacity(6);
        for hex_ch in clean.chars() {
            hex_str.push(hex_ch);
            hex_str.push(hex_ch);
        }
        hex_str
    } else if clean.len() == 6 {
        clean.to_string()
    } else {
        return Err(CoreError::InvalidInput(format!("Invalid hex color '#{clean}'")));
    };
    let ch_r = u8::from_str_radix(&expanded[0..2], 16).map_err(|_| CoreError::InvalidInput(format!("Invalid hex color '#{expanded}'")))?;
    let ch_g = u8::from_str_radix(&expanded[2..4], 16).map_err(|_| CoreError::InvalidInput(format!("Invalid hex color '#{expanded}'")))?;
    let ch_b = u8::from_str_radix(&expanded[4..6], 16).map_err(|_| CoreError::InvalidInput(format!("Invalid hex color '#{expanded}'")))?;
    Ok([ch_r, ch_g, ch_b])
}

pub fn rgb_to_hex(rgb: [u8; 3]) -> String {
    format!("#{:02X}{:02X}{:02X}", rgb[0], rgb[1], rgb[2])
}

pub fn rgb_to_hsl(rgb: [u8; 3]) -> [u16; 3] {
    let ch_r = rgb[0] as f64 / 255.0;
    let ch_g = rgb[1] as f64 / 255.0;
    let ch_b = rgb[2] as f64 / 255.0;
    let max_ch = ch_r.max(ch_g).max(ch_b);
    let min_ch = ch_r.min(ch_g).min(ch_b);
    let light = (max_ch + min_ch) / 2.0;
    let delta = max_ch - min_ch;
    let (hue, sat) = if delta == 0.0 {
        (0.0, 0.0)
    } else {
        let sat_val = if light > 0.5 { delta / (2.0 - max_ch - min_ch) } else { delta / (max_ch + min_ch) };
        let hue_val = if max_ch == ch_r {
            ((ch_g - ch_b) / delta + if ch_g < ch_b { 6.0 } else { 0.0 }) / 6.0
        } else if max_ch == ch_g {
            ((ch_b - ch_r) / delta + 2.0) / 6.0
        } else {
            ((ch_r - ch_g) / delta + 4.0) / 6.0
        };
        (hue_val * 360.0, sat_val * 100.0)
    };
    [hue.round() as u16, sat.round() as u16, (light * 100.0).round() as u16]
}

fn rel_luminance(rgb: [u8; 3]) -> f64 {
    let chan = |val: u8| -> f64 {
        let norm_s = val as f64 / 255.0;
        if norm_s <= 0.03928 {
            norm_s / 12.92
        } else {
            ((norm_s + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * chan(rgb[0]) + 0.7152 * chan(rgb[1]) + 0.0722 * chan(rgb[2])
}

/// Compute WCAG 2.1 contrast ratio between two RGB colors (`1.0 ..= 21.0`).
pub fn contrast_ratio(c1: [u8; 3], c2: [u8; 3]) -> f64 {
    let l1 = rel_luminance(c1);
    let l2 = rel_luminance(c2);
    let (hi, lo) = if l1 >= l2 { (l1, l2) } else { (l2, l1) };
    (hi + 0.05) / (lo + 0.05)
}

static NAMED_COLORS: &[(&str, [u8; 3])] = &[
    ("Black", [0, 0, 0]),
    ("White", [255, 255, 255]),
    ("Red", [255, 0, 0]),
    ("Green", [0, 128, 0]),
    ("Blue", [0, 0, 255]),
    ("Yellow", [255, 255, 0]),
    ("Cyan", [0, 255, 255]),
    ("Magenta", [255, 0, 255]),
    ("Gray", [128, 128, 128]),
    ("Slate", [71, 85, 105]),
    ("Navy", [15, 23, 42]),
    ("Teal", [13, 148, 136]),
    ("Emerald", [16, 185, 129]),
    ("Amber", [245, 158, 11]),
    ("Orange", [249, 115, 22]),
    ("Crimson", [220, 38, 38]),
    ("Violet", [139, 92, 246]),
    ("Indigo", [79, 70, 229]),
    ("Sky", [56, 189, 248]),
    ("Rose", [244, 63, 94]),
];

pub fn nearest_named_color(rgb: [u8; 3]) -> &'static str {
    let mut best_name = "Custom";
    let mut best_dist = i64::MAX;
    for &(name, ref_rgb) in NAMED_COLORS {
        let dr = rgb[0] as i64 - ref_rgb[0] as i64;
        let dg = rgb[1] as i64 - ref_rgb[1] as i64;
        let db = rgb[2] as i64 - ref_rgb[2] as i64;
        let dist = dr * dr + dg * dg + db * db;
        if dist < best_dist {
            best_dist = dist;
            best_name = name;
        }
    }
    best_name
}

/// Extract `k` dominant colors using deterministic k-means quantization over RGBA bytes.
pub fn extract_palette_rgba(rgba: &[u8], k: usize) -> CoreResult<Vec<Value>> {
    if rgba.len() < 4 || rgba.len() % 4 != 0 {
        return Err(CoreError::InvalidInput("RGBA buffer length must be a positive multiple of 4".into()));
    }
    let n_colors = k.clamp(2, 16);
    let total_px = rgba.len() / 4;
    let stride = (total_px / 4096).max(1);
    let mut samples: Vec<[f64; 3]> = Vec::new();
    for idx in (0..total_px).step_by(stride) {
        let off = idx * 4;
        if rgba[off + 3] < 16 {
            continue;
        }
        samples.push([rgba[off] as f64, rgba[off + 1] as f64, rgba[off + 2] as f64]);
    }
    if samples.is_empty() {
        samples.push([rgba[0] as f64, rgba[1] as f64, rgba[2] as f64]);
    }

    // Deterministic farthest-first seed selection
    let mut centroids: Vec<[f64; 3]> = Vec::with_capacity(n_colors);
    centroids.push(samples[0]);
    while centroids.len() < n_colors {
        let mut best_sample = samples[0];
        let mut best_min_d = -1.0f64;
        for &sample in &samples {
            let mut min_dist = f64::MAX;
            for centroid in &centroids {
                let dist = (sample[0] - centroid[0]).powi(2) + (sample[1] - centroid[1]).powi(2) + (sample[2] - centroid[2]).powi(2);
                if dist < min_dist {
                    min_dist = dist;
                }
            }
            if min_dist > best_min_d {
                best_min_d = min_dist;
                best_sample = sample;
            }
        }
        centroids.push(best_sample);
    }

    let mut counts = vec![0usize; n_colors];
    for _iter in 0..8 {
        let mut sums = vec![[0.0f64; 3]; n_colors];
        counts.fill(0);
        for &sample in &samples {
            let mut best_c = 0usize;
            let mut best_d = f64::MAX;
            for (c_idx, centroid) in centroids.iter().enumerate() {
                let dist = (sample[0] - centroid[0]).powi(2) + (sample[1] - centroid[1]).powi(2) + (sample[2] - centroid[2]).powi(2);
                if dist < best_d {
                    best_d = dist;
                    best_c = c_idx;
                }
            }
            sums[best_c][0] += sample[0];
            sums[best_c][1] += sample[1];
            sums[best_c][2] += sample[2];
            counts[best_c] += 1;
        }
        for (ci, centroid) in centroids.iter_mut().enumerate() {
            if counts[ci] > 0 {
                let inv = 1.0 / counts[ci] as f64;
                *centroid = [sums[ci][0] * inv, sums[ci][1] * inv, sums[ci][2] * inv];
            }
        }
    }

    let total_samples = counts.iter().sum::<usize>().max(1) as f64;
    let mut ranked: Vec<(usize, [u8; 3])> = centroids
        .into_iter()
        .enumerate()
        .filter_map(|(ci, centroid)| {
            if counts[ci] == 0 {
                None
            } else {
                let rgb = [
                    centroid[0].round().clamp(0.0, 255.0) as u8,
                    centroid[1].round().clamp(0.0, 255.0) as u8,
                    centroid[2].round().clamp(0.0, 255.0) as u8,
                ];
                Some((counts[ci], rgb))
            }
        })
        .collect();
    ranked.sort_by(|left, right| right.0.cmp(&left.0));

    let mut swatches = Vec::with_capacity(ranked.len());
    for (cnt, rgb) in ranked {
        let pct = ((cnt as f64 / total_samples) * 1000.0).round() / 10.0;
        swatches.push(json!({
            "hex": rgb_to_hex(rgb),
            "rgb": rgb,
            "hsl": rgb_to_hsl(rgb),
            "percentage": pct,
            "name": nearest_named_color(rgb),
        }));
    }
    Ok(swatches)
}

/// Handle palette API methods in pure Rust (supports RGBA base64 for browser WASM).
pub fn handle_palette_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    let res = match method {
        "palette_contrast" => {
            let c1 = parse_hex_rgb(req_str(params, "color1")?)?;
            let c2 = parse_hex_rgb(req_str(params, "color2")?)?;
            let ratio = contrast_ratio(c1, c2);
            let rounded = (ratio * 100.0).round() / 100.0;
            json!({
                "ok": true,
                "ratio": rounded,
                "aa_normal": ratio >= 4.5,
                "aa_large": ratio >= 3.0,
                "aaa_normal": ratio >= 7.0,
                "aaa_large": ratio >= 4.5,
                "color1_hex": rgb_to_hex(c1),
                "color2_hex": rgb_to_hex(c2),
            })
        }
        "palette_extract_rgba" => {
            let b64 = req_str(params, "rgba_base64")?;
            let rgba = STANDARD.decode(b64.trim()).map_err(|err| CoreError::InvalidInput(format!("Invalid RGBA base64: {err}")))?;
            let num_colors = params.get("num_colors").or_else(|| params.get("n_colors")).and_then(Value::as_u64).unwrap_or(8) as usize;
            let swatches = extract_palette_rgba(&rgba, num_colors)?;
            json!({
                "ok": true,
                "palette": swatches,
                "count": swatches.len(),
            })
        }
        _ => return Ok(None),
    };
    Ok(Some(res))
}
