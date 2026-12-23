//! Pure-Rust Archive (ZIP/TAR/TAR.GZ) and Metadata (PNG/JPEG/OOXML) engines working identically on bytes (WASM) and files (Desktop).

use std::collections::BTreeMap;
use std::io::{Cursor, Read, Write};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::{req_str, CoreError, CoreResult};

pub fn compute_sha256_hex(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex::encode(hasher.finalize())
}

/// Inspect archive members (`zip`, `tar`, `tar.gz` / `tgz`) from raw bytes cleanly.
pub fn inspect_archive_bytes(bytes: &[u8], hint_name: &str) -> CoreResult<Vec<Value>> {
    let lower = hint_name.to_ascii_lowercase();
    if lower.ends_with(".zip") || bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(b"PK\x05\x06") {
        let reader = Cursor::new(bytes);
        let mut zip = ZipArchive::new(reader)
            .map_err(|e| CoreError::InvalidInput(format!("Invalid ZIP archive: {e}")))?;
        let mut out = Vec::with_capacity(zip.len());
        for idx in 0..zip.len() {
            let entry = zip
                .by_index(idx)
                .map_err(|err| CoreError::InvalidInput(format!("Corrupt ZIP member #{idx}: {err}")))?;
            out.push(json!({
                "name": entry.name(),
                "size": entry.size(),
                "compressed_size": entry.compressed_size(),
                "is_dir": entry.is_dir(),
                "crc32": format!("{:08x}", entry.crc32()),
            }));
        }
        return Ok(out);
    }

    if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") || bytes.starts_with(&[0x1F, 0x8B]) {
        let gz = GzDecoder::new(Cursor::new(bytes));
        let mut ar = tar::Archive::new(gz);
        return read_tar_entries(&mut ar);
    }

    let mut ar = tar::Archive::new(Cursor::new(bytes));
    read_tar_entries(&mut ar)
}

fn read_tar_entries<R: Read>(ar: &mut tar::Archive<R>) -> CoreResult<Vec<Value>> {
    let mut out = Vec::new();
    let entries = ar
        .entries()
        .map_err(|e| CoreError::InvalidInput(format!("Invalid TAR stream: {e}")))?;
    for entry_res in entries {
        let entry = entry_res
            .map_err(|e| CoreError::InvalidInput(format!("Corrupt TAR entry: {e}")))?;
        let path_str = entry
            .path()
            .map(|entry_path| entry_path.to_string_lossy().into_owned())
            .unwrap_or_else(|_| "unknown".to_string());
        let size = entry.header().size().unwrap_or(0);
        let is_dir = entry.header().entry_type().is_dir();
        out.push(json!({
            "name": path_str,
            "size": size,
            "compressed_size": size,
            "is_dir": is_dir,
        }));
    }
    Ok(out)
}

/// Create an in-memory ZIP or TAR.GZ archive from `{ name, data_base64 }` items.
pub fn create_archive_bytes(items: &[(&str, &[u8])], fmt: &str, level: i64) -> CoreResult<Vec<u8>> {
    let norm = fmt.trim().to_ascii_lowercase();
    if norm == "tar.gz" || norm == "tgz" {
        let mut gz = GzEncoder::new(Vec::new(), Compression::new(level.clamp(0, 9) as u32));
        {
            let mut builder = tar::Builder::new(&mut gz);
            for (name, data) in items {
                let safe_name = name.trim_start_matches(['/', '\\']).replace('\\', "/");
                if safe_name.contains("..") {
                    return Err(CoreError::InvalidInput(format!("Unsafe archive member path '{name}'")));
                }
                let mut hdr = tar::Header::new_gnu();
                hdr.set_size(data.len() as u64);
                hdr.set_mode(0o644);
                hdr.set_cksum();
                builder
                    .append_data(&mut hdr, safe_name, Cursor::new(data))
                    .map_err(|e| CoreError::InvalidInput(format!("TAR append failed: {e}")))?;
            }
            builder
                .finish()
                .map_err(|e| CoreError::InvalidInput(format!("TAR finish failed: {e}")))?;
        }
        return gz
            .finish()
            .map_err(|e| CoreError::InvalidInput(format!("Gzip finish failed: {e}")));
    }

    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let method = if level <= 0 {
        CompressionMethod::Stored
    } else {
        CompressionMethod::Deflated
    };
    let opts = SimpleFileOptions::default().compression_method(method);
    for (name, data) in items {
        let safe_name = name.trim_start_matches(['/', '\\']).replace('\\', "/");
        if safe_name.contains("..") {
            return Err(CoreError::InvalidInput(format!("Unsafe archive member path '{name}'")));
        }
        writer
            .start_file(safe_name, opts)
            .map_err(|e| CoreError::InvalidInput(format!("ZIP start_file failed: {e}")))?;
        writer
            .write_all(data)
            .map_err(|e| CoreError::InvalidInput(format!("ZIP write failed: {e}")))?;
    }
    let cursor = writer
        .finish()
        .map_err(|e| CoreError::InvalidInput(format!("ZIP finish failed: {e}")))?;
    Ok(cursor.into_inner())
}

// Pure-Rust PNG, JPEG, and ZIP/OOXML metadata inspection and scrubbing.

const PNG_SIG: &[u8; 8] = b"\x89PNG\r\n\x1a\n";

fn inspect_png_chunks(bytes: &[u8]) -> BTreeMap<String, String> {
    let mut meta = BTreeMap::new();
    meta.insert("format".into(), "PNG".into());
    if !bytes.starts_with(PNG_SIG) {
        return meta;
    }
    let mut pos = 8usize;
    while pos + 12 <= bytes.len() {
        let len = u32::from_be_bytes([bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]]) as usize;
        let kind = String::from_utf8_lossy(&bytes[pos + 4..pos + 8]).into_owned();
        if pos + 12 + len > bytes.len() {
            break;
        }
        let payload = &bytes[pos + 8..pos + 8 + len];
        if kind == "IHDR" && len >= 8 {
            let width_px = u32::from_be_bytes([payload[0], payload[1], payload[2], payload[3]]);
            let height_px = u32::from_be_bytes([payload[4], payload[5], payload[6], payload[7]]);
            meta.insert("dimensions".into(), format!("{width_px} x {height_px}"));
        } else if matches!(kind.as_str(), "tEXt" | "iTXt" | "zTXt" | "eXIf" | "tIME") {
            let preview = if kind == "tEXt" {
                let text = String::from_utf8_lossy(payload).replace('\0', ": ");
                text.chars().take(120).collect()
            } else {
                format!("{len} bytes ({kind} chunk)")
            };
            meta.insert(format!("png:{kind}"), preview);
        }
        pos += 12 + len;
    }
    meta
}

fn strip_png_bytes(bytes: &[u8]) -> CoreResult<(Vec<u8>, usize)> {
    if !bytes.starts_with(PNG_SIG) {
        return Err(CoreError::InvalidInput("Not a valid PNG byte stream".into()));
    }
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(PNG_SIG);
    let mut pos = 8usize;
    let mut removed = 0usize;
    while pos + 12 <= bytes.len() {
        let len = u32::from_be_bytes([bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]]) as usize;
        let kind = &bytes[pos + 4..pos + 8];
        if pos + 12 + len > bytes.len() {
            break;
        }
        let strip = matches!(kind, b"tEXt" | b"zTXt" | b"iTXt" | b"eXIf" | b"tIME" | b"pHYs");
        if strip {
            removed += 1;
        } else {
            out.extend_from_slice(&bytes[pos..pos + 12 + len]);
        }
        pos += 12 + len;
    }
    Ok((out, removed))
}

fn inspect_jpeg_segments(bytes: &[u8]) -> BTreeMap<String, String> {
    let mut meta = BTreeMap::new();
    meta.insert("format".into(), "JPEG".into());
    if !bytes.starts_with(&[0xFF, 0xD8]) {
        return meta;
    }
    let mut pos = 2usize;
    while pos + 4 <= bytes.len() {
        if bytes[pos] != 0xFF {
            break;
        }
        let marker = bytes[pos + 1];
        if marker == 0xD9 || marker == 0xDA {
            break; // EOI or SOS (scan entropy data starts here)
        }
        if matches!(marker, 0xD8 | 0x01 | 0xD0..=0xD7) {
            pos += 2;
            continue;
        }
        let seg_len = u16::from_be_bytes([bytes[pos + 2], bytes[pos + 3]]) as usize;
        if seg_len < 2 || pos + 2 + seg_len > bytes.len() {
            break;
        }
        let body = &bytes[pos + 4..pos + 2 + seg_len];
        match marker {
            0xE1 => {
                let kind = if body.starts_with(b"Exif") {
                    "APP1 (EXIF)"
                } else if body.starts_with(b"http://ns.adobe.com/xap") {
                    "APP1 (XMP)"
                } else {
                    "APP1"
                };
                meta.insert(kind.into(), format!("{seg_len} bytes"));
            }
            0xED => {
                meta.insert("APP13 (IPTC)".into(), format!("{seg_len} bytes"));
            }
            0xFE => {
                let txt: String = String::from_utf8_lossy(body).chars().take(120).collect();
                meta.insert("Comment (COM)".into(), txt);
            }
            _ => {}
        }
        pos += 2 + seg_len;
    }
    meta
}

fn strip_jpeg_bytes(bytes: &[u8]) -> CoreResult<(Vec<u8>, usize)> {
    if !bytes.starts_with(&[0xFF, 0xD8]) {
        return Err(CoreError::InvalidInput("Not a valid JPEG byte stream".into()));
    }
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(&[0xFF, 0xD8]);
    let mut pos = 2usize;
    let mut removed = 0usize;
    while pos + 2 <= bytes.len() {
        if bytes[pos] != 0xFF {
            out.extend_from_slice(&bytes[pos..]);
            break;
        }
        let marker = bytes[pos + 1];
        if marker == 0xDA || marker == 0xD9 {
            out.extend_from_slice(&bytes[pos..]);
            break;
        }
        if matches!(marker, 0xD8 | 0x01 | 0xD0..=0xD7) {
            out.extend_from_slice(&bytes[pos..pos + 2]);
            pos += 2;
            continue;
        }
        if pos + 4 > bytes.len() {
            break;
        }
        let seg_len = u16::from_be_bytes([bytes[pos + 2], bytes[pos + 3]]) as usize;
        if seg_len < 2 || pos + 2 + seg_len > bytes.len() {
            out.extend_from_slice(&bytes[pos..]);
            break;
        }
        let is_meta = matches!(marker, 0xE1..=0xEF | 0xFE);
        if is_meta {
            removed += 1;
        } else {
            out.extend_from_slice(&bytes[pos..pos + 2 + seg_len]);
        }
        pos += 2 + seg_len;
    }
    Ok((out, removed))
}

fn strip_ooxml_zip_bytes(bytes: &[u8]) -> CoreResult<(Vec<u8>, usize)> {
    let mut archive = ZipArchive::new(Cursor::new(bytes))
        .map_err(|e| CoreError::InvalidInput(format!("Invalid OOXML ZIP: {e}")))?;
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut removed = 0usize;

    for idx in 0..archive.len() {
        let mut entry = archive
            .by_index(idx)
            .map_err(|err| CoreError::InvalidInput(format!("ZIP member error: {err}")))?;
        let name = entry.name().to_string();
        if entry.is_dir() {
            continue;
        }
        if name.starts_with("docProps/") || name.starts_with("customXml/") {
            removed += 1;
            continue;
        }
        let mut buf = Vec::new();
        entry
            .read_to_end(&mut buf)
            .map_err(|e| CoreError::InvalidInput(format!("Read error: {e}")))?;
        writer
            .start_file(name, opts)
            .map_err(|e| CoreError::InvalidInput(format!("Write start error: {e}")))?;
        writer
            .write_all(&buf)
            .map_err(|e| CoreError::InvalidInput(format!("Write body error: {e}")))?;
    }
    let clean = writer
        .finish()
        .map_err(|e| CoreError::InvalidInput(format!("ZIP finish error: {e}")))?;
    Ok((clean.into_inner(), removed))
}

/// Handle byte-level Archive and Metadata methods cleanly for WASM & Desktop.
pub fn handle_archive_meta_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    let res = match method {
        "archive_presets" => {
            json!({
                "ok": true,
                "presets": [
                    {"id": "zip_store", "name": "zip_store", "format": "zip", "level": 0, "description": "Store without compression"},
                    {"id": "zip_balanced", "name": "zip_balanced", "format": "zip", "level": 6, "description": "Standard balanced compression"},
                    {"id": "zip_maximum", "name": "zip_maximum", "format": "zip", "level": 9, "description": "Maximum compression level"}
                ]
            })
        }
        "archive_list_bytes" => {
            let b64 = req_str(params, "bytes_base64")?;
            let hint = params.get("filename").and_then(Value::as_str).unwrap_or("archive.zip");
            let bytes = STANDARD
                .decode(b64.trim())
                .map_err(|e| CoreError::InvalidInput(format!("Invalid base64 bytes: {e}")))?;
            let entries = inspect_archive_bytes(&bytes, hint)?;
            let sha = compute_sha256_hex(&bytes);
            json!({ "ok": true, "entries": entries, "count": entries.len(), "sha256": sha })
        }
        "archive_create_bytes" => {
            let items_arr = params
                .get("entries")
                .and_then(Value::as_array)
                .ok_or_else(|| CoreError::MissingParam("entries".into()))?;
            let mut decoded: Vec<(String, Vec<u8>)> = Vec::with_capacity(items_arr.len());
            for item in items_arr {
                let name = item.get("name").and_then(Value::as_str).unwrap_or("file.bin").to_string();
                let b64 = item.get("bytes_base64").and_then(Value::as_str).unwrap_or("");
                let raw = STANDARD
                    .decode(b64.trim())
                    .map_err(|e| CoreError::InvalidInput(format!("Invalid member base64: {e}")))?;
                decoded.push((name, raw));
            }
            let refs: Vec<(&str, &[u8])> = decoded.iter().map(|(item_name, item_bytes)| (item_name.as_str(), item_bytes.as_slice())).collect();
            let fmt = params.get("format").and_then(Value::as_str).unwrap_or("zip");
            let level = params.get("compression_level").and_then(Value::as_i64).unwrap_or(6);
            let out_bytes = create_archive_bytes(&refs, fmt, level)?;
            let sha = compute_sha256_hex(&out_bytes);
            json!({
                "ok": true,
                "bytes_base64": STANDARD.encode(&out_bytes),
                "size_bytes": out_bytes.len(),
                "sha256": sha,
            })
        }
        "metadata_inspect_bytes" => {
            let b64 = req_str(params, "bytes_base64")?;
            let raw = STANDARD
                .decode(b64.trim())
                .map_err(|e| CoreError::InvalidInput(format!("Invalid base64 bytes: {e}")))?;
            let meta = if raw.starts_with(PNG_SIG) {
                inspect_png_chunks(&raw)
            } else if raw.starts_with(&[0xFF, 0xD8]) {
                inspect_jpeg_segments(&raw)
            } else if raw.starts_with(b"PK\x03\x04") {
                let mut ooxml_meta = BTreeMap::new();
                ooxml_meta.insert("format".into(), "OOXML / ZIP".into());
                if let Ok(entries) = inspect_archive_bytes(&raw, "doc.zip") {
                    for entry_val in entries {
                        if let Some(name) = entry_val.get("name").and_then(Value::as_str) {
                            if name.starts_with("docProps/") || name.starts_with("customXml/") {
                                ooxml_meta.insert(name.to_string(), format!("{} bytes", entry_val["size"]));
                            }
                        }
                    }
                }
                ooxml_meta
            } else {
                let mut bin_meta = BTreeMap::new();
                bin_meta.insert("format".into(), "Binary".into());
                bin_meta.insert("size_bytes".into(), raw.len().to_string());
                bin_meta
            };
            json!({ "ok": true, "metadata": meta, "sha256": compute_sha256_hex(&raw) })
        }
        "metadata_strip_bytes" => {
            let b64 = req_str(params, "bytes_base64")?;
            let raw = STANDARD
                .decode(b64.trim())
                .map_err(|e| CoreError::InvalidInput(format!("Invalid base64 bytes: {e}")))?;
            let (clean, removed) = if raw.starts_with(PNG_SIG) {
                strip_png_bytes(&raw)?
            } else if raw.starts_with(&[0xFF, 0xD8]) {
                strip_jpeg_bytes(&raw)?
            } else if raw.starts_with(b"PK\x03\x04") {
                strip_ooxml_zip_bytes(&raw)?
            } else {
                return Err(CoreError::InvalidInput("Unsupported byte format for metadata stripping (supports PNG, JPEG, OOXML)".into()));
            };
            json!({
                "ok": true,
                "bytes_base64": STANDARD.encode(&clean),
                "removed_fields_count": removed,
                "size_bytes": clean.len(),
                "sha256": compute_sha256_hex(&clean),
            })
        }
        _ => return Ok(None),
    };
    Ok(Some(res))
}
