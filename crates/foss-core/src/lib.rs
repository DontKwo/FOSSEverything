//! Pure-Rust computational core for FOSSEverything across desktop Tauri v2, WebAssembly (Pages), and Android.

pub mod archive_meta;
pub mod data;
pub mod encoding;
pub mod markdown;
pub mod model_pdf;
pub mod palette;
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
            Self::MissingParam(k) => write!(f, "Missing required parameter '{k}'"),
            Self::InvalidInput(msg) => write!(f, "{msg}"),
            Self::DesktopRequired(method) => write!(
                f,
                "Feature '{method}' requires the desktop worker runtime (PyMuPDF, OpenCASCADE, FFmpeg, OCR, rembg, yt-dlp, HDF5, or OS networking)."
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

pub static DESKTOP_ONLY_PREFIXES: &[&str] = &[
    "ocr_",
    "images_remove_bg",
    "images_models_",
    "media_",
    "playlist_download",
    "playlist_spotify",
    "playlist_youtube",
    "network_",
    "sherlock_",
    "data_brokers_send",
    "data_hdf5_",
    "pdf_to_docx",
    "pdf_sign",
    "model3d_step",
    "model3d_iges",
];

pub fn is_desktop_only_method(method: &str) -> bool {
    DESKTOP_ONLY_PREFIXES.iter().any(|p| method.starts_with(p))
}

/// Dispatch a FOSSEverything API method synchronously into pure Rust `foss-core`.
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
    if let Some(res) = renamer::handle_renamer_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = qr::handle_qr_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = archive_meta::handle_archive_meta_method(method, params)? {
        return Ok(res);
    }
    if let Some(res) = model_pdf::handle_model_pdf_resume_method(method, params)? {
        return Ok(res);
    }
    Err(CoreError::DesktopRequired(method.to_string()))
}

/// Format any Result<Value, CoreError> cleanly into a standardized WebApi JSON envelope.
pub fn dispatch_core_json(method: &str, params_json: &str) -> String {
    let params: Value = match serde_json::from_str(params_json) {
        Ok(v) => v,
        Err(e) => {
            return json!({
                "ok": false,
                "code": "InvalidJson",
                "error": format!("Invalid JSON parameters: {e}")
            })
            .to_string();
        }
    };
    match dispatch_core_method(method, &params) {
        Ok(v) => v.to_string(),
        Err(CoreError::DesktopRequired(m)) => json!({
            "ok": false,
            "desktop_only": true,
            "code": "DESKTOP_RUNTIME_REQUIRED",
            "error": CoreError::DesktopRequired(m).to_string(),
        })
        .to_string(),
        Err(e) => json!({
            "ok": false,
            "code": "CoreError",
            "error": e.to_string(),
        })
        .to_string(),
    }
}
