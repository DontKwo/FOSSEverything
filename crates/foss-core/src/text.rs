//! Text transformation, line manipulation, side-by-side LCS diff, and readability metrics.

use std::collections::{BTreeMap, HashSet};

use regex::Regex;
use serde_json::{json, Value};

use crate::{req_str, CoreError, CoreResult};

fn split_words_identifier(text: &str) -> Vec<String> {
    let re = Regex::new(r"[A-Za-z0-9]+");
    let mut words = Vec::new();
    let Ok(regex) = re else {
        return words;
    };
    for m in regex.find_iter(text) {
        let token = m.as_str();
        let mut current = String::new();
        for ch in token.chars() {
            if ch.is_uppercase()
                && !current.is_empty()
                && current.chars().last().is_some_and(|p| p.is_lowercase())
            {
                words.push(current.to_ascii_lowercase());
                current = String::new();
            }
            current.push(ch);
        }
        if !current.is_empty() {
            words.push(current.to_ascii_lowercase());
        }
    }
    words
}

fn capitalize_word(word: &str) -> String {
    let mut chars = word.chars();
    let Some(first) = chars.next() else {
        return String::new();
    };
    let mut out: String = first.to_uppercase().collect();
    out.push_str(&chars.as_str().to_lowercase());
    out
}

/// Convert string into requested case style.
pub fn transform_case(text: &str, mode: &str) -> CoreResult<String> {
    let norm = mode.to_ascii_lowercase();
    let out = match norm.as_str() {
        "upper" | "uppercase" => text.to_uppercase(),
        "lower" | "lowercase" => text.to_lowercase(),
        "title" | "titlecase" => text
            .split_whitespace()
            .map(capitalize_word)
            .collect::<Vec<_>>()
            .join(" "),
        "sentence" | "sentencecase" => {
            let mut result = String::with_capacity(text.len());
            let mut cap_next = true;
            for ch in text.chars() {
                if cap_next && ch.is_alphabetic() {
                    result.extend(ch.to_uppercase());
                    cap_next = false;
                } else {
                    result.extend(ch.to_lowercase());
                    if matches!(ch, '.' | '!' | '?' | '\n') {
                        cap_next = true;
                    }
                }
            }
            result
        }
        "camel" | "camelcase" => {
            let words = split_words_identifier(text);
            let mut out = String::new();
            for (idx, w) in words.iter().enumerate() {
                if idx == 0 {
                    out.push_str(w);
                } else {
                    out.push_str(&capitalize_word(w));
                }
            }
            out
        }
        "pascal" | "pascalcase" => split_words_identifier(text)
            .into_iter()
            .map(|w| capitalize_word(&w))
            .collect::<Vec<_>>()
            .join(""),
        "snake" | "snakecase" => split_words_identifier(text).join("_"),
        "kebab" | "kebabcase" => split_words_identifier(text).join("-"),
        "constant" | "constantcase" => split_words_identifier(text).join("_").to_ascii_uppercase(),
        _ => return Err(CoreError::InvalidInput(format!("Unsupported case mode: {mode}"))),
    };
    Ok(out)
}

/// Apply line-based operations (`sort_asc`, `sort_desc`, `reverse_lines`, `dedupe`, `number`, `prefix_suffix`, `remove_blank`, `join`, `split`).
pub fn transform_lines(text: &str, op: &str, params: &Value) -> CoreResult<String> {
    let lines: Vec<String> = text.lines().map(|l| l.to_string()).collect();
    let norm = op.to_ascii_lowercase();
    let out = match norm.as_str() {
        "sort_asc" => {
            let mut sorted = lines;
            sorted.sort();
            sorted.join("\n")
        }
        "sort_desc" => {
            let mut sorted = lines;
            sorted.sort();
            sorted.reverse();
            sorted.join("\n")
        }
        "reverse" | "reverse_lines" => lines.into_iter().rev().collect::<Vec<_>>().join("\n"),
        "dedupe" => {
            let mut seen = HashSet::new();
            let mut kept = Vec::new();
            for l in lines {
                if seen.insert(l.clone()) {
                    kept.push(l);
                }
            }
            kept.join("\n")
        }
        "number" => {
            let start = params.get("start").and_then(Value::as_i64).unwrap_or(1);
            lines
                .into_iter()
                .enumerate()
                .map(|(i, l)| format!("{}: {}", start + i as i64, l))
                .collect::<Vec<_>>()
                .join("\n")
        }
        "prefix_suffix" => {
            let prefix = params.get("prefix").and_then(Value::as_str).unwrap_or("");
            let suffix = params.get("suffix").and_then(Value::as_str).unwrap_or("");
            lines
                .into_iter()
                .map(|l| format!("{prefix}{l}{suffix}"))
                .collect::<Vec<_>>()
                .join("\n")
        }
        "remove_blank" => lines
            .into_iter()
            .filter(|l| !l.trim().is_empty())
            .collect::<Vec<_>>()
            .join("\n"),
        "join" => {
            let delim = params.get("delimiter").and_then(Value::as_str).unwrap_or(",");
            lines.join(delim)
        }
        "split" => {
            let delim = params.get("delimiter").and_then(Value::as_str).unwrap_or(",");
            if delim.is_empty() {
                text.to_string()
            } else {
                text.split(delim)
                    .map(str::trim)
                    .collect::<Vec<_>>()
                    .join("\n")
            }
        }
        _ => return Err(CoreError::InvalidInput(format!("Unsupported line operation: {op}"))),
    };
    Ok(out)
}

/// Apply whitespace and line ending cleanup transforms.
pub fn cleanup_text(text: &str, op: &str, params: &Value) -> CoreResult<String> {
    let norm = op.to_ascii_lowercase();
    let out = match norm.as_str() {
        "collapse_spaces" => text
            .lines()
            .map(|line| {
                line.split_whitespace().collect::<Vec<_>>().join(" ")
            })
            .collect::<Vec<_>>()
            .join("\n"),
        "trim_leading" => text.lines().map(str::trim_start).collect::<Vec<_>>().join("\n"),
        "trim_trailing" => text.lines().map(str::trim_end).collect::<Vec<_>>().join("\n"),
        "normalize_line_endings" => {
            let ending = params.get("ending").and_then(Value::as_str).unwrap_or("lf");
            let lf = text.replace("\r\n", "\n").replace('\r', "\n");
            if ending.eq_ignore_ascii_case("crlf") {
                lf.replace('\n', "\r\n")
            } else {
                lf
            }
        }
        "tabs_to_spaces" => {
            let size = params.get("tab_size").and_then(Value::as_u64).unwrap_or(4).clamp(1, 16) as usize;
            text.replace('\t', &" ".repeat(size))
        }
        "spaces_to_tabs" => {
            let size = params.get("tab_size").and_then(Value::as_u64).unwrap_or(4).clamp(1, 16) as usize;
            text.replace(&" ".repeat(size), "\t")
        }
        _ => return Err(CoreError::InvalidInput(format!("Unsupported cleanup operation: {op}"))),
    };
    Ok(out)
}

/// Compute unified-style and side-by-side LCS line diff between two texts.
pub fn compute_diff(text1: &str, text2: &str, ignore_whitespace: bool, ignore_case: bool) -> Value {
    let norm_fn = |line: &str| -> String {
        let mut s = if ignore_whitespace {
            line.split_whitespace().collect::<Vec<_>>().join(" ")
        } else {
            line.to_string()
        };
        if ignore_case {
            s = s.to_lowercase();
        }
        s
    };

    let a_raw: Vec<&str> = text1.lines().collect();
    let b_raw: Vec<&str> = text2.lines().collect();
    let a_norm: Vec<String> = a_raw.iter().map(|l| norm_fn(l)).collect();
    let b_norm: Vec<String> = b_raw.iter().map(|l| norm_fn(l)).collect();

    let n = a_norm.len();
    let m = b_norm.len();
    let mut dp = vec![vec![0usize; m + 1]; n + 1];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            dp[i][j] = if a_norm[i] == b_norm[j] {
                dp[i + 1][j + 1] + 1
            } else {
                dp[i + 1][j].max(dp[i][j + 1])
            };
        }
    }

    let mut side_rows: Vec<Value> = Vec::new();
    let mut unified_lines: Vec<String> = Vec::new();
    let mut additions = 0usize;
    let mut deletions = 0usize;
    let mut i = 0usize;
    let mut j = 0usize;
    while i < n || j < m {
        if i < n && j < m && a_norm[i] == b_norm[j] {
            unified_lines.push(format!("  {}", a_raw[i]));
            side_rows.push(json!({
                "tag": "equal",
                "left_no": i + 1,
                "right_no": j + 1,
                "left": a_raw[i],
                "right": b_raw[j],
            }));
            i += 1;
            j += 1;
        } else if i < n && (j == m || dp[i + 1][j] >= dp[i][j + 1]) {
            deletions += 1;
            unified_lines.push(format!("- {}", a_raw[i]));
            side_rows.push(json!({
                "tag": "delete",
                "left_no": i + 1,
                "right_no": Value::Null,
                "left": a_raw[i],
                "right": "",
            }));
            i += 1;
        } else {
            additions += 1;
            unified_lines.push(format!("+ {}", b_raw[j]));
            side_rows.push(json!({
                "tag": "insert",
                "left_no": Value::Null,
                "right_no": j + 1,
                "left": "",
                "right": b_raw[j],
            }));
            j += 1;
        }
    }

    json!({
        "unified": unified_lines.join("\n"),
        "rows": side_rows,
        "additions": additions,
        "deletions": deletions,
        "changed": additions > 0 || deletions > 0,
    })
}

fn estimate_syllables(word: &str) -> usize {
    let lower: String = word.chars().filter(|c| c.is_ascii_alphabetic()).flat_map(char::to_lowercase).collect();
    if lower.is_empty() {
        return 0;
    }
    let vowels = ['a', 'e', 'i', 'o', 'u', 'y'];
    let mut count = 0usize;
    let mut prev_vowel = false;
    for ch in lower.chars() {
        let is_v = vowels.contains(&ch);
        if is_v && !prev_vowel {
            count += 1;
        }
        prev_vowel = is_v;
    }
    if lower.ends_with('e') && count > 1 {
        count -= 1;
    }
    count.max(1)
}

/// Analyze word count, sentence count, reading/speaking times, readability, and top keywords.
pub fn analyze_word_metrics(text: &str) -> Value {
    let characters = text.chars().count();
    let characters_no_spaces = text.chars().filter(|c| !c.is_whitespace()).count();
    let lines = if text.is_empty() { 0 } else { text.lines().count() };
    let paragraphs = text
        .split("\n\n")
        .filter(|blk| !blk.trim().is_empty())
        .count();

    let word_re = Regex::new(r"[A-Za-z0-9']+");
    let words: Vec<String> = match word_re {
        Ok(re) => re.find_iter(text).map(|m| m.as_str().to_string()).collect(),
        Err(_) => Vec::new(),
    };
    let word_count = words.len();

    let sent_re = Regex::new(r"[.!?]+");
    let sentences = if word_count == 0 {
        0
    } else {
        match sent_re {
            Ok(re) => re.find_iter(text).count().max(1),
            Err(_) => 1,
        }
    };

    let syllables: usize = words.iter().map(|w| estimate_syllables(w)).sum();
    let reading_time_secs = ((word_count as f64 / 200.0) * 60.0).ceil() as u64;
    let speaking_time_secs = ((word_count as f64 / 130.0) * 60.0).ceil() as u64;

    let (flesch_ease, fk_grade) = if word_count > 0 && sentences > 0 {
        let w_per_s = word_count as f64 / sentences as f64;
        let syl_per_w = syllables as f64 / word_count as f64;
        let ease = (206.835 - 1.015 * w_per_s - 84.6 * syl_per_w).clamp(0.0, 120.0);
        let grade = (0.39 * w_per_s + 11.8 * syl_per_w - 15.59).max(0.0);
        ((ease * 10.0).round() / 10.0, (grade * 10.0).round() / 10.0)
    } else {
        (100.0, 0.0)
    };

    let stop_words: HashSet<&str> = [
        "the", "and", "for", "that", "with", "this", "from", "are", "was", "were", "have",
        "has", "not", "but", "you", "your", "can", "all", "into", "out",
    ]
    .into_iter()
    .collect();
    let mut freq: BTreeMap<String, usize> = BTreeMap::new();
    for w in &words {
        let lw = w.to_ascii_lowercase();
        if lw.len() >= 3 && !stop_words.contains(lw.as_str()) {
            *freq.entry(lw).or_insert(0) += 1;
        }
    }
    let mut top: Vec<(String, usize)> = freq.into_iter().collect();
    top.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    top.truncate(8);
    let top_keywords: Vec<Value> = top
        .into_iter()
        .map(|(word, count)| json!({ "word": word, "count": count }))
        .collect();

    let reading_min = if reading_time_secs >= 60 {
        (reading_time_secs as f64 / 60.0 * 10.0).round() / 10.0
    } else {
        (reading_time_secs as f64 / 60.0 * 100.0).round() / 100.0
    };
    let speaking_min = if speaking_time_secs >= 60 {
        (speaking_time_secs as f64 / 60.0 * 10.0).round() / 10.0
    } else {
        (speaking_time_secs as f64 / 60.0 * 100.0).round() / 100.0
    };

    json!({
        "words": word_count,
        "characters": characters,
        "char_count": characters,
        "characters_no_spaces": characters_no_spaces,
        "char_no_spaces": characters_no_spaces,
        "sentences": sentences,
        "paragraphs": paragraphs,
        "lines": lines,
        "reading_time_secs": reading_time_secs,
        "speaking_time_secs": speaking_time_secs,
        "reading_time_min": reading_min,
        "speaking_time_min": speaking_min,
        "flesch_reading_ease": flesch_ease,
        "flesch_ease": flesch_ease,
        "flesch_kincaid_grade": fk_grade,
        "fk_grade": fk_grade,
        "top_keywords": top_keywords,
        "keywords": top_keywords,
    })
}

/// Handle all text_tools and word_counter API methods.
pub fn handle_text_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    let res = match method {
        "text_tools_case" | "text_case_transform" => {
            let text = req_str(params, "text")?;
            let mode = req_str(params, "mode")?;
            json!({ "ok": true, "result": transform_case(text, mode)? })
        }
        "text_tools_lines" | "text_line_ops" => {
            let text = req_str(params, "text")?;
            let op = req_str(params, "operation")?;
            json!({ "ok": true, "result": transform_lines(text, op, params)? })
        }
        "text_tools_cleanup" => {
            let text = req_str(params, "text")?;
            let op = req_str(params, "operation")?;
            json!({ "ok": true, "result": cleanup_text(text, op, params)? })
        }
        "text_tools_diff" => {
            let t1 = req_str(params, "text1")?;
            let t2 = req_str(params, "text2")?;
            let iw = params.get("ignore_whitespace").and_then(Value::as_bool).unwrap_or(false);
            let ic = params.get("ignore_case").and_then(Value::as_bool).unwrap_or(false);
            let diff = compute_diff(t1, t2, iw, ic);
            json!({
                "ok": true,
                "unified": diff["unified"],
                "rows": diff["rows"],
                "additions": diff["additions"],
                "deletions": diff["deletions"],
                "changed": diff["changed"],
            })
        }
        "text_tools_reverse" => {
            let text = req_str(params, "text")?;
            let mode = params.get("mode").and_then(Value::as_str).unwrap_or("chars");
            let out = if mode.eq_ignore_ascii_case("words") {
                text.split_whitespace().rev().collect::<Vec<_>>().join(" ")
            } else {
                text.chars().rev().collect::<String>()
            };
            json!({ "ok": true, "result": out })
        }
        "text_tools_regex" => {
            let text = req_str(params, "text")?;
            let pattern = req_str(params, "pattern")?;
            let re = Regex::new(pattern)
                .map_err(|e| CoreError::InvalidInput(format!("Invalid regex pattern: {e}")))?;
            let action = params.get("action").and_then(Value::as_str).unwrap_or("find");
            if action == "replace" {
                let rep = params.get("replacement").and_then(Value::as_str).unwrap_or("");
                let replaced = re.replace_all(text, rep).into_owned();
                json!({ "ok": true, "result": replaced, "match_count": re.find_iter(text).count() })
            } else {
                let matches: Vec<&str> = re.find_iter(text).map(|m| m.as_str()).collect();
                json!({ "ok": true, "matches": matches, "match_count": matches.len() })
            }
        }
        "word_counter_analyze" => {
            let text = params.get("text").and_then(Value::as_str).unwrap_or("");
            let mut stats = analyze_word_metrics(text);
            if let Some(map) = stats.as_object_mut() {
                map.insert("ok".into(), Value::Bool(true));
            }
            stats
        }
        "word_counter_generate_report" => {
            let text = params.get("text").and_then(Value::as_str).unwrap_or("");
            let mut stats = analyze_word_metrics(text);
            let report = format!(
                "Words: {}\nCharacters: {}\nSentences: {}\nParagraphs: {}\nReading Time: {} min\nFlesch Reading Ease: {}\nGrade Level: {}",
                stats["words"], stats["characters"], stats["sentences"], stats["paragraphs"],
                stats["reading_time_min"], stats["flesch_ease"], stats["fk_grade"]
            );
            if let Some(map) = stats.as_object_mut() {
                map.insert("ok".into(), Value::Bool(true));
                map.insert("report".into(), Value::String(report));
            }
            stats
        }
        _ => return Ok(None),
    };
    Ok(Some(res))
}
