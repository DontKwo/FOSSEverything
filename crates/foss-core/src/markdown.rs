//! GitHub Flavored Markdown & CommonMark renderer plus editing snippets.

use serde_json::{json, Value};

use crate::encoding::html_encode;
use crate::{req_str, CoreResult};

fn render_inline(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let chars: Vec<char> = raw.chars().collect();
    let len = chars.len();
    let mut i = 0usize;

    while i < len {
        // Inline code
        if chars[i] == '`' {
            if let Some(rel_end) = chars[i + 1..].iter().position(|&c| c == '`') {
                let code_str: String = chars[i + 1..i + 1 + rel_end].iter().collect();
                out.push_str("<code>");
                out.push_str(&html_encode(&code_str));
                out.push_str("</code>");
                i += rel_end + 2;
                continue;
            }
        }
        // Image ![alt](url)
        if chars[i] == '!' && i + 1 < len && chars[i + 1] == '[' {
            if let Some(alt_end) = chars[i + 2..].iter().position(|&c| c == ']') {
                let after_bracket = i + 2 + alt_end + 1;
                if after_bracket < len && chars[after_bracket] == '(' {
                    if let Some(url_end) = chars[after_bracket + 1..].iter().position(|&c| c == ')') {
                        let alt: String = chars[i + 2..i + 2 + alt_end].iter().collect();
                        let url: String = chars[after_bracket + 1..after_bracket + 1 + url_end].iter().collect();
                        out.push_str(&format!(
                            "<img src=\"{}\" alt=\"{}\" />",
                            html_encode(&url),
                            html_encode(&alt)
                        ));
                        i = after_bracket + 1 + url_end + 1;
                        continue;
                    }
                }
            }
        }
        // Link [label](url)
        if chars[i] == '[' {
            if let Some(lbl_end) = chars[i + 1..].iter().position(|&c| c == ']') {
                let after_bracket = i + 1 + lbl_end + 1;
                if after_bracket < len && chars[after_bracket] == '(' {
                    if let Some(url_end) = chars[after_bracket + 1..].iter().position(|&c| c == ')') {
                        let lbl: String = chars[i + 1..i + 1 + lbl_end].iter().collect();
                        let url: String = chars[after_bracket + 1..after_bracket + 1 + url_end].iter().collect();
                        out.push_str(&format!(
                            "<a href=\"{}\">{}</a>",
                            html_encode(&url),
                            render_inline(&lbl)
                        ));
                        i = after_bracket + 1 + url_end + 1;
                        continue;
                    }
                }
            }
        }
        // Bold **text**
        if i + 1 < len && chars[i] == '*' && chars[i + 1] == '*' {
            let mut j = i + 2;
            while j + 1 < len && !(chars[j] == '*' && chars[j + 1] == '*') {
                j += 1;
            }
            if j + 1 < len {
                let inner: String = chars[i + 2..j].iter().collect();
                out.push_str("<strong>");
                out.push_str(&render_inline(&inner));
                out.push_str("</strong>");
                i = j + 2;
                continue;
            }
        }
        // Strikethrough ~~text~~
        if i + 1 < len && chars[i] == '~' && chars[i + 1] == '~' {
            let mut j = i + 2;
            while j + 1 < len && !(chars[j] == '~' && chars[j + 1] == '~') {
                j += 1;
            }
            if j + 1 < len {
                let inner: String = chars[i + 2..j].iter().collect();
                out.push_str("<del>");
                out.push_str(&render_inline(&inner));
                out.push_str("</del>");
                i = j + 2;
                continue;
            }
        }
        // Italic *text*
        if chars[i] == '*' {
            if let Some(rel_end) = chars[i + 1..].iter().position(|&c| c == '*') {
                if rel_end > 0 {
                    let inner: String = chars[i + 1..i + 1 + rel_end].iter().collect();
                    out.push_str("<em>");
                    out.push_str(&render_inline(&inner));
                    out.push_str("</em>");
                    i += rel_end + 2;
                    continue;
                }
            }
        }
        out.push_str(&html_encode(&chars[i].to_string()));
        i += 1;
    }
    out
}

fn is_table_separator(line: &str) -> bool {
    let trimmed = line.trim().trim_matches('|').trim();
    if trimmed.is_empty() || !line.contains('-') {
        return false;
    }
    trimmed
        .split('|')
        .all(|col| {
            let c = col.trim();
            !c.is_empty() && c.chars().all(|ch| matches!(ch, '-' | ':'))
        })
}

fn parse_table_cells(line: &str) -> Vec<String> {
    let trimmed = line.trim();
    let inner = trimmed.strip_prefix('|').unwrap_or(trimmed);
    let inner = inner.strip_suffix('|').unwrap_or(inner);
    inner.split('|').map(|s| s.trim().to_string()).collect()
}

/// Render GFM/CommonMark markdown string into semantic HTML.
pub fn render_markdown_to_html(markdown: &str, flavor: &str) -> String {
    let allow_gfm = flavor != "commonmark";
    let lines: Vec<&str> = markdown.lines().collect();
    let mut out = String::new();
    let mut idx = 0usize;

    while idx < lines.len() {
        let line = lines[idx];
        let trimmed = line.trim();

        if trimmed.is_empty() {
            idx += 1;
            continue;
        }

        // Fenced code blocks
        if trimmed.starts_with("```") {
            let lang = trimmed.trim_start_matches('`').trim();
            idx += 1;
            let mut body = Vec::new();
            while idx < lines.len() && !lines[idx].trim().starts_with("```") {
                body.push(lines[idx]);
                idx += 1;
            }
            if idx < lines.len() {
                idx += 1;
            }
            if lang.is_empty() {
                out.push_str(&format!("<pre><code>{}</code></pre>\n", html_encode(&body.join("\n"))));
            } else {
                out.push_str(&format!(
                    "<pre><code class=\"language-{}\">{}</code></pre>\n",
                    html_encode(lang),
                    html_encode(&body.join("\n"))
                ));
            }
            continue;
        }

        // Horizontal rule
        if matches!(trimmed, "---" | "***" | "___") {
            out.push_str("<hr />\n");
            idx += 1;
            continue;
        }

        // ATX Headings
        let hash_count = trimmed.bytes().take_while(|&b| b == b'#').count();
        if (1..=6).contains(&hash_count) && trimmed[hash_count..].starts_with(' ') {
            let content = trimmed[hash_count + 1..].trim();
            out.push_str(&format!("<h{hash_count}>{}</h{hash_count}>\n", render_inline(content)));
            idx += 1;
            continue;
        }

        // GFM tables
        if allow_gfm && idx + 1 < lines.len() && trimmed.contains('|') && is_table_separator(lines[idx + 1]) {
            let headers = parse_table_cells(trimmed);
            out.push_str("<table><thead><tr>");
            for h in &headers {
                out.push_str(&format!("<th>{}</th>", render_inline(h)));
            }
            out.push_str("</tr></thead><tbody>");
            idx += 2;
            while idx < lines.len() && lines[idx].trim().contains('|') {
                let row = parse_table_cells(lines[idx]);
                out.push_str("<tr>");
                for cell in row {
                    out.push_str(&format!("<td>{}</td>", render_inline(&cell)));
                }
                out.push_str("</tr>");
                idx += 1;
            }
            out.push_str("</tbody></table>\n");
            continue;
        }

        // Blockquote
        if trimmed.starts_with('>') {
            let mut quote_lines = Vec::new();
            while idx < lines.len() && lines[idx].trim().starts_with('>') {
                let stripped = lines[idx].trim().strip_prefix('>').unwrap_or("").trim_start();
                quote_lines.push(stripped);
                idx += 1;
            }
            out.push_str(&format!(
                "<blockquote><p>{}</p></blockquote>\n",
                render_inline(&quote_lines.join(" "))
            ));
            continue;
        }

        // Unordered / Task list
        if trimmed.starts_with("- ") || trimmed.starts_with("* ") {
            out.push_str("<ul>");
            while idx < lines.len() {
                let cur = lines[idx].trim();
                let item = cur.strip_prefix("- ").or_else(|| cur.strip_prefix("* "));
                let Some(rest) = item else { break };
                if allow_gfm && rest.starts_with("[ ] ") {
                    out.push_str(&format!(
                        "<li><input type=\"checkbox\" disabled /> {}</li>",
                        render_inline(&rest[4..])
                    ));
                } else if allow_gfm && (rest.starts_with("[x] ") || rest.starts_with("[X] ")) {
                    out.push_str(&format!(
                        "<li><input type=\"checkbox\" checked disabled /> {}</li>",
                        render_inline(&rest[4..])
                    ));
                } else {
                    out.push_str(&format!("<li>{}</li>", render_inline(rest)));
                }
                idx += 1;
            }
            out.push_str("</ul>\n");
            continue;
        }

        // Ordered list
        let dot_pos = trimmed.find(". ");
        if let Some(pos) = dot_pos {
            if pos > 0 && trimmed[..pos].chars().all(|c| c.is_ascii_digit()) {
                out.push_str("<ol>");
                while idx < lines.len() {
                    let cur = lines[idx].trim();
                    let Some(p) = cur.find(". ") else { break };
                    if p == 0 || !cur[..p].chars().all(|c| c.is_ascii_digit()) {
                        break;
                    }
                    out.push_str(&format!("<li>{}</li>", render_inline(&cur[p + 2..])));
                    idx += 1;
                }
                out.push_str("</ol>\n");
                continue;
            }
        }

        // Paragraph
        let mut para = Vec::new();
        while idx < lines.len() && !lines[idx].trim().is_empty() {
            let cur = lines[idx].trim();
            if cur.starts_with('#') || cur.starts_with("```") || cur.starts_with('>') {
                break;
            }
            para.push(cur);
            idx += 1;
        }
        out.push_str(&format!("<p>{}</p>\n", render_inline(&para.join(" "))));
    }

    out.trim_end().to_string()
}

/// Handle markdown API methods cleanly in core.
pub fn handle_markdown_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    let res = match method {
        "markdown_to_html" | "render_markdown" => {
            let md = req_str(params, "markdown")?;
            let flavor = params.get("flavor").and_then(Value::as_str).unwrap_or("github");
            json!({ "ok": true, "html": render_markdown_to_html(md, flavor) })
        }
        "markdown_flavors" => {
            json!({
                "ok": true,
                "flavors": ["github", "commonmark", "gfm_tables"],
                "default": "github"
            })
        }
        "markdown_format_snippet" => {
            let st = req_str(params, "snippet_type")?.to_ascii_lowercase();
            let text = params.get("text").and_then(Value::as_str).unwrap_or("");
            let snippet = match st.as_str() {
                "code_block" => {
                    let lang = params.get("language").and_then(Value::as_str).unwrap_or("");
                    format!("```{lang}\n{text}\n```")
                }
                "horizontal_rule" => "---".to_string(),
                "markdown_table" => {
                    let cols = params.get("cols").and_then(Value::as_u64).unwrap_or(3).clamp(1, 12) as usize;
                    let hdr = format!("| {} |", (1..=cols).map(|i| format!("Col {i}")).collect::<Vec<_>>().join(" | "));
                    let sep = format!("| {} |", vec!["---"; cols].join(" | "));
                    let row = format!("| {} |", vec!["..."; cols].join(" | "));
                    format!("{hdr}\n{sep}\n{row}")
                }
                "blockquote" => text.lines().map(|l| format!("> {l}")).collect::<Vec<_>>().join("\n"),
                "heading" => {
                    let lvl = params.get("level").and_then(Value::as_u64).unwrap_or(1).clamp(1, 6) as usize;
                    format!("{} {}", "#".repeat(lvl), text.trim())
                }
                "link" => {
                    let lbl = params.get("label").and_then(Value::as_str).unwrap_or("link");
                    let url = params.get("url").and_then(Value::as_str).unwrap_or("https://example.com");
                    format!("[{lbl}]({url})")
                }
                "image" => {
                    let alt = params.get("alt").and_then(Value::as_str).unwrap_or("image");
                    let url = params.get("url").and_then(Value::as_str).unwrap_or("");
                    format!("![{alt}]({url})")
                }
                _ => {
                    let marker = params.get("marker").and_then(Value::as_str).unwrap_or("**");
                    let ph = params.get("placeholder").and_then(Value::as_str).unwrap_or("text");
                    let body = if text.is_empty() { ph } else { text };
                    format!("{marker}{body}{marker}")
                }
            };
            json!({ "ok": true, "snippet": snippet })
        }
        _ => return Ok(None),
    };
    Ok(Some(res))
}
