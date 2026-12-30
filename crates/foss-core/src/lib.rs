//! Pure-Rust computational core for FOSSEverything across desktop and WebAssembly.

pub mod archive_meta;
pub mod brokers_sherlock;
pub mod data;
pub mod encoding;
pub mod image_svg;
pub mod markdown;
pub mod model3d;
pub mod palette;
pub mod pdf_resume;
pub mod qr;
pub mod renamer;
pub mod text;
pub mod units;

use std::fmt;

use serde_json::{json, Value};

#[derive(Debug)]
pub enum CoreError {
    MissingParam(String),
    InvalidInput(String),
    DesktopRequired(String),
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MissingParam(key) => write!(f, "Missing required parameter '{key}'"),
            Self::InvalidInput(msg) => write!(f, "{msg}"),
            Self::DesktopRequired(method) => write!(
                f,
                "Method '{method}' requires the native desktop runtime (FFmpeg, Tesseract, OS sockets, or optional Python worker)."
            ),
        }
    }
}

impl std::error::Error for CoreError {}

pub type CoreResult<T> = Result<T, CoreError>;

pub(crate) fn req_str<'a>(params: &'a Value, key: &str) -> CoreResult<&'a str> {
    params
        .get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| CoreError::MissingParam(key.to_string()))
}

pub(crate) fn opt_str<'a>(params: &'a Value, key: &str, default: &'a str) -> &'a str {
    params.get(key).and_then(Value::as_str).unwrap_or(default)
}

pub(crate) fn opt_bool(params: &Value, key: &str, default: bool) -> bool {
    params.get(key).and_then(Value::as_bool).unwrap_or(default)
}

pub(crate) fn opt_u64(params: &Value, key: &str, default: u64) -> u64 {
    params.get(key).and_then(Value::as_u64).unwrap_or(default)
}

pub(crate) fn opt_f64(params: &Value, key: &str, default: f64) -> f64 {
    params.get(key).and_then(Value::as_f64).unwrap_or(default)
}

pub static DESKTOP_ONLY_PREFIXES: &[&str] = &[
    "ocr_",
    "images_remove_background",
    "images_models_",
    "images_download_model",
    "images_delete_model",
    "images_prefetch_models",
    "media_",
    "network_",
    "sherlock_search",
    "sherlock_update",
    "data_brokers_send_smtp",
    "data_brokers_check_replies",
    "data_brokers_test_connection",
    "data_brokers_check_form",
    "data_brokers_analyze_form",
    "data_brokers_execute_assisted_form",
    "data_brokers_run_autopilot",
    "data_hdf5_",
    "pdf_to_docx",
    "pdf_protect",
    "pdf_unlock",
    "pdf_sign",
    "pdf_verify_signatures",
    "pdf_create_searchable_pdf",
    "data_hdf5_",
];

pub fn is_desktop_only_method(method: &str) -> bool {
    DESKTOP_ONLY_PREFIXES.iter().any(|prefix| method.starts_with(prefix))
}

/// Dispatch a FOSSEverything API method into pure-Rust `foss-core`.
pub fn dispatch_core_method(method: &str, params: &Value) -> CoreResult<Value> {
    if method == "ping" {
        return Ok(json!({ "ok": true, "pong": true, "engine": "foss-core-rust" }));
    }
    if method == "get_version" {
        return Ok(json!({ "ok": true, "version": env!("CARGO_PKG_VERSION"), "engine": "foss-core-rust" }));
    }
    if let Some(res) = encoding::handle_encoding_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = text::handle_text_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = markdown::handle_markdown_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = units::handle_units_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = data::handle_data_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = palette::handle_palette_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = qr::handle_qr_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = image_svg::handle_image_svg_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = archive_meta::handle_archive_meta_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = model3d::handle_model3d_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = pdf_resume::handle_pdf_resume_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = renamer::handle_renamer_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = brokers_sherlock::handle_brokers_sherlock_method(method, params)? {
        return Ok(res);
    }
    Err(CoreError::DesktopRequired(method.to_string()))
}

/// Format any dispatch result into the canonical WebApi JSON envelope.
pub fn dispatch_core_json(method: &str, params_json: &str) -> String {
    let params: Value = match serde_json::from_str(params_json) {
        Ok(val) => val,
        Err(err) => {
            return json!({
                "ok": false,
                "code": "InvalidJson",
                "error": format!("Invalid JSON parameters: {err}")
            })
            .to_string();
        }
    };
    match dispatch_core_method(method, &params) {
        Ok(val) => val.to_string(),
        Err(CoreError::DesktopRequired(name)) => json!({
            "ok": false,
            "desktop_only": true,
            "code": "DESKTOP_RUNTIME_REQUIRED",
            "error": CoreError::DesktopRequired(name).to_string()
        })
        .to_string(),
        Err(err) => json!({
            "ok": false,
            "code": "CoreError",
            "error": err.to_string()
        })
        .to_string(),
    }
}
