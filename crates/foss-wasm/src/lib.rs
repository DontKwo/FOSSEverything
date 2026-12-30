use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn foss_dispatch(method: &str, params_json: &str) -> String {
    foss_core::dispatch_core_json(method, params_json)
}

#[wasm_bindgen]
pub fn foss_core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[wasm_bindgen]
pub fn foss_is_desktop_only(method: &str) -> bool {
    foss_core::is_desktop_only_method(method)
}
