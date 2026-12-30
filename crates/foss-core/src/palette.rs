use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use image::GenericImageView;
use serde_json::{json, Value};

use crate::{opt_u64, req_str, CoreError, CoreResult};

const CSS_COLORS: &[(&str, [u8; 3])] = &[
    ("Black", [0, 0, 0]), ("White", [255, 255, 255]), ("Slate", [100, 116, 139]),
    ("Cobalt", [29, 78, 216]), ("Sky", [56, 189, 248]), ("Emerald", [16, 185, 129]),
    ("Amber", [245, 158, 11]), ("Crimson", [220, 38, 38]), ("Violet", [124, 58, 237]),
    ("Coral", [249, 115, 22]), ("Teal", [20, 184, 166]), ("Rose", [244, 63, 94]),
    ("Indigo", [79, 70, 229]), ("Charcoal", [30, 41, 59]), ("Silver", [203, 213, 225]),
];

pub fn parse_hex_color(hex: &str) -> CoreResult<[u8; 3]> {
    let clean = hex.trim().trim_start_matches('#');
    if !clean.is_ascii() || clean.len() != 6 {
        return Err(CoreError::InvalidInput(format!("Expected 6-digit ASCII hex color, got '{hex}'")));
    }
    let r = u8::from_str_radix(&clean[0..2], 16).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    let g = u8::from_str_radix(&clean[2..4], 16).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    let b = u8::from_str_radix(&clean[4..6], 16).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    Ok([r, g, b])
}

pub fn to_hex(rgb: [u8; 3]) -> String {
    format!("#{:02x}{:02x}{:02x}", rgb[0], rgb[1], rgb[2])
}

pub fn rgb_to_hsl(rgb: [u8; 3]) -> (u16, u8, u8) {
    let red = f64::from(rgb[0]) / 255.0;
    let green = f64::from(rgb[1]) / 255.0;
    let blue = f64::from(rgb[2]) / 255.0;
    let hi = red.max(green).max(blue);
    let lo = red.min(green).min(blue);
    let lum = (hi + lo) * 0.5;
    if (hi - lo).abs() < 1e-9 {
        return (0, 0, (lum * 100.0).round() as u8);
    }
    let span = hi - lo;
    let sat = if lum > 0.5 { span / (2.0 - hi - lo) } else { span / (hi + lo) };
    let hue = if (hi - red).abs() < 1e-9 {
        (green - blue) / span + if green < blue { 6.0 } else { 0.0 }
    } else if (hi - green).abs() < 1e-9 {
        (blue - red) / span + 2.0
    } else {
        (red - green) / span + 4.0
    } / 6.0;
    ((hue * 360.0).round() as u16, (sat * 100.0).round() as u8, (lum * 100.0).round() as u8)
}

fn hsl_to_rgb(h_deg: f64, s_pct: f64, l_pct: f64) -> [u8; 3] {
    let hue = (h_deg.rem_euclid(360.0)) / 360.0;
    let sat = (s_pct / 100.0).clamp(0.0, 1.0);
    let lum = (l_pct / 100.0).clamp(0.0, 1.0);
    if sat == 0.0 {
        let gray = (lum * 255.0).round() as u8;
        return [gray, gray, gray];
    }
    let hi_chan = if lum < 0.5 { lum * (1.0 + sat) } else { lum + sat - lum * sat };
    let lo_chan = 2.0 * lum - hi_chan;
    let hue2rgb = |mut tone: f64| -> u8 {
        if tone < 0.0 { tone += 1.0; }
        if tone > 1.0 { tone -= 1.0; }
        let chan = if tone < 1.0 / 6.0 { lo_chan + (hi_chan - lo_chan) * 6.0 * tone }
            else if tone < 0.5 { hi_chan }
            else if tone < 2.0 / 3.0 { lo_chan + (hi_chan - lo_chan) * (2.0 / 3.0 - tone) * 6.0 }
            else { lo_chan };
        (chan * 255.0).round() as u8
    };
    [hue2rgb(hue + 1.0 / 3.0), hue2rgb(hue), hue2rgb(hue - 1.0 / 3.0)]
}

fn rel_luminance(rgb: [u8; 3]) -> f64 {
    let chan = |v: u8| -> f64 {
        let s = f64::from(v) / 255.0;
        if s <= 0.03928 { s / 12.92 } else { ((s + 0.055) / 1.055).powf(2.4) }
    };
    0.2126 * chan(rgb[0]) + 0.7152 * chan(rgb[1]) + 0.0722 * chan(rgb[2])
}

pub fn contrast_ratio(a: [u8; 3], b: [u8; 3]) -> f64 {
    let l1 = rel_luminance(a);
    let l2 = rel_luminance(b);
    let (hi, lo) = if l1 > l2 { (l1, l2) } else { (l2, l1) };
    ((hi + 0.05) / (lo + 0.05) * 100.0).round() / 100.0
}

pub fn nearest_color_name(rgb: [u8; 3]) -> &'static str {
    CSS_COLORS
        .iter()
        .min_by_key(|(_, c)| {
            let dr = i32::from(rgb[0]) - i32::from(c[0]);
            let dg = i32::from(rgb[1]) - i32::from(c[1]);
            let db = i32::from(rgb[2]) - i32::from(c[2]);
            dr * dr + dg * dg + db * db
        })
        .map_or("Custom", |(name, _)| *name)
}

pub fn kmeans_colors(pixels: &[[u8; 3]], k: usize) -> Vec<[u8; 3]> {
    if pixels.is_empty() {
        return Vec::new();
    }
    let k = k.clamp(1, pixels.len().min(16));
    let step = (pixels.len() / k).max(1);
    let mut centroids: Vec<[f64; 3]> = (0..k)
        .map(|i| {
            let p = pixels[(i * step).min(pixels.len() - 1)];
            [f64::from(p[0]), f64::from(p[1]), f64::from(p[2])]
        })
        .collect();
    for _ in 0..8 {
        let mut sums = vec![[0.0_f64; 3]; k];
        let mut counts = vec![0usize; k];
        for px in pixels {
            let mut best = 0usize;
            let mut best_d = f64::INFINITY;
            for (ci, c) in centroids.iter().enumerate() {
                let dr = f64::from(px[0]) - c[0];
                let dg = f64::from(px[1]) - c[1];
                let db = f64::from(px[2]) - c[2];
                let d = dr * dr + dg * dg + db * db;
                if d < best_d {
                    best_d = d;
                    best = ci;
                }
            }
            sums[best][0] += f64::from(px[0]);
            sums[best][1] += f64::from(px[1]);
            sums[best][2] += f64::from(px[2]);
            counts[best] += 1;
        }
        for ci in 0..k {
            if counts[ci] > 0 {
                centroids[ci] = [
                    sums[ci][0] / counts[ci] as f64,
                    sums[ci][1] / counts[ci] as f64,
                    sums[ci][2] / counts[ci] as f64,
                ];
            }
        }
    }
    centroids.into_iter().map(|c| [c[0].round() as u8, c[1].round() as u8, c[2].round() as u8]).collect()
}

fn encode_ase_bytes(rgbs: &[[u8; 3]]) -> Vec<u8> {
    let mut out = Vec::from(b"ASEF\x00\x01\x00\x00");
    out.extend_from_slice(&(rgbs.len() as u32).to_be_bytes());
    for rgb in rgbs {
        let name = format!("{} ({})", nearest_color_name(*rgb), to_hex(*rgb));
        let mut utf16: Vec<u16> = name.encode_utf16().collect();
        utf16.push(0);
        let mut block = Vec::new();
        block.extend_from_slice(&(utf16.len() as u16).to_be_bytes());
        for u in utf16 {
            block.extend_from_slice(&u.to_be_bytes());
        }
        block.extend_from_slice(b"RGB ");
        block.extend_from_slice(&(f32::from(rgb[0]) / 255.0).to_be_bytes());
        block.extend_from_slice(&(f32::from(rgb[1]) / 255.0).to_be_bytes());
        block.extend_from_slice(&(f32::from(rgb[2]) / 255.0).to_be_bytes());
        block.extend_from_slice(&2u16.to_be_bytes());
        out.extend_from_slice(&1u16.to_be_bytes());
        out.extend_from_slice(&(block.len() as u32).to_be_bytes());
        out.extend_from_slice(&block);
    }
    out
}

fn encode_aco_bytes(rgbs: &[[u8; 3]]) -> Vec<u8> {
    let mut out = Vec::new();
    for version in [1u16, 2u16] {
        out.extend_from_slice(&version.to_be_bytes());
        out.extend_from_slice(&(rgbs.len() as u16).to_be_bytes());
        for rgb in rgbs {
            out.extend_from_slice(&0u16.to_be_bytes());
            out.extend_from_slice(&(u16::from(rgb[0]) * 257).to_be_bytes());
            out.extend_from_slice(&(u16::from(rgb[1]) * 257).to_be_bytes());
            out.extend_from_slice(&(u16::from(rgb[2]) * 257).to_be_bytes());
            out.extend_from_slice(&0u16.to_be_bytes());
            if version == 2 {
                let name = to_hex(*rgb);
                let mut utf16: Vec<u16> = name.encode_utf16().collect();
                utf16.push(0);
                out.extend_from_slice(&(utf16.len() as u32).to_be_bytes());
                for u in utf16 {
                    out.extend_from_slice(&u.to_be_bytes());
                }
            }
        }
    }
    out
}

pub fn handle_palette_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "palette_extract" | "palette_load_image" => {
            let k = opt_u64(params, "count", 6) as usize;
            let mut samples = Vec::new();
            if let Some(b64) = params.get("bytes_b64").and_then(Value::as_str) {
                let raw = STANDARD.decode(b64.split(',').next_back().unwrap_or(b64).trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
                let img = image::load_from_memory(&raw).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
                let small = img.thumbnail(96, 96);
                for (_, _, px) in small.pixels() {
                    if px[3] > 20 {
                        samples.push([px[0], px[1], px[2]]);
                    }
                }
            } else if let Some(arr) = params.get("colors").and_then(Value::as_array) {
                for item in arr {
                    if let Some(s) = item.as_str() {
                        samples.push(parse_hex_color(s)?);
                    }
                }
            }
            if samples.is_empty() {
                return Err(CoreError::InvalidInput("Provide image bytes or hex colors".into()));
            }
            let palette = kmeans_colors(&samples, k);
            let seed = palette[0];
            let (h, s, l) = rgb_to_hsl(seed);
            let harmonies = json!({
                "complementary": [to_hex(seed), to_hex(hsl_to_rgb(f64::from(h) + 180.0, f64::from(s), f64::from(l)))],
                "analogous": [to_hex(hsl_to_rgb(f64::from(h) - 30.0, f64::from(s), f64::from(l))), to_hex(seed), to_hex(hsl_to_rgb(f64::from(h) + 30.0, f64::from(s), f64::from(l)))],
                "triadic": [to_hex(seed), to_hex(hsl_to_rgb(f64::from(h) + 120.0, f64::from(s), f64::from(l))), to_hex(hsl_to_rgb(f64::from(h) + 240.0, f64::from(s), f64::from(l)))]
            });
            let entries: Vec<Value> = palette
                .into_iter()
                .map(|rgb| {
                    let (ch, cs, cl) = rgb_to_hsl(rgb);
                    json!({ "hex": to_hex(rgb), "rgb": rgb, "hsl": [ch, cs, cl], "name": nearest_color_name(rgb) })
                })
                .collect();
            Ok(Some(json!({ "ok": true, "colors": entries, "harmonies": harmonies })))
        }
        "palette_sample_pixel" => {
            let b64 = req_str(params, "bytes_b64")?;
            let x = opt_u64(params, "x", 0) as u32;
            let y = opt_u64(params, "y", 0) as u32;
            let raw = STANDARD.decode(b64.split(',').next_back().unwrap_or(b64).trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let img = image::load_from_memory(&raw).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let (w, h) = img.dimensions();
            let px = img.get_pixel(x.min(w.saturating_sub(1)), y.min(h.saturating_sub(1)));
            let rgb = [px[0], px[1], px[2]];
            Ok(Some(json!({ "ok": true, "hex": to_hex(rgb), "rgb": rgb, "name": nearest_color_name(rgb) })))
        }
        "palette_contrast" => {
            let fg = parse_hex_color(req_str(params, "foreground")?)?;
            let bg = parse_hex_color(req_str(params, "background")?)?;
            let ratio = contrast_ratio(fg, bg);
            Ok(Some(json!({
                "ok": true,
                "ratio": ratio,
                "aa_normal": ratio >= 4.5,
                "aa_large": ratio >= 3.0,
                "aaa_normal": ratio >= 7.0
            })))
        }
        "palette_nearest_name" => {
            let rgb = parse_hex_color(req_str(params, "hex")?)?;
            Ok(Some(json!({ "ok": true, "name": nearest_color_name(rgb), "hsl": rgb_to_hsl(rgb) })))
        }
        "palette_export_css" | "palette_export_gpl" | "palette_export_json" | "palette_export_strip" | "palette_export_ase" | "palette_export_aco" => {
            let raw_colors = params.get("colors").and_then(Value::as_array)
                .ok_or_else(|| CoreError::MissingParam("colors".into()))?;
            let rgbs: Vec<[u8; 3]> = raw_colors.iter().filter_map(Value::as_str).map(parse_hex_color).collect::<CoreResult<Vec<_>>>()?;
            if method == "palette_export_ase" {
                return Ok(Some(json!({ "ok": true, "format": "ase", "bytes_b64": STANDARD.encode(encode_ase_bytes(&rgbs)) })));
            }
            if method == "palette_export_aco" {
                return Ok(Some(json!({ "ok": true, "format": "aco", "bytes_b64": STANDARD.encode(encode_aco_bytes(&rgbs)) })));
            }
            let content = match method {
                "palette_export_css" => {
                    let lines: Vec<String> = rgbs.iter().enumerate().map(|(i, c)| format!("  --palette-{}: {};", i + 1, to_hex(*c))).collect();
                    format!(":root {{\n{}\n}}", lines.join("\n"))
                }
                "palette_export_gpl" => {
                    let mut out = String::from("GIMP Palette\nName: FOSSEverything\n#\n");
                    for c in &rgbs {
                        out.push_str(&format!("{:3} {:3} {:3} {}\n", c[0], c[1], c[2], nearest_color_name(*c)));
                    }
                    out
                }
                "palette_export_json" => serde_json::to_string_pretty(&rgbs.iter().map(|c| json!({"hex": to_hex(*c), "rgb": c, "name": nearest_color_name(*c)})).collect::<Vec<_>>())
                    .map_err(|e| CoreError::InvalidInput(e.to_string()))?,
                _ => {
                    let rects: Vec<String> = rgbs.iter().enumerate().map(|(i, c)| {
                        format!("<rect x=\"{}\" y=\"0\" width=\"80\" height=\"120\" fill=\"{}\"/>", i * 80, to_hex(*c))
                    }).collect();
                    format!("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{}\" height=\"120\">{}</svg>", rgbs.len().max(1) * 80, rects.join(""))
                }
            };
            Ok(Some(json!({ "ok": true, "content": content })))
        }
        "palette_aggregate" => {
            let list = params.get("palettes").and_then(Value::as_array)
                .ok_or_else(|| CoreError::MissingParam("palettes".into()))?;
            let mut merged = Vec::new();
            for item in list {
                if let Some(s) = item.as_str() {
                    merged.push(parse_hex_color(s)?);
                }
            }
            let summary = kmeans_colors(&merged, opt_u64(params, "count", 6) as usize);
            Ok(Some(json!({ "ok": true, "colors": summary.into_iter().map(to_hex).collect::<Vec<_>>() })))
        }
        _ => Ok(None),
    }
}
