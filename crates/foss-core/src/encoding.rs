use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use serde_json::{json, Value};
use sha2::{Digest, Sha256, Sha512};

use crate::{opt_bool, opt_str, req_str, CoreError, CoreResult};

const BASE32_ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

pub fn encode_base32(input: &[u8]) -> String {
    let mut out = String::new();
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for &byte in input {
        buf = (buf << 8) | u32::from(byte);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            out.push(BASE32_ALPHABET[((buf >> bits) & 0x1f) as usize] as char);
        }
    }
    if bits > 0 {
        out.push(BASE32_ALPHABET[((buf << (5 - bits)) & 0x1f) as usize] as char);
    }
    while !out.len().is_multiple_of(8) {
        out.push('=');
    }
    out
}

pub fn decode_base32(input: &str) -> CoreResult<Vec<u8>> {
    let cleaned = input.trim().trim_end_matches('=').to_ascii_uppercase();
    let mut out = Vec::with_capacity(cleaned.len() * 5 / 8);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for ch in cleaned.bytes() {
        if ch.is_ascii_whitespace() {
            continue;
        }
        let quintet = match ch {
            b'A'..=b'Z' => ch - b'A',
            b'2'..=b'7' => ch - b'2' + 26,
            _ => return Err(CoreError::InvalidInput(format!("Invalid Base32 char: {}", ch as char))),
        };
        buf = (buf << 5) | u32::from(quintet);
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    Ok(out)
}

pub fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

pub fn url_decode(input: &str) -> CoreResult<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut idx = 0;
    while idx < bytes.len() {
        if bytes[idx] == b'%' && idx + 2 < bytes.len() {
            let hex_pair = std::str::from_utf8(&bytes[idx + 1..idx + 3]).map_err(|err| CoreError::InvalidInput(err.to_string()))?;
            let byte_val = u8::from_str_radix(hex_pair, 16).map_err(|err| CoreError::InvalidInput(format!("Invalid percent sequence: {err}")))?;
            out.push(byte_val);
            idx += 3;
        } else if bytes[idx] == b'+' {
            out.push(b' ');
            idx += 1;
        } else {
            out.push(bytes[idx]);
            idx += 1;
        }
    }
    String::from_utf8(out).map_err(|err| CoreError::InvalidInput(format!("Invalid UTF-8: {err}")))
}

pub fn html_encode(input: &str, numeric: bool) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        if numeric {
            if ch.is_ascii_alphanumeric() || ch == ' ' {
                out.push(ch);
            } else {
                out.push_str(&format!("&#{};", ch as u32));
            }
        } else {
            match ch {
                '&' => out.push_str("&amp;"),
                '<' => out.push_str("&lt;"),
                '>' => out.push_str("&gt;"),
                '"' => out.push_str("&quot;"),
                '\'' => out.push_str("&#39;"),
                _ => out.push(ch),
            }
        }
    }
    out
}

pub fn html_decode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after = &rest[amp..];
        if let Some(semi) = after.find(';') {
            let entity = &after[1..semi];
            let decoded = match entity {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" | "#39" | "#x27" => Some('\''),
                "nbsp" => Some(' '),
                _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                    u32::from_str_radix(&entity[2..], 16).ok().and_then(char::from_u32)
                }
                _ if entity.starts_with('#') => entity[1..].parse::<u32>().ok().and_then(char::from_u32),
                _ => None,
            };
            if let Some(ch) = decoded {
                out.push(ch);
                rest = &after[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = &rest[amp + 1..];
    }
    out.push_str(rest);
    out
}

pub fn caesar_cipher(input: &str, shift: i32) -> String {
    let normalized = shift.rem_euclid(26) as u8;
    input
        .chars()
        .map(|ch| {
            if ch.is_ascii_lowercase() {
                ((ch as u8 - b'a' + normalized) % 26 + b'a') as char
            } else if ch.is_ascii_uppercase() {
                ((ch as u8 - b'A' + normalized) % 26 + b'A') as char
            } else {
                ch
            }
        })
        .collect()
}

pub fn morse_encode(input: &str) -> String {
    const TABLE: &[(char, &str)] = &[
        ('A', ".-"), ('B', "-..."), ('C', "-.-."), ('D', "-.."), ('E', "."),
        ('F', "..-."), ('G', "--."), ('H', "...."), ('I', ".."), ('J', ".---"),
        ('K', "-.-"), ('L', ".-.."), ('M', "--"), ('N', "-."), ('O', "---"),
        ('P', ".--."), ('Q', "--.-"), ('R', ".-."), ('S', "..."), ('T', "-"),
        ('U', "..-"), ('V', "...-"), ('W', ".--"), ('X', "-..-"), ('Y', "-.--"),
        ('Z', "--.."), ('0', "-----"), ('1', ".----"), ('2', "..---"),
        ('3', "...--"), ('4', "....-"), ('5', "....."), ('6', "-...."),
        ('7', "--..."), ('8', "---.."), ('9', "----."),
    ];
    let mut tokens = Vec::new();
    for ch in input.to_ascii_uppercase().chars() {
        if ch == ' ' {
            tokens.push("/".to_string());
        } else if let Some((_, code)) = TABLE.iter().find(|(k, _)| *k == ch) {
            tokens.push((*code).to_string());
        }
    }
    tokens.join(" ")
}

pub fn morse_decode(input: &str) -> String {
    const TABLE: &[(char, &str)] = &[
        ('A', ".-"), ('B', "-..."), ('C', "-.-."), ('D', "-.."), ('E', "."),
        ('F', "..-."), ('G', "--."), ('H', "...."), ('I', ".."), ('J', ".---"),
        ('K', "-.-"), ('L', ".-.."), ('M', "--"), ('N', "-."), ('O', "---"),
        ('P', ".--."), ('Q', "--.-"), ('R', ".-."), ('S', "..."), ('T', "-"),
        ('U', "..-"), ('V', "...-"), ('W', ".--"), ('X', "-..-"), ('Y', "-.--"),
        ('Z', "--.."), ('0', "-----"), ('1', ".----"), ('2', "..---"),
        ('3', "...--"), ('4', "....-"), ('5', "....."), ('6', "-...."),
        ('7', "--..."), ('8', "---.."), ('9', "----."),
    ];
    let mut out = String::new();
    for tok in input.split_whitespace() {
        if tok == "/" {
            out.push(' ');
        } else if let Some((ch, _)) = TABLE.iter().find(|(_, code)| *code == tok) {
            out.push(*ch);
        }
    }
    out
}

fn binary_encode_bytes(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:08b}")).collect::<Vec<_>>().join(" ")
}

fn binary_decode_bytes(text: &str) -> CoreResult<Vec<u8>> {
    let cleaned: String = text.chars().filter(|c| !c.is_whitespace()).collect();
    if cleaned.is_empty() {
        return Ok(Vec::new());
    }
    if !cleaned.len().is_multiple_of(8) {
        return Err(CoreError::InvalidInput("Binary input length must be a multiple of 8 bits".into()));
    }
    let mut out = Vec::with_capacity(cleaned.len() / 8);
    for chunk in cleaned.as_bytes().chunks(8) {
        let bits = std::str::from_utf8(chunk).map_err(|err| CoreError::InvalidInput(err.to_string()))?;
        let byte_val = u8::from_str_radix(bits, 2).map_err(|err| CoreError::InvalidInput(format!("Invalid binary sequence: {err}")))?;
        out.push(byte_val);
    }
    Ok(out)
}

fn decode_hex_bytes(text: &str) -> CoreResult<Vec<u8>> {
    let compact: String = text.chars().filter(|c| !c.is_whitespace()).collect();
    let trimmed = compact.strip_prefix("0x").or_else(|| compact.strip_prefix("0X")).unwrap_or(&compact);
    hex::decode(trimmed).map_err(|err| CoreError::InvalidInput(format!("Invalid hex: {err}")))
}

fn jwt_decode(token: &str) -> CoreResult<Value> {
    let parts: Vec<&str> = token.trim().split('.').collect();
    if parts.len() < 2 || parts.len() > 3 {
        return Err(CoreError::InvalidInput("JWT must have 2 or 3 dot-separated segments".into()));
    }
    let hdr_bytes = URL_SAFE_NO_PAD
        .decode(parts[0])
        .map_err(|err| CoreError::InvalidInput(format!("Invalid JWT header base64url: {err}")))?;
    let pay_bytes = URL_SAFE_NO_PAD
        .decode(parts[1])
        .map_err(|err| CoreError::InvalidInput(format!("Invalid JWT payload base64url: {err}")))?;
    let header: Value = serde_json::from_slice(&hdr_bytes)
        .map_err(|err| CoreError::InvalidInput(format!("Invalid JWT header JSON: {err}")))?;
    let payload: Value = serde_json::from_slice(&pay_bytes)
        .map_err(|err| CoreError::InvalidInput(format!("Invalid JWT payload JSON: {err}")))?;
    Ok(json!({
        "ok": true,
        "header": header,
        "payload": payload,
        "signature": parts.get(2).copied().unwrap_or("")
    }))
}

pub fn handle_encoding_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "encoding_base64_encode_text" => {
            let text = req_str(params, "text")?;
            let url_safe = opt_bool(params, "url_safe", false);
            let res = if url_safe {
                URL_SAFE_NO_PAD.encode(text.as_bytes())
            } else {
                STANDARD.encode(text.as_bytes())
            };
            Ok(Some(json!({ "ok": true, "result": res, "bytes": text.len() })))
        }
        "encoding_base64_decode_text" => {
            let text = req_str(params, "text")?.trim();
            let bytes = STANDARD
                .decode(text)
                .or_else(|_| URL_SAFE_NO_PAD.decode(text))
                .map_err(|err| CoreError::InvalidInput(format!("Invalid Base64: {err}")))?;
            let decoded = String::from_utf8(bytes)
                .map_err(|err| CoreError::InvalidInput(format!("Decoded bytes are not UTF-8: {err}")))?;
            Ok(Some(json!({ "ok": true, "result": decoded })))
        }
        "encoding_base64_encode_file" => {
            let data_b64 = req_str(params, "bytes_b64")?;
            let raw = STANDARD
                .decode(data_b64.trim())
                .map_err(|err| CoreError::InvalidInput(format!("Invalid input base64: {err}")))?;
            let res = STANDARD.encode(&raw);
            Ok(Some(json!({ "ok": true, "result": res, "bytes": raw.len() })))
        }
        "encoding_base64_decode_to_file" => {
            let text = req_str(params, "text")?.trim();
            let bytes = STANDARD
                .decode(text)
                .or_else(|_| URL_SAFE_NO_PAD.decode(text))
                .map_err(|err| CoreError::InvalidInput(format!("Invalid Base64: {err}")))?;
            Ok(Some(json!({ "ok": true, "bytes_b64": STANDARD.encode(&bytes), "size": bytes.len() })))
        }
        "encoding_hex_encode_text" => {
            let text = req_str(params, "text")?;
            let upper = opt_bool(params, "uppercase", false);
            let encoded = if upper { hex::encode_upper(text.as_bytes()) } else { hex::encode(text.as_bytes()) };
            Ok(Some(json!({ "ok": true, "result": encoded })))
        }
        "encoding_hex_decode_text" => {
            let bytes = decode_hex_bytes(req_str(params, "text")?)?;
            let decoded = String::from_utf8(bytes)
                .map_err(|err| CoreError::InvalidInput(format!("Decoded bytes are not UTF-8: {err}")))?;
            Ok(Some(json!({ "ok": true, "result": decoded })))
        }
        "encoding_hex_encode_file" => {
            let raw = STANDARD
                .decode(req_str(params, "bytes_b64")?.trim())
                .map_err(|err| CoreError::InvalidInput(err.to_string()))?;
            Ok(Some(json!({ "ok": true, "result": hex::encode(&raw), "bytes": raw.len() })))
        }
        "encoding_hex_decode_to_file" => {
            let bytes = decode_hex_bytes(req_str(params, "text")?)?;
            Ok(Some(json!({ "ok": true, "bytes_b64": STANDARD.encode(&bytes), "size": bytes.len() })))
        }
        "encoding_binary_encode_text" | "encoding_binary_text" => {
            let text = req_str(params, "text")?;
            Ok(Some(json!({ "ok": true, "result": binary_encode_bytes(text.as_bytes()) })))
        }
        "encoding_binary_decode_text" => {
            let bytes = binary_decode_bytes(req_str(params, "text")?)?;
            let decoded = String::from_utf8(bytes)
                .map_err(|err| CoreError::InvalidInput(format!("Invalid UTF-8: {err}")))?;
            Ok(Some(json!({ "ok": true, "result": decoded })))
        }
        "encoding_binary_encode_file" => {
            let raw = STANDARD
                .decode(req_str(params, "bytes_b64")?.trim())
                .map_err(|err| CoreError::InvalidInput(err.to_string()))?;
            Ok(Some(json!({ "ok": true, "result": binary_encode_bytes(&raw), "bytes": raw.len() })))
        }
        "encoding_binary_decode_to_file" => {
            let bytes = binary_decode_bytes(req_str(params, "text")?)?;
            Ok(Some(json!({ "ok": true, "bytes_b64": STANDARD.encode(&bytes), "size": bytes.len() })))
        }
        "encoding_url_encode" => {
            Ok(Some(json!({ "ok": true, "result": url_encode(req_str(params, "text")?) })))
        }
        "encoding_url_decode" => {
            Ok(Some(json!({ "ok": true, "result": url_decode(req_str(params, "text")?)? })))
        }
        "encoding_html_encode" => {
            Ok(Some(json!({ "ok": true, "result": html_encode(req_str(params, "text")?, false) })))
        }
        "encoding_html_encode_numeric" => {
            Ok(Some(json!({ "ok": true, "result": html_encode(req_str(params, "text")?, true) })))
        }
        "encoding_html_decode" => {
            Ok(Some(json!({ "ok": true, "result": html_decode(req_str(params, "text")?) })))
        }
        "encoding_jwt_decode" => {
            let token = params.get("token").or_else(|| params.get("text")).and_then(Value::as_str)
                .ok_or_else(|| CoreError::MissingParam("token".into()))?;
            Ok(Some(jwt_decode(token)?))
        }
        "encoding_hash" => {
            let text = req_str(params, "text")?;
            let sha256 = hex::encode(Sha256::digest(text.as_bytes()));
            let sha512 = hex::encode(Sha512::digest(text.as_bytes()));
            Ok(Some(json!({ "ok": true, "sha256": sha256, "sha512": sha512 })))
        }
        "encoding_transform" => {
            let text = req_str(params, "text")?;
            let kind = opt_str(params, "kind", opt_str(params, "mode", "base64")).to_lowercase();
            let dir = opt_str(params, "direction", "encode").to_lowercase();
            let decode = dir == "decode";
            let result = match kind.as_str() {
                "base64" => {
                    if decode {
                        let bytes = STANDARD.decode(text.trim())
                            .or_else(|_| URL_SAFE_NO_PAD.decode(text.trim()))
                            .map_err(|err| CoreError::InvalidInput(err.to_string()))?;
                        String::from_utf8(bytes).map_err(|err| CoreError::InvalidInput(err.to_string()))?
                    } else {
                        STANDARD.encode(text.as_bytes())
                    }
                }
                "base32" => {
                    if decode {
                        String::from_utf8(decode_base32(text)?).map_err(|err| CoreError::InvalidInput(err.to_string()))?
                    } else {
                        encode_base32(text.as_bytes())
                    }
                }
                "hex" => {
                    if decode {
                        String::from_utf8(decode_hex_bytes(text)?).map_err(|err| CoreError::InvalidInput(err.to_string()))?
                    } else {
                        hex::encode(text.as_bytes())
                    }
                }
                "url" => if decode { url_decode(text)? } else { url_encode(text) },
                "html" => if decode { html_decode(text) } else { html_encode(text, false) },
                "html_numeric" => if decode { html_decode(text) } else { html_encode(text, true) },
                "binary" => {
                    if decode {
                        String::from_utf8(binary_decode_bytes(text)?).map_err(|err| CoreError::InvalidInput(err.to_string()))?
                    } else {
                        binary_encode_bytes(text.as_bytes())
                    }
                }
                "rot13" => caesar_cipher(text, 13),
                "caesar" => {
                    let shift = params.get("shift").and_then(Value::as_i64).unwrap_or(3).rem_euclid(26) as i32;
                    caesar_cipher(text, if decode { 26 - shift } else { shift })
                }
                "morse" => if decode { morse_decode(text) } else { morse_encode(text) },
                "jwt" => return Ok(Some(jwt_decode(text)?)),
                "sha256" => hex::encode(Sha256::digest(text.as_bytes())),
                "sha512" => hex::encode(Sha512::digest(text.as_bytes())),
                other => return Err(CoreError::InvalidInput(format!("Unsupported encoding kind: {other}"))),
            };
            Ok(Some(json!({ "ok": true, "result": result })))
        }
        _ => Ok(None),
    }
}
