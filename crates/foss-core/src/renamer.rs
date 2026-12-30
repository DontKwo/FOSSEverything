use std::collections::HashMap;

use regex::Regex;
use serde_json::{json, Value};

use crate::{opt_str, CoreError, CoreResult};

pub fn apply_renamer_steps(names: &[String], steps: &[Value]) -> CoreResult<Vec<Value>> {
    let mut results = Vec::with_capacity(names.len());
    let mut target_counts: HashMap<String, usize> = HashMap::new();
    let mut mapped = Vec::with_capacity(names.len());

    for (idx, original) in names.iter().enumerate() {
        let (mut stem, mut ext) = match original.rsplit_once('.') {
            Some((s, e)) => (s.to_string(), format!(".{e}")),
            None => (original.clone(), String::new()),
        };
        for step in steps {
            let kind = opt_str(step, "kind", "");
            match kind {
                "prefix" => stem = format!("{}{stem}", opt_str(step, "value", "")),
                "suffix" => stem = format!("{stem}{}", opt_str(step, "value", "")),
                "replace" => {
                    let find = opt_str(step, "find", "");
                    let rep = opt_str(step, "replace", "");
                    if !find.is_empty() {
                        stem = stem.replace(find, rep);
                    }
                }
                "regex" => {
                    let pat = opt_str(step, "pattern", "");
                    let rep = opt_str(step, "replace", "");
                    if !pat.is_empty() {
                        let re = Regex::new(pat).map_err(|e| CoreError::InvalidInput(format!("Regex error: {e}")))?;
                        stem = re.replace_all(&stem, rep).into_owned();
                    }
                }
                "case" => {
                    let mode = opt_str(step, "mode", "lower");
                    stem = crate::text::case_transform(&stem, mode)?;
                }
                "number" => {
                    let start = step.get("start").and_then(Value::as_u64).unwrap_or(1) as usize;
                    let pad = step.get("pad").and_then(Value::as_u64).unwrap_or(3) as usize;
                    let pos = opt_str(step, "position", "suffix");
                    let num = format!("{:0width$}", start + idx, width = pad);
                    stem = if pos == "prefix" { format!("{num}_{stem}") } else { format!("{stem}_{num}") };
                }
                "extension" => {
                    let next_ext = opt_str(step, "value", "").trim_start_matches('.');
                    if !next_ext.is_empty() {
                        ext = format!(".{next_ext}");
                    }
                }
                "trim" => stem = stem.trim().to_string(),
                _ => {}
            }
        }
        let target = format!("{stem}{ext}");
        *target_counts.entry(target.clone()).or_default() += 1;
        mapped.push((original.clone(), target));
    }

    for (original, target) in mapped {
        let collision = target_counts.get(&target).copied().unwrap_or(0) > 1;
        results.push(json!({
            "original": original,
            "target": target,
            "changed": original != target,
            "collision": collision
        }));
    }
    Ok(results)
}

pub fn handle_renamer_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "renamer_presets" => Ok(Some(json!({
            "ok": true,
            "presets": [
                { "id": "clean_snake", "name": "Clean Snake Case", "steps": [{ "kind": "trim" }, { "kind": "case", "mode": "snake" }] },
                { "id": "sequential", "name": "Numbered Sequence", "steps": [{ "kind": "number", "start": 1, "pad": 3, "position": "prefix" }] },
                { "id": "date_prefix", "name": "2026 Dated Prefix", "steps": [{ "kind": "prefix", "value": "2026-12-30_" }] }
            ]
        }))),
        "renamer_preview" | "renamer_apply" | "renamer_execute" => {
            let files: Vec<String> = params
                .get("files")
                .and_then(Value::as_array)
                .ok_or_else(|| CoreError::MissingParam("files".into()))?
                .iter()
                .filter_map(Value::as_str)
                .map(ToOwned::to_owned)
                .collect();
            let steps = params.get("steps").and_then(Value::as_array).cloned().unwrap_or_default();
            let preview = apply_renamer_steps(&files, &steps)?;
            let collisions = preview.iter().filter(|r| r["collision"].as_bool().unwrap_or(false)).count();
            Ok(Some(json!({ "ok": true, "items": preview, "collisions": collisions })))
        }
        _ => Ok(None),
    }
}
