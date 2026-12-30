use std::collections::BTreeMap;
use std::sync::OnceLock;

use serde_json::{json, Value};

use crate::{opt_bool, opt_str, req_str, CoreError, CoreResult};

const BROKERS_RAW: &str = include_str!("../data/brokers.json");
const MORE_BROKERS_RAW: &str = include_str!("../data/more_brokers.json");
const LAWS_RAW: &str = include_str!("../data/laws_metadata.json");
const TIERS_RAW: &str = include_str!("../data/broker_tiers.json");
const SHERLOCK_RAW: &str = include_str!("../data/sherlock_sites.json");

#[derive(Clone)]
struct BrokerRecord {
    id: String,
    name: String,
    email: String,
    website: String,
    rights_url: String,
    tier: String,
    business: bool,
}

fn brokers_catalog() -> &'static Vec<BrokerRecord> {
    static CATALOG: OnceLock<Vec<BrokerRecord>> = OnceLock::new();
    CATALOG.get_or_init(|| {
        let tiers: Value = serde_json::from_str(TIERS_RAW).unwrap_or(Value::Null);
        let major_terms: Vec<String> = tiers
            .get("major_rules")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .flat_map(|r| r.get("match_terms").and_then(Value::as_array).into_iter().flatten())
                    .filter_map(Value::as_str)
                    .map(|s| s.to_lowercase())
                    .collect()
            })
            .unwrap_or_default();

        let classify = |name: &str| -> String {
            let lower = name.to_lowercase();
            if major_terms.iter().any(|t| lower.contains(t)) {
                "Major".to_string()
            } else {
                "Standard".to_string()
            }
        };

        let mut list = Vec::new();
        if let Ok(primary) = serde_json::from_str::<Value>(BROKERS_RAW) {
            if let Some(map) = primary.get("brokers").and_then(Value::as_object) {
                for (id, entry) in map {
                    let name = entry.get("name").and_then(Value::as_str).unwrap_or(id).to_string();
                    list.push(BrokerRecord {
                        id: id.clone(),
                        tier: classify(&name),
                        name,
                        email: entry.get("email").and_then(Value::as_str).unwrap_or("").to_string(),
                        website: entry.get("website").and_then(Value::as_str).unwrap_or("").to_string(),
                        rights_url: entry.get("rights_url").and_then(Value::as_str).unwrap_or("").to_string(),
                        business: entry.get("business").and_then(Value::as_bool).unwrap_or(false),
                    });
                }
            }
        }
        if let Ok(extra) = serde_json::from_str::<Value>(MORE_BROKERS_RAW) {
            if let Some(arr) = extra.get("brokers").and_then(Value::as_array) {
                for (idx, entry) in arr.iter().enumerate() {
                    let name = entry.get("name").and_then(Value::as_str).unwrap_or("Broker").to_string();
                    list.push(BrokerRecord {
                        id: format!("more-{idx}"),
                        tier: classify(&name),
                        name,
                        email: entry.get("email").and_then(Value::as_str).unwrap_or("").to_string(),
                        website: entry.get("website").and_then(Value::as_str).unwrap_or("").to_string(),
                        rights_url: entry.get("rights_url").and_then(Value::as_str).unwrap_or("").to_string(),
                        business: entry.get("business").and_then(Value::as_bool).unwrap_or(false),
                    });
                }
            }
        }
        list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        list
    })
}

fn laws_catalog() -> &'static Value {
    static LAWS: OnceLock<Value> = OnceLock::new();
    LAWS.get_or_init(|| serde_json::from_str(LAWS_RAW).unwrap_or(Value::Null))
}

fn sherlock_catalog() -> &'static Vec<Value> {
    static SITES: OnceLock<Vec<Value>> = OnceLock::new();
    SITES.get_or_init(|| {
        let parsed: Value = serde_json::from_str(SHERLOCK_RAW).unwrap_or(Value::Null);
        let mut out = Vec::new();
        if let Some(obj) = parsed.as_object() {
            for (name, spec) in obj {
                if name.starts_with('$') {
                    continue;
                }
                out.push(json!({
                    "name": name,
                    "url": spec.get("url").and_then(Value::as_str).unwrap_or(""),
                    "url_main": spec.get("urlMain").and_then(Value::as_str).unwrap_or(""),
                    "error_type": spec.get("errorType").and_then(Value::as_str).unwrap_or("status_code"),
                    "is_nsfw": spec.get("isNSFW").and_then(Value::as_bool).unwrap_or(false)
                }));
            }
        }
        out
    })
}

fn parse_playlist_tracks(text: &str) -> Vec<Value> {
    let mut tracks = Vec::new();
    let mut next_title = String::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed == "#EXTM3U" {
            continue;
        }
        if let Some(info) = trimmed.strip_prefix("#EXTINF:") {
            next_title = info.split_once(',').map(|(_, t)| t.trim().to_string()).unwrap_or_default();
        } else if !trimmed.starts_with('#') {
            tracks.push(json!({
                "title": if next_title.is_empty() { trimmed.to_string() } else { std::mem::take(&mut next_title) },
                "uri": trimmed
            }));
        }
    }
    tracks
}

pub fn handle_brokers_sherlock_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "data_brokers_summary" | "data_brokers_scorecard" => {
            let catalog = brokers_catalog();
            let with_email = catalog.iter().filter(|b| !b.email.is_empty()).count();
            let major = catalog.iter().filter(|b| b.tier == "Major").count();
            let laws = laws_catalog();
            Ok(Some(json!({
                "ok": true,
                "total_brokers": catalog.len(),
                "email_brokers": with_email,
                "form_only_brokers": catalog.len().saturating_sub(with_email),
                "major_brokers": major,
                "laws": laws.get("laws").cloned().unwrap_or(Value::Null)
            })))
        }
        "data_brokers_list_brokers" => {
            let query = opt_str(params, "query", "").to_lowercase();
            let include_business = opt_bool(params, "include_business", false);
            let limit = params.get("limit").and_then(Value::as_u64).unwrap_or(150) as usize;
            let items: Vec<Value> = brokers_catalog()
                .iter()
                .filter(|b| include_business || !b.business)
                .filter(|b| query.is_empty() || b.name.to_lowercase().contains(&query) || b.email.to_lowercase().contains(&query))
                .take(limit)
                .map(|b| json!({
                    "id": b.id,
                    "name": b.name,
                    "email": b.email,
                    "website": b.website,
                    "rights_url": b.rights_url,
                    "tier": b.tier,
                    "business": b.business
                }))
                .collect();
            Ok(Some(json!({ "ok": true, "total": brokers_catalog().len(), "items": items })))
        }
        "data_brokers_generate_letters" => {
            let place = opt_str(params, "jurisdiction", "ccpa");
            let full_name = opt_str(params, "name", "");
            let email = opt_str(params, "email", "");
            let address = opt_str(params, "address", "");
            if full_name.trim().is_empty() {
                return Err(CoreError::InvalidInput("Enter your full name before generating deletion notices.".into()));
            }
            let law_info = laws_catalog().get("laws").and_then(|l| l.get(place));
            let statute = law_info
                .and_then(|l| l.get("deletion_statute"))
                .and_then(Value::as_str)
                .unwrap_or("Applicable data privacy deletion and opt-out law");
            let deadline = law_info.and_then(|l| l.get("deadline_days")).and_then(Value::as_u64).unwrap_or(45);
            let selected_ids: Vec<String> = params
                .get("broker_ids")
                .and_then(Value::as_array)
                .map(|arr| arr.iter().filter_map(Value::as_str).map(ToOwned::to_owned).collect())
                .unwrap_or_default();

            let brokers: Vec<&BrokerRecord> = brokers_catalog()
                .iter()
                .filter(|b| selected_ids.is_empty() || selected_ids.iter().any(|id| id == &b.id))
                .take(50)
                .collect();
            let drafts: Vec<Value> = brokers
                .into_iter()
                .map(|b| {
                    let body = format!(
                        "To Privacy Officer ({}),\n\nUnder {}, I request permanent deletion of all personal information associated with me and opt out of any sale or sharing.\n\nName: {}\nEmail: {}\nAddress: {}\n\nPlease confirm completion within {} days.\n\nSincerely,\n{}",
                        b.name, statute, full_name, email, address, deadline, full_name
                    );
                    let eml = format!(
                        "To: {}\r\nSubject: Data Deletion & Opt-Out Request ({})\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n{}",
                        b.email, b.name, body
                    );
                    json!({
                        "broker_id": b.id,
                        "broker_name": b.name,
                        "to": b.email,
                        "rights_url": b.rights_url,
                        "body": body,
                        "eml": eml
                    })
                })
                .collect();
            Ok(Some(json!({ "ok": true, "count": drafts.len(), "drafts": drafts })))
        }
        "sherlock_get_sites" => {
            let sites = sherlock_catalog();
            let include_nsfw = opt_bool(params, "include_nsfw", false);
            let filtered: Vec<&Value> = sites
                .iter()
                .filter(|s| include_nsfw || !s["is_nsfw"].as_bool().unwrap_or(false))
                .collect();
            Ok(Some(json!({ "ok": true, "total": filtered.len(), "sites": filtered })))
        }
        "converter_available_targets" => Ok(Some(json!({
            "ok": true,
            "families": {
                "data": ["json", "yaml", "toml", "csv", "tsv", "xml"],
                "image": ["png", "jpeg", "webp", "bmp", "gif"],
                "document": ["md", "html", "pdf", "docx"],
                "archive": ["zip", "tar.gz", "fossbundle"],
                "playlist": ["m3u8", "pls", "xspf", "csv", "json"],
                "model3d": ["stl", "obj"]
            }
        }))),
        "converter_convert_file" | "convert_file" => {
            let text = opt_str(params, "text", "");
            let from_fmt = opt_str(params, "from_format", "m3u8").to_lowercase();
            let to_fmt = opt_str(params, "to_format", "json").to_lowercase();
            if matches!(from_fmt.as_str(), "m3u8" | "m3u") {
                let tracks = parse_playlist_tracks(text);
                let out = match to_fmt.as_str() {
                    "pls" => {
                        let mut s = format!("[playlist]\nNumberOfEntries={}\n", tracks.len());
                        for (i, t) in tracks.iter().enumerate() {
                            s.push_str(&format!("File{}={}\nTitle{}={}\n", i + 1, t["uri"].as_str().unwrap_or(""), i + 1, t["title"].as_str().unwrap_or("")));
                        }
                        s.push_str("Version=2\n");
                        s
                    }
                    "xspf" => {
                        let nodes: String = tracks.iter().map(|t| {
                            format!("<track><title>{}</title><location>{}</location></track>", t["title"].as_str().unwrap_or(""), t["uri"].as_str().unwrap_or(""))
                        }).collect();
                        format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><playlist version=\"1\" xmlns=\"http://xspf.org/ns/0/\"><trackList>{nodes}</trackList></playlist>")
                    }
                    _ => serde_json::to_string_pretty(&tracks).unwrap_or_default(),
                };
                return Ok(Some(json!({ "ok": true, "result": out, "tracks": tracks.len() })));
            }
            if matches!(from_fmt.as_str(), "json" | "yaml" | "yml" | "toml" | "csv" | "xml") {
                return crate::data::handle_data_method("data_convert_format", &json!({
                    "text": text,
                    "from_format": from_fmt,
                    "to_format": to_fmt
                }));
            }
            Err(CoreError::DesktopRequired(method.to_string()))
        }
        "converter_export_enex" => {
            let title = opt_str(params, "title", "Exported Note");
            let content = req_str(params, "text")?;
            let enex = format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?><en-export><note><title>{title}</title><content><![CDATA[<?xml version=\"1.0\" encoding=\"UTF-8\"?><en-note>{content}</en-note>]]></content></note></en-export>"
            );
            Ok(Some(json!({ "ok": true, "enex": enex })))
        }
        "converter_summary" | "conversion_summary" => Ok(Some(json!({
            "ok": true,
            "supported_families": BTreeMap::from([
                ("documents", 4),
                ("images", 5),
                ("data", 6),
                ("playlists", 5),
                ("archives", 3),
                ("models", 2)
            ])
        }))),
        _ => Ok(None),
    }
}
