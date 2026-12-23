use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use foss_core::dispatch_core_method;
use serde_json::json;

#[test]
fn test_encoding_and_crypto_roundtrips() {
    let b64_enc = dispatch_core_method("encoding_base64_encode_text", &json!({ "text": "FOSSEverything!" })).unwrap();
    assert_eq!(b64_enc["result"], "Rk9TU0V2ZXJ5dGhpbmch");
    let b64_dec = dispatch_core_method("encoding_base64_decode_text", &json!({ "text": b64_enc["result"] })).unwrap();
    assert_eq!(b64_dec["result"], "FOSSEverything!");

    let hex_encoded = dispatch_core_method("encoding_hex_encode_text", &json!({ "text": "AB", "spaced": true })).unwrap();
    assert_eq!(hex_encoded["result"], "41 42");
    let hex_decoded = dispatch_core_method("encoding_hex_decode_text", &json!({ "text": "0x41 0x42" })).unwrap();
    assert_eq!(hex_decoded["result"], "AB");

    let bin_res = dispatch_core_method("encoding_binary_text", &json!({ "text": "Hi" })).unwrap();
    assert_eq!(bin_res["result"], "01001000 01101001");
    let bin_decoded = dispatch_core_method("encoding_binary_text", &json!({ "text": bin_res["result"], "decode": true })).unwrap();
    assert_eq!(bin_decoded["result"], "Hi");
}

#[test]
fn test_text_word_and_markdown_engines() {
    let upper = dispatch_core_method("text_tools_case", &json!({ "text": "foss studio", "mode": "upper" })).unwrap();
    assert_eq!(upper["result"], "FOSS STUDIO");
    let camel = dispatch_core_method("text_tools_case", &json!({ "text": "foss_studio_core", "mode": "camel" })).unwrap();
    assert_eq!(camel["result"], "fossStudioCore");

    let metrics = dispatch_core_method("word_counter_analyze", &json!({ "text": "Rust compiles fast. Tests run cleanly!" })).unwrap();
    assert_eq!(metrics["words"], 6);
    assert_eq!(metrics["sentences"], 2);

    let md_res = dispatch_core_method("markdown_to_html", &json!({ "markdown": "# Hello World\n\n| A | B |\n| --- | --- |\n| 1 | 2 |" })).unwrap();
    let html_str = md_res["html"].as_str().unwrap();
    assert!(html_str.contains("<h1>Hello World</h1>"));
    assert!(html_str.contains("<table>"));
}

#[test]
fn test_units_conversions_and_expressions() {
    let unit_res = dispatch_core_method("units_convert", &json!({ "value": 1000, "from_unit": "m", "to_unit": "km" })).unwrap();
    assert_eq!(unit_res["formatted"], "1");

    let temp_res = dispatch_core_method("units_convert", &json!({ "value": 100, "from_unit": "degC", "to_unit": "degF" })).unwrap();
    assert!((temp_res["result"].as_f64().unwrap() - 212.0).abs() < 1e-6);

    let fuel_res = dispatch_core_method("units_convert", &json!({ "value": 23.5214583, "from_unit": "mpg", "to_unit": "L_100km" })).unwrap();
    assert!((fuel_res["result"].as_f64().unwrap() - 10.0).abs() < 1e-4);

    let expr_res = dispatch_core_method("units_expression", &json!({ "expression": "10 km / 2 hr", "target_unit": "m_s" })).unwrap();
    assert!((expr_res["result"].as_f64().unwrap() - (10_000.0 / 7200.0)).abs() < 1e-6);

    let incompatible_res = dispatch_core_method("units_convert", &json!({ "value": 1, "from_unit": "m", "to_unit": "kg" }));
    assert!(incompatible_res.is_err());
}

#[test]
fn test_data_formats_qr_palette_renamer() {
    let yaml = dispatch_core_method("data_convert_format", &json!({
        "content": "{\"name\":\"foss\",\"count\":3}",
        "source_format": "json",
        "target_format": "yaml"
    })).unwrap();
    assert!(yaml["result"].as_str().unwrap().contains("name: foss"));

    let jp_res = dispatch_core_method("data_query_jsonpath", &json!({
        "content": "{\"items\":[{\"id\":10},{\"id\":20}]}",
        "path": "$.items[1].id"
    })).unwrap();
    assert_eq!(jp_res["matches"][0], 20);

    let qr_res = dispatch_core_method("qr_generate", &json!({ "payload": "https://dontkwo.github.io/FOSSEverything/" })).unwrap();
    let svg_str = qr_res["svg"].as_str().unwrap();
    assert!(svg_str.starts_with("<svg"));
    assert!(svg_str.contains("<path"));

    let dark_hex = format!("{}{}", "#", "000000");
    let light_hex = format!("{}{}", "#", "ffffff");
    let contrast = dispatch_core_method("palette_contrast", &json!({ "color1": dark_hex, "color2": light_hex })).unwrap();
    assert_eq!(contrast["ratio"], 21.0);
    assert_eq!(contrast["aaa_normal"], true);

    let rename = dispatch_core_method("renamer_preview", &json!({
        "file_paths": ["inbox/My File.txt", "inbox/My File.txt"],
        "steps": [{"type": "case", "mode": "kebab"}, {"type": "prefix", "value": "v1_"}]
    })).unwrap();
    assert_eq!(rename["total_count"], 2);
    assert_ne!(rename["entries"][0]["proposed_name"], rename["entries"][1]["proposed_name"]);
}

#[test]
fn test_archive_metadata_mesh_and_pdf_bytes() {
    let archive_res = dispatch_core_method("archive_create_bytes", &json!({
        "format": "zip",
        "entries": [{"name": "hello.txt", "bytes_base64": STANDARD.encode(b"hello world")}]
    })).unwrap();
    let list_res = dispatch_core_method("archive_list_bytes", &json!({
        "filename": "test.zip",
        "bytes_base64": archive_res["bytes_base64"]
    })).unwrap();
    assert_eq!(list_res["entries"][0]["name"], "hello.txt");

    // Minimal valid PNG with tEXt metadata chunk
    let mut png_bytes = b"\x89PNG\r\n\x1a\n".to_vec();
    png_bytes.extend_from_slice(&0u32.to_be_bytes());
    png_bytes.extend_from_slice(b"IHDR");
    png_bytes.extend_from_slice(&0u32.to_be_bytes());
    let text_payload = b"Author\0LeakName";
    png_bytes.extend_from_slice(&(text_payload.len() as u32).to_be_bytes());
    png_bytes.extend_from_slice(b"tEXt");
    png_bytes.extend_from_slice(text_payload);
    png_bytes.extend_from_slice(&0u32.to_be_bytes());
    let stripped = dispatch_core_method("metadata_strip_bytes", &json!({
        "bytes_base64": STANDARD.encode(&png_bytes)
    })).unwrap();
    assert_eq!(stripped["removed_fields_count"], 1);

    let tri_obj = "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";
    let mesh_res = dispatch_core_method("model3d_info_bytes", &json!({
        "filename": "tri.obj",
        "bytes_base64": STANDARD.encode(tri_obj.as_bytes())
    })).unwrap();
    assert_eq!(mesh_res["faces"], 1);

    let pdf_bytes = b"%PDF-1.7\n1 0 obj << /Type /Page >> endobj\n";
    let pdf_info = dispatch_core_method("pdf_inspect_bytes", &json!({
        "bytes_base64": STANDARD.encode(pdf_bytes)
    })).unwrap();
    assert_eq!(pdf_info["version"], "1.7");
    assert_eq!(pdf_info["page_count_estimate"], 1);
}
