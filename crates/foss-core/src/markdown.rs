use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use pulldown_cmark::{html, CowStr, Event, Options, Parser, Tag};
use serde_json::{json, Value};

use crate::{opt_str, req_str, CoreResult};

fn esc_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn is_safe_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    !lower.starts_with("javascript:")
        && !lower.starts_with("vbscript:")
        && !lower.starts_with("data:text/html")
}

fn is_safe_local_image(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    lower.starts_with("data:image/") || (!lower.contains("://") && !lower.starts_with("//") && is_safe_url(url))
}

pub fn render_markdown_html(markdown: &str, flavor: &str) -> String {
    let mut opts = Options::empty();
    if flavor != "commonmark" {
        opts.insert(Options::ENABLE_STRIKETHROUGH);
        opts.insert(Options::ENABLE_TABLES);
        opts.insert(Options::ENABLE_FOOTNOTES);
        opts.insert(Options::ENABLE_TASKLISTS);
        opts.insert(Options::ENABLE_HEADING_ATTRIBUTES);
    }
    let parser = Parser::new_ext(markdown, opts).map(|event| match event {
        Event::Html(raw) | Event::InlineHtml(raw) => Event::Text(raw),
        Event::Start(Tag::Image { link_type, dest_url, title, id }) if !is_safe_local_image(&dest_url) => {
            Event::Start(Tag::Image {
                link_type,
                dest_url: CowStr::Borrowed(""),
                title,
                id,
            })
        }
        Event::Start(Tag::Link { link_type, dest_url, title, id }) if !is_safe_url(&dest_url) => {
            Event::Start(Tag::Link {
                link_type,
                dest_url: CowStr::Borrowed("#"),
                title,
                id,
            })
        }
        other => other,
    });
    let mut body = String::new();
    html::push_html(&mut body, parser);
    body
}

pub fn build_document_html(markdown: &str, title: &str, theme: &str, flavor: &str) -> String {
    let body = render_markdown_html(markdown, flavor);
    let safe_title = esc_html(title);
    let (bg, fg, code_bg, border) = if theme == "dark" {
        ("#0b0f17", "#e6edf3", "#161b22", "#2a364d")
    } else {
        ("#ffffff", "#1f2328", "#f6f8fa", "#d0d7de")
    };
    format!(
        "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\">\
        <meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline';\">\
        <title>{safe_title}</title>\
        <style>body{{background:{bg};color:{fg};font-family:system-ui,sans-serif;max-width:860px;margin:40px auto;padding:0 24px;line-height:1.65}}\
        pre,code{{background:{code_bg};border:1px solid {border};border-radius:6px;padding:2px 6px}}pre{{padding:14px;overflow:auto}}\
        table{{border-collapse:collapse;width:100%}}th,td{{border:1px solid {border};padding:8px 12px;text-align:left}}\
        blockquote{{border-left:3px solid {border};margin:12px 0;padding:4px 16px;opacity:.85}}</style></head><body>{body}</body></html>"
    )
}

pub fn handle_markdown_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "markdown_to_html" | "render_markdown" => {
            let text = req_str(params, "text")?;
            let flavor = opt_str(params, "flavor", "gfm");
            let html_out = render_markdown_html(text, flavor);
            Ok(Some(json!({ "ok": true, "html": html_out })))
        }
        "markdown_export_html" => {
            let text = req_str(params, "text")?;
            let title = opt_str(params, "title", "Markdown Document");
            let theme = opt_str(params, "theme", "light");
            let flavor = opt_str(params, "flavor", "gfm");
            let doc = build_document_html(text, title, theme, flavor);
            Ok(Some(json!({ "ok": true, "html": doc })))
        }
        "markdown_export_pdf" => {
            let text = req_str(params, "text")?;
            let title = opt_str(params, "title", "Markdown Document");
            let flavor = opt_str(params, "flavor", "gfm");
            let doc = build_document_html(text, title, "light", flavor);
            let pdf_bytes = crate::pdf_resume::build_simple_text_pdf(title, text)?;
            Ok(Some(json!({
                "ok": true,
                "html": doc,
                "bytes_b64": STANDARD.encode(pdf_bytes),
                "printable": true
            })))
        }
        "markdown_flavors" => Ok(Some(json!({
            "ok": true,
            "flavors": [
                { "id": "gfm", "label": "GitHub Flavored Markdown (GFM)" },
                { "id": "commonmark", "label": "CommonMark Strict" }
            ]
        }))),
        "markdown_format_snippet" => {
            let kind = opt_str(params, "kind", "table");
            let snippet = match kind {
                "table" => "| Column A | Column B | Column C |\n| :--- | :---: | ---: |\n| Value 1 | Value 2 | 100 |\n",
                "task" => "- [x] Completed step\n- [ ] Next step\n",
                "callout" => "> [!NOTE]\n> Key note for readers.\n",
                "code" => "```rust\nfn main() {\n    println!(\"hello\");\n}\n```\n",
                _ => "## Section Heading\n\nBody paragraph.\n",
            };
            Ok(Some(json!({ "ok": true, "snippet": snippet })))
        }
        _ => Ok(None),
    }
}
