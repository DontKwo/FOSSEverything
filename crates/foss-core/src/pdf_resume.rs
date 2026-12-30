use std::collections::{BTreeMap, BTreeSet};
use std::io::{Cursor, Write};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use lopdf::content::{Content, Operation};
use lopdf::{dictionary, Document, Object, ObjectId, Stream};
use serde_json::{json, Value};
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

use crate::{opt_str, opt_u64, req_str, CoreError, CoreResult};

fn load_pdf_b64(b64: &str) -> CoreResult<Document> {
    let raw = STANDARD
        .decode(b64.split(',').next_back().unwrap_or(b64).trim())
        .map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    Document::load_mem(&raw).map_err(|e| CoreError::InvalidInput(format!("PDF error: {e}")))
}

fn save_pdf_b64(doc: &mut Document) -> CoreResult<String> {
    let mut buf = Vec::new();
    doc.save_to(&mut buf)
        .map_err(|e| CoreError::InvalidInput(format!("PDF save error: {e}")))?;
    Ok(STANDARD.encode(buf))
}

fn esc_xml(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn page_dimensions(doc: &Document, page_id: ObjectId) -> (f64, f64, i64) {
    let mut w = 612.0;
    let mut h = 792.0;
    let mut rot = 0i64;
    if let Ok(dict) = doc.get_object(page_id).and_then(Object::as_dict) {
        rot = dict.get(b"Rotate").and_then(Object::as_i64).unwrap_or(0);
    }
    if let Ok(Some(Object::Array(arr))) = doc.get_page_resources(page_id).map(|_| doc.get_object(page_id).ok().and_then(|o| o.as_dict().ok()).and_then(|d| d.get(b"MediaBox").ok().cloned())) {
        if arr.len() >= 4 {
            let num = |obj: &Object| -> Option<f64> {
                match obj {
                    Object::Integer(v) => Some(*v as f64),
                    Object::Real(v) => Some(f64::from(*v)),
                    _ => None,
                }
            };
            if let (Some(x0), Some(y0), Some(x1), Some(y1)) = (num(&arr[0]), num(&arr[1]), num(&arr[2]), num(&arr[3])) {
                w = (x1 - x0).abs().max(100.0);
                h = (y1 - y0).abs().max(100.0);
            }
        }
    }
    if rot % 180 != 0 { (h, w, rot) } else { (w, h, rot) }
}

fn render_page_svg(doc: &Document, page_num: u32, page_id: ObjectId, thumb_width: f64) -> Value {
    let (pw, ph, rot) = page_dimensions(doc, page_id);
    let aspect = (ph / pw).clamp(0.45, 2.2);
    let vw = thumb_width;
    let vh = (vw * aspect).round();
    let snippet = doc.extract_text(&[page_num]).unwrap_or_default();
    let lines: Vec<String> = snippet
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .take(10)
        .map(|l| esc_xml(&l.chars().take(46).collect::<String>()))
        .collect();
    let text_svg: String = if lines.is_empty() {
        format!("<text x=\"16\" y=\"48\" font-size=\"10\" fill=\"#64748b\">Page {page_num} (vector / image layer)</text>")
    } else {
        lines
            .iter()
            .enumerate()
            .map(|(idx, line)| {
                let y = 38 + idx * 14;
                format!("<text x=\"16\" y=\"{y}\" font-size=\"9.5\" fill=\"#1e293b\">{line}</text>")
            })
            .collect()
    };
    let svg = format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {vw} {vh}\" width=\"{vw}\" height=\"{vh}\">\
        <rect width=\"100%\" height=\"100%\" rx=\"6\" fill=\"#f8fafc\" stroke=\"#cbd5e1\"/>\
        <rect x=\"0\" y=\"0\" width=\"100%\" height=\"24\" rx=\"6\" fill=\"#e2e8f0\"/>\
        <text x=\"10\" y=\"16\" font-size=\"10\" font-weight=\"700\" fill=\"#0f172a\">Page {page_num}</text>\
        <text x=\"{}\" y=\"16\" font-size=\"9\" text-anchor=\"end\" fill=\"#475569\">{}x{}pt ({rot}°)</text>\
        {text_svg}</svg>",
        vw - 10.0,
        pw.round() as i64,
        ph.round() as i64
    );
    let data_url = format!("data:image/svg+xml;base64,{}", STANDARD.encode(svg.as_bytes()));
    json!({
        "page": page_num,
        "width_pt": pw.round(),
        "height_pt": ph.round(),
        "rotation": rot,
        "text_preview": lines.join(" "),
        "svg_data_url": data_url
    })
}

fn materialize_inherited_page_fields(doc: &mut Document, page_id: ObjectId) {
    let media_box = doc.get_page_resources(page_id).ok().and_then(|_| {
        let mut cur = Some(page_id);
        while let Some(id) = cur {
            if let Ok(dict) = doc.get_object(id).and_then(Object::as_dict) {
                if let Ok(mb) = dict.get(b"MediaBox") {
                    return Some(mb.clone());
                }
                cur = dict.get(b"Parent").and_then(Object::as_reference).ok();
            } else {
                break;
            }
        }
        None
    });
    let resources = doc.get_page_resources(page_id).ok().and_then(|(opt_dict, _)| opt_dict.cloned());
    if let Ok(dict) = doc.get_object_mut(page_id).and_then(Object::as_dict_mut) {
        if !dict.has(b"MediaBox") {
            if let Some(mb) = media_box {
                dict.set("MediaBox", mb);
            }
        }
        if !dict.has(b"Resources") {
            if let Some(res) = resources {
                dict.set("Resources", Object::Dictionary(res));
            }
        }
    }
}

fn merge_pdfs(docs: Vec<Document>) -> CoreResult<Document> {
    if docs.is_empty() {
        return Err(CoreError::InvalidInput("Select at least one PDF to merge".into()));
    }
    let mut max_id = 1u32;
    let mut documents_pages: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut documents_objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut first_version = "1.7".to_string();

    for (idx, mut doc) in docs.into_iter().enumerate() {
        if idx == 0 {
            first_version = doc.version.clone();
        }
        let page_ids: Vec<ObjectId> = doc.get_pages().into_values().collect();
        for pid in page_ids {
            materialize_inherited_page_fields(&mut doc, pid);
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
                    pages_object = (
                        if pages_object.0 == (0, 0) { object_id } else { pages_object.0 },
                        Object::Dictionary(dict),
                    );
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
        merged.objects.insert(object_id, object);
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

fn ensure_subdict(doc: &mut Document, owner_id: ObjectId, key: &[u8]) -> CoreResult<ObjectId> {
    let existing = doc
        .get_object(owner_id)
        .and_then(Object::as_dict)
        .ok()
        .and_then(|d| d.get(key).ok().cloned());
    match existing {
        Some(Object::Reference(ref_id)) => Ok(ref_id),
        Some(Object::Dictionary(_)) => Ok(owner_id),
        _ => {
            let new_id = doc.add_object(dictionary! {});
            if let Ok(dict) = doc.get_object_mut(owner_id).and_then(Object::as_dict_mut) {
                dict.set(key, Object::Reference(new_id));
            }
            Ok(new_id)
        }
    }
}

fn ensure_helvetica_and_gs(doc: &mut Document, page_id: ObjectId, alpha: f32) -> CoreResult<()> {
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica-Bold",
    });
    let gs_id = doc.add_object(dictionary! {
        "Type" => "ExtGState",
        "ca" => alpha,
        "CA" => alpha,
    });
    materialize_inherited_page_fields(doc, page_id);
    let res_owner = ensure_subdict(doc, page_id, b"Resources")?;
    let res_dict_id = if res_owner == page_id {
        // Inline Resources inside page_id: extract and lift to its own indirect dictionary cleanly.
        let cur = doc
            .get_object(page_id)
            .and_then(Object::as_dict)
            .ok()
            .and_then(|d| d.get(b"Resources").ok().cloned())
            .unwrap_or_else(|| Object::Dictionary(dictionary! {}));
        let lifted_id = doc.add_object(cur);
        if let Ok(pd) = doc.get_object_mut(page_id).and_then(Object::as_dict_mut) {
            pd.set("Resources", Object::Reference(lifted_id));
        }
        lifted_id
    } else {
        res_owner
    };

    let font_holder = ensure_subdict(doc, res_dict_id, b"Font")?;
    if font_holder == res_dict_id {
        if let Ok(fonts) = doc
            .get_object_mut(res_dict_id)
            .and_then(Object::as_dict_mut)
            .and_then(|d| d.get_mut(b"Font"))
            .and_then(Object::as_dict_mut)
        {
            fonts.set("FOSS_WM_F1", font_id);
        }
    } else if let Ok(fonts) = doc.get_object_mut(font_holder).and_then(Object::as_dict_mut) {
        fonts.set("FOSS_WM_F1", font_id);
    }

    let gs_holder = ensure_subdict(doc, res_dict_id, b"ExtGState")?;
    if gs_holder == res_dict_id {
        if let Ok(gss) = doc
            .get_object_mut(res_dict_id)
            .and_then(Object::as_dict_mut)
            .and_then(|d| d.get_mut(b"ExtGState"))
            .and_then(Object::as_dict_mut)
        {
            gss.set("FOSS_WM_GS", gs_id);
        }
    } else if let Ok(gss) = doc.get_object_mut(gs_holder).and_then(Object::as_dict_mut) {
        gss.set("FOSS_WM_GS", gs_id);
    }
    Ok(())
}

fn append_page_ops(doc: &mut Document, page_id: ObjectId, ops: Vec<Operation>) -> CoreResult<()> {
    let existing = doc.get_page_content(page_id).unwrap_or_default();
    let mut content = if existing.is_empty() {
        Content { operations: Vec::new() }
    } else {
        Content::decode(&existing).map_err(|e| CoreError::InvalidInput(format!("Unable to decode PDF page stream: {e}")))?
    };
    content.operations.extend(ops);
    let encoded = content.encode().map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    let stream_id = doc.add_object(Stream::new(dictionary! {}, encoded));
    if let Ok(dict) = doc.get_object_mut(page_id).and_then(Object::as_dict_mut) {
        dict.set("Contents", stream_id);
    }
    Ok(())
}

fn stamp_watermark(doc: &mut Document, text: &str, opacity: f32, font_size: f32, angle_deg: f64) -> CoreResult<()> {
    let pages: Vec<(u32, ObjectId)> = doc.get_pages().into_iter().collect();
    let rad = angle_deg.to_radians();
    let cos_a = rad.cos() as f32;
    let sin_a = rad.sin() as f32;
    for (_pnum, pid) in pages {
        let (pw, ph, _) = page_dimensions(doc, pid);
        ensure_helvetica_and_gs(doc, pid, opacity.clamp(0.05, 1.0))?;
        let tx = (pw * 0.25) as f32;
        let ty = (ph * 0.42) as f32;
        let ops = vec![
            Operation::new("q", vec![]),
            Operation::new("gs", vec!["FOSS_WM_GS".into()]),
            Operation::new("rg", vec![0.35.into(), 0.42.into(), 0.55.into()]),
            Operation::new("BT", vec![]),
            Operation::new("Tf", vec!["FOSS_WM_F1".into(), font_size.clamp(12.0, 96.0).into()]),
            Operation::new("Tm", vec![cos_a.into(), sin_a.into(), (-sin_a).into(), cos_a.into(), tx.into(), ty.into()]),
            Operation::new("Tj", vec![Object::string_literal(text)]),
            Operation::new("ET", vec![]),
            Operation::new("Q", vec![]),
        ];
        append_page_ops(doc, pid, ops)?;
    }
    Ok(())
}

fn stamp_page_numbers(doc: &mut Document, position: &str, format_tmpl: &str, start_num: usize) -> CoreResult<()> {
    let pages: Vec<(u32, ObjectId)> = doc.get_pages().into_iter().collect();
    let total = pages.len();
    for (idx, (_pnum, pid)) in pages.into_iter().enumerate() {
        let (pw, ph, _) = page_dimensions(doc, pid);
        ensure_helvetica_and_gs(doc, pid, 0.92)?;
        let n = start_num.saturating_add(idx);
        let label = format_tmpl
            .replace("{n}", &n.to_string())
            .replace("{total}", &total.to_string());
        let (tx, ty) = match position {
            "top-right" => ((pw - 110.0).max(36.0) as f32, (ph - 32.0) as f32),
            "bottom-left" => (42.0_f32, 28.0_f32),
            "bottom-right" => ((pw - 110.0).max(36.0) as f32, 28.0_f32),
            _ => (((pw * 0.5) - 24.0).max(36.0) as f32, 28.0_f32),
        };
        let ops = vec![
            Operation::new("q", vec![]),
            Operation::new("rg", vec![0.2.into(), 0.25.into(), 0.33.into()]),
            Operation::new("BT", vec![]),
            Operation::new("Tf", vec!["FOSS_WM_F1".into(), 10.0.into()]),
            Operation::new("Td", vec![tx.into(), ty.into()]),
            Operation::new("Tj", vec![Object::string_literal(label)]),
            Operation::new("ET", vec![]),
            Operation::new("Q", vec![]),
        ];
        append_page_ops(doc, pid, ops)?;
    }
    Ok(())
}

fn reorder_pdf_pages(doc: &Document, order: &[u32]) -> CoreResult<Document> {
    let page_map = doc.get_pages();
    let total = page_map.len() as u32;
    if order.is_empty() {
        return Err(CoreError::InvalidInput("Provide a non-empty page order list".into()));
    }
    for &p in order {
        if p == 0 || p > total {
            return Err(CoreError::InvalidInput(format!("Page {p} is outside 1..={total}")));
        }
    }
    let mut single_docs = Vec::with_capacity(order.len());
    for &keep in order {
        let mut clone = doc.clone();
        let to_delete: Vec<u32> = (1..=total).filter(|p| *p != keep).collect();
        if !to_delete.is_empty() {
            clone.delete_pages(&to_delete);
        }
        single_docs.push(clone);
    }
    merge_pdfs(single_docs)
}

fn build_resume_docx(resume: &Value) -> CoreResult<Vec<u8>> {
    let name = resume.get("name").and_then(Value::as_str).unwrap_or("Jordan Vance");
    let contact = resume.get("contact").and_then(Value::as_str).unwrap_or("");
    let summary = resume.get("summary").and_then(Value::as_str).unwrap_or("");
    let education = resume.get("education").and_then(Value::as_str).unwrap_or("");
    let experience = resume.get("experience").and_then(Value::as_array).cloned().unwrap_or_default();
    let skills = resume.get("skills").and_then(Value::as_str).unwrap_or("");

    let mut paragraphs = vec![
        format!("<w:p><w:r><w:rPr><w:b/><w:sz w:val=\"32\"/></w:rPr><w:t>{}</w:t></w:r></w:p>", esc_xml(name)),
        format!("<w:p><w:r><w:t>{}</w:t></w:r></w:p>", esc_xml(contact)),
        format!("<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>SUMMARY</w:t></w:r></w:p><w:p><w:r><w:t>{}</w:t></w:r></w:p>", esc_xml(summary)),
        "<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>EXPERIENCE</w:t></w:r></w:p>".to_string(),
    ];
    for item in experience {
        let role = item.get("role").and_then(Value::as_str).unwrap_or("");
        let company = item.get("company").and_then(Value::as_str).unwrap_or("");
        let dates = item.get("dates").and_then(Value::as_str).unwrap_or("");
        let bullets = item.get("bullets").and_then(Value::as_str).unwrap_or("");
        paragraphs.push(format!(
            "<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>{} - {} ({})</w:t></w:r></w:p>",
            esc_xml(role),
            esc_xml(company),
            esc_xml(dates)
        ));
        for line in bullets.lines().filter(|l| !l.trim().is_empty()) {
            paragraphs.push(format!("<w:p><w:r><w:t>- {}</w:t></w:r></w:p>", esc_xml(line.trim())));
        }
    }
    if !education.trim().is_empty() {
        paragraphs.push(format!(
            "<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>EDUCATION</w:t></w:r></w:p><w:p><w:r><w:t>{}</w:t></w:r></w:p>",
            esc_xml(education)
        ));
    }
    paragraphs.push(format!(
        "<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>SKILLS</w:t></w:r></w:p><w:p><w:r><w:t>{}</w:t></w:r></w:p>",
        esc_xml(skills)
    ));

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

fn wrap_pdf_lines(text: &str, max_chars: usize) -> Vec<String> {
    let mut out = Vec::new();
    for raw in text.lines() {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut line = String::new();
        for word in trimmed.split_whitespace() {
            if !line.is_empty() && line.len() + 1 + word.len() > max_chars {
                out.push(std::mem::take(&mut line));
            }
            if !line.is_empty() {
                line.push(' ');
            }
            line.push_str(word);
        }
        if !line.is_empty() {
            out.push(line);
        }
    }
    out
}

fn build_resume_pdf(resume: &Value) -> CoreResult<Vec<u8>> {
    let name = resume.get("name").and_then(Value::as_str).unwrap_or("Jordan Vance");
    let contact = resume.get("contact").and_then(Value::as_str).unwrap_or("");
    let summary = resume.get("summary").and_then(Value::as_str).unwrap_or("");
    let education = resume.get("education").and_then(Value::as_str).unwrap_or("");
    let skills = resume.get("skills").and_then(Value::as_str).unwrap_or("");
    let exp = resume.get("experience").and_then(Value::as_array).cloned().unwrap_or_default();

    let mut ops: Vec<Operation> = Vec::new();
    let mut y = 748.0_f32;
    let push_text = |ops: &mut Vec<Operation>, font: &str, size: f32, x: f32, cur_y: f32, text: &str| {
        ops.push(Operation::new("BT", vec![]));
        ops.push(Operation::new("Tf", vec![font.into(), size.into()]));
        ops.push(Operation::new("Td", vec![x.into(), cur_y.into()]));
        ops.push(Operation::new("Tj", vec![Object::string_literal(text)]));
        ops.push(Operation::new("ET", vec![]));
    };

    push_text(&mut ops, "F2", 18.0, 50.0, y, name);
    y -= 18.0;
    push_text(&mut ops, "F1", 10.0, 50.0, y, contact);
    y -= 22.0;

    let mut emit_section = |heading: &str, lines: Vec<String>| {
        if y < 90.0 { return; }
        push_text(&mut ops, "F2", 11.5, 50.0, y, heading);
        y -= 15.0;
        for line in lines {
            if y < 60.0 { break; }
            push_text(&mut ops, "F1", 10.0, 54.0, y, &line);
            y -= 13.5;
        }
        y -= 8.0;
    };

    emit_section("SUMMARY", wrap_pdf_lines(summary, 86));
    let mut exp_lines = Vec::new();
    for item in exp {
        let role = item.get("role").and_then(Value::as_str).unwrap_or("");
        let company = item.get("company").and_then(Value::as_str).unwrap_or("");
        let dates = item.get("dates").and_then(Value::as_str).unwrap_or("");
        exp_lines.push(format!("{role} - {company} ({dates})"));
        for b in wrap_pdf_lines(item.get("bullets").and_then(Value::as_str).unwrap_or(""), 82) {
            exp_lines.push(format!("- {b}"));
        }
    }
    emit_section("EXPERIENCE", exp_lines);
    if !education.trim().is_empty() {
        emit_section("EDUCATION", wrap_pdf_lines(education, 86));
    }
    emit_section("SKILLS", wrap_pdf_lines(skills, 86));

    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let f1_id = doc.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica" });
    let f2_id = doc.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica-Bold" });
    let res_id = doc.add_object(dictionary! { "Font" => dictionary! { "F1" => f1_id, "F2" => f2_id } });
    let content_bytes = Content { operations: ops }.encode().map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    let content_id = doc.add_object(Stream::new(dictionary! {}, content_bytes));
    let page_id = doc.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => pages_id,
        "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        "Resources" => res_id,
        "Contents" => content_id,
    });
    doc.objects.insert(pages_id, Object::Dictionary(dictionary! {
        "Type" => "Pages",
        "Kids" => vec![page_id.into()],
        "Count" => 1,
    }));
    let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", catalog_id);
    let mut out = Vec::new();
    doc.save_to(&mut out).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    Ok(out)
}

pub(crate) fn build_simple_text_pdf(title: &str, body: &str) -> CoreResult<Vec<u8>> {
    let mut ops: Vec<Operation> = Vec::new();
    let mut y = 748.0_f32;
    let emit = |ops: &mut Vec<Operation>, font: &str, size: f32, cur_y: f32, text: &str| {
        ops.push(Operation::new("BT", vec![]));
        ops.push(Operation::new("Tf", vec![font.into(), size.into()]));
        ops.push(Operation::new("Td", vec![50.0_f32.into(), cur_y.into()]));
        ops.push(Operation::new("Tj", vec![Object::string_literal(text)]));
        ops.push(Operation::new("ET", vec![]));
    };
    emit(&mut ops, "F2", 16.0, y, title);
    y -= 24.0;
    for line in wrap_pdf_lines(body, 88) {
        if y < 54.0 {
            break;
        }
        emit(&mut ops, "F1", 10.5, y, &line);
        y -= 14.0;
    }
    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let f1_id = doc.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica" });
    let f2_id = doc.add_object(dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica-Bold" });
    let res_id = doc.add_object(dictionary! { "Font" => dictionary! { "F1" => f1_id, "F2" => f2_id } });
    let content_bytes = Content { operations: ops }.encode().map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    let content_id = doc.add_object(Stream::new(dictionary! {}, content_bytes));
    let page_id = doc.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => pages_id,
        "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        "Resources" => res_id,
        "Contents" => content_id,
    });
    doc.objects.insert(pages_id, Object::Dictionary(dictionary! {
        "Type" => "Pages",
        "Kids" => vec![page_id.into()],
        "Count" => 1,
    }));
    let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", catalog_id);
    let mut out = Vec::new();
    doc.save_to(&mut out).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    Ok(out)
}

fn parse_page_u32(val: Option<&Value>, default: u32) -> CoreResult<u32> {
    let Some(v) = val else {
        return Ok(default);
    };
    let raw = v.as_u64().ok_or_else(|| CoreError::InvalidInput("Page number must be a positive integer".into()))?;
    u32::try_from(raw).map_err(|_| CoreError::InvalidInput(format!("Page number {raw} is out of range")))
}

pub fn handle_pdf_resume_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "pdf_open_doc" | "pdf_thumbnails" | "pdf_render_page" => {
            let doc = load_pdf_b64(req_str(params, "bytes_b64")?)?;
            let pages = doc.get_pages();
            if method == "pdf_render_page" {
                let target = parse_page_u32(params.get("page"), 1)?;
                let &pid = pages.get(&target).ok_or_else(|| CoreError::InvalidInput(format!("Page {target} not found")))?;
                let mut rendered = render_page_svg(&doc, target, pid, 520.0);
                rendered["ok"] = Value::Bool(true);
                return Ok(Some(rendered));
            }
            let thumbs: Vec<Value> = pages
                .iter()
                .map(|(&pnum, &pid)| render_page_svg(&doc, pnum, pid, 220.0))
                .collect();
            Ok(Some(json!({
                "ok": true,
                "pages": pages.len(),
                "version": doc.version,
                "encrypted": doc.is_encrypted(),
                "page_numbers": pages.keys().copied().collect::<Vec<_>>(),
                "thumbnails": thumbs
            })))
        }
        "pdf_extract_text" => {
            let doc = load_pdf_b64(req_str(params, "bytes_b64")?)?;
            let all_pages: Vec<u32> = doc.get_pages().keys().copied().collect();
            let req_page = if params.get("page").is_some() {
                Some(parse_page_u32(params.get("page"), 1)?)
            } else {
                None
            };
            let page_nums = if let Some(p) = req_page {
                if p == 0 || p > all_pages.len() as u32 {
                    return Err(CoreError::InvalidInput(format!("Page {p} is outside 1..={}", all_pages.len())));
                }
                vec![p]
            } else {
                all_pages
            };
            let text = doc.extract_text(&page_nums).map_err(|e| CoreError::InvalidInput(format!("PDF text extraction failed: {e}")))?;
            Ok(Some(json!({ "ok": true, "text": text, "pages": page_nums.len() })))
        }
        "pdf_merge" | "pdf_merge_pages" => {
            let list = params.get("files").and_then(Value::as_array).ok_or_else(|| CoreError::MissingParam("files".into()))?;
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
            let page = parse_page_u32(params.get("page"), 1)?;
            if method == "pdf_delete_page" {
                if total <= 1 {
                    return Err(CoreError::InvalidInput("Cannot delete the only page".into()));
                }
                if page == 0 || page > total {
                    return Err(CoreError::InvalidInput(format!("Page {page} is outside 1..={total}")));
                }
                doc.delete_pages(&[page]);
            } else {
                let keep_start = parse_page_u32(params.get("start_page"), page)?;
                let keep_end = parse_page_u32(params.get("end_page"), page)?;
                if keep_start == 0 || keep_end > total || keep_start > keep_end {
                    return Err(CoreError::InvalidInput(format!("Invalid page range {keep_start}..={keep_end} for {total}-page PDF")));
                }
                let to_delete: Vec<u32> = (1..=total).filter(|p| *p < keep_start || *p > keep_end).collect();
                if !to_delete.is_empty() {
                    doc.delete_pages(&to_delete);
                }
            }
            let remaining = doc.get_pages().len();
            Ok(Some(json!({ "ok": true, "pages": remaining, "bytes_b64": save_pdf_b64(&mut doc)? })))
        }
        "pdf_reorder_pages" | "pdf_reorganize" => {
            let doc = load_pdf_b64(req_str(params, "bytes_b64")?)?;
            let order_arr = params
                .get("order")
                .and_then(Value::as_array)
                .ok_or_else(|| CoreError::MissingParam("order".into()))?;
            let mut order = Vec::with_capacity(order_arr.len());
            for item in order_arr {
                order.push(parse_page_u32(Some(item), 1)?);
            }
            let mut reordered = reorder_pdf_pages(&doc, &order)?;
            Ok(Some(json!({ "ok": true, "pages": reordered.get_pages().len(), "bytes_b64": save_pdf_b64(&mut reordered)? })))
        }
        "pdf_rotate_page" | "pdf_rotate_pages" => {
            let mut doc = load_pdf_b64(req_str(params, "bytes_b64")?)?;
            let pages = doc.get_pages();
            let total = pages.len() as u32;
            let angle = params.get("degrees").and_then(Value::as_i64).unwrap_or(90);
            let target_page = if params.get("page").is_some() {
                Some(parse_page_u32(params.get("page"), 1)?)
            } else {
                None
            };
            if let Some(tp) = target_page {
                if tp == 0 || tp > total {
                    return Err(CoreError::InvalidInput(format!("Page {tp} is outside 1..={total}")));
                }
            }
            for (pnum, page_id) in pages {
                if target_page.is_some_and(|t| t != pnum) {
                    continue;
                }
                if let Ok(dict) = doc.get_object_mut(page_id).and_then(Object::as_dict_mut) {
                    let cur = dict.get(b"Rotate").and_then(Object::as_i64).unwrap_or(0).rem_euclid(360);
                    let delta = angle.rem_euclid(360);
                    dict.set("Rotate", (cur + delta).rem_euclid(360));
                }
            }
            Ok(Some(json!({ "ok": true, "bytes_b64": save_pdf_b64(&mut doc)? })))
        }
        "pdf_watermark" => {
            let mut doc = load_pdf_b64(req_str(params, "bytes_b64")?)?;
            let text = req_str(params, "text")?;
            let opacity = params.get("opacity").and_then(Value::as_f64).unwrap_or(0.28) as f32;
            let font_size = params.get("font_size").and_then(Value::as_f64).unwrap_or(44.0) as f32;
            let angle = params.get("rotation").and_then(Value::as_f64).unwrap_or(35.0);
            stamp_watermark(&mut doc, text, opacity, font_size, angle)?;
            Ok(Some(json!({ "ok": true, "pages": doc.get_pages().len(), "bytes_b64": save_pdf_b64(&mut doc)? })))
        }
        "pdf_add_page_numbers" | "pdf_page_numbers" => {
            let mut doc = load_pdf_b64(req_str(params, "bytes_b64")?)?;
            let position = opt_str(params, "position", "bottom-center");
            let fmt = opt_str(params, "format", "Page {n} of {total}");
            let start = opt_u64(params, "start_number", 1) as usize;
            stamp_page_numbers(&mut doc, position, fmt, start)?;
            Ok(Some(json!({ "ok": true, "pages": doc.get_pages().len(), "bytes_b64": save_pdf_b64(&mut doc)? })))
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
            let keywords: BTreeSet<String> = job_desc
                .split(|c: char| !c.is_alphanumeric())
                .filter(|w| w.len() >= 3)
                .map(str::to_lowercase)
                .collect();
            let matched: Vec<String> = keywords.iter().filter(|k| resume_text.contains(k.as_str())).cloned().collect();
            let missing: Vec<String> = keywords.iter().filter(|k| !resume_text.contains(k.as_str())).cloned().collect();
            let score = if keywords.is_empty() { 100 } else { (matched.len() * 100 / keywords.len()).min(100) };
            Ok(Some(json!({ "ok": true, "score": score, "matched": matched, "missing": missing, "total_keywords": keywords.len() })))
        }
        "resume_render_html" | "resume_render_preview" => {
            let r = params.get("resume").unwrap_or(params);
            let theme = opt_str(params, "theme", "classic");
            let accent = match theme {
                "modern" => "#1d4ed8",
                "executive" => "#0f766e",
                "minimal" => "#334155",
                _ => "#0f172a",
            };
            let font_stack = if theme == "modern" { "system-ui,sans-serif" } else { "Georgia,serif" };
            let name = esc_xml(r.get("name").and_then(Value::as_str).unwrap_or("Jordan Vance"));
            let contact = esc_xml(r.get("contact").and_then(Value::as_str).unwrap_or(""));
            let summary = esc_xml(r.get("summary").and_then(Value::as_str).unwrap_or(""));
            let education = esc_xml(r.get("education").and_then(Value::as_str).unwrap_or(""));
            let skills = esc_xml(r.get("skills").and_then(Value::as_str).unwrap_or(""));
            let exp_html: String = r.get("experience").and_then(Value::as_array).map(|arr| {
                arr.iter().map(|e| {
                    let role = esc_xml(e.get("role").and_then(Value::as_str).unwrap_or(""));
                    let company = esc_xml(e.get("company").and_then(Value::as_str).unwrap_or(""));
                    let dates = esc_xml(e.get("dates").and_then(Value::as_str).unwrap_or(""));
                    let bullets = e.get("bullets").and_then(Value::as_str).unwrap_or("")
                        .lines().filter(|l| !l.trim().is_empty())
                        .map(|l| format!("<li>{}</li>", esc_xml(l.trim()))).collect::<Vec<_>>().join("");
                    format!("<div style=\"margin-bottom:10px\"><strong>{role}</strong> - {company} <span style=\"float:right;color:#475569\">{dates}</span><ul>{bullets}</ul></div>")
                }).collect()
            }).unwrap_or_default();
            let edu_section = if education.is_empty() {
                String::new()
            } else {
                format!("<h2 style=\"font-size:13px;color:{accent};border-bottom:1px solid #cbd5e1\">EDUCATION</h2><p>{education}</p>")
            };
            let html = format!(
                "<article style=\"font-family:{font_stack};max-width:780px;margin:auto;line-height:1.45;color:#0f172a;background:#ffffff;padding:24px\">\
                <h1 style=\"margin:0;color:{accent};border-bottom:2px solid {accent};padding-bottom:4px\">{name}</h1>\
                <p style=\"margin:4px 0 12px;color:#475569\">{contact}</p>\
                <h2 style=\"font-size:13px;color:{accent};border-bottom:1px solid #cbd5e1\">SUMMARY</h2><p>{summary}</p>\
                <h2 style=\"font-size:13px;color:{accent};border-bottom:1px solid #cbd5e1\">EXPERIENCE</h2>{exp_html}\
                {edu_section}\
                <h2 style=\"font-size:13px;color:{accent};border-bottom:1px solid #cbd5e1\">SKILLS</h2><p>{skills}</p></article>"
            );
            Ok(Some(json!({ "ok": true, "html": html })))
        }
        "resume_export_markdown" => {
            let r = params.get("resume").unwrap_or(params);
            let mut exp_md = String::new();
            if let Some(arr) = r.get("experience").and_then(Value::as_array) {
                for e in arr {
                    let role = e.get("role").and_then(Value::as_str).unwrap_or("");
                    let company = e.get("company").and_then(Value::as_str).unwrap_or("");
                    let dates = e.get("dates").and_then(Value::as_str).unwrap_or("");
                    exp_md.push_str(&format!("\n### {role} - {company} ({dates})\n"));
                    for b in e.get("bullets").and_then(Value::as_str).unwrap_or("").lines().filter(|l| !l.trim().is_empty()) {
                        exp_md.push_str(&format!("- {}\n", b.trim()));
                    }
                }
            }
            let edu = r.get("education").and_then(Value::as_str).unwrap_or("");
            let md = format!(
                "# {}\n{}\n\n## Summary\n{}\n\n## Experience{}\n{}\n\n## Skills\n{}\n",
                r.get("name").and_then(Value::as_str).unwrap_or("Resume"),
                r.get("contact").and_then(Value::as_str).unwrap_or(""),
                r.get("summary").and_then(Value::as_str).unwrap_or(""),
                exp_md,
                if edu.is_empty() { String::new() } else { format!("## Education\n{edu}") },
                r.get("skills").and_then(Value::as_str).unwrap_or("")
            );
            Ok(Some(json!({ "ok": true, "markdown": md })))
        }
        "resume_export_pdf" => {
            let r = params.get("resume").unwrap_or(params);
            let pdf_bytes = build_resume_pdf(r)?;
            Ok(Some(json!({ "ok": true, "bytes_b64": STANDARD.encode(&pdf_bytes), "format": "pdf" })))
        }
        "resume_export_docx" | "resume_export" => {
            let r = params.get("resume").unwrap_or(params);
            if opt_str(params, "format", "docx") == "pdf" {
                let pdf_bytes = build_resume_pdf(r)?;
                return Ok(Some(json!({ "ok": true, "bytes_b64": STANDARD.encode(&pdf_bytes), "format": "pdf" })));
            }
            let docx = build_resume_docx(r)?;
            Ok(Some(json!({ "ok": true, "bytes_b64": STANDARD.encode(&docx), "format": "docx" })))
        }
        "resume_save_profile" | "resume_apply_profile" | "resume_docx_fit" => {
            let r = params.get("resume").cloned().unwrap_or(Value::Null);
            Ok(Some(json!({ "ok": true, "profile": r, "fitted": true })))
        }
        _ => Ok(None),
    }
}
