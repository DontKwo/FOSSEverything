use std::collections::{BTreeSet, HashSet};

use regex::Regex;
use serde_json::{json, Value};

use crate::{opt_bool, opt_str, req_str, CoreError, CoreResult};

fn split_words(text: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut cur = String::new();
    for ch in text.chars() {
        if ch.is_alphanumeric() {
            cur.push(ch);
        } else if !cur.is_empty() {
            words.push(std::mem::take(&mut cur));
        }
    }
    if !cur.is_empty() {
        words.push(cur);
    }
    words
}

fn capitalize_word(word: &str) -> String {
    let mut chars = word.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + &chars.as_str().to_lowercase(),
        None => String::new(),
    }
}

pub fn case_transform(text: &str, mode: &str) -> CoreResult<String> {
    let words = split_words(text);
    let out = match mode.to_lowercase().as_str() {
        "upper" | "uppercase" => text.to_uppercase(),
        "lower" | "lowercase" => text.to_lowercase(),
        "title" | "title_case" => {
            let mut res = String::with_capacity(text.len());
            let mut new_word = true;
            for ch in text.chars() {
                if ch.is_alphanumeric() {
                    if new_word {
                        res.extend(ch.to_uppercase());
                        new_word = false;
                    } else {
                        res.extend(ch.to_lowercase());
                    }
                } else {
                    res.push(ch);
                    new_word = true;
                }
            }
            res
        }
        "sentence" | "sentence_case" => {
            let mut res = String::with_capacity(text.len());
            let mut cap_next = true;
            for ch in text.chars() {
                if cap_next && ch.is_alphabetic() {
                    res.extend(ch.to_uppercase());
                    cap_next = false;
                } else {
                    res.extend(ch.to_lowercase());
                    if matches!(ch, '.' | '!' | '?' | '\n') {
                        cap_next = true;
                    }
                }
            }
            res
        }
        "camel" | "camel_case" => {
            let mut out = String::new();
            for (idx, word) in words.iter().enumerate() {
                if idx == 0 {
                    out.push_str(&word.to_lowercase());
                } else {
                    out.push_str(&capitalize_word(word));
                }
            }
            out
        }
        "pascal" | "pascal_case" => words.iter().map(|w| capitalize_word(w)).collect(),
        "snake" | "snake_case" => words.iter().map(|w| w.to_lowercase()).collect::<Vec<_>>().join("_"),
        "kebab" | "kebab_case" => words.iter().map(|w| w.to_lowercase()).collect::<Vec<_>>().join("-"),
        "constant" | "constant_case" | "screaming_snake" => {
            words.iter().map(|w| w.to_uppercase()).collect::<Vec<_>>().join("_")
        }
        "alternating" => text
            .chars()
            .enumerate()
            .map(|(i, c)| if i % 2 == 0 { c.to_uppercase().to_string() } else { c.to_lowercase().to_string() })
            .collect(),
        "invert" | "toggle" => text
            .chars()
            .map(|c| if c.is_uppercase() { c.to_lowercase().to_string() } else { c.to_uppercase().to_string() })
            .collect(),
        other => return Err(CoreError::InvalidInput(format!("Unsupported case mode: {other}"))),
    };
    Ok(out)
}

fn natural_key(text: &str) -> Vec<(bool, u64, String)> {
    let mut parts = Vec::new();
    let mut num = String::new();
    let mut alpha = String::new();
    for ch in text.chars() {
        if ch.is_ascii_digit() {
            if !alpha.is_empty() {
                parts.push((false, 0, std::mem::take(&mut alpha).to_lowercase()));
            }
            num.push(ch);
        } else {
            if !num.is_empty() {
                let parsed = num.parse::<u64>().unwrap_or(0);
                parts.push((true, parsed, std::mem::take(&mut num)));
            }
            alpha.push(ch);
        }
    }
    if !num.is_empty() {
        parts.push((true, num.parse::<u64>().unwrap_or(0), num));
    }
    if !alpha.is_empty() {
        parts.push((false, 0, alpha.to_lowercase()));
    }
    parts
}

pub fn line_ops(text: &str, op: &str, params: &Value) -> CoreResult<String> {
    let mut lines: Vec<String> = text.lines().map(ToOwned::to_owned).collect();
    let res = match op.to_lowercase().as_str() {
        "sort" | "sort_asc" => {
            lines.sort();
            lines.join("\n")
        }
        "sort_desc" => {
            lines.sort();
            lines.reverse();
            lines.join("\n")
        }
        "sort_natural" => {
            lines.sort_by_key(|a| natural_key(a));
            lines.join("\n")
        }
        "reverse" | "reverse_lines" => {
            lines.reverse();
            lines.join("\n")
        }
        "reverse_chars" => text.chars().rev().collect(),
        "reverse_words" => text.split_whitespace().rev().collect::<Vec<_>>().join(" "),
        "dedupe" | "unique" => {
            let mut seen = HashSet::new();
            lines.into_iter().filter(|l| seen.insert(l.clone())).collect::<Vec<_>>().join("\n")
        }
        "remove_blank" => lines.into_iter().filter(|l| !l.trim().is_empty()).collect::<Vec<_>>().join("\n"),
        "trim" => lines.into_iter().map(|l| l.trim().to_string()).collect::<Vec<_>>().join("\n"),
        "trim_trailing" => lines.into_iter().map(|l| l.trim_end().to_string()).collect::<Vec<_>>().join("\n"),
        "trim_leading" => lines.into_iter().map(|l| l.trim_start().to_string()).collect::<Vec<_>>().join("\n"),
        "collapse_spaces" => lines
            .into_iter()
            .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
            .collect::<Vec<_>>()
            .join("\n"),
        "tabs_to_spaces" => text.replace('\t', &" ".repeat(params.get("spaces").and_then(Value::as_u64).unwrap_or(4) as usize)),
        "spaces_to_tabs" => text.replace(&" ".repeat(params.get("spaces").and_then(Value::as_u64).unwrap_or(4) as usize), "\t"),
        "number" | "number_lines" => lines
            .into_iter()
            .enumerate()
            .map(|(i, l)| format!("{}: {l}", i + 1))
            .collect::<Vec<_>>()
            .join("\n"),
        "prefix_suffix" => {
            let prefix = opt_str(params, "prefix", "");
            let suffix = opt_str(params, "suffix", "");
            lines.into_iter().map(|l| format!("{prefix}{l}{suffix}")).collect::<Vec<_>>().join("\n")
        }
        "join" => {
            let delim = opt_str(params, "delimiter", ", ");
            lines.join(delim)
        }
        "split" => {
            let delim = opt_str(params, "delimiter", ",");
            text.split(delim).map(|s| s.trim()).collect::<Vec<_>>().join("\n")
        }
        "filter" => {
            let needle = opt_str(params, "needle", "").to_lowercase();
            let invert = opt_bool(params, "invert", false);
            lines
                .into_iter()
                .filter(|l| l.to_lowercase().contains(&needle) ^ invert)
                .collect::<Vec<_>>()
                .join("\n")
        }
        other => return Err(CoreError::InvalidInput(format!("Unsupported line operation: {other}"))),
    };
    Ok(res)
}

fn count_syllables(word: &str) -> usize {
    let lower: String = word.chars().filter(|c| c.is_ascii_alphabetic()).map(|c| c.to_ascii_lowercase()).collect();
    if lower.is_empty() {
        return 0;
    }
    if lower.len() <= 3 {
        return 1;
    }
    let bytes = lower.as_bytes();
    let is_vowel = |b: u8| matches!(b, b'a' | b'e' | b'i' | b'o' | b'u' | b'y');
    let mut count = 0usize;
    let mut prev_vowel = false;
    for &b in bytes {
        let cur = is_vowel(b);
        if cur && !prev_vowel {
            count += 1;
        }
        prev_vowel = cur;
    }
    if lower.ends_with('e') && count > 1 && !lower.ends_with("le") {
        count -= 1;
    }
    count.max(1)
}

pub fn analyze_word_stats(text: &str) -> Value {
    let chars_with_spaces = text.chars().count();
    let chars_no_spaces = text.chars().filter(|c| !c.is_whitespace()).count();
    let words: Vec<String> = text
        .split_whitespace()
        .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()).to_string())
        .filter(|w| !w.is_empty())
        .collect();
    let word_count = words.len();
    let unique_words = words.iter().map(|w| w.to_lowercase()).collect::<BTreeSet<_>>().len();
    let line_count = if text.is_empty() { 0 } else { text.lines().count() };
    let paragraphs = text.split("\n\n").filter(|p| !p.trim().is_empty()).count();
    let sentences = text
        .split(['.', '!', '?'])
        .filter(|s| s.split_whitespace().next().is_some())
        .count()
        .max(usize::from(word_count > 0));
    let syllables: usize = words.iter().map(|w| count_syllables(w)).sum();
    let (flesch_ease, flesch_grade) = if word_count == 0 {
        (100.0, 0.0)
    } else {
        let wps = word_count as f64 / sentences.max(1) as f64;
        let spw = syllables as f64 / word_count as f64;
        let ease = (206.835 - 1.015 * wps - 84.6 * spw).clamp(0.0, 100.0);
        let grade = (0.39 * wps + 11.8 * spw - 15.59).max(0.0);
        ((ease * 10.0).round() / 10.0, (grade * 10.0).round() / 10.0)
    };
    let reading_minutes = ((word_count as f64 / 225.0) * 10.0).round() / 10.0;
    let speaking_minutes = ((word_count as f64 / 135.0) * 10.0).round() / 10.0;

    let mut freq = std::collections::BTreeMap::<String, usize>::new();
    for word in &words {
        *freq.entry(word.to_lowercase()).or_default() += 1;
    }
    let mut top_words: Vec<(String, usize)> = freq.into_iter().collect();
    top_words.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    top_words.truncate(10);

    json!({
        "ok": true,
        "words": word_count,
        "unique_words": unique_words,
        "characters": chars_with_spaces,
        "characters_no_spaces": chars_no_spaces,
        "lines": line_count,
        "paragraphs": paragraphs,
        "sentences": sentences,
        "syllables": syllables,
        "flesch_ease": flesch_ease,
        "flesch_grade": flesch_grade,
        "reading_minutes": reading_minutes,
        "speaking_minutes": speaking_minutes,
        "top_words": top_words.into_iter().map(|(w, c)| json!({ "word": w, "count": c })).collect::<Vec<_>>()
    })
}

pub fn diff_lines(left: &str, right: &str) -> Value {
    let a: Vec<&str> = left.lines().collect();
    let b: Vec<&str> = right.lines().collect();
    let n = a.len();
    let m = b.len();
    if (n + 1).saturating_mul(m + 1) > 2_500_000 {
        let limit = n.max(m);
        let mut rows = Vec::with_capacity(limit);
        let mut unified = Vec::with_capacity(limit);
        let (mut added, mut removed, mut unchanged) = (0usize, 0usize, 0usize);
        for idx in 0..limit {
            match (a.get(idx), b.get(idx)) {
                (Some(la), Some(lb)) if la == lb => {
                    rows.push(json!({ "kind": "equal", "left_line": idx + 1, "right_line": idx + 1, "left": la, "right": lb }));
                    unified.push(format!("  {la}"));
                    unchanged += 1;
                }
                (Some(la), Some(lb)) => {
                    rows.push(json!({ "kind": "remove", "left_line": idx + 1, "right_line": null, "left": la, "right": "" }));
                    rows.push(json!({ "kind": "add", "left_line": null, "right_line": idx + 1, "left": "", "right": lb }));
                    unified.push(format!("- {la}"));
                    unified.push(format!("+ {lb}"));
                    removed += 1;
                    added += 1;
                }
                (Some(la), None) => {
                    rows.push(json!({ "kind": "remove", "left_line": idx + 1, "right_line": null, "left": la, "right": "" }));
                    unified.push(format!("- {la}"));
                    removed += 1;
                }
                (None, Some(lb)) => {
                    rows.push(json!({ "kind": "add", "left_line": null, "right_line": idx + 1, "left": "", "right": lb }));
                    unified.push(format!("+ {lb}"));
                    added += 1;
                }
                (None, None) => {}
            }
        }
        return json!({
            "ok": true,
            "added": added,
            "removed": removed,
            "unchanged": unchanged,
            "unified": unified.join("\n"),
            "rows": rows
        });
    }
    let mut dp = vec![vec![0usize; m + 1]; n + 1];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            dp[i][j] = if a[i] == b[j] {
                dp[i + 1][j + 1] + 1
            } else {
                dp[i + 1][j].max(dp[i][j + 1])
            };
        }
    }
    let mut rows = Vec::new();
    let mut unified = Vec::new();
    let (mut i, mut j) = (0usize, 0usize);
    let (mut added, mut removed, mut unchanged) = (0usize, 0usize, 0usize);
    while i < n && j < m {
        if a[i] == b[j] {
            rows.push(json!({ "kind": "equal", "left_line": i + 1, "right_line": j + 1, "left": a[i], "right": b[j] }));
            unified.push(format!("  {}", a[i]));
            unchanged += 1;
            i += 1;
            j += 1;
        } else if dp[i + 1][j] >= dp[i][j + 1] {
            rows.push(json!({ "kind": "remove", "left_line": i + 1, "right_line": null, "left": a[i], "right": "" }));
            unified.push(format!("- {}", a[i]));
            removed += 1;
            i += 1;
        } else {
            rows.push(json!({ "kind": "add", "left_line": null, "right_line": j + 1, "left": "", "right": b[j] }));
            unified.push(format!("+ {}", b[j]));
            added += 1;
            j += 1;
        }
    }
    while i < n {
        rows.push(json!({ "kind": "remove", "left_line": i + 1, "right_line": null, "left": a[i], "right": "" }));
        unified.push(format!("- {}", a[i]));
        removed += 1;
        i += 1;
    }
    while j < m {
        rows.push(json!({ "kind": "add", "left_line": null, "right_line": j + 1, "left": "", "right": b[j] }));
        unified.push(format!("+ {}", b[j]));
        added += 1;
        j += 1;
    }
    json!({
        "ok": true,
        "added": added,
        "removed": removed,
        "unchanged": unchanged,
        "unified": unified.join("\n"),
        "rows": rows
    })
}

fn grammar_lint(text: &str) -> Vec<Value> {
    let mut issues = Vec::new();
    for (idx, line) in text.lines().enumerate() {
        let ln = idx + 1;
        if line.contains("  ") && !line.trim_start().starts_with('-') {
            issues.push(json!({ "line": ln, "rule": "double_space", "message": "Multiple consecutive spaces detected." }));
        }
        let mut prev_word = "";
        for raw in line.split_whitespace() {
            let word = raw.trim_matches(|c: char| !c.is_ascii_alphanumeric());
            if !word.is_empty() && word.len() >= 2 && word.eq_ignore_ascii_case(prev_word) {
                issues.push(json!({ "line": ln, "rule": "repeated_word", "message": format!("Repeated word '{word}'.") }));
                break;
            }
            prev_word = word;
        }
        let trimmed = line.trim();
        if trimmed.len() > 160 && !trimmed.contains('.') && !trimmed.contains(';') {
            issues.push(json!({ "line": ln, "rule": "long_sentence", "message": "Very long sentence without punctuation." }));
        }
    }
    issues
}

fn format_citation(params: &Value) -> String {
    let style = opt_str(params, "style", "apa").to_lowercase();
    let author = opt_str(params, "author", "Doe, J.");
    let title = opt_str(params, "title", "Local-First Software Systems");
    let year = opt_str(params, "year", "2026");
    let publisher = opt_str(params, "publisher", "Open Press");
    let url = opt_str(params, "url", "");
    let tail = if url.is_empty() { String::new() } else { format!(" {url}") };
    let slug: String = title
        .split_whitespace()
        .next()
        .unwrap_or("work")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect();
    match style.as_str() {
        "mla" => format!("{author} \"{title}.\" {publisher}, {year}.{tail}"),
        "chicago" => format!("{author} {year}. \"{title}.\" {publisher}.{tail}"),
        "ieee" => format!("{author}, \"{title},\" {publisher}, {year}.{tail}"),
        "bibtex" => format!("@misc{{{slug}{year},\n  author = {{{author}}},\n  title = {{{title}}},\n  year = {{{year}}},\n  publisher = {{{publisher}}}\n}}"),
        _ => format!("{author} ({year}). {title}. {publisher}.{tail}"),
    }
}

pub fn handle_text_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "text_tools_case" | "text_case_transform" => {
            let text = req_str(params, "text")?;
            let mode = opt_str(params, "mode", opt_str(params, "case", "upper"));
            Ok(Some(json!({ "ok": true, "result": case_transform(text, mode)? })))
        }
        "text_tools_lines" | "text_line_ops" => {
            let text = req_str(params, "text")?;
            let op = opt_str(params, "op", opt_str(params, "operation", "sort"));
            Ok(Some(json!({ "ok": true, "result": line_ops(text, op, params)? })))
        }
        "text_tools_cleanup" => {
            let text = req_str(params, "text")?;
            let cleaned = text
                .replace("\r\n", "\n")
                .replace('\u{00A0}', " ")
                .lines()
                .map(|l| l.trim_end())
                .collect::<Vec<_>>()
                .join("\n");
            Ok(Some(json!({ "ok": true, "result": cleaned })))
        }
        "text_tools_convert" => {
            let text = req_str(params, "text")?;
            let mode = opt_str(params, "mode", "code_points");
            let result = match mode {
                "code_points" => text.chars().map(|c| format!("U+{:04X}", c as u32)).collect::<Vec<_>>().join(" "),
                "from_code_points" => {
                    let mut out = String::new();
                    for tok in text.split_whitespace() {
                        let hex_val = tok.trim_start_matches("U+").trim_start_matches("u+");
                        let cp = u32::from_str_radix(hex_val, 16)
                            .map_err(|err| CoreError::InvalidInput(format!("Invalid code point '{tok}': {err}")))?;
                        let ch = char::from_u32(cp)
                            .ok_or_else(|| CoreError::InvalidInput(format!("Invalid scalar value U+{cp:X}")))?;
                        out.push(ch);
                    }
                    out
                }
                other => return Err(CoreError::InvalidInput(format!("Unsupported text conversion: {other}"))),
            };
            Ok(Some(json!({ "ok": true, "result": result })))
        }
        "text_tools_regex_replace" | "text_regex_replace" => {
            let text = req_str(params, "text")?;
            let pattern = req_str(params, "pattern")?;
            let replacement = opt_str(params, "replacement", "");
            let ignore_case = opt_bool(params, "ignore_case", false);
            let full_pat = if ignore_case { format!("(?i){pattern}") } else { pattern.to_string() };
            let re = Regex::new(&full_pat)
                .map_err(|err| CoreError::InvalidInput(format!("Invalid regex: {err}")))?;
            let matches = re.find_iter(text).count();
            let result = re.replace_all(text, replacement).into_owned();
            Ok(Some(json!({ "ok": true, "result": result, "matches": matches })))
        }
        "text_tools_diff" | "text_diff" | "data_diff_documents" => {
            let left = params.get("left").or_else(|| params.get("a")).and_then(Value::as_str)
                .ok_or_else(|| CoreError::MissingParam("left".into()))?;
            let right = params.get("right").or_else(|| params.get("b")).and_then(Value::as_str)
                .ok_or_else(|| CoreError::MissingParam("right".into()))?;
            Ok(Some(diff_lines(left, right)))
        }
        "word_counter_analyze" | "word_counter_analyze_file" => {
            let text = req_str(params, "text")?;
            Ok(Some(analyze_word_stats(text)))
        }
        "word_counter_generate_report" => {
            let text = req_str(params, "text")?;
            let stats = analyze_word_stats(text);
            let report = format!(
                "Word & Readability Report\nWords: {}\nUnique words: {}\nCharacters: {}\nSentences: {}\nFlesch Ease: {}\nGrade Level: {}\nReading Time: {} min\n",
                stats["words"], stats["unique_words"], stats["characters"], stats["sentences"],
                stats["flesch_ease"], stats["flesch_grade"], stats["reading_minutes"]
            );
            Ok(Some(json!({ "ok": true, "report": report, "stats": stats })))
        }
        "data_grammar_check" => {
            let text = req_str(params, "text")?;
            let issues = grammar_lint(text);
            Ok(Some(json!({ "ok": true, "issue_count": issues.len(), "issues": issues })))
        }
        "data_generate_citation" => {
            Ok(Some(json!({ "ok": true, "citation": format_citation(params) })))
        }
        "data_generate_bibliography" => {
            let items = params.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
            let list: Vec<String> = items.iter().map(format_citation).collect();
            Ok(Some(json!({ "ok": true, "bibliography": list.join("\n\n"), "count": list.len() })))
        }
        _ => Ok(None),
    }
}
