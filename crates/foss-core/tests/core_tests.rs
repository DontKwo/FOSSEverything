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
