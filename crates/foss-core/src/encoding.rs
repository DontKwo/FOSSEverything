//! Encoding, decoding, cipher, hash, and token inspection algorithms.

use std::fmt::Write as _;

use base64::engine::general_purpose::{STANDARD, URL_SAFE, URL_SAFE_NO_PAD};
use base64::Engine;
use serde_json::{json, Value};
use sha2::{Digest, Sha256, Sha512};

use crate::{req_str, CoreError, CoreResult};

/// Encode UTF-8 text as Base64 (standard or URL-safe).
pub fn base64_encode_text(text: &str, url_safe: bool) -> String {
    if url_safe {
        URL_SAFE.encode(text.as_bytes())
    } else {
        STANDARD.encode(text.as_bytes())
    }
}

/// Decode Base64 text back to UTF-8 (handles missing padding gracefully).
pub fn base64_decode_text(encoded: &str, url_safe: bool) -> CoreResult<String> {
    let cleaned = encoded.trim();
    let bytes = if url_safe {
        URL_SAFE.decode(cleaned).or_else(|_| URL_SAFE_NO_PAD.decode(cleaned))
    } else {
        STANDARD.decode(cleaned)
    }
    .map_err(|err| CoreError::InvalidInput(format!("Invalid Base64 input: {err}")))?;

    String::from_utf8(bytes).map_err(|err| CoreError::InvalidInput(format!("Decoded bytes are not valid UTF-8: {err}")))
}

/// Encode raw bytes as lowercase hex, optionally space-separated by byte.
pub fn hex_encode_bytes(data: &[u8], spaced: bool) -> String {
    if !spaced {
        return hex::encode(data);
    }
    let mut out = String::with_capacity(data.len().saturating_mul(3));
    for (idx, byte_val) in data.iter().enumerate() {
        if idx > 0 {
            out.push(' ');
        }
        let _ = write!(out, "{byte_val:02x}");
    }
    out
}

/// Decode hexadecimal string (ignoring whitespace and optional 0x prefixes).
pub fn hex_decode_text(input: &str) -> CoreResult<String> {
    let cleaned: String = input.split_whitespace().map(|tok| tok.strip_prefix("0x").or_else(|| tok.strip_prefix("0X")).unwrap_or(tok)).collect();
    let bytes = hex::decode(&cleaned).map_err(|err| CoreError::InvalidInput(format!("Invalid hex input: {err}")))?;
    String::from_utf8(bytes).map_err(|err| CoreError::InvalidInput(format!("Decoded hex is not valid UTF-8: {err}")))
}

/// Percent-encode a string following RFC 3986 unreserved characters.
pub fn url_encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for &byte_val in text.as_bytes() {
        let keep = byte_val.is_ascii_alphanumeric() || matches!(byte_val, b'-' | b'_' | b'.' | b'~');
        if keep {
            out.push(byte_val as char);
        } else {
            let _ = write!(out, "%{byte_val:02X}");
        }
    }
    out
}

/// Decode percent-encoded and `+`-spaced URL strings.
pub fn url_decode(input: &str) -> CoreResult<String> {
    let bytes = input.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut idx = 0usize;
    while idx < bytes.len() {
        match bytes[idx] {
            b'+' => {
                out.push(b' ');
                idx += 1;
            }
            b'%' if idx + 2 < bytes.len() => {
                let hi = (bytes[idx + 1] as char).to_digit(16);
                let lo = (bytes[idx + 2] as char).to_digit(16);
                if let (Some(high_nibble), Some(low_nibble)) = (hi, lo) {
                    out.push(((high_nibble << 4) | low_nibble) as u8);
                    idx += 3;
                } else {
                    out.push(bytes[idx]);
                    idx += 1;
                }
            }
            other => {
                out.push(other);
                idx += 1;
            }
        }
    }
    String::from_utf8(out).map_err(|err| CoreError::InvalidInput(format!("Decoded URL is not valid UTF-8: {err}")))
}

/// Escape standard XML/HTML special characters.
pub fn html_encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#x27;"),
            other => out.push(other),
        }
    }
    out
}

/// Escape non-unreserved ASCII/Unicode characters as numeric HTML entities.
pub fn html_encode_numeric(text: &str) -> String {
    let mut out = String::with_capacity(text.len() * 2);
    for ch in text.chars() {
        if ch.is_ascii_alphanumeric() || matches!(ch, ' ' | '-' | '_' | '.') {
            out.push(ch);
        } else {
            let _ = write!(out, "&#{};", ch as u32);
        }
    }
    out
}

/// Unescape common named and numeric (`&#123;`, `&#x7B;`) HTML entities.
pub fn html_decode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp_idx) = rest.find('&') {
        out.push_str(&rest[..amp_idx]);
        let after_amp = &rest[amp_idx..];
        if let Some(semi_idx) = after_amp.find(';') {
            if semi_idx <= 12 {
                let entity = &after_amp[1..semi_idx];
                let decoded: Option<char> = match entity {
                    "amp" => Some('&'),
                    "lt" => Some('<'),
                    "gt" => Some('>'),
                    "quot" => Some('"'),
                    "apos" => Some('\''),
                    "nbsp" => Some('\u{00A0}'),
                    num if num.starts_with("#x") || num.starts_with("#X") => {
                        u32::from_str_radix(&num[2..], 16).ok().and_then(char::from_u32)
                    }
                    num if num.starts_with('#') => num[1..].parse::<u32>().ok().and_then(char::from_u32),
                    _ => None,
                };
                if let Some(ch) = decoded {
                    out.push(ch);
                    rest = &after_amp[semi_idx + 1..];
                    continue;
                }
            }
        }
        out.push('&');
        rest = &rest[amp_idx + 1..];
    }
    out.push_str(rest);
    out
}

/// Encode bytes as 8-bit binary strings.
pub fn binary_encode_bytes(data: &[u8], spaced: bool) -> String {
    let mut out = String::with_capacity(data.len().saturating_mul(9));
    for (idx, byte_val) in data.iter().enumerate() {
        if spaced && idx > 0 {
            out.push(' ');
        }
        let _ = write!(out, "{byte_val:08b}");
    }
    out
}

/// Decode space-delimited or continuous 8-bit binary strings into UTF-8 text.
pub fn binary_decode_text(input: &str) -> CoreResult<String> {
    let compact: String = input.chars().filter(|ch| !ch.is_whitespace()).collect();
    if compact.len() % 8 != 0 {
        return Err(CoreError::InvalidInput(
            "Binary input length must be a multiple of 8 bits".into(),
        ));
    }
    let mut bytes = Vec::with_capacity(compact.len() / 8);
    for chunk in compact.as_bytes().chunks(8) {
        let bit_str = std::str::from_utf8(chunk).map_err(|err| CoreError::InvalidInput(format!("Invalid binary chunk: {err}")))?;
        let octet_val = u8::from_str_radix(bit_str, 2).map_err(|_| CoreError::InvalidInput(format!("Invalid binary octet '{bit_str}'")))?;
        bytes.push(octet_val);
    }
    String::from_utf8(bytes).map_err(|err| CoreError::InvalidInput(format!("Decoded binary is not valid UTF-8: {err}")))
}

/// Compute SHA-256 and SHA-512 hex digests for UTF-8 text.
pub fn hash_text(text: &str) -> Value {
    let mut s256 = Sha256::new();
    s256.update(text.as_bytes());
    let mut s512 = Sha512::new();
    s512.update(text.as_bytes());
    json!({
        "sha256": hex::encode(s256.finalize()),
        "sha512": hex::encode(s512.finalize()),
    })
}

/// Apply Caesar/ROT cipher shift to ASCII letters.
pub fn caesar_shift(text: &str, shift: i32) -> String {
    let norm = ((shift % 26) + 26) % 26;
    text.chars()
        .map(|ch| {
            if ch.is_ascii_lowercase() {
                let offset = (ch as i32 - b'a' as i32 + norm) % 26;
                (b'a' as i32 + offset) as u8 as char
            } else if ch.is_ascii_uppercase() {
                let offset = (ch as i32 - b'A' as i32 + norm) % 26;
                (b'A' as i32 + offset) as u8 as char
            } else {
                ch
            }
        })
        .collect()
}

/// Decode unverified JWT header and claims JSON segments safely without secret verification.
pub fn decode_jwt(token: &str) -> CoreResult<Value> {
    let parts: Vec<&str> = token.trim().split('.').collect();
    if parts.len() < 2 || parts.len() > 3 {
        return Err(CoreError::InvalidInput(
            "JWT must contain header.payload[.signature] segments".into(),
        ));
    }
    let header_raw = base64_decode_text(parts[0], true)?;
    let payload_raw = base64_decode_text(parts[1], true)?;
    let header: Value = serde_json::from_str(&header_raw).map_err(|err| CoreError::InvalidInput(format!("JWT header is not JSON: {err}")))?;
    let payload: Value = serde_json::from_str(&payload_raw).map_err(|err| CoreError::InvalidInput(format!("JWT payload is not JSON: {err}")))?;
    Ok(json!({
        "header": header,
        "payload": payload,
        "has_signature": parts.len() == 3 && !parts[2].is_empty(),
    }))
}

/// Handle all stateless encoding API methods.
pub fn handle_encoding_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    let response = match method {
        "encoding_transform" => {
            let text = req_str(params, "text")?;
            let kind = req_str(params, "method")?.to_ascii_lowercase();
            let dir = req_str(params, "direction")?.to_ascii_lowercase();
            let spaced = params.get("spaced").and_then(Value::as_bool).unwrap_or(true);
            let output = match (kind.as_str(), dir.as_str()) {
                ("base64", "encode") => base64_encode_text(text, false),
                ("base64", "decode") => base64_decode_text(text, false)?,
                ("hex", "encode") => hex_encode_bytes(text.as_bytes(), false),
                ("hex", "decode") => hex_decode_text(text)?,
                ("url", "encode") => url_encode(text),
                ("url", "decode") => url_decode(text)?,
                ("html", "encode") => html_encode(text),
                ("html", "decode") => html_decode(text),
                ("html_numeric", "encode") => html_encode_numeric(text),
                ("html_numeric", "decode") => html_decode(text),
                ("binary", "encode") => binary_encode_bytes(text.as_bytes(), spaced),
                ("binary", "decode") => binary_decode_text(text)?,
                ("rot13", _) => caesar_shift(text, 13),
                _ => return Err(CoreError::InvalidInput(format!("Unsupported encoding method: {kind}"))),
            };
            json!({ "ok": true, "result": output })
        }
        "encoding_base64_encode_text" => {
            let text = req_str(params, "text")?;
            let url_safe = params.get("url_safe").and_then(Value::as_bool).unwrap_or(false);
            json!({ "ok": true, "result": base64_encode_text(text, url_safe) })
        }
        "encoding_base64_decode_text" => {
            let text = req_str(params, "text")?;
            let url_safe = params.get("url_safe").and_then(Value::as_bool).unwrap_or(false);
            json!({ "ok": true, "result": base64_decode_text(text, url_safe)? })
        }
        "encoding_hex_encode_text" => {
            let text = req_str(params, "text")?;
            let spaced = params.get("spaced").and_then(Value::as_bool).unwrap_or(false);
            json!({ "ok": true, "result": hex_encode_bytes(text.as_bytes(), spaced) })
        }
        "encoding_hex_decode_text" => {
            let text = req_str(params, "text")?;
            json!({ "ok": true, "result": hex_decode_text(text)? })
        }
        "encoding_url_encode" => {
            let text = req_str(params, "text")?;
            json!({ "ok": true, "result": url_encode(text) })
        }
        "encoding_url_decode" => {
            let text = req_str(params, "text")?;
            json!({ "ok": true, "result": url_decode(text)? })
        }
        "encoding_html_encode" => {
            let text = req_str(params, "text")?;
            let numeric = params.get("numeric").and_then(Value::as_bool).unwrap_or(false);
            let out = if numeric { html_encode_numeric(text) } else { html_encode(text) };
            json!({ "ok": true, "result": out })
        }
        "encoding_html_decode" => {
            let text = req_str(params, "text")?;
            json!({ "ok": true, "result": html_decode(text) })
        }
        "encoding_binary_text" => {
            let text = req_str(params, "text")?;
            let decode = params.get("decode").and_then(Value::as_bool).unwrap_or(false);
            let spaced = params.get("spaced").and_then(Value::as_bool).unwrap_or(true);
            let out = if decode {
                binary_decode_text(text)?
            } else {
                binary_encode_bytes(text.as_bytes(), spaced)
            };
            json!({ "ok": true, "result": out })
        }
        "encoding_hash_text" => {
            let text = req_str(params, "text")?;
            let hashes = hash_text(text);
            json!({
                "ok": true,
                "sha256": hashes["sha256"],
                "sha512": hashes["sha512"],
            })
        }
        "encoding_caesar" => {
            let text = req_str(params, "text")?;
            let shift = params.get("shift").and_then(Value::as_i64).unwrap_or(13) as i32;
            json!({ "ok": true, "result": caesar_shift(text, shift) })
        }
        "encoding_jwt_decode" => {
            let token = params
                .get("token")
                .or_else(|| params.get("text"))
                .and_then(Value::as_str)
                .ok_or_else(|| CoreError::MissingParam("token".into()))?;
            let decoded = decode_jwt(token)?;
            json!({
                "ok": true,
                "header": decoded["header"],
                "payload": decoded["payload"],
                "has_signature": decoded["has_signature"],
            })
        }
        _ => return Ok(None),
    };
    Ok(Some(response))
}
