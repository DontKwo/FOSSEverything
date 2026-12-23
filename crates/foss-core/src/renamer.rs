//! Deterministic batch renaming pipeline, conflict resolver, and starter recipes.

use std::collections::HashMap;
use std::path::Path;

use regex::Regex;
use serde_json::{json, Value};

use crate::{CoreError, CoreResult};

fn split_dir_stem_ext(full_path: &str) -> (String, String, String) {
    let path_obj = Path::new(full_path);
    let parent = path_obj.parent().map(|parent_dir| parent_dir.to_string_lossy().into_owned()).unwrap_or_default();
    let stem = path_obj.file_stem().map(|stem_os| stem_os.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = path_obj.extension().map(|ext_os| format!(".{}", ext_os.to_string_lossy())).unwrap_or_default();
    (parent, stem, ext)
}

fn apply_step(stem: &str, ext: &str, idx: usize, step: &Value) -> CoreResult<(String, String)> {
    let kind = step.get("type").or_else(|| step.get("kind")).and_then(Value::as_str).unwrap_or("").to_ascii_lowercase();
    let mut new_stem = stem.to_string();
    let mut new_ext = ext.to_string();

    match kind.as_str() {
        "prefix" => {
            let prefix_val = step.get("value").and_then(Value::as_str).unwrap_or("");
            new_stem = format!("{prefix_val}{new_stem}");
        }
        "suffix" => {
            let suffix_val = step.get("value").and_then(Value::as_str).unwrap_or("");
            new_stem = format!("{new_stem}{suffix_val}");
        }
        "replace" => {
            let find = step.get("find").and_then(Value::as_str).unwrap_or("");
            let rep = step.get("replace").and_then(Value::as_str).unwrap_or("");
            if !find.is_empty() {
                let ci = step.get("case_sensitive").and_then(Value::as_bool) == Some(false);
                if ci {
                    let pat = format!("(?i){}", regex::escape(find));
                    let re = Regex::new(&pat).map_err(|err| CoreError::InvalidInput(format!("Invalid pattern: {err}")))?;
                    new_stem = re.replace_all(&new_stem, rep).into_owned();
                } else {
                    new_stem = new_stem.replace(find, rep);
                }
            }
        }
        "regex" => {
            let pat = step.get("pattern").and_then(Value::as_str).unwrap_or("");
            let rep = step.get("replace").and_then(Value::as_str).unwrap_or("");
            if !pat.is_empty() {
                let re = Regex::new(pat).map_err(|err| CoreError::InvalidInput(format!("Invalid rename regex: {err}")))?;
                new_stem = re.replace_all(&new_stem, rep).into_owned();
            }
        }
        "case" => {
            let mode = step.get("mode").and_then(Value::as_str).unwrap_or("lower");
            new_stem = match mode {
                "upper" => new_stem.to_uppercase(),
                "lower" => new_stem.to_lowercase(),
                "title" => new_stem
                    .split_whitespace()
                    .map(|word| {
                        let mut ch = word.chars();
                        match ch.next() {
                            Some(first_ch) => format!("{}{}", first_ch.to_uppercase(), ch.as_str().to_lowercase()),
                            None => String::new(),
                        }
                    })
                    .collect::<Vec<_>>()
                    .join(" "),
                "slug" | "kebab" => new_stem
                    .to_lowercase()
                    .chars()
                    .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '-' })
                    .collect::<String>()
                    .split('-')
                    .filter(|seg| !seg.is_empty())
                    .collect::<Vec<_>>()
                    .join("-"),
                "snake" => new_stem
                    .to_lowercase()
                    .chars()
                    .map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '_' })
                    .collect::<String>()
                    .split('_')
                    .filter(|seg| !seg.is_empty())
                    .collect::<Vec<_>>()
                    .join("_"),
                _ => new_stem,
            };
        }
        "numbering" => {
            let start = step.get("start").and_then(Value::as_i64).unwrap_or(1);
            let pad = step.get("pad").and_then(Value::as_u64).unwrap_or(3).clamp(1, 8) as usize;
            let pos = step.get("position").and_then(Value::as_str).unwrap_or("suffix");
            let sep = step.get("separator").and_then(Value::as_str).unwrap_or("_");
            let num_str = format!("{:0width$}", start + idx as i64, width = pad);
            if pos == "prefix" {
                new_stem = format!("{num_str}{sep}{new_stem}");
            } else {
                new_stem = format!("{new_stem}{sep}{num_str}");
            }
        }
        "trim" => {
            let chars_trim = step.get("chars").and_then(Value::as_str).unwrap_or(" _-");
            new_stem = new_stem.trim_matches(|ch| chars_trim.contains(ch)).to_string();
        }
        "extension" => {
            let next_ext = step.get("value").and_then(Value::as_str).unwrap_or("").trim();
            if next_ext.is_empty() {
                new_ext.clear();
            } else if next_ext.starts_with('.') {
                new_ext = next_ext.to_lowercase();
            } else {
                new_ext = format!(".{}", next_ext.to_lowercase());
            }
        }
        _ => {}
    }
    if new_stem.is_empty() {
        new_stem = format!("file_{}", idx + 1);
    }
    Ok((new_stem, new_ext))
}

/// Preview deterministic batch rename plan across files using either step pipeline or template.
pub fn preview_renames(paths: &[String], params: &Value) -> CoreResult<Value> {
    let steps = params.get("steps").and_then(Value::as_array);
    let template = params.get("template").and_then(Value::as_str).unwrap_or("");
    let auto_resolve = params.get("auto_resolve_conflicts").and_then(Value::as_bool).unwrap_or(true);
    let sep = if paths.iter().any(|path_item| path_item.contains('\\')) { '\\' } else { '/' };

    let mut seen_targets: HashMap<String, usize> = HashMap::new();
    let mut entries = Vec::with_capacity(paths.len());
    let mut has_conflicts = false;

    for (idx, orig) in paths.iter().enumerate() {
        let (dir, orig_stem, orig_ext) = split_dir_stem_ext(orig);
        let (mut new_stem, mut new_ext) = (orig_stem.clone(), orig_ext.clone());

        if let Some(step_list) = steps {
            for step in step_list {
                let (step_stem, step_ext) = apply_step(&new_stem, &new_ext, idx, step)?;
                new_stem = step_stem;
                new_ext = step_ext;
            }
        } else if !template.is_empty() {
            new_stem = template.replace("{name}", &orig_stem).replace("{n}", &(idx + 1).to_string()).replace("{n3}", &format!("{:03}", idx + 1));
        }

        let make_path = |stem_part: &str, ext_part: &str| -> String {
            let fname = format!("{stem_part}{ext_part}");
            if dir.is_empty() { fname } else { format!("{dir}{sep}{fname}") }
        };

        let mut target = make_path(&new_stem, &new_ext);
        let key_lower = target.to_ascii_lowercase();
        let count = seen_targets.entry(key_lower.clone()).or_insert(0);
        *count += 1;
        let collision = *count > 1;
        if collision {
            if auto_resolve {
                let mut suffix_n = *count;
                loop {
                    let cand_stem = format!("{new_stem}_{suffix_n}");
                    let cand = make_path(&cand_stem, &new_ext);
                    if !seen_targets.contains_key(&cand.to_ascii_lowercase()) {
                        seen_targets.insert(cand.to_ascii_lowercase(), 1);
                        target = cand;
                        break;
                    }
                    suffix_n += 1;
                }
            } else {
                has_conflicts = true;
            }
        }

        let orig_name = format!("{orig_stem}{orig_ext}");
        let target_os_name = Path::new(&target).file_name().map(|fname| fname.to_string_lossy().into_owned());
        let new_name = target_os_name.unwrap_or_else(|| format!("{new_stem}{new_ext}"));

        entries.push(json!({
            "original_path": orig,
            "proposed_path": target,
            "original_name": orig_name,
            "proposed_name": new_name,
            "changed": orig != &target,
            "has_collision": collision && !auto_resolve,
        }));
    }

    Ok(json!({
        "ok": true,
        "entries": entries,
        "has_conflicts": has_conflicts,
        "total_count": entries.len(),
    }))
}

pub fn handle_renamer_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    let response = match method {
        "renamer_preview" => {
            let arr = params.get("file_paths").and_then(Value::as_array).ok_or_else(|| CoreError::MissingParam("file_paths".into()))?;
            let paths: Vec<String> = arr.iter().filter_map(Value::as_str).map(ToString::to_string).collect();
            preview_renames(&paths, params)?
        }
        "renamer_recipes" => {
            json!({
                "ok": true,
                "recipes": [
                    { "id": "clean_slug", "name": "URL-Safe Kebab Slug + 001", "steps": [{"type": "case", "mode": "kebab"}, {"type": "numbering", "start": 1, "pad": 3, "position": "suffix"}] },
                    { "id": "date_prefix", "name": "Clean Underscores + Prefix", "steps": [{"type": "replace", "find": " ", "replace": "_"}, {"type": "prefix", "value": "archive_"}] },
                    { "id": "lowercase_ext", "name": "Lowercase Name & Extension", "steps": [{"type": "case", "mode": "lower"}] }
                ]
            })
        }
        _ => return Ok(None),
    };
    Ok(Some(response))
}
