//! Structured data formatting, validation, format conversion, tables, JSONPath, and schemas.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::io::Cursor;

use quick_xml::events::Event;
use quick_xml::{Reader, Writer};
use serde_json::{json, Map, Value};

use crate::{req_str, CoreError, CoreResult};

fn detect_delimiter(text: &str) -> char {
    let first = text.lines().next().unwrap_or("");
    let tabs = first.matches('\t').count();
    let semis = first.matches(';').count();
    let commas = first.matches(',').count();
    if tabs > commas && tabs >= semis {
        '\t'
    } else if semis > commas {
        ';'
    } else {
        ','
    }
}

fn parse_csv_rows(text: &str, delim: Option<char>) -> Vec<Vec<String>> {
    let sep = delim.unwrap_or_else(|| detect_delimiter(text));
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let chars: Vec<char> = text.chars().collect();
    let mut idx = 0usize;

    while idx < chars.len() {
        let ch = chars[idx];
        if in_quotes {
            if ch == '"' {
                if idx + 1 < chars.len() && chars[idx + 1] == '"' {
                    field.push('"');
                    idx += 2;
                    continue;
                }
                in_quotes = false;
            } else {
                field.push(ch);
            }
        } else if ch == '"' {
            in_quotes = true;
        } else if ch == sep {
            row.push(field.trim().to_string());
            field.clear();
        } else if ch == '\n' {
            row.push(field.trim().to_string());
            field.clear();
            if !(row.len() == 1 && row[0].is_empty()) {
                rows.push(row);
            }
            row = Vec::new();
        } else if ch != '\r' {
            field.push(ch);
        }
        idx += 1;
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field.trim().to_string());
        rows.push(row);
    }
    rows
}

fn parse_data_to_json(content: &str, fmt: &str) -> CoreResult<Value> {
    let norm = fmt.trim().to_ascii_lowercase();
    match norm.as_str() {
        "json" => serde_json::from_str(content).map_err(|err| CoreError::InvalidInput(format!("Invalid JSON: {err}"))),
        "yaml" | "yml" => serde_yaml_ng::from_str(content).map_err(|err| CoreError::InvalidInput(format!("Invalid YAML: {err}"))),
        "toml" => {
            let toml_val: toml::Value = toml::from_str(content).map_err(|err| CoreError::InvalidInput(format!("Invalid TOML: {err}")))?;
            serde_json::to_value(toml_val).map_err(|err| CoreError::InvalidInput(format!("TOML conversion error: {err}")))
        }
        "csv" | "tsv" => {
            let delim = if norm == "tsv" { Some('\t') } else { Some(',') };
            let rows = parse_csv_rows(content, delim);
            let Some((headers, data_rows)) = rows.split_first() else {
                return Ok(Value::Array(Vec::new()));
            };
            let objects: Vec<Value> = data_rows
                .iter()
                .map(|row_cells| {
                    let mut map = Map::new();
                    for (ci, header_name) in headers.iter().enumerate() {
                        let cell_val = row_cells.get(ci).cloned().unwrap_or_default();
                        map.insert(header_name.clone(), Value::String(cell_val));
                    }
                    Value::Object(map)
                })
                .collect();
            Ok(Value::Array(objects))
        }
        _ => Err(CoreError::InvalidInput(format!("Unsupported source format: {fmt}"))),
    }
}

fn serialize_json_to_format(val: &Value, fmt: &str) -> CoreResult<String> {
    let norm = fmt.trim().to_ascii_lowercase();
    match norm.as_str() {
        "json" => serde_json::to_string_pretty(val).map_err(|err| CoreError::InvalidInput(format!("JSON encode failed: {err}"))),
        "yaml" | "yml" => serde_yaml_ng::to_string(val).map_err(|err| CoreError::InvalidInput(format!("YAML encode failed: {err}"))),
        "toml" => {
            let t_val: toml::Value = serde_json::from_value(val.clone()).map_err(|err| CoreError::InvalidInput(format!("Value cannot be represented as TOML: {err}")))?;
            toml::to_string_pretty(&t_val).map_err(|err| CoreError::InvalidInput(format!("TOML encode failed: {err}")))
        }
        "csv" | "tsv" => {
            let sep = if norm == "tsv" { "\t" } else { "," };
            let items = match val {
                Value::Array(arr) => arr.clone(),
                obj @ Value::Object(_) => vec![obj.clone()],
                other => return Ok(other.to_string()),
            };
            let mut cols = Vec::new();
            let mut seen = HashSet::new();
            for item in &items {
                if let Some(obj) = item.as_object() {
                    for key_name in obj.keys() {
                        if seen.insert(key_name.clone()) {
                            cols.push(key_name.clone());
                        }
                    }
                }
            }
            if cols.is_empty() {
                return Ok(String::new());
            }
            let esc = |raw_str: &str| -> String {
                if raw_str.contains(',') || raw_str.contains('"') || raw_str.contains('\n') || raw_str.contains('\t') {
                    format!("\"{}\"", raw_str.replace('"', "\"\""))
                } else {
                    raw_str.to_string()
                }
            };
            let mut lines = vec![cols.iter().map(|col_name| esc(col_name)).collect::<Vec<_>>().join(sep)];
            for item in &items {
                if let Some(obj) = item.as_object() {
                    let row: Vec<String> = cols
                        .iter()
                        .map(|col_name| match obj.get(col_name) {
                            Some(Value::String(text_val)) => esc(text_val),
                            Some(Value::Null) | None => String::new(),
                            Some(cell_val) => esc(&cell_val.to_string()),
                        })
                        .collect();
                    lines.push(row.join(sep));
                }
            }
            Ok(lines.join("\n"))
        }
        "xml" => {
            let mut out = String::from("<root>\n");
            fn write_node(out: &mut String, key: &str, node_val: &Value, depth: usize) {
                let pad = "  ".repeat(depth);
                match node_val {
                    Value::Object(map) => {
                        out.push_str(&format!("{pad}<{key}>\n"));
                        for (child_key, child) in map {
                            write_node(out, child_key, child, depth + 1);
                        }
                        out.push_str(&format!("{pad}</{key}>\n"));
                    }
                    Value::Array(arr) => {
                        for child in arr {
                            write_node(out, key, child, depth);
                        }
                    }
                    Value::Null => out.push_str(&format!("{pad}<{key} />\n")),
                    Value::String(text_val) => out.push_str(&format!("{pad}<{key}>{text_val}</{key}>\n")),
                    other => out.push_str(&format!("{pad}<{key}>{other}</{key}>\n")),
                }
            }
            if let Some(obj) = val.as_object() {
                for (child_key, child) in obj {
                    write_node(&mut out, child_key, child, 1);
                }
            } else {
                write_node(&mut out, "item", val, 1);
            }
            out.push_str("</root>");
            Ok(out)
        }
        _ => Err(CoreError::InvalidInput(format!("Unsupported target format: {fmt}"))),
    }
}

pub fn format_xml_str(content: &str, indent: usize) -> CoreResult<String> {
    let mut reader = Reader::from_str(content);
    reader.config_mut().trim_text(true);
    let mut writer = Writer::new_with_indent(Cursor::new(Vec::new()), b' ', indent.clamp(1, 8));
    loop {
        match reader.read_event() {
            Ok(Event::Eof) => break,
            Ok(ev) => writer.write_event(ev).map_err(|err| CoreError::InvalidInput(format!("XML format error: {err}")))?,
            Err(err) => return Err(CoreError::InvalidInput(format!("Invalid XML: {err}"))),
        }
    }
    let bytes = writer.into_inner().into_inner();
    String::from_utf8(bytes).map_err(|err| CoreError::InvalidInput(format!("XML UTF-8 error: {err}")))
}

pub fn minify_xml_str(content: &str) -> CoreResult<String> {
    let mut reader = Reader::from_str(content);
    reader.config_mut().trim_text(true);
    let mut writer = Writer::new(Cursor::new(Vec::new()));
    loop {
        match reader.read_event() {
            Ok(Event::Eof) => break,
            Ok(ev) => writer.write_event(ev).map_err(|err| CoreError::InvalidInput(format!("XML minify error: {err}")))?,
            Err(err) => return Err(CoreError::InvalidInput(format!("Invalid XML: {err}"))),
        }
    }
    let bytes = writer.into_inner().into_inner();
    String::from_utf8(bytes).map_err(|err| CoreError::InvalidInput(format!("XML UTF-8 error: {err}")))
}

fn format_sql_str(sql: &str) -> String {
    let keywords = [
        "SELECT", "FROM", "WHERE", "GROUP BY", "ORDER BY", "HAVING", "LIMIT",
        "INNER JOIN", "LEFT JOIN", "RIGHT JOIN", "JOIN", "ON", "AND", "OR",
        "INSERT INTO", "VALUES", "UPDATE", "SET", "DELETE FROM",
    ];
    let mut formatted = sql.split_whitespace().collect::<Vec<_>>().join(" ");
    for kw in keywords {
        let lower_pat = kw.to_ascii_lowercase();
        let re = regex::Regex::new(&format!(r"(?i)\b{}\b", regex::escape(&lower_pat)));
        if let Ok(rx) = re {
            formatted = rx.replace_all(&formatted, format!("\n{kw}")).into_owned();
        }
    }
    formatted.trim().to_string()
}

fn parse_md_table(content: &str) -> (Vec<String>, Vec<Vec<String>>) {
    let split_row = |line: &str| -> Vec<String> {
        let trimmed = line.trim().trim_matches('|');
        trimmed.split('|').map(|cell| cell.trim().to_string()).collect()
    };
    let lines: Vec<&str> = content.lines().filter(|line| line.contains('|')).collect();
    if lines.is_empty() {
        return (Vec::new(), Vec::new());
    }
    let headers = split_row(lines[0]);
    let mut rows = Vec::new();
    for (idx, line) in lines.iter().enumerate().skip(1) {
        if idx == 1 && line.contains('-') {
            continue;
        }
        rows.push(split_row(line));
    }
    (headers, rows)
}

fn format_md_table(headers: &[String], rows: &[Vec<String>]) -> String {
    if headers.is_empty() {
        return String::new();
    }
    let sep = vec!["---".to_string(); headers.len()];
    let mut out = vec![
        format!("| {} |", headers.join(" | ")),
        format!("| {} |", sep.join(" | ")),
    ];
    for row_cells in rows {
        let mut padded = Vec::with_capacity(headers.len());
        for col_idx in 0..headers.len() {
            padded.push(row_cells.get(col_idx).cloned().unwrap_or_default());
        }
        out.push(format!("| {} |", padded.join(" | ")));
    }
    out.join("\n")
}

fn inspect_value_tree(name: &str, val: &Value) -> Value {
    match val {
        Value::Object(map) => {
            let children: Vec<Value> = map.iter().map(|(key_name, child_val)| inspect_value_tree(key_name, child_val)).collect();
            json!({ "name": name, "type": "object", "count": map.len(), "children": children })
        }
        Value::Array(arr) => {
            let sample = arr.first().map(|first_val| inspect_value_tree("[0]", first_val));
            let children = sample.into_iter().collect::<Vec<_>>();
            json!({ "name": name, "type": "array", "count": arr.len(), "children": children })
        }
        Value::String(text_val) => json!({ "name": name, "type": "string", "preview": text_val.chars().take(60).collect::<String>() }),
        Value::Number(num_val) => json!({ "name": name, "type": "number", "preview": num_val.to_string() }),
        Value::Bool(flag_val) => json!({ "name": name, "type": "boolean", "preview": flag_val.to_string() }),
        Value::Null => json!({ "name": name, "type": "null", "preview": "null" }),
    }
}

fn eval_jsonpath(root: &Value, path: &str) -> Vec<Value> {
    let clean = path.trim().trim_start_matches('$');
    if clean.is_empty() {
        return vec![root.clone()];
    }
    if let Some(target_key) = clean.strip_prefix("..") {
        let mut hits = Vec::new();
        fn walk(node_val: &Value, key: &str, out: &mut Vec<Value>) {
            match node_val {
                Value::Object(obj_map) => {
                    if let Some(found) = obj_map.get(key) {
                        out.push(found.clone());
                    }
                    for child in obj_map.values() {
                        walk(child, key, out);
                    }
                }
                Value::Array(arr) => {
                    for child in arr {
                        walk(child, key, out);
                    }
                }
                _ => {}
            }
        }
        walk(root, target_key, &mut hits);
        return hits;
    }

    let mut current = vec![root.clone()];
    for segment in clean.split('.').filter(|seg| !seg.is_empty()) {
        let mut next = Vec::new();
        if let Some(br_pos) = segment.find('[') {
            let key = &segment[..br_pos];
            let idx_raw = segment[br_pos + 1..].trim_end_matches(']');
            for cur in current {
                let target = if key.is_empty() {
                    Some(&cur)
                } else {
                    cur.get(key)
                };
                if let Some(Value::Array(arr)) = target {
                    if idx_raw == "*" {
                        next.extend(arr.iter().cloned());
                    } else if let Ok(item_idx) = idx_raw.parse::<usize>() {
                        if let Some(el) = arr.get(item_idx) {
                            next.push(el.clone());
                        }
                    }
                }
            }
        } else {
            for cur in current {
                if let Some(found) = cur.get(segment) {
                    next.push(found.clone());
                } else if segment == "*" {
                    if let Value::Object(obj_map) = cur {
                        next.extend(obj_map.values().cloned());
                    } else if let Value::Array(arr) = cur {
                        next.extend(arr);
                    }
                }
            }
        }
        current = next;
    }
    current
}

fn infer_schema(val: &Value) -> Value {
    match val {
        Value::Null => json!({ "type": "null" }),
        Value::Bool(_) => json!({ "type": "boolean" }),
        Value::Number(num_val) => {
            if num_val.is_i64() || num_val.is_u64() {
                json!({ "type": "integer" })
            } else {
                json!({ "type": "number" })
            }
        }
        Value::String(_) => json!({ "type": "string" }),
        Value::Array(arr) => {
            let items = arr.first().map(infer_schema).unwrap_or_else(|| json!({}));
            json!({ "type": "array", "items": items })
        }
        Value::Object(map) => {
            let mut props = Map::new();
            let req: Vec<Value> = map.keys().map(|key_name| Value::String(key_name.clone())).collect();
            for (key_name, child_val) in map {
                props.insert(key_name.clone(), infer_schema(child_val));
            }
            json!({ "type": "object", "properties": props, "required": req })
        }
    }
}

fn validate_schema_node(val: &Value, schema: &Value, path: &str, errs: &mut Vec<String>) {
    if let Some(expected_type) = schema.get("type").and_then(Value::as_str) {
        let matches = match expected_type {
            "object" => val.is_object(),
            "array" => val.is_array(),
            "string" => val.is_string(),
            "integer" => val.as_i64().is_some() || val.as_u64().is_some(),
            "number" => val.is_number(),
            "boolean" => val.is_boolean(),
            "null" => val.is_null(),
            _ => true,
        };
        if !matches {
            errs.push(format!("{path}: expected {expected_type}"));
            return;
        }
    }
    if let (Some(obj), Some(req)) = (val.as_object(), schema.get("required").and_then(Value::as_array)) {
        for req_key in req.iter().filter_map(Value::as_str) {
            if !obj.contains_key(req_key) {
                errs.push(format!("{path}.{req_key}: missing required field"));
            }
        }
    }
    if let (Some(obj), Some(props)) = (val.as_object(), schema.get("properties").and_then(Value::as_object)) {
        for (key_name, child_schema) in props {
            if let Some(child_val) = obj.get(key_name) {
                validate_schema_node(child_val, child_schema, &format!("{path}.{key_name}"), errs);
            }
        }
    }
    if let (Some(arr), Some(item_schema)) = (val.as_array(), schema.get("items")) {
        for (idx, item) in arr.iter().enumerate() {
            validate_schema_node(item, item_schema, &format!("{path}[{idx}]"), errs);
        }
    }
}

fn describe_cron(expr: &str) -> CoreResult<String> {
    let fields: Vec<&str> = expr.split_whitespace().collect();
    if fields.len() != 5 {
        return Err(CoreError::InvalidInput("Cron expression must have 5 fields (min hour dom mon dow)".into()));
    }
    Ok(format!(
        "Runs at minute {}, hour {}, day-of-month {}, month {}, day-of-week {}",
        fields[0], fields[1], fields[2], fields[3], fields[4]
    ))
}

/// Handle stateless Data Studio API methods.
pub fn handle_data_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    let response = match method {
        "data_convert_format" | "convert_data_format" => {
            let content = req_str(params, "content")?;
            let src = req_str(params, "source_format")?;
            let dst = req_str(params, "target_format")?;
            let parsed = parse_data_to_json(content, src)?;
            let out = serialize_json_to_format(&parsed, dst)?;
            json!({ "ok": true, "result": out })
        }
        "data_format_code" | "format_code" | "format_json" | "format_sql" => {
            let content = req_str(params, "content")?;
            let lang = if method == "format_json" {
                "json"
            } else if method == "format_sql" {
                "sql"
            } else {
                req_str(params, "language")?
            };
            let indent = params.get("indent").and_then(Value::as_u64).unwrap_or(2) as usize;
            let out = match lang.to_ascii_lowercase().as_str() {
                "json" => {
                    let parsed_val: Value = parse_data_to_json(content, "json")?;
                    serde_json::to_string_pretty(&parsed_val).map_err(|err| CoreError::InvalidInput(err.to_string()))?
                }
                "yaml" | "yml" => {
                    let parsed_val = parse_data_to_json(content, "yaml")?;
                    serde_yaml_ng::to_string(&parsed_val).map_err(|err| CoreError::InvalidInput(err.to_string()))?
                }
                "toml" => {
                    let parsed_val = parse_data_to_json(content, "toml")?;
                    serialize_json_to_format(&parsed_val, "toml")?
                }
                "xml" => format_xml_str(content, indent)?,
                "sql" => format_sql_str(content),
                other => return Err(CoreError::InvalidInput(format!("Unsupported language: {other}"))),
            };
            json!({ "ok": true, "result": out })
        }
        "data_minify_code" => {
            let content = req_str(params, "content")?;
            let lang = req_str(params, "language")?.to_ascii_lowercase();
            let out = match lang.as_str() {
                "json" => {
                    let parsed_val = parse_data_to_json(content, "json")?;
                    serde_json::to_string(&parsed_val).map_err(|err| CoreError::InvalidInput(err.to_string()))?
                }
                "xml" => minify_xml_str(content)?,
                "sql" | "css" | "js" | "javascript" => content.split_whitespace().collect::<Vec<_>>().join(" "),
                other => return Err(CoreError::InvalidInput(format!("Unsupported minify language: {other}"))),
            };
            json!({ "ok": true, "result": out })
        }
        "data_validate_syntax" => {
            let content = req_str(params, "content")?;
            let fmt = req_str(params, "format")?.to_ascii_lowercase();
            let (valid, error_msg) = match fmt.as_str() {
                "xml" => match format_xml_str(content, 2) {
                    Ok(_) => (true, String::new()),
                    Err(err) => (false, err.to_string()),
                },
                _ => match parse_data_to_json(content, &fmt) {
                    Ok(_) => (true, String::new()),
                    Err(err) => (false, err.to_string()),
                },
            };
            json!({ "ok": true, "valid": valid, "error": error_msg })
        }
        "data_inspect_structure" => {
            let content = req_str(params, "content")?;
            let trimmed = content.trim_start();
            let fmt = if trimmed.starts_with('{') || trimmed.starts_with('[') {
                "JSON"
            } else if trimmed.starts_with('<') {
                "XML"
            } else {
                "YAML"
            };
            let tree = match fmt {
                "JSON" => inspect_value_tree("root", &parse_data_to_json(content, "json")?),
                "YAML" => inspect_value_tree("root", &parse_data_to_json(content, "yaml")?),
                _ => json!({ "name": "root", "type": "xml", "preview": trimmed.chars().take(80).collect::<String>() }),
            };
            json!({ "ok": true, "format": fmt, "root": tree })
        }
        "data_query_jsonpath" => {
            let content = req_str(params, "content")?;
            let path = params
                .get("path")
                .or_else(|| params.get("query"))
                .and_then(Value::as_str)
                .unwrap_or("$");
            let root = parse_data_to_json(content, "json")?;
            let matches = eval_jsonpath(&root, path);
            json!({ "ok": true, "matches": matches, "count": matches.len() })
        }
        "data_infer_schema" => {
            let content = req_str(params, "content")?;
            let root = parse_data_to_json(content, "json")?;
            let schema = infer_schema(&root);
            let schema_str = serde_json::to_string_pretty(&schema).unwrap_or_default();
            json!({ "ok": true, "schema": schema, "result": schema_str })
        }
        "data_validate_against_schema" => {
            let content = req_str(params, "content")?;
            let schema_str = req_str(params, "schema")?;
            let root = parse_data_to_json(content, "json")?;
            let schema = parse_data_to_json(schema_str, "json")?;
            let mut errs = Vec::new();
            validate_schema_node(&root, &schema, "$", &mut errs);
            json!({ "ok": true, "valid": errs.is_empty(), "errors": errs })
        }
        "data_diff_schema" => {
            let schema_left = parse_data_to_json(req_str(params, "schema1")?, "json")?;
            let schema_right = parse_data_to_json(req_str(params, "schema2")?, "json")?;
            let keys_left: BTreeSet<String> = schema_left.get("properties").and_then(Value::as_object).map(|obj_map| obj_map.keys().cloned().collect()).unwrap_or_default();
            let keys_right: BTreeSet<String> = schema_right.get("properties").and_then(Value::as_object).map(|obj_map| obj_map.keys().cloned().collect()).unwrap_or_default();
            let added: Vec<String> = keys_right.difference(&keys_left).cloned().collect();
            let removed: Vec<String> = keys_left.difference(&keys_right).cloned().collect();
            json!({ "ok": true, "added": added, "removed": removed, "changed": !added.is_empty() || !removed.is_empty() })
        }
        "data_transpose_table" => {
            let (headers, rows) = parse_md_table(req_str(params, "content")?);
            let mut matrix = vec![headers];
            matrix.extend(rows);
            let ncols = matrix.iter().map(Vec::len).max().unwrap_or(0);
            if ncols == 0 {
                json!({ "ok": true, "result": "" })
            } else {
                let transposed: Vec<Vec<String>> = (0..ncols)
                    .map(|col_idx| matrix.iter().map(|row_cells| row_cells.get(col_idx).cloned().unwrap_or_default()).collect())
                    .collect();
                let new_hdr = transposed[0].clone();
                let new_rows = transposed[1..].to_vec();
                json!({ "ok": true, "result": format_md_table(&new_hdr, &new_rows) })
            }
        }
        "data_dedup_table" => {
            let (headers, rows) = parse_md_table(req_str(params, "content")?);
            let mut seen = HashSet::new();
            let mut kept = Vec::new();
            let mut removed = 0usize;
            for row_cells in rows {
                if seen.insert(row_cells.clone()) {
                    kept.push(row_cells);
                } else {
                    removed += 1;
                }
            }
            json!({ "ok": true, "result": format_md_table(&headers, &kept), "duplicates_removed": removed })
        }
        "data_clean_table" | "data_normalize_table" => {
            let (headers, rows) = parse_md_table(req_str(params, "content")?);
            let cleaned_hdr: Vec<String> = headers.iter().map(|hdr_cell| hdr_cell.trim().to_string()).collect();
            let cleaned_rows: Vec<Vec<String>> = rows
                .into_iter()
                .filter(|row_cells| row_cells.iter().any(|cell| !cell.trim().is_empty()))
                .map(|row_cells| row_cells.into_iter().map(|cell| cell.split_whitespace().collect::<Vec<_>>().join(" ")).collect())
                .collect();
            json!({ "ok": true, "result": format_md_table(&cleaned_hdr, &cleaned_rows) })
        }
        "data_csv_to_table" => {
            let rows = parse_csv_rows(req_str(params, "content")?, None);
            let table_md = if let Some((hdr, body)) = rows.split_first() {
                format_md_table(hdr, body)
            } else {
                String::new()
            };
            json!({ "ok": true, "result": table_md })
        }
        "data_table_to_csv" => {
            let (hdr, body) = parse_md_table(req_str(params, "content")?);
            let mut lines = Vec::new();
            if !hdr.is_empty() {
                lines.push(hdr.join(","));
                for row_cells in body {
                    lines.push(row_cells.join(","));
                }
            }
            json!({ "ok": true, "result": lines.join("\n") })
        }
        "data_table_to_rows" => {
            let (hdr, body) = parse_md_table(req_str(params, "content")?);
            json!({ "ok": true, "headers": hdr, "rows": body })
        }
        "data_change_delimiter" => {
            let content = req_str(params, "content")?;
            let target = params.get("target_delimiter").and_then(Value::as_str).unwrap_or(",");
            let rows = parse_csv_rows(content, None);
            let out = rows.into_iter().map(|row_cells| row_cells.join(target)).collect::<Vec<_>>().join("\n");
            json!({ "ok": true, "result": out })
        }
        "data_cron_describe" => {
            let expr = req_str(params, "expression")?;
            json!({ "ok": true, "description": describe_cron(expr)? })
        }
        "data_ics_generate" => {
            let summary = req_str(params, "summary")?;
            let start = req_str(params, "start")?;
            let end = req_str(params, "end")?;
            let loc = params.get("location").and_then(Value::as_str).unwrap_or("");
            let desc = params.get("description").and_then(Value::as_str).unwrap_or("");
            let ics = format!(
                "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//FOSSEverything//EN\r\nBEGIN:VEVENT\r\nSUMMARY:{summary}\r\nDTSTART:{start}\r\nDTEND:{end}\r\nLOCATION:{loc}\r\nDESCRIPTION:{desc}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
            );
            json!({ "ok": true, "ics": ics, "result": ics })
        }
        "data_ics_parse" => {
            let content = req_str(params, "content")?;
            let mut props = BTreeMap::new();
            for line in content.lines() {
                if let Some((key_name, prop_val)) = line.split_once(':') {
                    props.insert(key_name.trim().to_string(), prop_val.trim().to_string());
                }
            }
            json!({ "ok": true, "event": props })
        }
        _ => return Ok(None),
    };
    Ok(Some(response))
}
