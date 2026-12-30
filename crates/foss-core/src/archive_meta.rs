use std::collections::{BTreeMap, HashSet};
use std::io::{Cursor, Read, Write};

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use pbkdf2::pbkdf2_hmac;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use crate::{opt_str, opt_u64, req_str, CoreError, CoreResult};

const PBKDF2_ITERS: u32 = 100_000;
const BUNDLE_MAGIC_V2: &[u8; 8] = b"FOSSBND2";

fn decode_entries(params: &Value) -> CoreResult<Vec<(String, Vec<u8>)>> {
    let files = params
        .get("files")
        .and_then(Value::as_array)
        .ok_or_else(|| CoreError::MissingParam("files".into()))?;
    let mut out = Vec::with_capacity(files.len());
    for item in files {
        let name = item.get("name").and_then(Value::as_str).unwrap_or("file.bin").to_string();
        let bytes = if let Some(b64) = item.get("bytes_b64").and_then(Value::as_str) {
            STANDARD
                .decode(b64.split(',').next_back().unwrap_or(b64).trim())
                .map_err(|e| CoreError::InvalidInput(e.to_string()))?
        } else {
            item.get("text").and_then(Value::as_str).unwrap_or("").as_bytes().to_vec()
        };
        out.push((name, bytes));
    }
    Ok(out)
}

fn build_zip(entries: &[(String, Vec<u8>)]) -> CoreResult<Vec<u8>> {
    let mut buf = Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut buf);
        let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (name, data) in entries {
            zip.start_file(name, opts).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            zip.write_all(data).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        }
        zip.finish().map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    }
    Ok(buf.into_inner())
}

fn build_tar_gz(entries: &[(String, Vec<u8>)]) -> CoreResult<Vec<u8>> {
    let gz = GzEncoder::new(Vec::new(), Compression::default());
    let mut builder = tar::Builder::new(gz);
    for (name, data) in entries {
        let mut header = tar::Header::new_gnu();
        header.set_size(data.len() as u64);
        header.set_mode(0o644);
        header.set_cksum();
        builder.append_data(&mut header, name, &data[..]).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    }
    let gz_done = builder.into_inner().map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    gz_done.finish().map_err(|e| CoreError::InvalidInput(e.to_string()))
}

const MAX_ARCHIVE_ENTRIES: usize = 10_000;
const MAX_ENTRY_BYTES: u64 = 128 * 1024 * 1024;

fn list_zip_bytes(raw: &[u8]) -> CoreResult<Vec<Value>> {
    let mut archive = ZipArchive::new(Cursor::new(raw)).map_err(|e| CoreError::InvalidInput(format!("ZIP error: {e}")))?;
    if archive.len() > MAX_ARCHIVE_ENTRIES {
        return Err(CoreError::InvalidInput(format!("Archive exceeds entry cap ({MAX_ARCHIVE_ENTRIES})")));
    }
    let mut items = Vec::with_capacity(archive.len());
    for i in 0..archive.len() {
        let file = archive.by_index(i).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        let name = file.name().to_string();
        let compressed_size = file.compressed_size();
        let mut data = Vec::new();
        file.take(MAX_ENTRY_BYTES + 1)
            .read_to_end(&mut data)
            .map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        if data.len() as u64 > MAX_ENTRY_BYTES {
            return Err(CoreError::InvalidInput(format!("Archive entry '{name}' exceeds safety cap")));
        }
        items.push(json!({
            "name": name,
            "size": data.len(),
            "compressed_size": compressed_size,
            "sha256": hex::encode(Sha256::digest(&data)),
            "bytes_b64": STANDARD.encode(&data)
        }));
    }
    Ok(items)
}

fn list_tar_gz_bytes(raw: &[u8]) -> CoreResult<Vec<Value>> {
    let dec = GzDecoder::new(Cursor::new(raw));
    let mut archive = tar::Archive::new(dec);
    let mut items = Vec::new();
    for entry in archive.entries().map_err(|e| CoreError::InvalidInput(format!("TAR.GZ error: {e}")))? {
        if items.len() >= MAX_ARCHIVE_ENTRIES {
            return Err(CoreError::InvalidInput(format!("Archive exceeds entry cap ({MAX_ARCHIVE_ENTRIES})")));
        }
        let file = entry.map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        let path = file.path().map_err(|e| CoreError::InvalidInput(e.to_string()))?.to_string_lossy().into_owned();
        let mut data = Vec::new();
        file.take(MAX_ENTRY_BYTES + 1)
            .read_to_end(&mut data)
            .map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        if data.len() as u64 > MAX_ENTRY_BYTES {
            return Err(CoreError::InvalidInput(format!("Archive entry '{path}' exceeds safety cap")));
        }
        items.push(json!({
            "name": path,
            "size": data.len(),
            "sha256": hex::encode(Sha256::digest(&data)),
            "bytes_b64": STANDARD.encode(&data)
        }));
    }
    Ok(items)
}

fn seal_fossbundle(plain: &[u8], password: &str) -> CoreResult<Vec<u8>> {
    if password.is_empty() {
        return Err(CoreError::InvalidInput("Password is required for encryption".into()));
    }
    let mut salt = [0u8; 16];
    let mut nonce_bytes = [0u8; 12];
    getrandom::getrandom(&mut salt).map_err(|e| CoreError::InvalidInput(format!("RNG error: {e}")))?;
    getrandom::getrandom(&mut nonce_bytes).map_err(|e| CoreError::InvalidInput(format!("RNG error: {e}")))?;
    let mut key_bytes = [0u8; 32];
    pbkdf2_hmac::<Sha256>(password.as_bytes(), &salt, PBKDF2_ITERS, &mut key_bytes);
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key_bytes));
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce_bytes), plain)
        .map_err(|_| CoreError::InvalidInput("Authenticated encryption failed".into()))?;
    let mut bundle = Vec::with_capacity(8 + 16 + 12 + ciphertext.len());
    bundle.extend_from_slice(BUNDLE_MAGIC_V2);
    bundle.extend_from_slice(&salt);
    bundle.extend_from_slice(&nonce_bytes);
    bundle.extend_from_slice(&ciphertext);
    Ok(bundle)
}

fn open_fossbundle(raw: &[u8], password: &str) -> CoreResult<Vec<u8>> {
    if raw.len() < 36 || &raw[..8] != BUNDLE_MAGIC_V2 {
        return Err(CoreError::InvalidInput("Invalid or unsupported .fossbundle header (expected FOSSBND2 AEAD)".into()));
    }
    let salt = &raw[8..24];
    let nonce_bytes = &raw[24..36];
    let ciphertext = &raw[36..];
    let mut key_bytes = [0u8; 32];
    pbkdf2_hmac::<Sha256>(password.as_bytes(), salt, PBKDF2_ITERS, &mut key_bytes);
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key_bytes));
    cipher
        .decrypt(Nonce::from_slice(nonce_bytes), ciphertext)
        .map_err(|_| CoreError::InvalidInput("Incorrect password or corrupted authenticated bundle".into()))
}

fn inspect_metadata_bytes(raw: &[u8], name: &str) -> Value {
    let sha256 = hex::encode(Sha256::digest(raw));
    let ext = name.rsplit('.').next().unwrap_or("").to_lowercase();
    let mut tags = BTreeMap::<String, String>::new();
    tags.insert("filename".into(), name.to_string());
    tags.insert("size_bytes".into(), raw.len().to_string());
    tags.insert("sha256".into(), sha256.clone());

    if let Ok(img) = image::load_from_memory(raw) {
        tags.insert("width".into(), img.width().to_string());
        tags.insert("height".into(), img.height().to_string());
        tags.insert("color_type".into(), format!("{:?}", img.color()));
        tags.insert("privacy_risk".into(), if ext == "jpg" || ext == "jpeg" { "Possible EXIF/GPS camera headers" } else { "Low" }.into());
    } else if ext == "pdf" {
        if let Ok(doc) = lopdf::Document::load_mem(raw) {
            tags.insert("pages".into(), doc.get_pages().len().to_string());
            tags.insert("pdf_version".into(), doc.version.clone());
            tags.insert("has_info_dict".into(), doc.trailer.has(b"Info").to_string());
        }
    } else if matches!(ext.as_str(), "docx" | "xlsx" | "pptx" | "odt" | "ods" | "odp") {
        if let Ok(mut zip) = ZipArchive::new(Cursor::new(raw)) {
            tags.insert("package_entries".into(), zip.len().to_string());
            for probe in ["docProps/core.xml", "meta.xml"] {
                if let Ok(mut f) = zip.by_name(probe) {
                    let mut xml = String::new();
                    if f.read_to_string(&mut xml).is_ok() {
                        tags.insert("core_xml_bytes".into(), xml.len().to_string());
                    }
                }
            }
        }
    }
    json!({ "ok": true, "filename": name, "format": ext, "sha256": sha256, "tags": tags })
}

fn strip_metadata_bytes(raw: &[u8], name: &str) -> CoreResult<(Vec<u8>, String)> {
    let ext = name.rsplit('.').next().unwrap_or("").to_lowercase();
    if let Ok(img) = image::load_from_memory(raw) {
        let mut buf = Cursor::new(Vec::new());
        let (fmt, out_ext) = match ext.as_str() {
            "jpg" | "jpeg" => (image::ImageFormat::Jpeg, "jpg"),
            "webp" => (image::ImageFormat::WebP, "webp"),
            "bmp" => (image::ImageFormat::Bmp, "bmp"),
            "gif" => (image::ImageFormat::Gif, "gif"),
            _ => (image::ImageFormat::Png, "png"),
        };
        img.write_to(&mut buf, fmt).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        return Ok((buf.into_inner(), out_ext.into()));
    }
    if ext == "pdf" {
        let mut doc = lopdf::Document::load_mem(raw).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        doc.trailer.remove(b"Info");
        if let Ok(root_id) = doc.trailer.get(b"Root").and_then(lopdf::Object::as_reference) {
            if let Ok(cat) = doc.get_object_mut(root_id).and_then(lopdf::Object::as_dict_mut) {
                cat.remove(b"Metadata");
            }
        }
        doc.prune_objects();
        let mut out = Vec::new();
        doc.save_to(&mut out).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        return Ok((out, "pdf".into()));
    }
    if matches!(ext.as_str(), "docx" | "xlsx" | "pptx" | "odt" | "ods" | "odp") {
        let mut src = ZipArchive::new(Cursor::new(raw)).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        let mut buf = Cursor::new(Vec::new());
        {
            let mut dst = ZipWriter::new(&mut buf);
            let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            for i in 0..src.len() {
                let mut f = src.by_index(i).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
                let fname = f.name().to_string();
                let mut data = Vec::new();
                f.read_to_end(&mut data).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
                dst.start_file(&fname, opts).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
                if fname == "docProps/core.xml" {
                    let clean_xml = b"<?xml version=\"1.0\" encoding=\"UTF-8\"?><cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\"/>";
                    dst.write_all(clean_xml).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
                } else if fname == "meta.xml" {
                    let clean_odf = b"<?xml version=\"1.0\" encoding=\"UTF-8\"?><office:document-meta xmlns:office=\"urn:oasis:names:tc:opendocument:xmlns:office:1.0\" office:version=\"1.2\"><office:meta/></office:document-meta>";
                    dst.write_all(clean_odf).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
                } else {
                    dst.write_all(&data).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
                }
            }
            dst.finish().map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        }
        return Ok((buf.into_inner(), ext));
    }
    Err(CoreError::InvalidInput(format!("Metadata stripping for '.{ext}' is not supported without re-encoding")))
}

pub fn handle_archive_meta_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "archive_presets" => Ok(Some(json!({
            "ok": true,
            "formats": ["zip", "tar.gz", "fossbundle"],
            "encryption": "PBKDF2-HMAC-SHA256 + AES-256-GCM (FOSSBND2)"
        }))),
        "archive_create" => {
            let entries = decode_entries(params)?;
            let fmt = opt_str(params, "format", "zip").to_lowercase();
            let bytes = if fmt == "tar.gz" || fmt == "tgz" { build_tar_gz(&entries)? } else { build_zip(&entries)? };
            Ok(Some(json!({
                "ok": true,
                "format": fmt,
                "size": bytes.len(),
                "sha256": hex::encode(Sha256::digest(&bytes)),
                "bytes_b64": STANDARD.encode(&bytes)
            })))
        }
        "archive_list" | "archive_extract" | "archive_extract_selected" | "archive_test" | "archive_checksums" => {
            let raw = STANDARD.decode(req_str(params, "bytes_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let fmt = opt_str(params, "format", "zip").to_lowercase();
            let mut items = if fmt == "tar.gz" || fmt == "tgz" || raw.starts_with(&[0x1f, 0x8b]) {
                list_tar_gz_bytes(&raw)?
            } else {
                list_zip_bytes(&raw)?
            };
            if method == "archive_extract_selected" {
                let wanted: HashSet<String> = params
                    .get("selected")
                    .or_else(|| params.get("names"))
                    .and_then(Value::as_array)
                    .map(|arr| arr.iter().filter_map(Value::as_str).map(ToOwned::to_owned).collect())
                    .unwrap_or_default();
                if !wanted.is_empty() {
                    items.retain(|it| it["name"].as_str().is_some_and(|n| wanted.contains(n)));
                }
            }
            Ok(Some(json!({
                "ok": true,
                "valid": true,
                "count": items.len(),
                "entries": items,
                "archive_sha256": hex::encode(Sha256::digest(&raw))
            })))
        }
        "archive_verify_sha256" => {
            let raw = STANDARD.decode(req_str(params, "bytes_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let expected = req_str(params, "expected_sha256")?.trim().to_lowercase();
            let actual = hex::encode(Sha256::digest(&raw));
            Ok(Some(json!({ "ok": true, "matches": actual == expected, "actual": actual })))
        }
        "archive_convert" => {
            let raw = STANDARD.decode(req_str(params, "bytes_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let items = if raw.starts_with(&[0x1f, 0x8b]) { list_tar_gz_bytes(&raw)? } else { list_zip_bytes(&raw)? };
            let mut pairs = Vec::new();
            for item in items {
                let name = item["name"].as_str().unwrap_or("file").to_string();
                let data = STANDARD.decode(item["bytes_b64"].as_str().unwrap_or("")).unwrap_or_default();
                pairs.push((name, data));
            }
            let target = opt_str(params, "to_format", "tar.gz");
            let out = if target == "zip" { build_zip(&pairs)? } else { build_tar_gz(&pairs)? };
            Ok(Some(json!({ "ok": true, "format": target, "bytes_b64": STANDARD.encode(&out) })))
        }
        "archive_protect" => {
            let entries = decode_entries(params)?;
            let password = req_str(params, "password")?;
            let zip_bytes = build_zip(&entries)?;
            let bundle = seal_fossbundle(&zip_bytes, password)?;
            Ok(Some(json!({ "ok": true, "bytes_b64": STANDARD.encode(&bundle), "size": bundle.len(), "cipher": "AES-256-GCM" })))
        }
        "archive_unprotect" | "archive_verify_integrity" => {
            let raw = STANDARD.decode(req_str(params, "bytes_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let password = req_str(params, "password")?;
            let plain = open_fossbundle(&raw, password)?;
            let entries = list_zip_bytes(&plain)?;
            Ok(Some(json!({ "ok": true, "valid": true, "entries": entries })))
        }
        "archive_rotate_key" => {
            let raw = STANDARD.decode(req_str(params, "bytes_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let old_pw = req_str(params, "old_password")?;
            let new_pw = req_str(params, "new_password")?;
            let plain = open_fossbundle(&raw, old_pw)?;
            let rotated = seal_fossbundle(&plain, new_pw)?;
            Ok(Some(json!({ "ok": true, "bytes_b64": STANDARD.encode(&rotated), "size": rotated.len() })))
        }
        "archive_snapshot" | "archive_compare_snapshots" | "archive_incremental_backup" => {
            let entries = decode_entries(params)?;
            let mut manifest = BTreeMap::new();
            for (name, bytes) in &entries {
                manifest.insert(name.clone(), json!({ "size": bytes.len(), "sha256": hex::encode(Sha256::digest(bytes)) }));
            }
            if method == "archive_snapshot" {
                return Ok(Some(json!({ "ok": true, "manifest": manifest })));
            }
            let prev = params.get("baseline").and_then(Value::as_object).cloned().unwrap_or_default();
            let mut added = Vec::new();
            let mut modified = Vec::new();
            let mut unchanged = Vec::new();
            let mut changed_entries = Vec::new();
            for (name, bytes) in entries {
                let hash = hex::encode(Sha256::digest(&bytes));
                let prev_hash = prev.get(&name).and_then(|v| v.get("sha256")).and_then(Value::as_str);
                if prev_hash.is_none() {
                    added.push(name.clone());
                    changed_entries.push((name, bytes));
                } else if prev_hash != Some(hash.as_str()) {
                    modified.push(name.clone());
                    changed_entries.push((name, bytes));
                } else {
                    unchanged.push(name);
                }
            }
            let removed: Vec<String> = prev.keys().filter(|k| !manifest.contains_key(*k)).cloned().collect();
            let delta_zip = build_zip(&changed_entries)?;
            Ok(Some(json!({
                "ok": true,
                "manifest": manifest,
                "added": added,
                "modified": modified,
                "removed": removed,
                "unchanged": unchanged,
                "delta_zip_b64": STANDARD.encode(&delta_zip)
            })))
        }
        "compressor_scan_inputs" | "compressor_estimate_savings" | "compressor_compress_items" => {
            let entries = decode_entries(params)?;
            let quality = opt_u64(params, "quality", 75).clamp(20, 95) as u8;
            let mut results = Vec::with_capacity(entries.len());
            let mut total_before = 0usize;
            let mut total_after = 0usize;
            for (name, raw) in entries {
                let before = raw.len();
                total_before += before;
                let lower = name.to_lowercase();
                let compressed = if lower.ends_with(".pdf") {
                    if let Ok(mut doc) = lopdf::Document::load_mem(&raw) {
                        doc.compress();
                        let mut out = Vec::new();
                        if doc.save_to(&mut out).is_ok() { out } else { raw.clone() }
                    } else { raw.clone() }
                } else if let Ok(img) = image::load_from_memory(&raw) {
                    let mut buf = Cursor::new(Vec::new());
                    let rgb = img.to_rgb8();
                    let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, quality);
                    if enc.encode_image(&rgb).is_ok() { buf.into_inner() } else { raw.clone() }
                } else {
                    build_zip(&[(name.clone(), raw.clone())])?
                };
                let final_bytes = if compressed.len() < before { compressed } else { raw };
                let after = final_bytes.len();
                total_after += after;
                let saved_pct = if before == 0 { 0.0 } else { (((before - after) as f64 / before as f64) * 1000.0).round() / 10.0 };
                results.push(json!({
                    "name": name,
                    "before_bytes": before,
                    "after_bytes": after,
                    "saved_pct": saved_pct,
                    "bytes_b64": if method == "compressor_compress_items" { Value::String(STANDARD.encode(&final_bytes)) } else { Value::Null }
                }));
            }
            Ok(Some(json!({
                "ok": true,
                "items": results,
                "total_before": total_before,
                "total_after": total_after,
                "total_saved": total_before.saturating_sub(total_after)
            })))
        }
        "metadata_inspect" => {
            let raw = STANDARD.decode(req_str(params, "bytes_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let name = opt_str(params, "filename", "file.bin");
            Ok(Some(inspect_metadata_bytes(&raw, name)))
        }
        "metadata_inspect_pair" | "metadata_compare" => {
            let left = STANDARD.decode(req_str(params, "left_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let right = STANDARD.decode(req_str(params, "right_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            Ok(Some(json!({
                "ok": true,
                "left": inspect_metadata_bytes(&left, opt_str(params, "left_name", "left.bin")),
                "right": inspect_metadata_bytes(&right, opt_str(params, "right_name", "right.bin"))
            })))
        }
        "metadata_strip" | "metadata_strip_any" => {
            let raw = STANDARD.decode(req_str(params, "bytes_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let name = opt_str(params, "filename", "file.png");
            let (clean, out_ext) = strip_metadata_bytes(&raw, name)?;
            Ok(Some(json!({
                "ok": true,
                "bytes_b64": STANDARD.encode(&clean),
                "ext": out_ext,
                "before_bytes": raw.len(),
                "after_bytes": clean.len()
            })))
        }
        "metadata_create_sidecar" | "metadata_export" => {
            let raw = STANDARD.decode(req_str(params, "bytes_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let info = inspect_metadata_bytes(&raw, opt_str(params, "filename", "file.bin"));
            Ok(Some(json!({ "ok": true, "sidecar_json": serde_json::to_string_pretty(&info).unwrap_or_default() })))
        }
        "metadata_editable_keys" | "metadata_presets" | "metadata_support_report" => Ok(Some(json!({
            "ok": true,
            "keys": ["Title", "Author", "Subject", "Keywords", "Creator", "Copyright"],
            "presets": ["strip_all", "keep_copyright", "privacy_safe"]
        }))),
        _ => Ok(None),
    }
}
