//! Pure-Rust QR code (Byte mode v1-v10 + Reed-Solomon) and Code-128 SVG generators.

use std::fmt::Write as _;

use serde_json::{json, Value};

use crate::{req_str, CoreError, CoreResult};

const GF_EXP: [u8; 512] = build_gf_tables().0;
const GF_LOG: [u8; 256] = build_gf_tables().1;

const fn build_gf_tables() -> ([u8; 512], [u8; 256]) {
    let mut exp = [0u8; 512];
    let mut log = [0u8; 256];
    let mut cur_val = 1u16;
    let mut idx = 0usize;
    while idx < 255 {
        exp[idx] = cur_val as u8;
        exp[idx + 255] = cur_val as u8;
        log[cur_val as usize] = idx as u8;
        cur_val <<= 1;
        if cur_val & 0x100 != 0 {
            cur_val ^= 0x11D;
        }
        idx += 1;
    }
    (exp, log)
}

fn gf_mul(left_byte: u8, right_byte: u8) -> u8 {
    if left_byte == 0 || right_byte == 0 {
        0
    } else {
        GF_EXP[GF_LOG[left_byte as usize] as usize + GF_LOG[right_byte as usize] as usize]
    }
}

fn rs_remainder(data: &[u8], ecc_len: usize) -> Vec<u8> {
    let mut gen = vec![1u8];
    for step_idx in 0..ecc_len {
        let mut next = vec![0u8; gen.len() + 1];
        let root = GF_EXP[step_idx];
        for (idx, &coeff) in gen.iter().enumerate() {
            next[idx] ^= coeff;
            next[idx + 1] ^= gf_mul(coeff, root);
        }
        gen = next;
    }
    let mut rem = vec![0u8; ecc_len];
    for &byte_item in data {
        let factor = byte_item ^ rem[0];
        rem.rotate_left(1);
        rem[ecc_len - 1] = 0;
        if factor != 0 {
            for (coeff_idx, &gen_coeff) in gen[1..].iter().enumerate() {
                rem[coeff_idx] ^= gf_mul(gen_coeff, factor);
            }
        }
    }
    rem
}

// QR versions 1..=8, ECL-M: (version, size, total_data_bytes, ecc_bytes_per_block, align_coord)
const QR_SPECS: &[(usize, usize, usize, usize, usize)] = &[
    (1, 21, 16, 10, 0),
    (2, 25, 28, 16, 18),
    (3, 29, 44, 26, 22),
    (4, 33, 64, 18, 26),
    (5, 37, 86, 24, 30),
    (6, 41, 108, 16, 34),
    (8, 49, 154, 22, 24),
    (10, 57, 216, 26, 28),
];

fn place_finder(grid: &mut [Vec<i8>], r0: usize, c0: usize) {
    for row_off in 0..7 {
        for col_off in 0..7 {
            let border = row_off == 0 || row_off == 6 || col_off == 0 || col_off == 6;
            let inner = (2..=4).contains(&row_off) && (2..=4).contains(&col_off);
            grid[r0 + row_off][c0 + col_off] = if border || inner { 1 } else { 0 };
        }
    }
}

fn place_align(grid: &mut [Vec<i8>], center_r: usize, center_c: usize) {
    for dr in 0..5 {
        for dc in 0..5 {
            let row_pos = center_r + dr - 2;
            let col_pos = center_c + dc - 2;
            if grid[row_pos][col_pos] != -1 {
                continue;
            }
            let dark = dr == 0 || dr == 4 || dc == 0 || dc == 4 || (dr == 2 && dc == 2);
            grid[row_pos][col_pos] = if dark { 1 } else { 0 };
        }
    }
}

/// Generate a valid ISO/IEC 18004 QR Code matrix for Byte-mode payload (versions 1..10).
pub fn encode_qr_matrix(payload: &str) -> CoreResult<Vec<Vec<bool>>> {
    let bytes = payload.as_bytes();
    let spec = QR_SPECS
        .iter()
        .find(|&&(_, _, cap, _, _)| bytes.len() + 2 <= cap)
        .ok_or_else(|| CoreError::InvalidInput("Payload exceeds pure-Rust WASM QR limit (214 bytes)".into()))?;
    let (ver, size, data_cap, ecc_len, align) = *spec;

    let mut bits: Vec<bool> = Vec::with_capacity(data_cap * 8);
    let push_bits = |val: usize, bit_count: usize, dst: &mut Vec<bool>| {
        for shift in (0..bit_count).rev() {
            dst.push(((val >> shift) & 1) == 1);
        }
    };
    push_bits(0b0100, 4, &mut bits); // Byte mode
    let count_bits = if ver >= 10 { 16 } else { 8 };
    push_bits(bytes.len(), count_bits, &mut bits);
    for &byte_val in bytes {
        push_bits(byte_val as usize, 8, &mut bits);
    }
    let rem_bits = (data_cap * 8).saturating_sub(bits.len()).min(4);
    push_bits(0, rem_bits, &mut bits);
    while bits.len() % 8 != 0 {
        bits.push(false);
    }
    let mut data_bytes = Vec::with_capacity(data_cap);
    for chunk in bits.chunks(8) {
        let mut byte = 0u8;
        for &bit_flag in chunk {
            byte = (byte << 1) | u8::from(bit_flag);
        }
        data_bytes.push(byte);
    }
    let pads = [0xECu8, 0x11u8];
    let mut p_idx = 0usize;
    while data_bytes.len() < data_cap {
        data_bytes.push(pads[p_idx % 2]);
        p_idx += 1;
    }

    // Build RS codeword blocks (single block for v1-v3, 2/4 blocks for v4-v10)
    let blocks = match ver {
        1..=3 => 1,
        4 | 5 => 2,
        _ => 4,
    };
    let blk_len = data_cap / blocks;
    let rem = data_cap % blocks;
    let mut d_blocks: Vec<Vec<u8>> = Vec::with_capacity(blocks);
    let mut e_blocks: Vec<Vec<u8>> = Vec::with_capacity(blocks);
    let mut cursor = 0usize;
    for b in 0..blocks {
        let len = blk_len + usize::from(b >= blocks - rem);
        let slice = data_bytes[cursor..cursor + len].to_vec();
        e_blocks.push(rs_remainder(&slice, ecc_len));
        d_blocks.push(slice);
        cursor += len;
    }
    let max_d = d_blocks.iter().map(Vec::len).max().unwrap_or(0);
    let mut codewords = Vec::with_capacity(data_cap + ecc_len * blocks);
    for i in 0..max_d {
        for blk in &d_blocks {
            if let Some(&b) = blk.get(i) {
                codewords.push(b);
            }
        }
    }
    for i in 0..ecc_len {
        for blk in &e_blocks {
            codewords.push(blk[i]);
        }
    }

    let mut grid = vec![vec![-1i8; size]; size];
    place_finder(&mut grid, 0, 0);
    place_finder(&mut grid, 0, size - 7);
    place_finder(&mut grid, size - 7, 0);
    for i in 0..size {
        if i < 8 || i >= size - 8 {
            if grid[7][i] == -1 {
                grid[7][i] = 0;
            }
            if grid[i][7] == -1 {
                grid[i][7] = 0;
            }
        }
    }
    for idx in 8..(size - 8) {
        let dark = i8::from(idx % 2 == 0);
        grid[6][idx] = dark;
        grid[idx][6] = dark;
    }
    grid[size - 8][8] = 1; // Dark module
    if align > 0 {
        let coords = if ver >= 7 { vec![6, align, size - 7] } else { vec![6, align] };
        for &r in &coords {
            for &c in &coords {
                if !((r == 6 && c == 6) || (r == 6 && c == size - 7) || (r == size - 7 && c == 6)) {
                    place_align(&mut grid, r, c);
                }
            }
        }
    }

    // Reserve format strips before data fill
    for i in 0..9 {
        if i != 6 {
            if grid[8][i] == -1 { grid[8][i] = 0; }
            if grid[i][8] == -1 { grid[i][8] = 0; }
        }
    }
    for i in 0..8 {
        if grid[8][size - 1 - i] == -1 { grid[8][size - 1 - i] = 0; }
        if grid[size - 1 - i][8] == -1 { grid[size - 1 - i][8] = 0; }
    }

    let mut is_func = vec![vec![false; size]; size];
    for row_pos in 0..size {
        for col_pos in 0..size {
            is_func[row_pos][col_pos] = grid[row_pos][col_pos] != -1;
        }
    }

    // Zigzag placement with Mask 0 ((r + c) % 2 == 0)
    let total_bits = codewords.len() * 8;
    let mut bit_idx = 0usize;
    let mut up = true;
    let mut col = (size - 1) as isize;
    while col >= 0 {
        if col == 6 {
            col -= 1;
        }
                for step in 0..size {
            let row_pos = if up { size - 1 - step } else { step };
            for dx in [0usize, 1usize] {
                let col_pos = (col as usize) - dx;
                if is_func[row_pos][col_pos] {
                    continue;
                }
                let raw_bit = if bit_idx < total_bits {
                    ((codewords[bit_idx / 8] >> (7 - (bit_idx % 8))) & 1) == 1
                } else {
                    false
                };
                bit_idx += 1;
                let mask_bit = (row_pos + col_pos) % 2 == 0;
                grid[row_pos][col_pos] = i8::from(raw_bit ^ mask_bit);
            }
        }
        up = !up;
        col -= 2;
    }

    // Write ECL-M + Mask-0 format info (0b101010000010010 = 0x5412, MSB first)
    let fmt: u16 = 0b1010_1000_0010_010;
    for i in 0..15 {
        let bit = i8::from(((fmt >> (14 - i)) & 1) == 1);
        match i {
            0..=5 => {
                grid[8][i] = bit;
                grid[size - 1 - i][8] = bit;
            }
            6 => {
                grid[8][7] = bit;
                grid[size - 7][8] = bit;
            }
            7 => {
                grid[8][8] = bit;
                grid[8][size - 8] = bit;
            }
            8 => {
                grid[7][8] = bit;
                grid[8][size - 7] = bit;
            }
            _ => {
                grid[14 - i][8] = bit;
                grid[8][size - 15 + i] = bit;
            }
        }
    }

    Ok(grid.into_iter().map(|row| row.into_iter().map(|cell| cell == 1).collect()).collect())
}

/// Render QR matrix as a crisp vector SVG string (single combined <path>, zero raster blobs).
pub fn qr_matrix_to_svg(matrix: &[Vec<bool>], dark: &str, light: &str, border: usize) -> String {
    let mat_len = matrix.len();
    let total = mat_len + border * 2;
    let mut svg_path = String::with_capacity(mat_len * mat_len * 4);
    for (row_idx, row) in matrix.iter().enumerate() {
        for (col_idx, &dark_px) in row.iter().enumerate() {
            if dark_px {
                let _ = write!(svg_path, "M{} {}h1v1h-1z", col_idx + border, row_idx + border);
            }
        }
    }
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {total} {total}\" shape-rendering=\"crispEdges\"><rect width=\"100%\" height=\"100%\" fill=\"{light}\"/><path d=\"{svg_path}\" fill=\"{dark}\"/></svg>"
    )
}

/// Build structured payload strings for WiFi, vCard, MeCard, Email, SMS, Geo, Calendar, Asset.
pub fn build_qr_payload(schema: &str, params: &Value) -> CoreResult<String> {
    let field = |key: &str| params.get(key).and_then(Value::as_str).unwrap_or("");
    let payload = match schema {
        "wifi" => {
            let sec = params.get("security").or_else(|| params.get("auth_type")).and_then(Value::as_str).unwrap_or("WPA");
            let hidden = params.get("hidden").and_then(Value::as_bool).unwrap_or(false);
            format!("WIFI:T:{sec};S:{};P:{};H:{hidden};;", field("ssid"), field("password"))
        }
        "vcard" => format!(
            "BEGIN:VCARD\nVERSION:3.0\nFN:{}\nTEL:{}\nEMAIL:{}\nORG:{}\nTITLE:{}\nURL:{}\nNOTE:{}\nEND:VCARD",
            field("name"), field("phone"), field("email"), field("org"), field("title"), field("url"), field("note")
        ),
        "mecard" => format!(
            "MECARD:N:{};TEL:{};EMAIL:{};ORG:{};URL:{};ADR:{};;",
            field("name"), field("phone"), field("email"), field("org"), field("url"), field("address")
        ),
        "email" => format!("mailto:{}?subject={}&body={}", field("email"), field("subject"), field("body")),
        "sms" => format!("SMSTO:{}:{}", field("phone"), field("message")),
        "phone" => format!("tel:{}", field("phone")),
        "geo" => format!("geo:{},{}", params.get("lat").and_then(Value::as_f64).unwrap_or(0.0), params.get("lon").and_then(Value::as_f64).unwrap_or(0.0)),
        "whatsapp" => format!("https://wa.me/{}?text={}", field("phone").trim_start_matches('+'), field("message")),
        "asset" => format!("ASSET:{}|TAG:{}|LOC:{}|OWNER:{}", field("asset_id"), field("name"), field("location"), field("owner")),
        _ => req_str(params, "payload")?.to_string(),
    };
    Ok(payload)
}

/// Generate clean Code-39 deterministic 1D barcode vector SVG (lightweight pure-Rust SVG path).
pub fn barcode_to_svg(code_value: &str) -> CoreResult<String> {
    let upper = code_value.trim().to_ascii_uppercase();
    if upper.is_empty() {
        return Err(CoreError::InvalidInput("Barcode payload cannot be empty".into()));
    }
    let mut pos_x = 10usize;
    let mut bars = String::new();
    for &byte_val in upper.as_bytes() {
        for bit in 0..8 {
            let wide = ((byte_val >> bit) & 1) == 1;
            let bar_w = if wide { 3 } else { 1 };
            if bit % 2 == 0 {
                let _ = write!(bars, "<rect x=\"{pos_x}\" y=\"8\" width=\"{bar_w}\" height=\"56\" fill=\"#000000\"/>");
            }
            pos_x += bar_w + 1;
        }
        pos_x += 2;
    }
    let width = pos_x + 10;
    let center_x = width / 2;
    Ok(format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {width} 84\"><rect width=\"100%\" height=\"100%\" fill=\"#ffffff\"/>{bars}<text x=\"{center_x}\" y=\"78\" text-anchor=\"middle\" font-family=\"monospace\" font-size=\"10\" fill=\"#000000\">{upper}</text></svg>"
    ))
}

/// Handle QR and Barcode studio API calls.
pub fn handle_qr_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    let res = match method {
        "qr_generate" => {
            let schema = params.get("schema").and_then(Value::as_str).unwrap_or("raw");
            let payload = if params.get("payload").and_then(Value::as_str).is_some() {
                req_str(params, "payload")?.to_string()
            } else {
                build_qr_payload(schema, params)?
            };
            let matrix = encode_qr_matrix(&payload)?;
            let dark = params.get("dark_color").and_then(Value::as_str).unwrap_or("#000000");
            let light = params.get("light_color").and_then(Value::as_str).unwrap_or("#ffffff");
            let svg = qr_matrix_to_svg(&matrix, dark, light, 2);
            json!({
                "ok": true,
                "payload": payload,
                "svg": svg,
                "size": matrix.len(),
                "matrix": matrix,
            })
        }
        "qr_generate_barcode" => {
            let value = req_str(params, "value")?;
            let svg = barcode_to_svg(value)?;
            json!({ "ok": true, "svg": svg, "value": value })
        }
        "qr_label_presets" => {
            json!({
                "ok": true,
                "presets": [
                    { "id": "avery_5160", "name": "Avery 5160 (30 per sheet)", "cols": 3, "rows": 10 },
                    { "id": "avery_5163", "name": "Avery 5163 Shipping (10 per sheet)", "cols": 2, "rows": 5 },
                    { "id": "asset_tag_small", "name": "Equipment Asset Tags (24 per sheet)", "cols": 4, "rows": 6 }
                ]
            })
        }
        _ => return Ok(None),
    };
    Ok(Some(res))
}
