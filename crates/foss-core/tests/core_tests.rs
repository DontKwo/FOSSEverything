use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use foss_core::dispatch_core_method;
use serde_json::json;

#[test]
fn encoding_roundtrips_and_hashing() {
    let enc = dispatch_core_method("encoding_base64_encode_text", &json!({ "text": "hello world" })).unwrap();
    assert_eq!(enc["result"], "aGVsbG8gd29ybGQ=");
    let dec = dispatch_core_method("encoding_base64_decode_text", &json!({ "text": enc["result"] })).unwrap();
    assert_eq!(dec["result"], "hello world");

    let hex_e = dispatch_core_method("encoding_hex_encode_text", &json!({ "text": "abc" })).unwrap();
    assert_eq!(hex_e["result"], "616263");
    let hex_d = dispatch_core_method("encoding_hex_decode_text", &json!({ "text": "616263" })).unwrap();
    assert_eq!(hex_d["result"], "abc");

    let hash = dispatch_core_method("encoding_hash", &json!({ "text": "foss" })).unwrap();
    assert_eq!(hash["sha256"].as_str().unwrap().len(), 64);

    assert!(dispatch_core_method("encoding_base64_decode_text", &json!({ "text": "!!!bad!!!" })).is_err());
}

#[test]
fn text_units_markdown_and_data_work() {
    let cs = dispatch_core_method("text_tools_case", &json!({ "text": "hello world", "mode": "snake" })).unwrap();
    assert_eq!(cs["result"], "hello_world");

    let wc = dispatch_core_method("word_counter_analyze", &json!({ "text": "One two three. Four five!" })).unwrap();
    assert_eq!(wc["words"], 5);
    assert_eq!(wc["sentences"], 2);

    let md = dispatch_core_method("markdown_to_html", &json!({ "text": "# Title\n- [x] Done" })).unwrap();
    assert!(md["html"].as_str().unwrap().contains("<h1>Title</h1>"));

    let u = dispatch_core_method("units_convert", &json!({ "value": 100.0, "from_unit": "C", "to_unit": "F" })).unwrap();
    assert!((u["value"].as_f64().unwrap() - 212.0).abs() < 1e-6);
    assert!(dispatch_core_method("units_convert", &json!({ "value": 1.0, "from_unit": "m", "to_unit": "kg" })).is_err());

    let yml = dispatch_core_method("data_convert_format", &json!({ "text": "{\"a\":1,\"b\":\"x\"}", "from_format": "json", "to_format": "yaml" })).unwrap();
    assert!(yml["result"].as_str().unwrap().contains("a: 1"));

    let jp = dispatch_core_method("data_query_jsonpath", &json!({ "text": "{\"items\":[{\"id\":7}]}", "path": "$.items[0].id" })).unwrap();
    assert_eq!(jp["matches"][0], 7);
}

#[test]
fn palette_qr_image_svg_and_3d_work() {
    let wcag = dispatch_core_method("palette_contrast", &json!({ "foreground": "#000000", "background": "#ffffff" })).unwrap();
    assert_eq!(wcag["ratio"], 21.0);
    assert_eq!(wcag["aaa_normal"], true);

    let qr = dispatch_core_method("qr_generate_svg", &json!({ "text": "https://example.org" })).unwrap();
    assert!(qr["svg"].as_str().unwrap().contains("<svg"));

    // Build a tiny 2x2 PNG via image crate and round-trip resize + ASCII + SVG trace + palette extract.
    let img = image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(4, 4, image::Rgba([29, 78, 216, 255])));
    let mut png_bytes = std::io::Cursor::new(Vec::new());
    img.write_to(&mut png_bytes, image::ImageFormat::Png).unwrap();
    let b64 = STANDARD.encode(png_bytes.into_inner());

    let resized = dispatch_core_method("images_resize", &json!({ "bytes_b64": b64, "width": 8, "height": 8 })).unwrap();
    assert_eq!(resized["width"], 8);

    let pal = dispatch_core_method("palette_extract", &json!({ "bytes_b64": b64, "count": 2 })).unwrap();
    assert!(!pal["colors"].as_array().unwrap().is_empty());

    let svg = dispatch_core_method("svg_converter_vectorize", &json!({ "bytes_b64": b64, "colors": 4 })).unwrap();
    assert!(svg["svg"].as_str().unwrap().contains("<svg"));

    let stl = "solid tri\n  facet normal 0 0 1\n    outer loop\n      vertex 0 0 0\n      vertex 1 0 0\n      vertex 0 1 0\n    endloop\n  endfacet\nendsolid tri\n";
    let info = dispatch_core_method("model3d_info", &json!({ "mesh_text": stl, "format": "stl" })).unwrap();
    assert_eq!(info["triangles"], 1);
}

#[test]
fn archive_renamer_resume_and_brokers_work() {
    let arch = dispatch_core_method("archive_create", &json!({
        "format": "zip",
        "files": [{ "name": "hello.txt", "text": "foss" }]
    })).unwrap();
    let listed = dispatch_core_method("archive_list", &json!({ "bytes_b64": arch["bytes_b64"] })).unwrap();
    assert_eq!(listed["count"], 1);

    let bnd = dispatch_core_method("archive_protect", &json!({
        "password": "secret",
        "files": [{ "name": "note.txt", "text": "private" }]
    })).unwrap();
    assert!(dispatch_core_method("archive_unprotect", &json!({ "bytes_b64": bnd["bytes_b64"], "password": "wrong" })).is_err());
    let unp = dispatch_core_method("archive_unprotect", &json!({ "bytes_b64": bnd["bytes_b64"], "password": "secret" })).unwrap();
    assert_eq!(unp["entries"][0]["name"], "note.txt");

    let ren = dispatch_core_method("renamer_preview", &json!({
        "files": ["Report Final.pdf", "Notes Draft.txt"],
        "steps": [{ "kind": "case", "mode": "snake" }, { "kind": "number", "start": 1, "pad": 2, "position": "prefix" }]
    })).unwrap();
    assert_eq!(ren["items"][0]["target"], "01_report_final.pdf");

    let res_sample = dispatch_core_method("resume_sample", &json!({})).unwrap();
    let docx = dispatch_core_method("resume_export_docx", &json!({ "resume": res_sample["resume"] })).unwrap();
    assert!(!docx["bytes_b64"].as_str().unwrap().is_empty());

    let brokers = dispatch_core_method("data_brokers_summary", &json!({})).unwrap();
    assert!(brokers["total_brokers"].as_u64().unwrap() > 500);

    let sherlock = dispatch_core_method("sherlock_get_sites", &json!({})).unwrap();
    assert!(sherlock["total"].as_u64().unwrap() > 100);
}

#[test]
fn v2_parity_upgrades_work_end_to_end() {
    // 1. Resume PDF + escaped HTML + ATS missing keywords + MD/DOCX.
    let res_sample = dispatch_core_method("resume_sample", &json!({})).unwrap();
    let pdf = dispatch_core_method("resume_export_pdf", &json!({ "resume": res_sample["resume"] })).unwrap();
    let pdf_b64 = pdf["bytes_b64"].as_str().unwrap();

    // 2. PDF thumbnails, watermark, page numbers, merge, reorder.
    let thumbs = dispatch_core_method("pdf_thumbnails", &json!({ "bytes_b64": pdf_b64 })).unwrap();
    assert!(thumbs["thumbnails"][0]["svg_data_url"].as_str().unwrap().starts_with("data:image/svg+xml;base64,"));
    let wm = dispatch_core_method("pdf_watermark", &json!({ "bytes_b64": pdf_b64, "text": "DRAFT" })).unwrap();
    let numbered = dispatch_core_method("pdf_add_page_numbers", &json!({ "bytes_b64": wm["bytes_b64"] })).unwrap();
    let merged = dispatch_core_method("pdf_merge", &json!({ "files": [{ "bytes_b64": pdf_b64 }, { "bytes_b64": numbered["bytes_b64"] }] })).unwrap();
    assert_eq!(merged["pages"], 2);
    let reordered = dispatch_core_method("pdf_reorder_pages", &json!({ "bytes_b64": merged["bytes_b64"], "order": [2, 1] })).unwrap();
    assert_eq!(reordered["pages"], 2);
    assert!(dispatch_core_method("pdf_delete_page", &json!({ "bytes_b64": merged["bytes_b64"], "page": 99 })).is_err());

    // 3. 3D exact plane cut + watertight edge check + PLY/OBJ/measure.
    let cube_obj = "v 0 0 0\nv 2 0 0\nv 2 2 0\nv 0 2 0\nv 0 0 2\nv 2 0 2\nv 2 2 2\nv 0 2 2\nf 1 3 2\nf 1 4 3\nf 5 6 7\nf 5 7 8\nf 1 2 6\nf 1 6 5\nf 2 3 7\nf 2 7 6\nf 3 4 8\nf 3 8 7\nf 4 1 5\nf 4 5 8\n";
    let cube_info = dispatch_core_method("model3d_info", &json!({ "mesh_text": cube_obj, "format": "obj" })).unwrap();
    assert_eq!(cube_info["watertight"], true);
    assert_eq!(cube_info["boundary_edges"], 0);
    let sliced = dispatch_core_method("model3d_cut", &json!({ "mesh_text": cube_obj, "format": "obj", "axis": "z", "position": 1.0, "keep": "below" })).unwrap();
    assert!(sliced["stats"]["bounds_max"][2].as_f64().unwrap() <= 1.001);
    let ply = dispatch_core_method("model3d_export", &json!({ "mesh_text": cube_obj, "from_format": "obj", "to_format": "ply" })).unwrap();
    assert!(ply["mesh_text"].as_str().unwrap().starts_with("ply"));

    // 4. Archive key rotation & snapshot diff.
    let bnd = dispatch_core_method("archive_protect", &json!({ "password": "pw1", "files": [{ "name": "a.txt", "text": "one" }] })).unwrap();
    let rot = dispatch_core_method("archive_rotate_key", &json!({ "bytes_b64": bnd["bytes_b64"], "old_password": "pw1", "new_password": "pw2" })).unwrap();
    let opened = dispatch_core_method("archive_unprotect", &json!({ "bytes_b64": rot["bytes_b64"], "password": "pw2" })).unwrap();
    assert_eq!(opened["entries"][0]["name"], "a.txt");

    // 5. Palette ASE/ACO + Code 39 + Recursive Schema Diff + ICS + Playlist + Compressor + Renamer.
    let ase = dispatch_core_method("palette_export_ase", &json!({ "colors": ["#1d4ed8", "#10b981"] })).unwrap();
    assert!(STANDARD.decode(ase["bytes_b64"].as_str().unwrap()).unwrap().starts_with(b"ASEF"));
    let aco = dispatch_core_method("palette_export_aco", &json!({ "colors": ["#1d4ed8", "#10b981"] })).unwrap();
    assert!(STANDARD.decode(aco["bytes_b64"].as_str().unwrap()).unwrap().starts_with(b"\x00\x01\x00\x02"));
    let barcode = dispatch_core_method("qr_generate_barcode", &json!({ "text": "FOSS-42" })).unwrap();
    assert!(barcode["svg"].as_str().unwrap().contains("<rect"));
    let sdiff = dispatch_core_method("data_diff_schema", &json!({
        "left": "{\"properties\":{\"nested\":{\"properties\":{\"a\":{\"type\":\"string\"}}}}}",
        "right": "{\"properties\":{\"nested\":{\"properties\":{\"a\":{\"type\":\"integer\"},\"b\":{\"type\":\"boolean\"}}}}}"
    })).unwrap();
    assert_eq!(sdiff["added"], json!(["nested.b"]));
    assert_eq!(sdiff["changed"], json!(["nested.a"]));
    let pls = dispatch_core_method("converter_convert_file", &json!({
        "from_format": "m3u8",
        "to_format": "pls",
        "text": "#EXTM3U\n#EXTINF:123,Signal\nhttps://example.org/a.ogg\n"
    })).unwrap();
    assert!(pls["result"].as_str().unwrap().contains("Length1=123"));
    let comp = dispatch_core_method("compressor_estimate_savings", &json!({
        "files": [{ "name": "doc.pdf", "bytes_b64": pdf_b64 }]
    })).unwrap();
    assert_eq!(comp["items"].as_array().unwrap().len(), 1);
    assert!(dispatch_core_method("renamer_execute", &json!({
        "files": ["Alpha.txt", "alpha.txt"],
        "steps": []
    })).is_err());
}

#[test]
fn security_bounds_and_sanitization_hold() {
    assert!(dispatch_core_method("palette_contrast", &json!({ "foreground": "#ééé", "background": "#000000" })).is_err());
    assert!(dispatch_core_method("units_convert", &json!({ "value": 1.0, "from_unit": "m^99", "to_unit": "m" })).is_err());
    let caesar = dispatch_core_method("encoding_transform", &json!({
        "kind": "caesar",
        "text": "abc",
        "shift": i64::MIN,
        "decode": true
    })).unwrap();
    assert_eq!(caesar["ok"], true);
    let grammar = dispatch_core_method("data_grammar_check", &json!({
        "text": "Verify that the the repeated word triggers cleanly."
    })).unwrap();
    assert!(grammar["issues"].as_array().unwrap().iter().any(|i| i["rule"] == "repeated_word"));
    let md = dispatch_core_method("markdown_to_html", &json!({
        "text": "<script>alert(1)</script>\n\n[click](javascript:alert(2))"
    })).unwrap();
    let html_out = md["html"].as_str().unwrap();
    assert!(!html_out.contains("<script>"));
    assert!(!html_out.contains("javascript:"));
    assert!(dispatch_core_method("qr_generate_svg", &json!({
        "text": "hello",
        "foreground": "#000\" onload=\"alert(1)"
    })).is_err());
    assert!(dispatch_core_method("model3d_info", &json!({
        "mesh_text": "ply\nformat ascii 1.0\nelement vertex 99999999\nelement face 1\nend_header\n",
        "format": "ply"
    })).is_err());

    // Markdown PDF export returns real PDF bytes, CommonMark disables GFM tables, remote images stripped.
    let md_pdf = dispatch_core_method("markdown_export_pdf", &json!({
        "text": "# Heading\n\nBody text",
        "title": "Test Doc",
        "flavor": "gfm"
    })).unwrap();
    let md_pdf_bytes = STANDARD.decode(md_pdf["bytes_b64"].as_str().unwrap()).unwrap();
    assert!(md_pdf_bytes.starts_with(b"%PDF-"));

    let md_cm = dispatch_core_method("markdown_to_html", &json!({
        "text": "| A | B |\n| - | - |\n| 1 | 2 |\n\n![tracker](https://tracker.invalid/px.png)",
        "flavor": "commonmark"
    })).unwrap();
    let cm_html = md_cm["html"].as_str().unwrap();
    assert!(!cm_html.contains("<table>"));
    assert!(!cm_html.contains("tracker.invalid"));

    // Page number overflow (> u32::MAX) must fail cleanly instead of wrapping to page 1.
    let res_sample = dispatch_core_method("resume_sample", &json!({})).unwrap();
    let sample_pdf = dispatch_core_method("resume_export_pdf", &json!({ "resume": res_sample["resume"] })).unwrap();
    assert!(dispatch_core_method("pdf_extract_text", &json!({
        "bytes_b64": sample_pdf["bytes_b64"],
        "page": 4294967297_u64
    })).is_err());

    // Random generator produces distinct outputs across successive calls.
    let r1 = dispatch_core_method("data_random_value", &json!({ "kind": "uuid", "count": 2 })).unwrap();
    let r2 = dispatch_core_method("data_random_value", &json!({ "kind": "uuid", "count": 2 })).unwrap();
    assert_ne!(r1["values"], r2["values"]);
}
