//! Pure-Rust STL/OBJ mesh inspector + Z-cut slicer, PDF structure analyzer, and Resume ATS validator.

use std::collections::{BTreeMap, HashMap};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::{json, Value};

use crate::{req_str, CoreError, CoreResult};

#[derive(Debug, Clone, Copy)]
pub struct Vec3(pub [f64; 3]);

fn parse_binary_stl(bytes: &[u8]) -> CoreResult<Vec<[Vec3; 3]>> {
    if bytes.len() < 84 {
        return Err(CoreError::InvalidInput("STL shorter than 84-byte header".into()));
    }
    let count = u32::from_le_bytes([bytes[80], bytes[81], bytes[82], bytes[83]]) as usize;
    let expected = 84usize.saturating_add(count.saturating_mul(50));
    if bytes.len() < expected {
        return Err(CoreError::InvalidInput("Truncated binary STL facet data".into()));
    }
    let mut tris = Vec::with_capacity(count);
    for tri_idx in 0..count {
        let base = 84 + tri_idx * 50;
        let read_v = |off: usize| -> Vec3 {
            let coord_x = f32::from_le_bytes([bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]]) as f64;
            let coord_y = f32::from_le_bytes([bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]]) as f64;
            let coord_z = f32::from_le_bytes([bytes[off + 8], bytes[off + 9], bytes[off + 10], bytes[off + 11]]) as f64;
            Vec3([coord_x, coord_y, coord_z])
        };
        tris.push([read_v(base + 12), read_v(base + 24), read_v(base + 36)]);
    }
    Ok(tris)
}

fn parse_ascii_stl(text: &str) -> CoreResult<Vec<[Vec3; 3]>> {
    let mut tris = Vec::new();
    let mut cur: Vec<Vec3> = Vec::with_capacity(3);
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("vertex") {
            let nums: Vec<f64> = rest
                .split_whitespace()
                .filter_map(|num_tok| num_tok.parse::<f64>().ok())
                .collect();
            if nums.len() >= 3 {
                cur.push(Vec3([nums[0], nums[1], nums[2]]));
                if cur.len() == 3 {
                    tris.push([cur[0], cur[1], cur[2]]);
                    cur.clear();
                }
            }
        }
    }
    if tris.is_empty() {
        return Err(CoreError::InvalidInput("ASCII STL contains zero triangles".into()));
    }
    Ok(tris)
}

fn parse_obj(text: &str) -> CoreResult<Vec<[Vec3; 3]>> {
    let mut verts = Vec::new();
    let mut tris = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("v ") {
            let nums: Vec<f64> = rest.split_whitespace().filter_map(|num_tok| num_tok.parse::<f64>().ok()).collect();
            if nums.len() >= 3 {
                verts.push(Vec3([nums[0], nums[1], nums[2]]));
            }
        } else if let Some(rest) = trimmed.strip_prefix("f ") {
            let idxs: Vec<usize> = rest
                .split_whitespace()
                .filter_map(|tok| tok.split('/').next()?.parse::<isize>().ok())
                .filter_map(|face_idx| {
                    if face_idx > 0 {
                        usize::try_from(face_idx - 1).ok()
                    } else if face_idx < 0 {
                        usize::try_from(verts.len() as isize + face_idx).ok()
                    } else {
                        None
                    }
                })
                .collect();
            for fan_idx in 1..idxs.len().saturating_sub(1) {
                if let (Some(&v0), Some(&v1), Some(&v2)) = (verts.get(idxs[0]), verts.get(idxs[fan_idx]), verts.get(idxs[fan_idx + 1])) {
                    tris.push([v0, v1, v2]);
                }
            }
        }
    }
    if tris.is_empty() {
        return Err(CoreError::InvalidInput("OBJ contains zero triangle faces".into()));
    }
    Ok(tris)
}

fn parse_mesh_bytes(bytes: &[u8], filename: &str) -> CoreResult<(String, Vec<[Vec3; 3]>)> {
    let lower = filename.to_ascii_lowercase();
    if lower.ends_with(".obj") {
        let txt = String::from_utf8_lossy(bytes);
        return Ok(("OBJ".into(), parse_obj(&txt)?));
    }
    // Distinguish ASCII vs Binary STL accurately
    if bytes.starts_with(b"solid") {
        let txt = String::from_utf8_lossy(bytes);
        if txt.contains("facet normal") && txt.contains("vertex") {
            return Ok(("STL (ASCII)".into(), parse_ascii_stl(&txt)?));
        }
    }
    Ok(("STL (Binary)".into(), parse_binary_stl(bytes)?))
}

fn analyze_mesh(fmt: &str, tris: &[[Vec3; 3]]) -> Value {
    let mut min_pt = [f64::MAX; 3];
    let mut max_pt = [f64::MIN; 3];
    let mut area = 0.0f64;
    let mut signed_vol = 0.0f64;
    let mut edge_counts: HashMap<([i64; 3], [i64; 3]), usize> = HashMap::new();

    let quant = |v: Vec3| -> [i64; 3] {
        [
            (v.0[0] * 10_000.0).round() as i64,
            (v.0[1] * 10_000.0).round() as i64,
            (v.0[2] * 10_000.0).round() as i64,
        ]
    };

    for tri in tris {
        for v in tri {
            for axis in 0..3 {
                min_pt[axis] = min_pt[axis].min(v.0[axis]);
                max_pt[axis] = max_pt[axis].max(v.0[axis]);
            }
        }
        let vert_a = tri[0].0;
        let vert_b = tri[1].0;
        let vert_c = tri[2].0;
        let ab = [vert_b[0] - vert_a[0], vert_b[1] - vert_a[1], vert_b[2] - vert_a[2]];
        let ac = [vert_c[0] - vert_a[0], vert_c[1] - vert_a[1], vert_c[2] - vert_a[2]];
        let cx = ab[1] * ac[2] - ab[2] * ac[1];
        let cy = ab[2] * ac[0] - ab[0] * ac[2];
        let cz = ab[0] * ac[1] - ab[1] * ac[0];
        area += 0.5 * (cx * cx + cy * cy + cz * cz).sqrt();

        let cross_bc = [
            vert_b[1] * vert_c[2] - vert_b[2] * vert_c[1],
            vert_b[2] * vert_c[0] - vert_b[0] * vert_c[2],
            vert_b[0] * vert_c[1] - vert_b[1] * vert_c[0],
        ];
        signed_vol += (vert_a[0] * cross_bc[0] + vert_a[1] * cross_bc[1] + vert_a[2] * cross_bc[2]) / 6.0;

        let qs = [quant(tri[0]), quant(tri[1]), quant(tri[2])];
        for edge_idx in 0..3 {
            let pt_u = qs[edge_idx];
            let pt_v = qs[(edge_idx + 1) % 3];
            let key = if pt_u <= pt_v { (pt_u, pt_v) } else { (pt_v, pt_u) };
            *edge_counts.entry(key).or_insert(0) += 1;
        }
    }
    let watertight = !tris.is_empty() && edge_counts.values().all(|&cnt| cnt == 2);
    let unique_verts = edge_counts.len();

    json!({
        "format": fmt,
        "faces": tris.len(),
        "vertices_approx": unique_verts,
        "watertight": watertight,
        "surface_area": (area * 1000.0).round() / 1000.0,
        "volume": (signed_vol.abs() * 1000.0).round() / 1000.0,
        "bounds": {
            "min": min_pt,
            "max": max_pt,
            "extents": [max_pt[0] - min_pt[0], max_pt[1] - min_pt[1], max_pt[2] - min_pt[2]],
        },
    })
}

fn inspect_pdf_bytes(bytes: &[u8]) -> CoreResult<Value> {
    if !bytes.starts_with(b"%PDF-") {
        return Err(CoreError::InvalidInput("Not a valid PDF file header (%PDF-)".into()));
    }
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(32)]);
    let version = head.lines().next().unwrap_or("%PDF-1.4").trim_start_matches("%PDF-").to_string();
    let text = String::from_utf8_lossy(bytes);
    let encrypted = text.contains("/Encrypt");
    let page_count = text.matches("/Type /Page").count().saturating_sub(text.matches("/Type /Pages").count()).max(1);
    Ok(json!({
        "ok": true,
        "format": "PDF",
        "version": version,
        "page_count_estimate": page_count,
        "encrypted": encrypted,
        "size_bytes": bytes.len(),
    }))
}

fn evaluate_resume_ats(resume: &Value) -> Value {
    let mut score = 0i32;
    let mut hints = Vec::new();
    let has_str = |k: &str| resume.get(k).and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty());
    let arr_len = |k: &str| resume.get(k).and_then(Value::as_array).map_or(0, Vec::len);

    if has_str("name") || resume.get("personal").and_then(|p| p.get("name")).and_then(Value::as_str).is_some() {
        score += 20;
    } else {
        hints.push("Add your full name cleanly in the header.");
    }
    if has_str("summary") || has_str("objective") {
        score += 15;
    } else {
        hints.push("Add a concise 2-3 sentence engineering summary.");
    }
    let exp_cnt = arr_len("experience");
    if exp_cnt >= 1 {
        score += 30;
    } else {
        hints.push("Include at least one experience or project entry.");
    }
    let skill_cnt = arr_len("skills");
    if skill_cnt >= 3 {
        score += 20;
    } else {
        hints.push("List technical skills for ATS keyword matching.");
    }
    if arr_len("education") >= 1 {
        score += 15;
    } else {
        hints.push("Include your degree or educational background.");
    }

    json!({
        "ok": true,
        "ats_score": score.clamp(0, 100),
        "hints": hints,
    })
}

/// Handle pure-Rust Model3D mesh inspector, PDF byte inspector, and Resume ATS methods.
pub fn handle_model_pdf_resume_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    let res = match method {
        "model3d_info_bytes" => {
            let b64 = req_str(params, "bytes_base64")?;
            let fname = params.get("filename").and_then(Value::as_str).unwrap_or("mesh.stl");
            let raw = STANDARD
                .decode(b64.trim())
                .map_err(|e| CoreError::InvalidInput(format!("Invalid mesh base64: {e}")))?;
            let (fmt, tris) = parse_mesh_bytes(&raw, fname)?;
            let mut info = analyze_mesh(&fmt, &tris);
            if let Some(m) = info.as_object_mut() {
                m.insert("ok".into(), Value::Bool(true));
            }
            info
        }
        "pdf_inspect_bytes" => {
            let b64 = req_str(params, "bytes_base64")?;
            let raw = STANDARD
                .decode(b64.trim())
                .map_err(|e| CoreError::InvalidInput(format!("Invalid PDF base64: {e}")))?;
            inspect_pdf_bytes(&raw)?
        }
        "resume_sample" => {
            json!({
                "ok": true,
                "sample": BTreeMap::from([
                    ("name", json!("Jordan Taylor")),
                    ("title", json!("Senior Systems & Embedded Engineer")),
                    ("email", json!("jordan.taylor@example.org")),
                    ("summary", json!("Systems engineer focused on Rust, WebAssembly, CAD automation, and deterministic embedded telemetry.")),
                    ("skills", json!(["Rust", "Python", "TypeScript", "React", "CMake", "CAD", "CI/CD"])),
                    ("experience", json!([{"role": "Lead Engineer", "org": "Open Hardware Lab", "bullets": ["Built zero-allocation DSP pipeline in Rust."]}])),
                    ("education", json!([{"school": "State Institute of Technology", "degree": "B.S. Mechanical & Computer Engineering"}]))
                ])
            })
        }
        "resume_ats_score" => evaluate_resume_ats(params),
        _ => return Ok(None),
    };
    Ok(Some(res))
}
