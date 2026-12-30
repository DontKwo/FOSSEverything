use std::collections::BTreeMap;
use std::io::{Cursor, Write};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use lopdf::{Document, Object, ObjectId};
use serde_json::{json, Value};
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

use crate::{opt_str, opt_u64, req_str, CoreError, CoreResult};

fn load_pdf_b64(b64: &str) -> CoreResult<Document> {
    let raw = STANDARD.decode(b64.split(',').next_back().unwrap_or(b64).trim())
        .map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    Document::load_mem(&raw).map_err(|e| CoreError::InvalidInput(format!("PDF error: {e}")))
}

fn save_pdf_b64(doc: &mut Document) -> CoreResult<String> {
    let mut buf = Vec::new();
    doc.save_to(&mut buf).map_err(|e| CoreError::InvalidInput(format!("PDF save error: {e}")))?;
    Ok(STANDARD.encode(buf))
}

fn merge_pdfs(docs: Vec<Document>) -> CoreResult<Document> {
    let mut max_id = 1u32;
    let mut documents_pages: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut documents_objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut first_version = "1.7".to_string();

    for (idx, mut doc) in docs.into_iter().enumerate() {
        if idx == 0 {
            first_version = doc.version.clone();
        }
        doc.renumber_objects_with(max_id);
        max_id = doc.max_id + 1;
        for (_, object_id) in doc.get_pages() {
            if let Ok(obj) = doc.get_object(object_id) {
                documents_pages.insert(object_id, obj.clone());
            }
        }
        documents_objects.extend(doc.objects);
    }

    let mut merged = Document::with_version(first_version);
    let mut pages_object: (ObjectId, Object) = ((0, 0), Object::Null);
    let mut catalog_object: (ObjectId, Object) = ((0, 0), Object::Null);

    for (object_id, object) in documents_objects {
        match object.type_name().unwrap_or(b"") {
            b"Catalog" => {
                if catalog_object.0 == (0, 0) {
                    catalog_object = (object_id, object);
                }
            }
            b"Pages" => {
                if let Ok(dict) = object.as_dict() {
                    let mut dict = dict.clone();
                    if let Ok(old_dict) = pages_object.1.as_dict() {
                        dict.extend(old_dict);
                    }
                    pages_object = (if pages_object.0 == (0, 0) { object_id } else { pages_object.0 }, Object::Dictionary(dict));
                }
            }
            b"Page" | b"Outlines" | b"Outline" => {}
            _ => {
                merged.objects.insert(object_id, object);
            }
        }
    }

    if pages_object.0 == (0, 0) || catalog_object.0 == (0, 0) {
        return Err(CoreError::InvalidInput("Missing PDF catalog or pages tree".into()));
    }

    for (object_id, mut object) in documents_pages {
        if let Ok(dict) = object.as_dict_mut() {
            dict.set("Parent", pages_object.0);
        }
        merged.objects.insert(object_id, object.clone());
    }

    let kids: Vec<Object> = merged
        .objects
        .iter()
        .filter(|(_, o)| o.type_name().ok() == Some(b"Page".as_slice()))
        .map(|(&id, _)| Object::Reference(id))
        .collect();
    if let Ok(dict) = pages_object.1.as_dict_mut() {
        dict.set("Count", kids.len() as i64);
        dict.set("Kids", Object::Array(kids));
    }
    merged.objects.insert(pages_object.0, pages_object.1);

    if let Ok(dict) = catalog_object.1.as_dict_mut() {
        dict.set("Pages", pages_object.0);
        dict.remove(b"Outlines");
    }
    merged.objects.insert(catalog_object.0, catalog_object.1);
    merged.trailer.set("Root", catalog_object.0);
    merged.max_id = merged.objects.keys().map(|id| id.0).max().unwrap_or(0);
    merged.renumber_objects();
    Ok(merged)
}

fn build_resume_docx(resume: &Value) -> CoreResult<Vec<u8>> {
    let name = resume.get("name").and_then(Value::as_str).unwrap_or("Alex Rivera");
    let contact = resume.get("contact").and_then(Value::as_str).unwrap_or("alex@example.com");
    let summary = resume.get("summary").and_then(Value::as_str).unwrap_or("");
    let experience = resume.get("experience").and_then(Value::as_array).cloned().unwrap_or_default();
    let skills = resume.get("skills").and_then(Value::as_str).unwrap_or("");

    let esc = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    let mut paragraphs = vec![
        format!("<w:p><w:r><w:rPr><w:b/><w:sz w:val=\"32\"/></w:rPr><w:t>{}</w:t></w:r></w:p>", esc(name)),
        format!("<w:p><w:r><w:t>{}</w:t></w:r></w:p>", esc(contact)),
        format!("<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>SUMMARY</w:t></w:r></w:p><w:p><w:r><w:t>{}</w:t></w:r></w:p>", esc(summary)),
        "<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>EXPERIENCE</w:t></w:r></w:p>".to_string(),
    ];
    for item in experience {
        let role = item.get("role").and_then(Value::as_str).unwrap_or("");
        let company = item.get("company").and_then(Value::as_str).unwrap_or("");
        let bullets = item.get("bullets").and_then(Value::as_str).unwrap_or("");
        paragraphs.push(format!("<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>{} - {}</w:t></w:r></w:p>", esc(role), esc(company)));
        for line in bullets.lines().filter(|l| !l.trim().is_empty()) {
            paragraphs.push(format!("<w:p><w:r><w:t>- {}</w:t></w:r></w:p>", esc(line.trim())));
        }
    }
    paragraphs.push(format!("<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>SKILLS</w:t></w:r></w:p><w:p><w:r><w:t>{}</w:t></w:r></w:p>", esc(skills)));

    let doc_xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
        <w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>{}</w:body></w:document>",
        paragraphs.join("")
    );
    let content_types = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">\
        <Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>\
        <Default Extension=\"xml\" ContentType=\"application/xml\"/>\
        <Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>";
    let rels = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\
        <Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>";

    let mut buf = Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut buf);
        let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (path, body) in [("[Content_Types].xml", content_types), ("_rels/.rels", rels), ("word/document.xml", &doc_xml)] {
            zip.start_file(path, opts).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            zip.write_all(body.as_bytes()).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        }
        zip.finish().map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    }
    Ok(buf.into_inner())
}

pub fn handle_pdf_resume_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "pdf_open_doc" | "pdf_thumbnails" => {
            let doc = load_pdf_b64(req_str(params, "bytes_b64")?)?;
            let pages = doc.get_pages();
            Ok(Some(json!({
                "ok": true,
                "pages": pages.len(),
                "version": doc.version,
                "encrypted": doc.is_encrypted(),
                "page_numbers": pages.keys().copied().collect::<Vec<_>>()
            })))
        }
        "pdf_extract_text" => {
            let doc = load_pdf_b64(req_str(params, "bytes_b64")?)?;
            let page_nums: Vec<u32> = doc.get_pages().keys().copied().collect();
            let text = doc.extract_text(&page_nums).unwrap_or_default();
            Ok(Some(json!({ "ok": true, "text": text, "pages": page_nums.len() })))
        }
        "pdf_merge" | "pdf_merge_pages" => {
            let list = params.get("files").and_then(Value::as_array)
                .ok_or_else(|| CoreError::MissingParam("files".into()))?;
            let mut docs = Vec::with_capacity(list.len());
            for item in list {
                let b64 = item.get("bytes_b64").and_then(Value::as_str).or_else(|| item.as_str())
                    .ok_or_else(|| CoreError::InvalidInput("Each PDF entry requires bytes_b64".into()))?;
                docs.push(load_pdf_b64(b64)?);
            }
            let mut merged = merge_pdfs(docs)?;
            let count = merged.get_pages().len();
            Ok(Some(json!({ "ok": true, "pages": count, "bytes_b64": save_pdf_b64(&mut merged)? })))
        }
        "pdf_delete_page" | "pdf_extract_single_page" | "pdf_extract_page" | "pdf_split" => {
            let mut doc = load_pdf_b64(req_str(params, "bytes_b64")?)?;
            let total = doc.get_pages().len() as u32;
            let page = opt_u64(params, "page", 1) as u32;
            if method == "pdf_delete_page" {
                if total <= 1 {
                    return Err(CoreError::InvalidInput("Cannot delete the only page".into()));
                }
                doc.delete_pages(&[page]);
            } else {
                let keep_start = opt_u64(params, "start_page", u64::from(page)) as u32;
                let keep_end = opt_u64(params, "end_page", u64::from(page)) as u32;
                let to_delete: Vec<u32> = (1..=total).filter(|p| *p < keep_start || *p > keep_end).collect();
                if !to_delete.is_empty() {
                    doc.delete_pages(&to_delete);
                }
            }
            let remaining = doc.get_pages().len();
            Ok(Some(json!({ "ok": true, "pages": remaining, "bytes_b64": save_pdf_b64(&mut doc)? })))
        }
        "pdf_rotate_page" | "pdf_rotate_pages" => {
            let mut doc = load_pdf_b64(req_str(params, "bytes_b64")?)?;
            let angle = params.get("degrees").and_then(Value::as_i64).unwrap_or(90);
            let target_page = params.get("page").and_then(Value::as_u64).map(|p| p as u32);
            for (pnum, page_id) in doc.get_pages() {
                if target_page.is_some_and(|t| t != pnum) {
                    continue;
                }
                if let Ok(dict) = doc.get_object_mut(page_id).and_then(Object::as_dict_mut) {
                    let cur = dict.get(b"Rotate").and_then(Object::as_i64).unwrap_or(0);
                    dict.set("Rotate", (cur + angle).rem_euclid(360));
                }
            }
            Ok(Some(json!({ "ok": true, "bytes_b64": save_pdf_b64(&mut doc)? })))
        }
        "pdf_compress" => {
            let mut doc = load_pdf_b64(req_str(params, "bytes_b64")?)?;
            doc.compress();
            Ok(Some(json!({ "ok": true, "bytes_b64": save_pdf_b64(&mut doc)? })))
        }
        "resume_sample" => Ok(Some(json!({
            "ok": true,
            "resume": {
                "name": "Jordan Vance",
                "contact": "Austin, TX | jordan.vance@example.org | github.com/jvance",
                "summary": "Systems and aerospace engineer focused on high-throughput Rust simulation pipelines and deterministic tooling.",
                "experience": [
                    {
                        "role": "Senior Systems Engineer",
                        "company": "Orbital Dynamics Lab",
                        "dates": "2023 - Present",
                        "bullets": "Reduced telemetry ingestion latency by 72% via zero-copy Rust parsers.\nBuilt automated multi-platform CI validation across Windows, macOS, and Linux."
                    }
                ],
                "education": "B.S. Aerospace Engineering, University of Texas at Austin",
                "skills": "Rust, TypeScript, React, Python, CFD, OpenCASCADE, SQLite, Linux"
            }
        }))),
        "resume_analyze_ats" => {
            let resume_text = serde_json::to_string(params.get("resume").unwrap_or(&Value::Null)).unwrap_or_default().to_lowercase();
            let job_desc = opt_str(params, "job_description", "");
            let keywords: Vec<String> = job_desc
                .split(|c: char| !c.is_alphanumeric())
                .filter(|w| w.len() >= 4)
                .map(|w| w.to_lowercase())
                .collect();
            let matched: Vec<String> = keywords.iter().filter(|k| resume_text.contains(k.as_str())).cloned().collect();
            let score = if keywords.is_empty() { 100 } else { (matched.len() * 100 / keywords.len()).min(100) };
            Ok(Some(json!({ "ok": true, "score": score, "matched": matched, "total_keywords": keywords.len() })))
        }
        "resume_render_html" | "resume_render_preview" => {
            let r = params.get("resume").unwrap_or(params);
            let name = r.get("name").and_then(Value::as_str).unwrap_or("Jordan Vance");
            let contact = r.get("contact").and_then(Value::as_str).unwrap_or("");
            let summary = r.get("summary").and_then(Value::as_str).unwrap_or("");
            let skills = r.get("skills").and_then(Value::as_str).unwrap_or("");
            let exp_html: String = r.get("experience").and_then(Value::as_array).map(|arr| {
                arr.iter().map(|e| {
                    let role = e.get("role").and_then(Value::as_str).unwrap_or("");
                    let company = e.get("company").and_then(Value::as_str).unwrap_or("");
                    let dates = e.get("dates").and_then(Value::as_str).unwrap_or("");
                    let bullets = e.get("bullets").and_then(Value::as_str).unwrap_or("")
                        .lines().filter(|l| !l.trim().is_empty())
                        .map(|l| format!("<li>{}</li>", l.trim())).collect::<Vec<_>>().join("");
                    format!("<div style=\"margin-bottom:10px\"><strong>{role}</strong> - {company} <span style=\"float:right\">{dates}</span><ul>{bullets}</ul></div>")
                }).collect()
            }).unwrap_or_default();
            let html = format!(
                "<article style=\"font-family:Georgia,serif;max-width:780px;margin:auto;line-height:1.45\">\
                <h1 style=\"margin:0;border-bottom:2px solid #0f172a;padding-bottom:4px\">{name}</h1>\
                <p style=\"margin:4px 0 12px\">{contact}</p>\
                <h2 style=\"font-size:14px;border-bottom:1px solid #cbd5e1\">SUMMARY</h2><p>{summary}</p>\
                <h2 style=\"font-size:14px;border-bottom:1px solid #cbd5e1\">EXPERIENCE</h2>{exp_html}\
                <h2 style=\"font-size:14px;border-bottom:1px solid #cbd5e1\">SKILLS</h2><p>{skills}</p></article>"
            );
            Ok(Some(json!({ "ok": true, "html": html })))
        }
        "resume_export_markdown" => {
            let r = params.get("resume").unwrap_or(params);
            let md = format!(
                "# {}\n{}\n\n## Summary\n{}\n\n## Skills\n{}\n",
                r.get("name").and_then(Value::as_str).unwrap_or("Resume"),
                r.get("contact").and_then(Value::as_str).unwrap_or(""),
                r.get("summary").and_then(Value::as_str).unwrap_or(""),
                r.get("skills").and_then(Value::as_str).unwrap_or("")
            );
            Ok(Some(json!({ "ok": true, "markdown": md })))
        }
        "resume_export_docx" | "resume_export" => {
            let r = params.get("resume").unwrap_or(params);
            let docx = build_resume_docx(r)?;
            Ok(Some(json!({ "ok": true, "bytes_b64": STANDARD.encode(&docx), "format": "docx" })))
        }
        _ => Ok(None),
    }
}
