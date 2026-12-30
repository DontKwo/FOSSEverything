use std::collections::{HashMap, HashSet};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::{json, Value};

use crate::{opt_bool, opt_f64, opt_str, req_str, CoreError, CoreResult};

#[derive(Clone, Copy)]
struct Tri {
    v: [[f64; 3]; 3],
}

fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn norm3(a: [f64; 3]) -> [f64; 3] {
    let len = dot3(a, a).sqrt();
    if len > 1e-12 {
        [a[0] / len, a[1] / len, a[2] / len]
    } else {
        [0.0, 0.0, 1.0]
    }
}

fn qkey(p: [f64; 3]) -> (i64, i64, i64) {
    (
        (p[0] * 1000.0).round() as i64,
        (p[1] * 1000.0).round() as i64,
        (p[2] * 1000.0).round() as i64,
    )
}

fn parse_ascii_stl(text: &str) -> CoreResult<Vec<Tri>> {
    let mut tris = Vec::new();
    let mut verts = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("vertex ") {
            let nums: Vec<f64> = rest
                .split_whitespace()
                .filter_map(|s| s.parse::<f64>().ok())
                .filter(|v| v.is_finite())
                .collect();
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

const MAX_STL_TRIS: usize = 2_000_000;
const MAX_PLY_VERTS: usize = 1_000_000;
const MAX_PLY_FACES: usize = 2_000_000;

fn parse_binary_stl(raw: &[u8]) -> CoreResult<Vec<Tri>> {
    if raw.len() < 84 {
        return Err(CoreError::InvalidInput("Binary STL header too short".into()));
    }
    let count = u32::from_le_bytes([raw[80], raw[81], raw[82], raw[83]]) as usize;
    let expected = 84usize.saturating_add(count.saturating_mul(50));
    if count == 0 || count > MAX_STL_TRIS || raw.len() < expected {
        return Err(CoreError::InvalidInput("Truncated or invalid binary STL".into()));
    }
    let read_f32 = |off: usize| -> f64 {
        f64::from(f32::from_le_bytes([raw[off], raw[off + 1], raw[off + 2], raw[off + 3]]))
    };
    let mut tris = Vec::with_capacity(count);
    for idx in 0..count {
        let base = 84 + idx * 50 + 12;
        let v0 = [read_f32(base), read_f32(base + 4), read_f32(base + 8)];
        let v1 = [read_f32(base + 12), read_f32(base + 16), read_f32(base + 20)];
        let v2 = [read_f32(base + 24), read_f32(base + 28), read_f32(base + 32)];
        tris.push(Tri { v: [v0, v1, v2] });
    }
    Ok(tris)
}

fn resolve_obj_index(tok: &str, total: usize) -> Option<usize> {
    let raw = tok.split('/').next()?.parse::<isize>().ok()?;
    if raw > 0 {
        let idx = usize::try_from(raw - 1).ok()?;
        (idx < total).then_some(idx)
    } else if raw < 0 {
        let back = raw.checked_neg().and_then(|v| usize::try_from(v).ok())?;
        total.checked_sub(back)
    } else {
        None
    }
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
                .filter_map(|tok| resolve_obj_index(tok, pts.len()))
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

fn parse_ply(text: &str) -> CoreResult<Vec<Tri>> {
    let mut lines = text.lines();
    if lines.next().map(str::trim) != Some("ply") {
        return Err(CoreError::InvalidInput("Missing 'ply' header".into()));
    }
    let mut vert_count = 0usize;
    let mut face_count = 0usize;
    let mut is_ascii = false;
    for line in lines.by_ref() {
        let trimmed = line.trim();
        if trimmed.starts_with("format ascii") {
            is_ascii = true;
        } else if let Some(rest) = trimmed.strip_prefix("element vertex ") {
            vert_count = rest.trim().parse().unwrap_or(0);
        } else if let Some(rest) = trimmed.strip_prefix("element face ") {
            face_count = rest.trim().parse().unwrap_or(0);
        } else if trimmed == "end_header" {
            break;
        }
    }
    if !is_ascii {
        return Err(CoreError::InvalidInput("Only ASCII PLY meshes are supported in core".into()));
    }
    if vert_count > MAX_PLY_VERTS || face_count > MAX_PLY_FACES {
        return Err(CoreError::InvalidInput("PLY element count exceeds safety budget".into()));
    }
    let mut pts = Vec::with_capacity(vert_count);
    for _ in 0..vert_count {
        let line = lines.next().ok_or_else(|| CoreError::InvalidInput("Unexpected EOF reading PLY vertices".into()))?;
        let nums: Vec<f64> = line.split_whitespace().take(3).filter_map(|s| s.parse().ok()).collect();
        if nums.len() < 3 {
            return Err(CoreError::InvalidInput("Invalid PLY vertex row".into()));
        }
        pts.push([nums[0], nums[1], nums[2]]);
    }
    let mut tris = Vec::new();
    for _ in 0..face_count {
        let line = lines.next().ok_or_else(|| CoreError::InvalidInput("Unexpected EOF reading PLY faces".into()))?;
        let idxs: Vec<usize> = line.split_whitespace().filter_map(|s| s.parse().ok()).collect();
        if idxs.len() < 4 {
            continue;
        }
        let n = idxs[0].min(idxs.len() - 1);
        for k in 1..n.saturating_sub(1) {
            if idxs[1] < pts.len() && idxs[1 + k] < pts.len() && idxs[2 + k] < pts.len() {
                tris.push(Tri { v: [pts[idxs[1]], pts[idxs[1 + k]], pts[idxs[2 + k]]] });
            }
        }
    }
    if tris.is_empty() {
        return Err(CoreError::InvalidInput("No faces parsed from PLY".into()));
    }
    Ok(tris)
}

fn parse_mesh(params: &Value) -> CoreResult<Vec<Tri>> {
    if let Some(b64) = params.get("bytes_b64").and_then(Value::as_str) {
        let raw = STANDARD.decode(b64.split(',').next_back().unwrap_or(b64).trim())
            .map_err(|e| CoreError::InvalidInput(e.to_string()))?;
        if let Ok(text) = std::str::from_utf8(&raw) {
            if text.trim_start().starts_with("ply") {
                return parse_ply(text);
            }
            if text.contains("\nv ") || text.trim_start().starts_with("v ") {
                return parse_obj(text);
            }
            if text.contains("facet normal") {
                return parse_ascii_stl(text);
            }
        }
        return parse_binary_stl(&raw);
    }
    let text = req_str(params, "mesh_text")?;
    let fmt = params
        .get("from_format")
        .or_else(|| params.get("format"))
        .and_then(Value::as_str)
        .unwrap_or("stl");
    if fmt.eq_ignore_ascii_case("ply") || text.trim_start().starts_with("ply") {
        parse_ply(text)
    } else if fmt.eq_ignore_ascii_case("obj") || (!text.trim_start().starts_with("solid") && text.contains("\nv ")) {
        parse_obj(text)
    } else {
        parse_ascii_stl(text)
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

fn export_ply(tris: &[Tri]) -> String {
    let mut out = format!(
        "ply\nformat ascii 1.0\nelement vertex {}\nproperty float x\nproperty float y\nproperty float z\nelement face {}\nproperty list uchar int vertex_indices\nend_header\n",
        tris.len() * 3,
        tris.len()
    );
    for tri in tris {
        for p in &tri.v {
            out.push_str(&format!("{:.6} {:.6} {:.6}\n", p[0], p[1], p[2]));
        }
    }
    for idx in 0..tris.len() {
        let base = idx * 3;
        out.push_str(&format!("3 {} {} {}\n", base, base + 1, base + 2));
    }
    out
}

fn count_boundary_edges(tris: &[Tri]) -> usize {
    let mut counts: HashMap<((i64, i64, i64), (i64, i64, i64)), isize> = HashMap::new();
    for tri in tris {
        let ks = [qkey(tri.v[0]), qkey(tri.v[1]), qkey(tri.v[2])];
        for e in 0..3 {
            let a = ks[e];
            let b = ks[(e + 1) % 3];
            let key = if a <= b { (a, b) } else { (b, a) };
            *counts.entry(key).or_insert(0) += 1;
        }
    }
    counts.values().filter(|&&c| c % 2 != 0).count()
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
            unique.insert(qkey(*p));
        }
        let c = cross3(sub3(tri.v[1], tri.v[0]), sub3(tri.v[2], tri.v[0]));
        area += 0.5 * dot3(c, c).sqrt();
        vol += dot3(tri.v[0], cross3(tri.v[1], tri.v[2])) / 6.0;
    }
    let boundary_edges = count_boundary_edges(tris);
    json!({
        "triangles": tris.len(),
        "vertices": unique.len(),
        "boundary_edges": boundary_edges,
        "surface_area": (area * 1000.0).round() / 1000.0,
        "volume": (vol.abs() * 1000.0).round() / 1000.0,
        "bounds_min": min_p,
        "bounds_max": max_p,
        "dimensions": [max_p[0] - min_p[0], max_p[1] - min_p[1], max_p[2] - min_p[2]],
        "watertight": !tris.is_empty() && boundary_edges == 0
    })
}

fn lerp3(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

fn cut_mesh_by_plane(tris: &[Tri], axis: usize, plane: f64, keep_above: bool, cap: bool) -> CoreResult<Vec<Tri>> {
    let mut out = Vec::new();
    let mut cut_segs: Vec<([f64; 3], [f64; 3])> = Vec::new();
    let signed = |p: [f64; 3]| -> f64 {
        if keep_above { p[axis] - plane } else { plane - p[axis] }
    };
    for tri in tris {
        let d = [signed(tri.v[0]), signed(tri.v[1]), signed(tri.v[2])];
        let mut inside = Vec::new();
        let mut outside = Vec::new();
        for idx in 0..3 {
            if d[idx] >= -1e-9 { inside.push(idx); } else { outside.push(idx); }
        }
        match inside.len() {
            3 => out.push(*tri),
            0 => {}
            1 => {
                let a = inside[0];
                let b = outside[0];
                let c = outside[1];
                let tab = d[a] / (d[a] - d[b]);
                let tac = d[a] / (d[a] - d[c]);
                let p_ab = lerp3(tri.v[a], tri.v[b], tab);
                let p_ac = lerp3(tri.v[a], tri.v[c], tac);
                out.push(Tri { v: [tri.v[a], p_ab, p_ac] });
                cut_segs.push((p_ab, p_ac));
            }
            2 => {
                let a = inside[0];
                let b = inside[1];
                let c = outside[0];
                let tac = d[a] / (d[a] - d[c]);
                let tbc = d[b] / (d[b] - d[c]);
                let p_ac = lerp3(tri.v[a], tri.v[c], tac);
                let p_bc = lerp3(tri.v[b], tri.v[c], tbc);
                out.push(Tri { v: [tri.v[a], tri.v[b], p_bc] });
                out.push(Tri { v: [tri.v[a], p_bc, p_ac] });
                cut_segs.push((p_ac, p_bc));
            }
            _ => {}
        }
    }
    if cap && !cut_segs.is_empty() {
        let mut center = [0.0; 3];
        let denom = (cut_segs.len() * 2) as f64;
        for (p, q) in &cut_segs {
            for k in 0..3 {
                center[k] += (p[k] + q[k]) / denom;
            }
        }
        center[axis] = plane;
        for (p, q) in cut_segs {
            let tri = if keep_above { Tri { v: [center, q, p] } } else { Tri { v: [center, p, q] } };
            let c = cross3(sub3(tri.v[1], tri.v[0]), sub3(tri.v[2], tri.v[0]));
            if dot3(c, c) > 1e-18 {
                out.push(tri);
            }
        }
    }
    if out.is_empty() {
        return Err(CoreError::InvalidInput("Cut plane removed all triangles".into()));
    }
    Ok(out)
}

fn repair_and_fill_mesh(tris: Vec<Tri>) -> (Vec<Tri>, usize) {
    let mut clean = Vec::new();
    let mut seen_tris = HashSet::new();
    for t in tris {
        let c = cross3(sub3(t.v[1], t.v[0]), sub3(t.v[2], t.v[0]));
        if dot3(c, c) <= 1e-18 {
            continue;
        }
        let mut ks = [qkey(t.v[0]), qkey(t.v[1]), qkey(t.v[2])];
        ks.sort();
        if seen_tris.insert(ks) {
            clean.push(t);
        }
    }
    let mut directed: HashMap<((i64, i64, i64), (i64, i64, i64)), ([f64; 3], [f64; 3])> = HashMap::new();
    for t in &clean {
        for e in 0..3 {
            let a = t.v[e];
            let b = t.v[(e + 1) % 3];
            let ka = qkey(a);
            let kb = qkey(b);
            if directed.remove(&(kb, ka)).is_none() {
                directed.insert((ka, kb), (a, b));
            }
        }
    }
    let mut holes_filled = 0usize;
    if !directed.is_empty() {
        let mut adj: HashMap<(i64, i64, i64), ([f64; 3], [f64; 3])> = HashMap::new();
        for ((ka, _), pair) in directed {
            adj.entry(ka).or_insert(pair);
        }
        let keys: Vec<(i64, i64, i64)> = adj.keys().copied().collect();
        let mut visited = HashSet::new();
        for start in keys {
            if visited.contains(&start) {
                continue;
            }
            let mut loop_pts = Vec::new();
            let mut cur = start;
            while !visited.contains(&cur) {
                visited.insert(cur);
                if let Some(&(a, b)) = adj.get(&cur) {
                    loop_pts.push(a);
                    cur = qkey(b);
                    if cur == start {
                        break;
                    }
                } else {
                    break;
                }
            }
            if loop_pts.len() >= 3 {
                holes_filled += 1;
                let mut centroid = [0.0; 3];
                for p in &loop_pts {
                    centroid[0] += p[0] / loop_pts.len() as f64;
                    centroid[1] += p[1] / loop_pts.len() as f64;
                    centroid[2] += p[2] / loop_pts.len() as f64;
                }
                for i in 0..loop_pts.len() {
                    let p0 = loop_pts[i];
                    let p1 = loop_pts[(i + 1) % loop_pts.len()];
                    clean.push(Tri { v: [centroid, p1, p0] });
                }
            }
        }
    }
    (clean, holes_filled)
}

fn center_tris(tris: &mut [Tri]) {
    let stats = mesh_stats(tris);
    let min_p = stats["bounds_min"].as_array().cloned().unwrap_or_default();
    let max_p = stats["bounds_max"].as_array().cloned().unwrap_or_default();
    let cx = (min_p[0].as_f64().unwrap_or(0.0) + max_p[0].as_f64().unwrap_or(0.0)) * 0.5;
    let cy = (min_p[1].as_f64().unwrap_or(0.0) + max_p[1].as_f64().unwrap_or(0.0)) * 0.5;
    let cz = (min_p[2].as_f64().unwrap_or(0.0) + max_p[2].as_f64().unwrap_or(0.0)) * 0.5;
    for tri in tris {
        for p in &mut tri.v {
            p[0] -= cx;
            p[1] -= cy;
            p[2] -= cz;
        }
    }
}

pub fn handle_model3d_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "model3d_info" | "model3d_load" | "model3d_load_mesh" => {
            let tris = parse_mesh(params)?;
            let mut info = mesh_stats(&tris);
            info["ok"] = Value::Bool(true);
            info["mesh_text"] = Value::String(export_stl(&tris));
            Ok(Some(info))
        }
        "model3d_scale" | "model3d_scale_mesh" => {
            let factor = opt_f64(params, "factor", 1.0);
            if !factor.is_finite() || factor <= 0.0 {
                return Err(CoreError::InvalidInput("Scale factor must be positive".into()));
            }
            let mut tris = parse_mesh(params)?;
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
            let mut tris = parse_mesh(params)?;
            center_tris(&mut tris);
            Ok(Some(json!({ "ok": true, "mesh_text": export_stl(&tris), "stats": mesh_stats(&tris) })))
        }
        "model3d_cut" | "model3d_cut_mesh" => {
            let axis = match opt_str(params, "axis", "z").to_lowercase().as_str() {
                "x" => 0,
                "y" => 1,
                _ => 2,
            };
            let plane = opt_f64(params, "position", 0.0);
            let keep_above = opt_str(params, "keep", "above") != "below";
            let cap = opt_bool(params, "cap", true);
            let tris = parse_mesh(params)?;
            let sliced = cut_mesh_by_plane(&tris, axis, plane, keep_above, cap)?;
            Ok(Some(json!({ "ok": true, "mesh_text": export_stl(&sliced), "stats": mesh_stats(&sliced) })))
        }
        "model3d_repair" | "model3d_repair_mesh" | "model3d_make_watertight" => {
            let tris = parse_mesh(params)?;
            let (clean, holes_filled) = repair_and_fill_mesh(tris);
            Ok(Some(json!({
                "ok": true,
                "mesh_text": export_stl(&clean),
                "stats": mesh_stats(&clean),
                "holes_filled": holes_filled,
                "repaired": true
            })))
        }
        "model3d_measure" => {
            let a = params.get("point_a").and_then(Value::as_array).ok_or_else(|| CoreError::MissingParam("point_a".into()))?;
            let b = params.get("point_b").and_then(Value::as_array).ok_or_else(|| CoreError::MissingParam("point_b".into()))?;
            if a.len() < 3 || b.len() < 3 {
                return Err(CoreError::InvalidInput("Both point_a and point_b require [x, y, z]".into()));
            }
            let num = |v: &Value| v.as_f64().filter(|x| x.is_finite()).ok_or_else(|| CoreError::InvalidInput("Non-numeric coordinate".into()));
            let dx = num(&b[0])? - num(&a[0])?;
            let dy = num(&b[1])? - num(&a[1])?;
            let dz = num(&b[2])? - num(&a[2])?;
            Ok(Some(json!({ "ok": true, "distance": (dx * dx + dy * dy + dz * dz).sqrt(), "delta": [dx, dy, dz] })))
        }
        "model3d_export" | "model3d_apply_ops" => {
            let mut tris = parse_mesh(params)?;
            if let Some(ops) = params.get("ops").and_then(Value::as_array) {
                for op in ops {
                    match opt_str(op, "kind", "") {
                        "scale" => {
                            let f = opt_f64(op, "factor", 1.0).max(1e-4);
                            for t in &mut tris {
                                for p in &mut t.v {
                                    p[0] *= f; p[1] *= f; p[2] *= f;
                                }
                            }
                        }
                        "center" => center_tris(&mut tris),
                        "repair" => tris = repair_and_fill_mesh(tris).0,
                        "cut" => {
                            let axis = match opt_str(op, "axis", "z") { "x" => 0, "y" => 1, _ => 2 };
                            tris = cut_mesh_by_plane(&tris, axis, opt_f64(op, "position", 0.0), opt_str(op, "keep", "above") != "below", true)?;
                        }
                        _ => {}
                    }
                }
            }
            let target = opt_str(params, "to_format", "stl").to_lowercase();
            let exported = match target.as_str() {
                "obj" => export_obj(&tris),
                "ply" => export_ply(&tris),
                _ => export_stl(&tris),
            };
            Ok(Some(json!({ "ok": true, "mesh_text": exported, "format": target, "stats": mesh_stats(&tris) })))
        }
        _ => Ok(None),
    }
}
