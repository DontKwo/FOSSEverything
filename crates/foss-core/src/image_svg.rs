use std::io::Cursor;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat, RgbaImage};
use serde_json::{json, Value};

use crate::{opt_f64, opt_str, opt_u64, req_str, CoreError, CoreResult};

fn decode_img(params: &Value) -> CoreResult<DynamicImage> {
    let b64 = req_str(params, "bytes_b64")?;
    let clean = b64.split(',').next_back().unwrap_or(b64).trim();
    let raw = STANDARD.decode(clean).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    image::load_from_memory(&raw).map_err(|e| CoreError::InvalidInput(format!("Image decode error: {e}")))
}

fn encode_img(img: &DynamicImage, format: &str, quality: u8) -> CoreResult<String> {
    let mut buf = Cursor::new(Vec::new());
    match format.to_lowercase().as_str() {
        "jpg" | "jpeg" => {
            let rgb = img.to_rgb8();
            let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, quality.clamp(10, 100));
            enc.encode_image(&rgb).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        }
        "webp" => img.write_to(&mut buf, ImageFormat::WebP).map_err(|e| CoreError::InvalidInput(e.to_string()))?,
        "bmp" => img.write_to(&mut buf, ImageFormat::Bmp).map_err(|e| CoreError::InvalidInput(e.to_string()))?,
        "gif" => img.write_to(&mut buf, ImageFormat::Gif).map_err(|e| CoreError::InvalidInput(e.to_string()))?,
        "png" | "" => img.write_to(&mut buf, ImageFormat::Png).map_err(|e| CoreError::InvalidInput(e.to_string()))?,
        other => return Err(CoreError::InvalidInput(format!("Unsupported image output format '{other}'"))),
    }
    Ok(STANDARD.encode(buf.into_inner()))
}

fn image_to_ascii_text(img: &DynamicImage, width: u32) -> String {
    const RAMP: &[u8] = b" .:-=+*#%@";
    let w = width.clamp(16, 160);
    let (iw, ih) = img.dimensions();
    let h = ((f64::from(ih) / f64::from(iw.max(1))) * f64::from(w) * 0.5).max(8.0) as u32;
    let small = img.resize_exact(w, h, FilterType::Triangle).to_luma8();
    let mut lines = Vec::with_capacity(h as usize);
    for y in 0..h {
        let mut line = String::with_capacity(w as usize);
        for x in 0..w {
            let lum = small.get_pixel(x, y)[0] as usize;
            let idx = (lum * (RAMP.len() - 1)) / 255;
            line.push(RAMP[idx] as char);
        }
        lines.push(line);
    }
    lines.join("\n")
}

fn trace_svg_from_image(img: &DynamicImage, colors: usize, scale: f64) -> String {
    let thumb = img.thumbnail(96, 96).to_rgba8();
    let (w, h) = thumb.dimensions();
    let q_step = (256 / colors.clamp(2, 16) as u32).max(16) as u8;
    let mut rects = Vec::new();
    for y in 0..h {
        let mut x = 0u32;
        while x < w {
            let px = thumb.get_pixel(x, y);
            if px[3] < 32 {
                x += 1;
                continue;
            }
            let qr = (px[0] / q_step) * q_step;
            let qg = (px[1] / q_step) * q_step;
            let qb = (px[2] / q_step) * q_step;
            let mut run = 1u32;
            while x + run < w {
                let np = thumb.get_pixel(x + run, y);
                if np[3] < 32 || (np[0] / q_step) * q_step != qr || (np[1] / q_step) * q_step != qg || (np[2] / q_step) * q_step != qb {
                    break;
                }
                run += 1;
            }
            let sx = (f64::from(x) * scale * 10.0).round() / 10.0;
            let sy = (f64::from(y) * scale * 10.0).round() / 10.0;
            let sw = (f64::from(run) * scale * 10.0).round() / 10.0;
            let sh = (scale * 10.0).round() / 10.0;
            rects.push(format!("<rect x=\"{sx}\" y=\"{sy}\" width=\"{sw}\" height=\"{sh}\" fill=\"#{qr:02x}{qg:02x}{qb:02x}\"/>"));
            x += run;
        }
    }
    let out_w = (f64::from(w) * scale).round() as u32;
    let out_h = (f64::from(h) * scale).round() as u32;
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {out_w} {out_h}\" width=\"{out_w}\" height=\"{out_h}\" shape-rendering=\"crispEdges\">{}</svg>",
        rects.join("")
    )
}

pub fn handle_image_svg_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "images_presets" => Ok(Some(json!({
            "ok": true,
            "filters": ["none", "grayscale", "sepia", "invert", "high_contrast", "warm", "cool"],
            "aspects": ["free", "1:1", "16:9", "4:3", "3:2", "9:16"]
        }))),
        "images_load_data" | "image_load_data" | "images_load_preview" | "image_load_preview" => {
            let img = decode_img(params)?;
            let (w, h) = img.dimensions();
            let out_b64 = encode_img(&img, "png", 90)?;
            Ok(Some(json!({ "ok": true, "width": w, "height": h, "bytes_b64": out_b64 })))
        }
        "images_resize" | "image_resize" => {
            let img = decode_img(params)?;
            let w = (opt_u64(params, "width", 800).clamp(1, 8192)) as u32;
            let h = (opt_u64(params, "height", 600).clamp(1, 8192)) as u32;
            let out = img.resize_exact(w, h, FilterType::Lanczos3);
            let fmt = opt_str(params, "format", "png");
            Ok(Some(json!({ "ok": true, "width": w, "height": h, "bytes_b64": encode_img(&out, fmt, 90)? })))
        }
        "images_crop" | "image_crop" => {
            let mut img = decode_img(params)?;
            let (iw, ih) = img.dimensions();
            if iw == 0 || ih == 0 {
                return Err(CoreError::InvalidInput("Cannot crop an empty image".into()));
            }
            let x = (opt_u64(params, "x", 0).min(u64::from(iw - 1))) as u32;
            let y = (opt_u64(params, "y", 0).min(u64::from(ih - 1))) as u32;
            let w = (opt_u64(params, "width", u64::from(iw)).clamp(1, u64::from(iw - x))) as u32;
            let h = (opt_u64(params, "height", u64::from(ih)).clamp(1, u64::from(ih - y))) as u32;
            let out = img.crop(x, y, w, h);
            Ok(Some(json!({ "ok": true, "width": w, "height": h, "bytes_b64": encode_img(&out, "png", 90)? })))
        }
        "images_circle_crop" | "image_circle_crop" => {
            let img = decode_img(params)?;
            let mut rgba = img.to_rgba8();
            let (w, h) = rgba.dimensions();
            let cx = f64::from(w) * 0.5;
            let cy = f64::from(h) * 0.5;
            let r = cx.min(cy);
            for (x, y, px) in rgba.enumerate_pixels_mut() {
                let dist = ((f64::from(x) - cx).powi(2) + (f64::from(y) - cy).powi(2)).sqrt();
                if dist > r {
                    px[3] = 0;
                }
            }
            let out = DynamicImage::ImageRgba8(rgba);
            Ok(Some(json!({ "ok": true, "bytes_b64": encode_img(&out, "png", 90)? })))
        }
        "images_rotate" | "image_rotate" => {
            let img = decode_img(params)?;
            let deg = opt_u64(params, "degrees", 90) % 360;
            let out = match deg {
                90 => img.rotate90(),
                180 => img.rotate180(),
                270 => img.rotate270(),
                _ => img,
            };
            let (w, h) = out.dimensions();
            Ok(Some(json!({ "ok": true, "width": w, "height": h, "bytes_b64": encode_img(&out, "png", 90)? })))
        }
        "images_flip" | "image_flip" => {
            let img = decode_img(params)?;
            let dir = opt_str(params, "direction", "horizontal");
            let out = if dir == "vertical" { img.flipv() } else { img.fliph() };
            Ok(Some(json!({ "ok": true, "bytes_b64": encode_img(&out, "png", 90)? })))
        }
        "images_adjust" | "image_adjust" | "images_auto_enhance" | "image_auto_enhance" => {
            let img = decode_img(params)?;
            let brightness = params.get("brightness").and_then(Value::as_i64).unwrap_or(0) as i32;
            let contrast = params.get("contrast").and_then(Value::as_f64).unwrap_or(0.0) as f32;
            let mut out = if brightness != 0 { img.brighten(brightness) } else { img };
            if contrast.abs() > 0.01 || method.contains("auto_enhance") {
                out = out.adjust_contrast(if method.contains("auto_enhance") { 14.0 } else { contrast });
            }
            Ok(Some(json!({ "ok": true, "bytes_b64": encode_img(&out, "png", 90)? })))
        }
        "images_apply_filter" | "image_apply_filter_preset" => {
            let img = decode_img(params)?;
            let preset = opt_str(params, "preset", "grayscale");
            let out = match preset {
                "grayscale" => img.grayscale(),
                "invert" => {
                    let mut cloned = img.clone();
                    cloned.invert();
                    cloned
                }
                "sepia" => {
                    let mut rgba = img.to_rgba8();
                    for px in rgba.pixels_mut() {
                        let r = f32::from(px[0]);
                        let g = f32::from(px[1]);
                        let b = f32::from(px[2]);
                        px[0] = (0.393 * r + 0.769 * g + 0.189 * b).min(255.0) as u8;
                        px[1] = (0.349 * r + 0.686 * g + 0.168 * b).min(255.0) as u8;
                        px[2] = (0.272 * r + 0.534 * g + 0.131 * b).min(255.0) as u8;
                    }
                    DynamicImage::ImageRgba8(rgba)
                }
                _ => img.adjust_contrast(18.0),
            };
            Ok(Some(json!({ "ok": true, "bytes_b64": encode_img(&out, "png", 90)? })))
        }
        "images_add_border" | "image_add_border" => {
            let img = decode_img(params)?;
            let pad = opt_u64(params, "border_px", 16).clamp(1, 200) as u32;
            let (w, h) = img.dimensions();
            let next_w = w + pad * 2;
            let next_h = h + pad * 2;
            let mut canvas = RgbaImage::from_pixel(next_w, next_h, image::Rgba([255, 255, 255, 255]));
            image::imageops::overlay(&mut canvas, &img, i64::from(pad), i64::from(pad));
            Ok(Some(json!({ "ok": true, "width": next_w, "height": next_h, "bytes_b64": encode_img(&DynamicImage::ImageRgba8(canvas), "png", 90)? })))
        }
        "images_blur_region" | "image_blur_region" => {
            let img = decode_img(params)?;
            let sigma = opt_f64(params, "sigma", 4.0) as f32;
            let out = img.blur(sigma.clamp(0.5, 25.0));
            Ok(Some(json!({ "ok": true, "bytes_b64": encode_img(&out, "png", 90)? })))
        }
        "images_pixelate_region" | "image_pixelate_region" => {
            let img = decode_img(params)?;
            let (w, h) = img.dimensions();
            let block = opt_u64(params, "block_size", 12).clamp(2, 64) as u32;
            let small = img.resize_exact((w / block).max(1), (h / block).max(1), FilterType::Nearest);
            let out = small.resize_exact(w, h, FilterType::Nearest);
            Ok(Some(json!({ "ok": true, "bytes_b64": encode_img(&out, "png", 90)? })))
        }
        "images_compress" | "image_compress" => {
            let img = decode_img(params)?;
            let fmt = opt_str(params, "format", "jpeg");
            let quality = opt_u64(params, "quality", 78) as u8;
            let out_b64 = encode_img(&img, fmt, quality)?;
            Ok(Some(json!({ "ok": true, "format": fmt, "bytes_b64": out_b64 })))
        }
        "images_to_ascii" => {
            let img = decode_img(params)?;
            let width = opt_u64(params, "width", 80) as u32;
            Ok(Some(json!({ "ok": true, "ascii": image_to_ascii_text(&img, width) })))
        }
        "svg_converter_analyze" => {
            let img = decode_img(params)?;
            let (w, h) = img.dimensions();
            Ok(Some(json!({ "ok": true, "width": w, "height": h, "recommended_colors": 8 })))
        }
        "svg_converter_vectorize" | "svg_converter_export" => {
            let img = decode_img(params)?;
            let colors = opt_u64(params, "colors", 8) as usize;
            let scale = opt_f64(params, "scale", 4.0);
            let svg = trace_svg_from_image(&img, colors, scale);
            Ok(Some(json!({ "ok": true, "svg": svg })))
        }
        _ => Ok(None),
    }
}
