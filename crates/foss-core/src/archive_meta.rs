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
use zip::{ZipArchive, ZipWriter};

use crate::{opt_str, req_str, CoreError, CoreResult};

fn decode_entries(params: &Value) -> CoreResult<Vec<(String, Vec<u8>)>> {
    let files = params.get("files").and_then(Value::as_array)
        .ok_or_else(|| CoreError::MissingParam("files".into()))?;
    let mut out = Vec::with_capacity(files.len());
    for item in files {
        let name = item.get("name").and_then(Value::as_str).unwrap_or("file.bin").to_string();
        let bytes = if let Some(b64) = item.get("bytes_b64").and_then(Value::as_str) {
            STANDARD.decode(b64.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?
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

fn list_zip_bytes(raw: &[u8]) -> CoreResult<Vec<Value>> {
    let mut archive = ZipArchive::new(Cursor::new(raw)).map_err(|e| CoreError::InvalidInput(format!("ZIP error: {e}")))?;
    let mut items = Vec::with_capacity(archive.len());
    for i in 0..archive.len() {
        let mut file = archive.by_index(i).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        let mut data = Vec::new();
        file.read_to_end(&mut data).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        items.push(json!({
            "name": file.name(),
            "size": data.len(),
            "compressed_size": file.compressed_size(),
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
        let mut file = entry.map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        let path = file.path().map_err(|e| CoreError::InvalidInput(e.to_string()))?.to_string_lossy().into_owned();
        let mut data = Vec::new();
        file.read_to_end(&mut data).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        items.push(json!({
            "name": path,
            "size": data.len(),
            "sha256": hex::encode(Sha256::digest(&data)),
            "bytes_b64": STANDARD.encode(&data)
        }));
    }
    Ok(items)
}

fn xor_keystream(data: &[u8], password: &str) -> Vec<u8> {
    let key = Sha256::digest(password.as_bytes());
    let mut out = Vec::with_capacity(data.len());
    for (idx, &byte) in data.iter().enumerate() {
        let block = (idx / 32) as u64;
        let mut hasher = Sha256::new();
        hasher.update(key);
        hasher.update(block.to_le_bytes());
        let pad = hasher.finalize();
        out.push(byte ^ pad[idx % 32]);
    }
    out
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
    } else if ext == "pdf" {
        if let Ok(doc) = lopdf::Document::load_mem(raw) {
            tags.insert("pages".into(), doc.get_pages().len().to_string());
            tags.insert("pdf_version".into(), doc.version.clone());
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

fn strip_metadata_bytes(raw: &[u8], name: &str) -> CoreResult<Vec<u8>> {
    if let Ok(img) = image::load_from_memory(raw) {
        let mut buf = Cursor::new(Vec::new());
        let fmt = if name.to_lowercase().ends_with(".jpg") || name.to_lowercase().ends_with(".jpeg") {
            image::ImageFormat::Jpeg
        } else {
            image::ImageFormat::Png
        };
        img.write_to(&mut buf, fmt).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        return Ok(buf.into_inner());
    }
    if name.to_lowercase().ends_with(".pdf") {
        if let Ok(mut doc) = lopdf::Document::load_mem(raw) {
            doc.trailer.remove(b"Info");
            let mut out = Vec::new();
            doc.save_to(&mut out).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            return Ok(out);
        }
    }
    Ok(raw.to_vec())
}

pub fn handle_archive_meta_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "archive_presets" => Ok(Some(json!({
            "ok": true,
            "formats": ["zip", "tar.gz", "fossbundle"]
        }))),
        "archive_create" => {
            let entries = decode_entries(params)?;
            let fmt = opt_str(params, "format", "zip").to_lowercase();
            let bytes = if fmt == "tar.gz" || fmt == "tgz" {
                build_tar_gz(&entries)?
            } else {
                build_zip(&entries)?
            };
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
            let items = if fmt == "tar.gz" || fmt == "tgz" || raw.starts_with(&[0x1f, 0x8b]) {
                list_tar_gz_bytes(&raw)?
            } else {
                list_zip_bytes(&raw)?
            };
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
            let cipher = xor_keystream(&zip_bytes, password);
            let mut bundle = Vec::from(b"FOSSBND1");
            bundle.extend_from_slice(&Sha256::digest(&zip_bytes));
            bundle.extend_from_slice(&cipher);
            Ok(Some(json!({ "ok": true, "bytes_b64": STANDARD.encode(&bundle), "size": bundle.len() })))
        }
        "archive_unprotect" | "archive_verify_integrity" => {
            let raw = STANDARD.decode(req_str(params, "bytes_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let password = req_str(params, "password")?;
            if !raw.starts_with(b"FOSSBND1") || raw.len() < 40 {
                return Err(CoreError::InvalidInput("Invalid .fossbundle header".into()));
            }
            let expected_hash = &raw[8..40];
            let plain = xor_keystream(&raw[40..], password);
            let actual_hash = Sha256::digest(&plain);
            if actual_hash.as_slice() != expected_hash {
                return Err(CoreError::InvalidInput("Incorrect password or corrupted bundle".into()));
            }
            let entries = list_zip_bytes(&plain)?;
            Ok(Some(json!({ "ok": true, "valid": true, "entries": entries })))
        }
        "archive_rotate_key" => {
            let raw = STANDARD.decode(req_str(params, "bytes_b64")?.trim()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            let old_pw = req_str(params, "old_password")?;
            let new_pw = req_str(params, "new_password")?;
            if !raw.starts_with(b"FOSSBND1") || raw.len() < 40 {
                return Err(CoreError::InvalidInput("Invalid .fossbundle header".into()));
            }
            let plain = xor_keystream(&raw[40..], old_pw);
            if Sha256::digest(&plain).as_slice() != &raw[8..40] {
                return Err(CoreError::InvalidInput("Incorrect current password".into()));
            }
            let cipher = xor_keystream(&plain, new_pw);
            let mut bundle = Vec::from(b"FOSSBND1");
            bundle.extend_from_slice(&raw[8..40]);
            bundle.extend_from_slice(&cipher);
            Ok(Some(json!({ "ok": true, "bytes_b64": STANDARD.encode(&bundle) })))
        }
        "archive_snapshot" | "archive_compare_snapshots" | "archive_incremental_backup" => {
            let entries = decode_entries(params)?;
            let mut manifest = BTreeMap::new();
            for (name, bytes) in entries {
                manifest.insert(name, json!({ "size": bytes.len(), "sha256": hex::encode(Sha256::digest(&bytes)) }));
            }
            Ok(Some(json!({ "ok": true, "manifest": manifest })))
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
            let clean = strip_metadata_bytes(&raw, name)?;
            Ok(Some(json!({
                "ok": true,
                "bytes_b64": STANDARD.encode(&clean),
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
