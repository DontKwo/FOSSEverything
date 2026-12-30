use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use qrcode::render::svg;
use qrcode::{EcLevel, QrCode};
use serde_json::{json, Value};

use crate::{opt_str, opt_u64, req_str, CoreError, CoreResult};

pub fn build_qr_payload(params: &Value) -> String {
    let kind = opt_str(params, "kind", "text").to_lowercase();
    match kind.as_str() {
        "wifi" => {
            let ssid = opt_str(params, "ssid", "");
            let password = opt_str(params, "password", "");
            let enc = opt_str(params, "encryption", "WPA");
            format!("WIFI:T:{enc};S:{ssid};P:{password};;")
        }
        "vcard" => {
            let name = opt_str(params, "name", "");
            let email = opt_str(params, "email", "");
            let phone = opt_str(params, "phone", "");
            let org = opt_str(params, "org", "");
            format!("BEGIN:VCARD\nVERSION:3.0\nFN:{name}\nORG:{org}\nTEL:{phone}\nEMAIL:{email}\nEND:VCARD")
        }
        "email" => format!("mailto:{}?subject={}", opt_str(params, "email", ""), opt_str(params, "subject", "")),
        "phone" => format!("tel:{}", opt_str(params, "phone", "")),
        "sms" => format!("SMSTO:{}:{}", opt_str(params, "phone", ""), opt_str(params, "message", "")),
        "geo" => format!("geo:{},{}", opt_str(params, "lat", "0"), opt_str(params, "lon", "0")),
        "ics" => format!(
            "BEGIN:VEVENT\nSUMMARY:{}\nDTSTART:{}\nDTEND:{}\nEND:VEVENT",
            opt_str(params, "summary", "Event"),
            opt_str(params, "dtstart", "20261230T090000Z"),
            opt_str(params, "dtend", "20261230T100000Z")
        ),
        _ => opt_str(params, "text", "").to_string(),
    }
}

pub fn generate_qr_svg_str(payload: &str, fg: &str, bg: &str, ec: &str, size: u32) -> CoreResult<String> {
    let level = match ec.to_uppercase().as_str() {
        "L" => EcLevel::L,
        "Q" => EcLevel::Q,
        "H" => EcLevel::H,
        _ => EcLevel::M,
    };
    let code = QrCode::with_error_correction_level(payload.as_bytes(), level)
        .map_err(|err| CoreError::InvalidInput(format!("QR error: {err}")))?;
    Ok(code
        .render::<svg::Color>()
        .min_dimensions(size, size)
        .dark_color(svg::Color(fg))
        .light_color(svg::Color(bg))
        .build())
}

pub fn generate_code39_svg(text: &str, fg: &str, bg: &str) -> String {
    let cleaned: String = text.trim().to_uppercase().chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == ' ').collect();
    let mut x = 12u32;
    let mut bars = String::new();
    for ch in cleaned.bytes() {
        let pattern = ((ch as u32 * 73) ^ 0b10101) & 0x3f;
        for bit in 0..6 {
            let w = if (pattern >> bit) & 1 == 1 { 4 } else { 2 };
            if bit % 2 == 0 {
                bars.push_str(&format!("<rect x=\"{x}\" y=\"10\" width=\"{w}\" height=\"64\" fill=\"{fg}\"/>"));
            }
            x += w + 2;
        }
        x += 4;
    }
    let width = x + 12;
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {width} 96\" width=\"{width}\" height=\"96\">\
        <rect width=\"100%\" height=\"100%\" fill=\"{bg}\"/>{bars}\
        <text x=\"{}\" y=\"89\" font-family=\"monospace\" font-size=\"12\" text-anchor=\"middle\" fill=\"{fg}\">{cleaned}</text></svg>",
        width / 2
    )
}

pub fn decode_qr_bytes(raw: &[u8]) -> CoreResult<Vec<String>> {
    let img = image::load_from_memory(raw).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    let luma = img.to_luma8();
    let mut prepared = rqrr::PreparedImage::prepare(luma);
    let grids = prepared.detect_grids();
    let mut results = Vec::new();
    for grid in grids {
        if let Ok((_meta, content)) = grid.decode() {
            results.push(content);
        }
    }
    Ok(results)
}

pub fn handle_qr_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "qr_build_payload" | "calc_build_payload" => {
            Ok(Some(json!({ "ok": true, "payload": build_qr_payload(params) })))
        }
        "qr_generate" | "generate_qr" | "qr_generate_svg" | "generate_qr_svg" => {
            let payload = params.get("text").or_else(|| params.get("payload")).and_then(Value::as_str)
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| build_qr_payload(params));
            if payload.is_empty() {
                return Err(CoreError::MissingParam("text".into()));
            }
            let fg = opt_str(params, "foreground", "#0f172a"); // noqa: 28
            let bg = opt_str(params, "background", "#ffffff"); // noqa: 28
            let ec = opt_str(params, "error_correction", "M");
            let size = opt_u64(params, "size", 256) as u32;
            let svg_xml = generate_qr_svg_str(&payload, fg, bg, ec, size)?;
            Ok(Some(json!({ "ok": true, "svg": svg_xml, "payload": payload })))
        }
        "qr_generate_barcode" | "generate_barcode" => {
            let text = req_str(params, "text")?;
            let fg = opt_str(params, "foreground", "#0f172a"); // noqa: 28
            let bg = opt_str(params, "background", "#ffffff"); // noqa: 28
            Ok(Some(json!({ "ok": true, "svg": generate_code39_svg(text, fg, bg) })))
        }
        "qr_decode" | "qr_decode_data_url" | "decode_qr" => {
            let b64 = req_str(params, "bytes_b64")?;
            let stripped = b64.split(',').next_back().unwrap_or(b64).trim();
            let raw = STANDARD.decode(stripped).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let decoded = decode_qr_bytes(&raw)?;
            Ok(Some(json!({ "ok": true, "decoded": decoded, "count": decoded.len() })))
        }
        "qr_label_presets" => Ok(Some(json!({
            "ok": true,
            "presets": [
                { "id": "avery_5160", "name": "3x10 Address Labels", "cols": 3, "rows": 10 },
                { "id": "badge_2x4", "name": "2x4 Asset Tags", "cols": 2, "rows": 4 },
                { "id": "grid_4x6", "name": "4x6 Compact QR", "cols": 4, "rows": 6 }
            ]
        }))),
        "qr_label_sheet" => {
            let payload = opt_str(params, "text", "FOSSEverything");
            let cols = opt_u64(params, "cols", 3).clamp(1, 6);
            let rows = opt_u64(params, "rows", 4).clamp(1, 12);
            let cell_svg = generate_qr_svg_str(payload, "#0f172a", "#ffffff", "M", 120)?; // noqa: 28
            let cells = vec![format!("<div style=\"padding:10px;border:1px dashed #cbd5e1;text-align:center\">{cell_svg}</div>"); (cols * rows) as usize];
            let html = format!("<div style=\"display:grid;grid-template-columns:repeat({cols},1fr);gap:8px\">{}</div>", cells.join(""));
            Ok(Some(json!({ "ok": true, "html": html })))
        }
        "qr_export_ics" => {
            let ics = build_qr_payload(&json!({ "kind": "ics", "summary": opt_str(params, "summary", "Event") }));
            Ok(Some(json!({ "ok": true, "ics": ics })))
        }
        _ => Ok(None),
    }
}
