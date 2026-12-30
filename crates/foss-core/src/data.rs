use std::collections::{BTreeMap, BTreeSet};

use quick_xml::events::{BytesEnd, BytesStart, BytesText, Event};
use quick_xml::{Reader as XmlReader, Writer as XmlWriter};
use serde_json::{json, Map, Value};

use crate::{opt_bool, opt_str, opt_u64, req_str, CoreError, CoreResult};

fn parse_data(text: &str, format: &str) -> CoreResult<Value> {
    match format.to_lowercase().as_str() {
        "json" => serde_json::from_str(text).map_err(|e| CoreError::InvalidInput(format!("JSON error: {e}"))),
        "yaml" | "yml" => serde_yaml_ng::from_str(text).map_err(|e| CoreError::InvalidInput(format!("YAML error: {e}"))),
        "toml" => {
            let tv: toml::Value = toml::from_str(text).map_err(|e| CoreError::InvalidInput(format!("TOML error: {e}")))?;
            serde_json::to_value(tv).map_err(|e| CoreError::InvalidInput(e.to_string()))
        }
        "csv" | "tsv" => {
            let delim = if format.eq_ignore_ascii_case("tsv") { b'\t' } else { b',' };
            let mut rdr = csv::ReaderBuilder::new().delimiter(delim).from_reader(text.as_bytes());
            let headers: Vec<String> = rdr
                .headers()
                .map_err(|e| CoreError::InvalidInput(format!("CSV header error: {e}")))?
                .iter()
                .map(ToOwned::to_owned)
                .collect();
            let mut rows = Vec::new();
            for rec in rdr.records() {
                let record = rec.map_err(|e| CoreError::InvalidInput(format!("CSV row error: {e}")))?;
                let mut obj = Map::new();
                for (idx, h) in headers.iter().enumerate() {
                    obj.insert(h.clone(), Value::String(record.get(idx).unwrap_or("").to_string()));
                }
                rows.push(Value::Object(obj));
            }
            Ok(Value::Array(rows))
        }
        "xml" => {
            let mut reader = XmlReader::from_str(text);
            reader.config_mut().trim_text(true);
            let mut stack: Vec<(String, Map<String, Value>)> = vec![("root".to_string(), Map::new())];
            loop {
                match reader.read_event() {
                    Ok(Event::Start(ev)) => {
                        let name = String::from_utf8_lossy(ev.name().as_ref()).to_string();
                        stack.push((name, Map::new()));
                    }
                    Ok(Event::Text(ev)) => {
                        let txt = ev.unescape().unwrap_or_default().to_string();
                        if !txt.is_empty() {
                            if let Some((_, map)) = stack.last_mut() {
                                map.insert("_text".to_string(), Value::String(txt));
                            }
                        }
                    }
                    Ok(Event::End(_)) => {
                        if stack.len() > 1 {
                            let (name, map) = stack.pop().unwrap_or_default();
                            let entry_val = if map.len() == 1 && map.contains_key("_text") {
                                map.get("_text").cloned().unwrap_or(Value::Null)
                            } else {
                                Value::Object(map)
                            };
                            if let Some((_, parent)) = stack.last_mut() {
                                parent.insert(name, entry_val);
                            }
                        }
                    }
                    Ok(Event::Eof) => break,
                    Err(err) => return Err(CoreError::InvalidInput(format!("XML error: {err}"))),
                    _ => {}
                }
            }
            let (_, root_map) = stack.pop().unwrap_or_default();
            Ok(Value::Object(root_map))
        }
        other => Err(CoreError::InvalidInput(format!("Unsupported data format: {other}"))),
    }
}

fn value_to_xml(writer: &mut XmlWriter<Vec<u8>>, tag: &str, val: &Value) -> CoreResult<()> {
    writer
        .write_event(Event::Start(BytesStart::new(tag)))
        .map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    match val {
        Value::Object(map) => {
            for (k, v) in map {
                value_to_xml(writer, k, v)?;
            }
        }
        Value::Array(arr) => {
            for item in arr {
                value_to_xml(writer, "item", item)?;
            }
        }
        Value::Null => {}
        Value::Bool(b) => {
            writer.write_event(Event::Text(BytesText::new(&b.to_string()))).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        }
        Value::Number(n) => {
            writer.write_event(Event::Text(BytesText::new(&n.to_string()))).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        }
        Value::String(s) => {
            writer.write_event(Event::Text(BytesText::new(s))).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        }
    }
    writer
        .write_event(Event::End(BytesEnd::new(tag)))
        .map_err(|e| CoreError::InvalidInput(e.to_string()))?;
    Ok(())
}

fn serialize_data(val: &Value, format: &str, pretty: bool) -> CoreResult<String> {
    match format.to_lowercase().as_str() {
        "json" => (if pretty { serde_json::to_string_pretty(val) } else { serde_json::to_string(val) })
            .map_err(|e| CoreError::InvalidInput(e.to_string())),
        "yaml" | "yml" => serde_yaml_ng::to_string(val).map_err(|e| CoreError::InvalidInput(e.to_string())),
        "toml" => toml::to_string_pretty(val).map_err(|e| CoreError::InvalidInput(format!("TOML serialize error: {e}"))),
        "csv" | "tsv" => {
            let delim = if format.eq_ignore_ascii_case("tsv") { b'\t' } else { b',' };
            let rows = val.as_array().ok_or_else(|| CoreError::InvalidInput("CSV conversion requires a JSON array of objects".into()))?;
            let mut cols = BTreeSet::new();
            for item in rows {
                if let Some(obj) = item.as_object() {
                    for k in obj.keys() {
                        cols.insert(k.clone());
                    }
                }
            }
            let headers: Vec<String> = cols.into_iter().collect();
            let mut wtr = csv::WriterBuilder::new().delimiter(delim).from_writer(Vec::new());
            wtr.write_record(&headers).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            for item in rows {
                let row: Vec<String> = headers
                    .iter()
                    .map(|h| match item.get(h) {
                        Some(Value::String(s)) => s.clone(),
                        Some(Value::Null) | None => String::new(),
                        Some(other) => other.to_string(),
                    })
                    .collect();
                wtr.write_record(&row).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            }
            let raw = wtr.into_inner().map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            String::from_utf8(raw).map_err(|e| CoreError::InvalidInput(e.to_string()))
        }
        "xml" => {
            let mut writer = XmlWriter::new_with_indent(Vec::new(), b' ', if pretty { 2 } else { 0 });
            value_to_xml(&mut writer, "root", val)?;
            String::from_utf8(writer.into_inner()).map_err(|e| CoreError::InvalidInput(e.to_string()))
        }
        other => Err(CoreError::InvalidInput(format!("Unsupported output format: {other}"))),
    }
}

fn format_sql_text(sql: &str, minify: bool) -> String {
    if minify {
        return sql.split_whitespace().collect::<Vec<_>>().join(" ");
    }
    let keywords = ["SELECT", "FROM", "WHERE", "GROUP BY", "ORDER BY", "HAVING", "JOIN", "LEFT JOIN", "INNER JOIN", "LIMIT", "INSERT INTO", "VALUES", "UPDATE", "SET", "DELETE FROM"];
    let mut out = sql.split_whitespace().collect::<Vec<_>>().join(" ");
    for kw in keywords {
        let pat = format!(" {kw} ");
        out = out.replace(&pat, &format!("\n{kw} "));
    }
    out
}

fn format_css_js(text: &str, minify: bool) -> String {
    if minify {
        return text.lines().map(|l| l.trim()).collect::<Vec<_>>().join(" ");
    }
    let mut out = String::new();
    let mut indent = 0usize;
    for ch in text.chars() {
        match ch {
            '{' => {
                out.push_str(" {\n");
                indent += 1;
                out.push_str(&"  ".repeat(indent));
            }
            '}' => {
                indent = indent.saturating_sub(1);
                out.push('\n');
                out.push_str(&"  ".repeat(indent));
                out.push_str("}\n");
                out.push_str(&"  ".repeat(indent));
            }
            ';' => {
                out.push_str(";\n");
                out.push_str(&"  ".repeat(indent));
            }
            '\n' | '\r' => {}
            _ => out.push(ch),
        }
    }
    out.lines().map(|l| l.trim_end()).filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n")
}

fn query_jsonpath(root: &Value, path: &str) -> Vec<Value> {
    let normalized = path.trim().trim_start_matches('$').trim_start_matches('.');
    if normalized.is_empty() {
        return vec![root.clone()];
    }
    let mut current = vec![root];
    for seg in normalized.split('.').filter(|s| !s.is_empty()) {
        let mut next = Vec::new();
        if let Some((key, idx_part)) = seg.split_once('[') {
            for val in current {
                let target = if key.is_empty() { val } else if let Some(v) = val.get(key) { v } else { continue };
                let idx_s = idx_part.trim_end_matches(']');
                if idx_s == "*" {
                    if let Some(arr) = target.as_array() {
                        next.extend(arr.iter());
                    }
                } else if let Ok(idx) = idx_s.parse::<usize>() {
                    if let Some(item) = target.get(idx) {
                        next.push(item);
                    }
                }
            }
        } else {
            for val in current {
                if seg == "*" {
                    if let Some(obj) = val.as_object() {
                        next.extend(obj.values());
                    } else if let Some(arr) = val.as_array() {
                        next.extend(arr.iter());
                    }
                } else if let Some(v) = val.get(seg) {
                    next.push(v);
                }
            }
        }
        current = next;
    }
    current.into_iter().cloned().collect()
}

fn infer_schema(val: &Value) -> Value {
    match val {
        Value::Null => json!({ "type": "null" }),
        Value::Bool(_) => json!({ "type": "boolean" }),
        Value::Number(n) => json!({ "type": if n.is_i64() { "integer" } else { "number" } }),
        Value::String(_) => json!({ "type": "string" }),
        Value::Array(arr) => {
            let items = arr.first().map(infer_schema).unwrap_or_else(|| json!({}));
            json!({ "type": "array", "items": items })
        }
        Value::Object(map) => {
            let mut props = Map::new();
            let mut req = Vec::new();
            for (k, v) in map {
                props.insert(k.clone(), infer_schema(v));
                req.push(Value::String(k.clone()));
            }
            json!({ "type": "object", "properties": props, "required": req })
        }
    }
}

fn validate_against_schema(val: &Value, schema: &Value, path: &str, errs: &mut Vec<String>) {
    if let Some(expected) = schema.get("type").and_then(Value::as_str) {
        let actual_ok = match expected {
            "object" => val.is_object(),
            "array" => val.is_array(),
            "string" => val.is_string(),
            "integer" => val.is_i64() || val.is_u64(),
            "number" => val.is_number(),
            "boolean" => val.is_boolean(),
            "null" => val.is_null(),
            _ => true,
        };
        if !actual_ok {
            errs.push(format!("{path}: expected {expected}"));
            return;
        }
    }
    if let (Some(obj), Some(props)) = (val.as_object(), schema.get("properties").and_then(Value::as_object)) {
        if let Some(req) = schema.get("required").and_then(Value::as_array) {
            for r in req {
                if let Some(key) = r.as_str() {
                    if !obj.contains_key(key) {
                        errs.push(format!("{path}.{key}: missing required field"));
                    }
                }
            }
        }
        for (k, sub) in props {
            if let Some(sub_val) = obj.get(k) {
                validate_against_schema(sub_val, sub, &format!("{path}.{k}"), errs);
            }
        }
    }
    if let (Some(arr), Some(item_schema)) = (val.as_array(), schema.get("items")) {
        for (idx, item) in arr.iter().enumerate() {
            validate_against_schema(item, item_schema, &format!("{path}[{idx}]"), errs);
        }
    }
}

fn parse_markdown_table(text: &str) -> CoreResult<Vec<Vec<String>>> {
    let mut rows = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with('|') {
            continue;
        }
        let inner = trimmed.trim_matches('|');
        let cells: Vec<String> = inner.split('|').map(|c| c.trim().to_string()).collect();
        if cells.iter().all(|c| !c.is_empty() && c.chars().all(|ch| ch == '-' || ch == ':' || ch == ' ')) {
            continue;
        }
        rows.push(cells);
    }
    if rows.is_empty() {
        return Err(CoreError::InvalidInput("No Markdown table rows found".into()));
    }
    Ok(rows)
}

fn render_markdown_table(rows: &[Vec<String>]) -> String {
    if rows.is_empty() {
        return String::new();
    }
    let cols = rows.iter().map(Vec::len).max().unwrap_or(0);
    let mut widths = vec![3usize; cols];
    for row in rows {
        for (c, cell) in row.iter().enumerate() {
            widths[c] = widths[c].max(cell.len());
        }
    }
    let fmt_row = |row: &[String]| -> String {
        let cells: Vec<String> = (0..cols)
            .map(|c| {
                let txt = row.get(c).map(String::as_str).unwrap_or("");
                format!("{txt:<w$}", w = widths[c])
            })
            .collect();
        format!("| {} |", cells.join(" | "))
    };
    let sep: Vec<String> = widths.iter().map(|w| "-".repeat(*w)).collect();
    let mut out = vec![fmt_row(&rows[0]), format!("| {} |", sep.join(" | "))];
    for row in rows.iter().skip(1) {
        out.push(fmt_row(row));
    }
    out.join("\n")
}

fn describe_cron(expr: &str) -> CoreResult<String> {
    let parts: Vec<&str> = expr.split_whitespace().collect();
    if parts.len() != 5 {
        return Err(CoreError::InvalidInput("Cron expression must have exactly 5 fields: min hour dom month dow".into()));
    }
    let labels = ["minute", "hour", "day of month", "month", "day of week"];
    let clauses: Vec<String> = parts
        .iter()
        .zip(labels)
        .map(|(&p, lbl)| {
            if p == "*" {
                format!("every {lbl}")
            } else if let Some(step) = p.strip_prefix("*/") {
                format!("every {step} {lbl}(s)")
            } else {
                format!("{lbl} {p}")
            }
        })
        .collect();
    Ok(format!("Runs at {}", clauses.join(", ")))
}

pub fn handle_data_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "data_convert_format" | "convert_data_format" => {
            let text = req_str(params, "text")?;
            let from_fmt = opt_str(params, "from_format", "json");
            let to_fmt = opt_str(params, "to_format", "yaml");
            let pretty = opt_bool(params, "pretty", true);
            let parsed = parse_data(text, from_fmt)?;
            let out = serialize_data(&parsed, to_fmt, pretty)?;
            Ok(Some(json!({ "ok": true, "result": out })))
        }
        "data_format_code" | "format_code" | "format_json" | "format_yaml" | "format_xml"
        | "format_sql" | "format_css" | "format_javascript" | "format_js" => {
            let text = req_str(params, "text")?;
            let lang = match method {
                "format_json" => "json",
                "format_yaml" => "yaml",
                "format_xml" => "xml",
                "format_sql" => "sql",
                "format_css" => "css",
                "format_javascript" | "format_js" => "js",
                _ => opt_str(params, "language", opt_str(params, "format", "json")),
            };
            let result = match lang.to_lowercase().as_str() {
                "json" | "yaml" | "yml" | "toml" | "xml" => serialize_data(&parse_data(text, lang)?, lang, true)?,
                "sql" => format_sql_text(text, false),
                "css" | "js" | "javascript" => format_css_js(text, false),
                other => return Err(CoreError::InvalidInput(format!("Unsupported language '{other}'"))),
            };
            Ok(Some(json!({ "ok": true, "result": result })))
        }
        "data_minify_code" | "minify_json" => {
            let text = req_str(params, "text")?;
            let lang = if method == "minify_json" { "json" } else { opt_str(params, "language", "json") };
            let result = match lang.to_lowercase().as_str() {
                "json" | "xml" => serialize_data(&parse_data(text, lang)?, lang, false)?,
                "sql" => format_sql_text(text, true),
                "css" | "js" | "javascript" => format_css_js(text, true),
                other => return Err(CoreError::InvalidInput(format!("Minify unsupported for '{other}'"))),
            };
            Ok(Some(json!({ "ok": true, "result": result })))
        }
        "data_validate_syntax" | "validate_json" => {
            let text = req_str(params, "text")?;
            let fmt = if method == "validate_json" { "json" } else { opt_str(params, "format", "json") };
            match parse_data(text, fmt) {
                Ok(_) => Ok(Some(json!({ "ok": true, "valid": true, "message": format!("Valid {fmt}") }))),
                Err(err) => Ok(Some(json!({ "ok": true, "valid": false, "message": err.to_string() }))),
            }
        }
        "data_query_jsonpath" | "query_jsonpath" => {
            let text = req_str(params, "text")?;
            let expr = req_str(params, "path")?;
            let parsed = query_jsonpath(&parse_data(text, "json")?, expr);
            Ok(Some(json!({ "ok": true, "count": parsed.len(), "matches": parsed })))
        }
        "data_infer_schema" | "infer_json_schema" => {
            let parsed = parse_data(req_str(params, "text")?, "json")?;
            Ok(Some(json!({ "ok": true, "schema": infer_schema(&parsed) })))
        }
        "data_validate_against_schema" => {
            let parsed = parse_data(req_str(params, "text")?, "json")?;
            let schema = parse_data(req_str(params, "schema")?, "json")?;
            let mut errors = Vec::new();
            validate_against_schema(&parsed, &schema, "$", &mut errors);
            Ok(Some(json!({ "ok": true, "valid": errors.is_empty(), "errors": errors })))
        }
        "data_diff_schema" => {
            let left = parse_data(req_str(params, "left")?, "json")?;
            let right = parse_data(req_str(params, "right")?, "json")?;
            fn diff_props(prefix: &str, l: &Value, r: &Value, added: &mut Vec<String>, removed: &mut Vec<String>, changed: &mut Vec<String>) {
                let lp = l.get("properties").and_then(Value::as_object);
                let rp = r.get("properties").and_then(Value::as_object);
                if let (Some(l_map), Some(r_map)) = (lp, rp) {
                    for (k, rv) in r_map {
                        let path = if prefix.is_empty() { k.clone() } else { format!("{prefix}.{k}") };
                        match l_map.get(k) {
                            None => added.push(path),
                            Some(lv) if lv != rv => {
                                if lv.get("properties").is_some() && rv.get("properties").is_some() {
                                    diff_props(&path, lv, rv, added, removed, changed);
                                } else {
                                    changed.push(path);
                                }
                            }
                            _ => {}
                        }
                    }
                    for k in l_map.keys() {
                        if !r_map.contains_key(k) {
                            removed.push(if prefix.is_empty() { k.clone() } else { format!("{prefix}.{k}") });
                        }
                    }
                }
            }
            let (mut added, mut removed, mut changed) = (Vec::new(), Vec::new(), Vec::new());
            diff_props("", &left, &right, &mut added, &mut removed, &mut changed);
            Ok(Some(json!({ "ok": true, "added": added, "removed": removed, "changed": changed })))
        }
        "data_inspect_structure" => {
            let fmt = opt_str(params, "format", "json");
            let parsed = parse_data(req_str(params, "text")?, fmt)?;
            let mut keys = 0usize;
            if let Some(obj) = parsed.as_object() {
                keys = obj.len();
            } else if let Some(arr) = parsed.as_array() {
                keys = arr.len();
            }
            Ok(Some(json!({ "ok": true, "format": fmt, "top_level_count": keys, "schema": infer_schema(&parsed) })))
        }
        "data_clean_table" | "data_normalize_table" => {
            let rows = parse_markdown_table(req_str(params, "text")?)?;
            Ok(Some(json!({ "ok": true, "result": render_markdown_table(&rows) })))
        }
        "data_dedup_table" => {
            let rows = parse_markdown_table(req_str(params, "text")?)?;
            let mut seen = BTreeSet::new();
            let mut deduped = Vec::new();
            for (idx, row) in rows.into_iter().enumerate() {
                if idx == 0 || seen.insert(row.join("\x1f")) {
                    deduped.push(row);
                }
            }
            Ok(Some(json!({ "ok": true, "result": render_markdown_table(&deduped) })))
        }
        "data_transpose_table" => {
            let rows = parse_markdown_table(req_str(params, "text")?)?;
            let cols = rows.iter().map(Vec::len).max().unwrap_or(0);
            let mut out = vec![vec![String::new(); rows.len()]; cols];
            for (r, row) in rows.iter().enumerate() {
                for (c, cell) in row.iter().enumerate() {
                    out[c][r] = cell.clone();
                }
            }
            Ok(Some(json!({ "ok": true, "result": render_markdown_table(&out) })))
        }
        "data_csv_to_table" => {
            let text = req_str(params, "text")?;
            let mut rdr = csv::ReaderBuilder::new().has_headers(false).from_reader(text.as_bytes());
            let mut rows = Vec::new();
            for rec in rdr.records() {
                let record = rec.map_err(|e| CoreError::InvalidInput(e.to_string()))?;
                rows.push(record.iter().map(ToOwned::to_owned).collect::<Vec<_>>());
            }
            Ok(Some(json!({ "ok": true, "result": render_markdown_table(&rows) })))
        }
        "data_table_to_csv" => {
            let rows = parse_markdown_table(req_str(params, "text")?)?;
            let mut wtr = csv::Writer::from_writer(Vec::new());
            for row in rows {
                wtr.write_record(&row).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            }
            let csv_str = String::from_utf8(wtr.into_inner().map_err(|e| CoreError::InvalidInput(e.to_string()))?)
                .map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            Ok(Some(json!({ "ok": true, "result": csv_str })))
        }
        "data_table_to_rows" => {
            let rows = parse_markdown_table(req_str(params, "text")?)?;
            Ok(Some(json!({ "ok": true, "rows": rows })))
        }
        "data_change_delimiter" => {
            let text = req_str(params, "text")?;
            let from_d = opt_str(params, "from_delimiter", ",").as_bytes().first().copied().unwrap_or(b',');
            let to_d = opt_str(params, "to_delimiter", "\t").as_bytes().first().copied().unwrap_or(b'\t');
            let mut rdr = csv::ReaderBuilder::new().delimiter(from_d).has_headers(false).from_reader(text.as_bytes());
            let mut wtr = csv::WriterBuilder::new().delimiter(to_d).from_writer(Vec::new());
            for rec in rdr.records() {
                let r = rec.map_err(|e| CoreError::InvalidInput(e.to_string()))?;
                wtr.write_record(&r).map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            }
            let out = String::from_utf8(wtr.into_inner().map_err(|e| CoreError::InvalidInput(e.to_string()))?)
                .map_err(|e| CoreError::InvalidInput(e.to_string()))?;
            Ok(Some(json!({ "ok": true, "result": out })))
        }
        "data_cron_describe" => {
            let expr = req_str(params, "expression")?;
            Ok(Some(json!({ "ok": true, "description": describe_cron(expr)? })))
        }
        "data_ics_generate" => {
            let esc_ics = |s: &str| s.replace('\\', "\\\\").replace(',', "\\,").replace(';', "\\;").replace("\r\n", "\\n").replace('\n', "\\n");
            let summary = esc_ics(opt_str(params, "summary", "Event"));
            let dtstart = opt_str(params, "dtstart", "20261230T090000Z");
            let dtend = opt_str(params, "dtend", "20261230T100000Z");
            let location = esc_ics(opt_str(params, "location", ""));
            let description = esc_ics(opt_str(params, "description", ""));
            let uid = opt_str(params, "uid", "foss-event-2026@local");
            let ics = format!(
                "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//FOSSEverything//EN\r\nBEGIN:VEVENT\r\nUID:{uid}\r\nDTSTAMP:20261230T000000Z\r\nSUMMARY:{summary}\r\nDTSTART:{dtstart}\r\nDTEND:{dtend}\r\nLOCATION:{location}\r\nDESCRIPTION:{description}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
            );
            Ok(Some(json!({ "ok": true, "ics": ics })))
        }
        "data_ics_parse" => {
            let text = req_str(params, "text")?;
            let unfolded = text.replace("\r\n ", "").replace("\r\n\t", "").replace("\n ", "").replace("\n\t", "");
            let mut fields = BTreeMap::new();
            let mut events = Vec::new();
            let mut cur_event: Option<BTreeMap<String, String>> = None;
            for line in unfolded.lines() {
                let trimmed = line.trim();
                if trimmed == "BEGIN:VEVENT" {
                    cur_event = Some(BTreeMap::new());
                } else if trimmed == "END:VEVENT" {
                    if let Some(event_map) = cur_event.take() {
                        events.push(event_map);
                    }
                } else if let Some((raw_key, raw_val)) = trimmed.split_once(':') {
                    let key_name = raw_key.split(';').next().unwrap_or(raw_key).to_string();
                    let decoded_val = raw_val.replace("\\n", "\n").replace("\\,", ",").replace("\\;", ";");
                    if let Some(event_map) = cur_event.as_mut() {
                        event_map.insert(key_name.clone(), decoded_val.clone());
                    }
                    fields.insert(key_name, decoded_val);
                }
            }
            Ok(Some(json!({ "ok": true, "fields": fields, "events": events, "count": events.len() })))
        }
        "data_random_value" | "make_hex" | "make_lorem" => {
            static RANDOM_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
            let kind = if method == "make_hex" { "hex" } else if method == "make_lorem" { "lorem" } else { opt_str(params, "kind", "uuid") };
            let count = opt_u64(params, "count", 1).clamp(1, 100);
            let seq_mix = RANDOM_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed).wrapping_mul(0x9e3779b97f4a7c15);
            let mut seed: u64 = params
                .get("seed")
                .and_then(Value::as_u64)
                .unwrap_or_else(|| 0x517cc1b727220a95 ^ seq_mix);
            let mut next_u64 = || -> u64 {
                seed ^= seed << 13;
                seed ^= seed >> 7;
                seed ^= seed << 17;
                seed
            };
            let mut values = Vec::new();
            for _ in 0..count {
                let item = match kind {
                    "hex" => format!("{:016x}{:016x}", next_u64(), next_u64()),
                    "lorem" => "Local tools process files privately on your hardware without cloud uploads or tracking.".to_string(),
                    _ => {
                        let a = next_u64();
                        let b = next_u64();
                        format!(
                            "{:08x}-{:04x}-4{:03x}-{:04x}-{:012x}",
                            (a >> 32) as u32,
                            ((a >> 16) & 0xffff) as u16,
                            (a & 0x0fff) as u16,
                            (0x8000 | ((b >> 48) & 0x3fff)) as u16,
                            b & 0xffffffffffff
                        )
                    }
                };
                values.push(item);
            }
            Ok(Some(json!({ "ok": true, "values": values, "result": values.join("\n") })))
        }
        "data_render_preview" => {
            let text = req_str(params, "text")?;
            let fmt = opt_str(params, "format", "json");
            let parsed = parse_data(text, fmt)?;
            Ok(Some(json!({ "ok": true, "preview": serialize_data(&parsed, "json", true)? })))
        }
        _ => Ok(None),
    }
}
