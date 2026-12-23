//! WebAssembly entrypoint exposing `foss-core` stateless tools natively to Web & Android UIs.

use serde_json::json;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn foss_dispatch(method: &str, params_json: &str) -> String {
    foss_core::dispatch_core_json(method, params_json)
}

#[wasm_bindgen]
pub fn foss_capabilities_json() -> String {
    json!({
        "ok": true,
        "engine": "foss-wasm",
        "version": env!("CARGO_PKG_VERSION"),
        "pure_wasm_tools": [
            "encoding",
            "text_tools",
            "word_counter",
            "unit_converter",
            "data",
            "markdown",
            "palette",
            "qr",
            "renamer",
            "archive",
            "metadata",
            "resume",
            "model3d"
        ],
        "desktop_only_tools": [
            "ocr",
            "images",
            "collage",
            "svg_converter",
            "media",
            "playlist",
            "converter",
            "compressor",
            "pdf",
            "network_monitor",
            "sherlock",
            "data_brokers"
        ]
    })
    .to_string()
}
