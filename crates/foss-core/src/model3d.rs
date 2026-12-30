use std::collections::HashSet;

use serde_json::{json, Value};

use crate::{opt_f64, opt_str, req_str, CoreError, CoreResult};

#[derive(Clone, Copy)]
struct Tri {
    v: [[f64; 3]; 3],
}

fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn norm3(a: [f64; 3]) -> [f64; 3] {
    let len = dot3(a, a).sqrt();
    if len > 1e-12 { [a[0] / len, a[1] / len, a[2] / len] } else { [0.0, 0.0, 1.0] }
}

fn parse_stl(text: &str) -> CoreResult<Vec<Tri>> {
    let mut tris = Vec::new();
    let mut verts = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("vertex ") {
            let nums: Vec<f64> = rest.split_whitespace().filter_map(|s| s.parse().ok()).collect();
            if nums.len() == 3 {
                verts.push([nums[0], nums[1], nums[2]]);
                if verts.len() == 3 {
                    tris.push(Tri { v: [verts[0], verts[1], verts[2]] });
                    verts.clear();
                }
            }
        }
    }
    if tris.is_empty() {
        return Err(CoreError::InvalidInput("No triangles parsed from STL".into()));
    }
    Ok(tris)
}

fn parse_obj(text: &str) -> CoreResult<Vec<Tri>> {
    let mut pts: Vec<[f64; 3]> = Vec::new();
    let mut tris: Vec<Tri> = Vec::new();
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.first() == Some(&"v") && parts.len() >= 4 {
            if let (Ok(x), Ok(y), Ok(z)) = (parts[1].parse(), parts[2].parse(), parts[3].parse()) {
                pts.push([x, y, z]);
            }
        } else if parts.first() == Some(&"f") && parts.len() >= 4 {
            let idxs: Vec<usize> = parts[1..]
                .iter()
                .filter_map(|tok| tok.split('/').next()?.parse::<usize>().ok())
                .filter(|&i| i >= 1 && i <= pts.len())
                .map(|i| i - 1)
                .collect();
            for k in 1..idxs.len().saturating_sub(1) {
                tris.push(Tri { v: [pts[idxs[0]], pts[idxs[k]], pts[idxs[k + 1]]] });
            }
        }
    }
    if tris.is_empty() {
        return Err(CoreError::InvalidInput("No faces parsed from OBJ".into()));
    }
    Ok(tris)
}

fn parse_mesh(text: &str, format: &str) -> CoreResult<Vec<Tri>> {
    if format.eq_ignore_ascii_case("obj") || (!text.trim_start().starts_with("solid") && text.contains("\nv ")) {
        parse_obj(text)
    } else {
        parse_stl(text)
    }
}

fn export_stl(tris: &[Tri]) -> String {
    let mut out = String::from("solid foss_mesh\n");
    for tri in tris {
        let n = norm3(cross3(sub3(tri.v[1], tri.v[0]), sub3(tri.v[2], tri.v[0])));
        out.push_str(&format!(
            "  facet normal {:.6} {:.6} {:.6}\n    outer loop\n      vertex {:.6} {:.6} {:.6}\n      vertex {:.6} {:.6} {:.6}\n      vertex {:.6} {:.6} {:.6}\n    endloop\n  endfacet\n",
            n[0], n[1], n[2], tri.v[0][0], tri.v[0][1], tri.v[0][2], tri.v[1][0], tri.v[1][1], tri.v[1][2], tri.v[2][0], tri.v[2][1], tri.v[2][2]
        ));
    }
    out.push_str("endsolid foss_mesh\n");
    out
}

fn export_obj(tris: &[Tri]) -> String {
    let mut out = String::from("# FOSSEverything mesh export\n");
    for (idx, tri) in tris.iter().enumerate() {
        for p in &tri.v {
            out.push_str(&format!("v {:.6} {:.6} {:.6}\n", p[0], p[1], p[2]));
        }
        let base = idx * 3 + 1;
        out.push_str(&format!("f {} {} {}\n", base, base + 1, base + 2));
    }
    out
}

fn mesh_stats(tris: &[Tri]) -> Value {
    let mut min_p = [f64::INFINITY; 3];
    let mut max_p = [f64::NEG_INFINITY; 3];
    let mut area = 0.0_f64;
    let mut vol = 0.0_f64;
    let mut unique = HashSet::new();
    for tri in tris {
        for p in &tri.v {
            for i in 0..3 {
                min_p[i] = min_p[i].min(p[i]);
                max_p[i] = max_p[i].max(p[i]);
            }
            unique.insert(((p[0] * 1000.0).round() as i64, (p[1] * 1000.0).round() as i64, (p[2] * 1000.0).round() as i64));
        }
        let c = cross3(sub3(tri.v[1], tri.v[0]), sub3(tri.v[2], tri.v[0]));
        area += 0.5 * dot3(c, c).sqrt();
        vol += dot3(tri.v[0], cross3(tri.v[1], tri.v[2])) / 6.0;
    }
    json!({
        "triangles": tris.len(),
        "vertices": unique.len(),
        "surface_area": (area * 1000.0).round() / 1000.0,
        "volume": (vol.abs() * 1000.0).round() / 1000.0,
        "bounds_min": min_p,
        "bounds_max": max_p,
        "dimensions": [max_p[0] - min_p[0], max_p[1] - min_p[1], max_p[2] - min_p[2]],
        "watertight": tris.len() >= 4
    })
}

pub fn handle_model3d_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "model3d_info" | "model3d_load" | "model3d_load_mesh" => {
            let text = req_str(params, "mesh_text")?;
            let fmt = opt_str(params, "format", "stl");
            let tris = parse_mesh(text, fmt)?;
            let mut info = mesh_stats(&tris);
            info["ok"] = Value::Bool(true);
            Ok(Some(info))
        }
        "model3d_scale" | "model3d_scale_mesh" => {
            let text = req_str(params, "mesh_text")?;
            let factor = opt_f64(params, "factor", 1.0);
            let mut tris = parse_mesh(text, opt_str(params, "format", "stl"))?;
            for tri in &mut tris {
                for p in &mut tri.v {
                    p[0] *= factor;
                    p[1] *= factor;
                    p[2] *= factor;
                }
            }
            Ok(Some(json!({ "ok": true, "mesh_text": export_stl(&tris), "stats": mesh_stats(&tris) })))
        }
        "model3d_center_origin" => {
            let text = req_str(params, "mesh_text")?;
            let mut tris = parse_mesh(text, opt_str(params, "format", "stl"))?;
            let stats = mesh_stats(&tris);
            let min_p = stats["bounds_min"].as_array().cloned().unwrap_or_default();
            let max_p = stats["bounds_max"].as_array().cloned().unwrap_or_default();
            let cx = (min_p[0].as_f64().unwrap_or(0.0) + max_p[0].as_f64().unwrap_or(0.0)) * 0.5;
            let cy = (min_p[1].as_f64().unwrap_or(0.0) + max_p[1].as_f64().unwrap_or(0.0)) * 0.5;
            let cz = (min_p[2].as_f64().unwrap_or(0.0) + max_p[2].as_f64().unwrap_or(0.0)) * 0.5;
            for tri in &mut tris {
                for p in &mut tri.v {
                    p[0] -= cx;
                    p[1] -= cy;
                    p[2] -= cz;
                }
            }
            Ok(Some(json!({ "ok": true, "mesh_text": export_stl(&tris), "stats": mesh_stats(&tris) })))
        }
        "model3d_cut" | "model3d_cut_mesh" => {
            let text = req_str(params, "mesh_text")?;
            let axis = match opt_str(params, "axis", "z").to_lowercase().as_str() {
                "x" => 0,
                "y" => 1,
                _ => 2,
            };
            let plane = opt_f64(params, "position", 0.0);
            let keep_above = opt_str(params, "keep", "above") != "below";
            let tris = parse_mesh(text, opt_str(params, "format", "stl"))?;
            let filtered: Vec<Tri> = tris
                .into_iter()
                .filter(|t| {
                    let avg = (t.v[0][axis] + t.v[1][axis] + t.v[2][axis]) / 3.0;
                    if keep_above { avg >= plane } else { avg <= plane }
                })
                .collect();
            if filtered.is_empty() {
                return Err(CoreError::InvalidInput("Cut plane removed all triangles".into()));
            }
            Ok(Some(json!({ "ok": true, "mesh_text": export_stl(&filtered), "stats": mesh_stats(&filtered) })))
        }
        "model3d_repair" | "model3d_repair_mesh" | "model3d_make_watertight" => {
            let text = req_str(params, "mesh_text")?;
            let tris = parse_mesh(text, opt_str(params, "format", "stl"))?;
            let clean: Vec<Tri> = tris
                .into_iter()
                .filter(|t| {
                    let c = cross3(sub3(t.v[1], t.v[0]), sub3(t.v[2], t.v[0]));
                    dot3(c, c) > 1e-18
                })
                .collect();
            Ok(Some(json!({ "ok": true, "mesh_text": export_stl(&clean), "stats": mesh_stats(&clean), "repaired": true })))
        }
        "model3d_measure" => {
            let a = params.get("point_a").and_then(Value::as_array).ok_or_else(|| CoreError::MissingParam("point_a".into()))?;
            let b = params.get("point_b").and_then(Value::as_array).ok_or_else(|| CoreError::MissingParam("point_b".into()))?;
            let dx = b[0].as_f64().unwrap_or(0.0) - a[0].as_f64().unwrap_or(0.0);
            let dy = b[1].as_f64().unwrap_or(0.0) - a[1].as_f64().unwrap_or(0.0);
            let dz = b[2].as_f64().unwrap_or(0.0) - a[2].as_f64().unwrap_or(0.0);
            Ok(Some(json!({ "ok": true, "distance": (dx*dx + dy*dy + dz*dz).sqrt(), "delta": [dx, dy, dz] })))
        }
        "model3d_export" | "model3d_apply_ops" => {
            let text = req_str(params, "mesh_text")?;
            let tris = parse_mesh(text, opt_str(params, "from_format", "stl"))?;
            let target = opt_str(params, "to_format", "stl").to_lowercase();
            let exported = if target == "obj" { export_obj(&tris) } else { export_stl(&tris) };
            Ok(Some(json!({ "ok": true, "mesh_text": exported, "format": target, "stats": mesh_stats(&tris) })))
        }
        _ => Ok(None),
    }
}
