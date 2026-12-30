use std::collections::HashMap;
use std::sync::OnceLock;

use serde_json::{json, Value};

use crate::{opt_str, req_str, CoreError, CoreResult};

#[derive(Clone, Copy)]
struct UnitDef {
    id: &'static str,
    name: &'static str,
    category: &'static str,
    factor: f64,
    offset: f64,
    dims: [i8; 5], // [M, L, T, I, Theta]
}

const UNITS: &[UnitDef] = &[
    // Length [0,1,0,0,0]
    UnitDef { id: "m", name: "Meter", category: "Length", factor: 1.0, offset: 0.0, dims: [0,1,0,0,0] },
    UnitDef { id: "km", name: "Kilometer", category: "Length", factor: 1000.0, offset: 0.0, dims: [0,1,0,0,0] },
    UnitDef { id: "cm", name: "Centimeter", category: "Length", factor: 0.01, offset: 0.0, dims: [0,1,0,0,0] },
    UnitDef { id: "mm", name: "Millimeter", category: "Length", factor: 0.001, offset: 0.0, dims: [0,1,0,0,0] },
    UnitDef { id: "um", name: "Micrometer", category: "Length", factor: 1e-6, offset: 0.0, dims: [0,1,0,0,0] },
    UnitDef { id: "in", name: "Inch", category: "Length", factor: 0.0254, offset: 0.0, dims: [0,1,0,0,0] },
    UnitDef { id: "ft", name: "Foot", category: "Length", factor: 0.3048, offset: 0.0, dims: [0,1,0,0,0] },
    UnitDef { id: "yd", name: "Yard", category: "Length", factor: 0.9144, offset: 0.0, dims: [0,1,0,0,0] },
    UnitDef { id: "mi", name: "Mile", category: "Length", factor: 1609.344, offset: 0.0, dims: [0,1,0,0,0] },
    UnitDef { id: "nmi", name: "Nautical Mile", category: "Length", factor: 1852.0, offset: 0.0, dims: [0,1,0,0,0] },
    // Area [0,2,0,0,0]
    UnitDef { id: "m2", name: "Square Meter", category: "Area", factor: 1.0, offset: 0.0, dims: [0,2,0,0,0] },
    UnitDef { id: "cm2", name: "Square Centimeter", category: "Area", factor: 1e-4, offset: 0.0, dims: [0,2,0,0,0] },
    UnitDef { id: "ft2", name: "Square Foot", category: "Area", factor: 0.09290304, offset: 0.0, dims: [0,2,0,0,0] },
    UnitDef { id: "acre", name: "Acre", category: "Area", factor: 4046.8564224, offset: 0.0, dims: [0,2,0,0,0] },
    UnitDef { id: "ha", name: "Hectare", category: "Area", factor: 10000.0, offset: 0.0, dims: [0,2,0,0,0] },
    // Volume [0,3,0,0,0]
    UnitDef { id: "m3", name: "Cubic Meter", category: "Volume", factor: 1.0, offset: 0.0, dims: [0,3,0,0,0] },
    UnitDef { id: "L", name: "Liter", category: "Volume", factor: 0.001, offset: 0.0, dims: [0,3,0,0,0] },
    UnitDef { id: "mL", name: "Milliliter", category: "Volume", factor: 1e-6, offset: 0.0, dims: [0,3,0,0,0] },
    UnitDef { id: "gal", name: "US Gallon", category: "Volume", factor: 0.003785411784, offset: 0.0, dims: [0,3,0,0,0] },
    UnitDef { id: "floz", name: "US Fluid Ounce", category: "Volume", factor: 2.95735295625e-5, offset: 0.0, dims: [0,3,0,0,0] },
    // Mass [1,0,0,0,0]
    UnitDef { id: "kg", name: "Kilogram", category: "Mass", factor: 1.0, offset: 0.0, dims: [1,0,0,0,0] },
    UnitDef { id: "g", name: "Gram", category: "Mass", factor: 0.001, offset: 0.0, dims: [1,0,0,0,0] },
    UnitDef { id: "mg", name: "Milligram", category: "Mass", factor: 1e-6, offset: 0.0, dims: [1,0,0,0,0] },
    UnitDef { id: "lb", name: "Pound", category: "Mass", factor: 0.45359237, offset: 0.0, dims: [1,0,0,0,0] },
    UnitDef { id: "oz", name: "Ounce", category: "Mass", factor: 0.028349523125, offset: 0.0, dims: [1,0,0,0,0] },
    UnitDef { id: "tonne", name: "Metric Tonne", category: "Mass", factor: 1000.0, offset: 0.0, dims: [1,0,0,0,0] },
    // Time [0,0,1,0,0]
    UnitDef { id: "s", name: "Second", category: "Time", factor: 1.0, offset: 0.0, dims: [0,0,1,0,0] },
    UnitDef { id: "ms", name: "Millisecond", category: "Time", factor: 0.001, offset: 0.0, dims: [0,0,1,0,0] },
    UnitDef { id: "min", name: "Minute", category: "Time", factor: 60.0, offset: 0.0, dims: [0,0,1,0,0] },
    UnitDef { id: "h", name: "Hour", category: "Time", factor: 3600.0, offset: 0.0, dims: [0,0,1,0,0] },
    UnitDef { id: "day", name: "Day", category: "Time", factor: 86400.0, offset: 0.0, dims: [0,0,1,0,0] },
    // Temperature [0,0,0,0,1]
    UnitDef { id: "K", name: "Kelvin", category: "Temperature", factor: 1.0, offset: 0.0, dims: [0,0,0,0,1] },
    UnitDef { id: "C", name: "Celsius", category: "Temperature", factor: 1.0, offset: 273.15, dims: [0,0,0,0,1] },
    UnitDef { id: "F", name: "Fahrenheit", category: "Temperature", factor: 5.0 / 9.0, offset: 459.67 * 5.0 / 9.0, dims: [0,0,0,0,1] },
    // Speed [0,1,-1,0,0]
    UnitDef { id: "m/s", name: "Meters per Second", category: "Speed", factor: 1.0, offset: 0.0, dims: [0,1,-1,0,0] },
    UnitDef { id: "km/h", name: "Kilometers per Hour", category: "Speed", factor: 1.0 / 3.6, offset: 0.0, dims: [0,1,-1,0,0] },
    UnitDef { id: "mph", name: "Miles per Hour", category: "Speed", factor: 0.44704, offset: 0.0, dims: [0,1,-1,0,0] },
    UnitDef { id: "kt", name: "Knot", category: "Speed", factor: 1852.0 / 3600.0, offset: 0.0, dims: [0,1,-1,0,0] },
    // Force [1,1,-2,0,0]
    UnitDef { id: "N", name: "Newton", category: "Force", factor: 1.0, offset: 0.0, dims: [1,1,-2,0,0] },
    UnitDef { id: "kN", name: "Kilonewton", category: "Force", factor: 1000.0, offset: 0.0, dims: [1,1,-2,0,0] },
    UnitDef { id: "lbf", name: "Pound-force", category: "Force", factor: 4.4482216152605, offset: 0.0, dims: [1,1,-2,0,0] },
    // Pressure [1,-1,-2,0,0]
    UnitDef { id: "Pa", name: "Pascal", category: "Pressure", factor: 1.0, offset: 0.0, dims: [1,-1,-2,0,0] },
    UnitDef { id: "kPa", name: "Kilopascal", category: "Pressure", factor: 1000.0, offset: 0.0, dims: [1,-1,-2,0,0] },
    UnitDef { id: "MPa", name: "Megapascal", category: "Pressure", factor: 1e6, offset: 0.0, dims: [1,-1,-2,0,0] },
    UnitDef { id: "bar", name: "Bar", category: "Pressure", factor: 1e5, offset: 0.0, dims: [1,-1,-2,0,0] },
    UnitDef { id: "psi", name: "PSI", category: "Pressure", factor: 6894.757293168, offset: 0.0, dims: [1,-1,-2,0,0] },
    UnitDef { id: "atm", name: "Atmosphere", category: "Pressure", factor: 101325.0, offset: 0.0, dims: [1,-1,-2,0,0] },
    // Energy [1,2,-2,0,0]
    UnitDef { id: "J", name: "Joule", category: "Energy", factor: 1.0, offset: 0.0, dims: [1,2,-2,0,0] },
    UnitDef { id: "kJ", name: "Kilojoule", category: "Energy", factor: 1000.0, offset: 0.0, dims: [1,2,-2,0,0] },
    UnitDef { id: "cal", name: "Calorie", category: "Energy", factor: 4.184, offset: 0.0, dims: [1,2,-2,0,0] },
    UnitDef { id: "kcal", name: "Kilocalorie", category: "Energy", factor: 4184.0, offset: 0.0, dims: [1,2,-2,0,0] },
    UnitDef { id: "Wh", name: "Watt-hour", category: "Energy", factor: 3600.0, offset: 0.0, dims: [1,2,-2,0,0] },
    UnitDef { id: "kWh", name: "Kilowatt-hour", category: "Energy", factor: 3.6e6, offset: 0.0, dims: [1,2,-2,0,0] },
    UnitDef { id: "BTU", name: "British Thermal Unit", category: "Energy", factor: 1055.05585262, offset: 0.0, dims: [1,2,-2,0,0] },
    // Power [1,2,-3,0,0]
    UnitDef { id: "W", name: "Watt", category: "Power", factor: 1.0, offset: 0.0, dims: [1,2,-3,0,0] },
    UnitDef { id: "kW", name: "Kilowatt", category: "Power", factor: 1000.0, offset: 0.0, dims: [1,2,-3,0,0] },
    UnitDef { id: "MW", name: "Megawatt", category: "Power", factor: 1e6, offset: 0.0, dims: [1,2,-3,0,0] },
    UnitDef { id: "hp", name: "Horsepower", category: "Power", factor: 745.69987158, offset: 0.0, dims: [1,2,-3,0,0] },
    // Data storage (dimensionless in SI, flagged by special category)
    UnitDef { id: "B", name: "Byte", category: "Data", factor: 1.0, offset: 0.0, dims: [0,0,0,1,0] },
    UnitDef { id: "KB", name: "Kilobyte (1000)", category: "Data", factor: 1000.0, offset: 0.0, dims: [0,0,0,1,0] },
    UnitDef { id: "KiB", name: "Kibibyte (1024)", category: "Data", factor: 1024.0, offset: 0.0, dims: [0,0,0,1,0] },
    UnitDef { id: "MB", name: "Megabyte (10^6)", category: "Data", factor: 1e6, offset: 0.0, dims: [0,0,0,1,0] },
    UnitDef { id: "MiB", name: "Mebibyte (2^20)", category: "Data", factor: 1048576.0, offset: 0.0, dims: [0,0,0,1,0] },
    UnitDef { id: "GB", name: "Gigabyte (10^9)", category: "Data", factor: 1e9, offset: 0.0, dims: [0,0,0,1,0] },
    UnitDef { id: "GiB", name: "Gibibyte (2^30)", category: "Data", factor: 1073741824.0, offset: 0.0, dims: [0,0,0,1,0] },
    UnitDef { id: "TB", name: "Terabyte (10^12)", category: "Data", factor: 1e12, offset: 0.0, dims: [0,0,0,1,0] },
    UnitDef { id: "bit", name: "Bit", category: "Data", factor: 0.125, offset: 0.0, dims: [0,0,0,1,0] },
    // Frequency
    UnitDef { id: "Hz", name: "Hertz", category: "Frequency", factor: 1.0, offset: 0.0, dims: [0,0,-1,0,0] },
    UnitDef { id: "kHz", name: "Kilohertz", category: "Frequency", factor: 1e3, offset: 0.0, dims: [0,0,-1,0,0] },
    UnitDef { id: "MHz", name: "Megahertz", category: "Frequency", factor: 1e6, offset: 0.0, dims: [0,0,-1,0,0] },
    UnitDef { id: "GHz", name: "Gigahertz", category: "Frequency", factor: 1e9, offset: 0.0, dims: [0,0,-1,0,0] },
    // Angle
    UnitDef { id: "rad", name: "Radian", category: "Angle", factor: 1.0, offset: 0.0, dims: [0,0,0,2,0] },
    UnitDef { id: "deg", name: "Degree", category: "Angle", factor: std::f64::consts::PI / 180.0, offset: 0.0, dims: [0,0,0,2,0] },
    UnitDef { id: "rev", name: "Revolution", category: "Angle", factor: 2.0 * std::f64::consts::PI, offset: 0.0, dims: [0,0,0,2,0] },
    // Density
    UnitDef { id: "kg/m3", name: "kg/m^3", category: "Density", factor: 1.0, offset: 0.0, dims: [1,-3,0,0,0] },
    UnitDef { id: "g/cm3", name: "g/cm^3", category: "Density", factor: 1000.0, offset: 0.0, dims: [1,-3,0,0,0] },
    UnitDef { id: "lb/ft3", name: "lb/ft^3", category: "Density", factor: 16.01846337, offset: 0.0, dims: [1,-3,0,0,0] },
    // Dynamic viscosity
    UnitDef { id: "Pa*s", name: "Pascal-second", category: "Viscosity", factor: 1.0, offset: 0.0, dims: [1,-1,-1,0,0] },
    UnitDef { id: "cP", name: "Centipoise", category: "Viscosity", factor: 0.001, offset: 0.0, dims: [1,-1,-1,0,0] },
    // Thermal conductivity
    UnitDef { id: "W/(m*K)", name: "W/(m*K)", category: "Thermal Conductivity", factor: 1.0, offset: 0.0, dims: [1,1,-3,0,-1] },
    // Electrical
    UnitDef { id: "A", name: "Ampere", category: "Current", factor: 1.0, offset: 0.0, dims: [0,0,0,1,0] },
    UnitDef { id: "mA", name: "Milliampere", category: "Current", factor: 0.001, offset: 0.0, dims: [0,0,0,1,0] },
];

fn unit_map() -> &'static HashMap<String, &'static UnitDef> {
    static MAP: OnceLock<HashMap<String, &'static UnitDef>> = OnceLock::new();
    MAP.get_or_init(|| {
        let mut map = HashMap::new();
        for unit in UNITS {
            map.insert(unit.id.to_lowercase(), unit);
            map.insert(unit.name.to_lowercase(), unit);
        }
        map
    })
}

fn find_unit(token: &str) -> Option<&'static UnitDef> {
    let norm = token.trim().replace('°', "").replace("degc", "c").replace("degf", "f");
    unit_map().get(&norm.to_lowercase()).copied()
}

fn parse_compound_unit(expr: &str) -> CoreResult<(f64, [i8; 5])> {
    if let Some(direct) = find_unit(expr) {
        return Ok((direct.factor, direct.dims));
    }
    let mut factor = 1.0_f64;
    let mut dims = [0_i8; 5];
    let mut denom = false;
    let mut token = String::new();
    let chars: Vec<char> = expr.chars().collect();
    let mut idx = 0;
    while idx <= chars.len() {
        let ch = chars.get(idx).copied();
        if ch.is_none() || matches!(ch, Some('*' | '/' | ' ')) {
            let trimmed = token.trim();
            if !trimmed.is_empty() {
                let (base, pow) = if let Some((b, p)) = trimmed.split_once('^') {
                    let parsed = p
                        .trim()
                        .parse::<i8>()
                        .map_err(|_| CoreError::InvalidInput(format!("Invalid exponent in '{trimmed}'")))?;
                    if !(-12..=12).contains(&parsed) {
                        return Err(CoreError::InvalidInput(format!("Exponent out of range (-12..=12): '{trimmed}'")));
                    }
                    (b.trim(), parsed)
                } else {
                    (trimmed, 1)
                };
                let unit = find_unit(base)
                    .ok_or_else(|| CoreError::InvalidInput(format!("Unknown unit '{base}'")))?;
                let signed_pow = if denom { -pow } else { pow };
                factor *= unit.factor.powi(i32::from(signed_pow));
                for (d_idx, d_val) in unit.dims.iter().enumerate() {
                    let scaled = d_val
                        .checked_mul(signed_pow)
                        .ok_or_else(|| CoreError::InvalidInput("Unit exponent dimension overflow".into()))?;
                    dims[d_idx] = dims[d_idx]
                        .checked_add(scaled)
                        .ok_or_else(|| CoreError::InvalidInput("Unit exponent dimension overflow".into()))?;
                }
            }
            token.clear();
            if ch == Some('/') {
                denom = true;
            } else if ch == Some('*') {
                denom = false;
            }
        } else if let Some(c) = ch {
            token.push(c);
        }
        idx += 1;
    }
    Ok((factor, dims))
}

pub fn convert_units(value: f64, from_u: &str, to_u: &str) -> CoreResult<f64> {
    if let (Some(src), Some(dst)) = (find_unit(from_u), find_unit(to_u)) {
        if src.dims != dst.dims || (src.category == "Data") != (dst.category == "Data") {
            return Err(CoreError::InvalidInput(format!("Incompatible units: '{}' ({}) vs '{}' ({})", src.id, src.category, dst.id, dst.category)));
        }
        let si = value * src.factor + src.offset;
        return Ok((si - dst.offset) / dst.factor);
    }
    let (src_f, src_d) = parse_compound_unit(from_u)?;
    let (dst_f, dst_d) = parse_compound_unit(to_u)?;
    if src_d != dst_d {
        return Err(CoreError::InvalidInput(format!("Incompatible dimensions: {from_u} vs {to_u}")));
    }
    Ok(value * src_f / dst_f)
}

pub fn handle_units_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    match method {
        "units_catalog" => {
            let mut categories: HashMap<&str, Vec<Value>> = HashMap::new();
            for u in UNITS {
                categories.entry(u.category).or_default().push(json!({ "id": u.id, "name": u.name }));
            }
            let mut sorted: Vec<(&str, Vec<Value>)> = categories.into_iter().collect();
            sorted.sort_by(|a, b| a.0.cmp(b.0));
            Ok(Some(json!({
                "ok": true,
                "categories": sorted.into_iter().map(|(cat, items)| json!({ "category": cat, "units": items })).collect::<Vec<_>>()
            })))
        }
        "units_convert" | "data_convert_units" => {
            let value = params.get("value").and_then(Value::as_f64)
                .ok_or_else(|| CoreError::MissingParam("value".into()))?;
            let from_u = req_str(params, "from_unit")?;
            let to_u = req_str(params, "to_unit")?;
            let converted = convert_units(value, from_u, to_u)?;
            Ok(Some(json!({ "ok": true, "value": converted, "from_unit": from_u, "to_unit": to_u })))
        }
        "units_compatible_table" => {
            let value = params.get("value").and_then(Value::as_f64).unwrap_or(1.0);
            let from_u = req_str(params, "from_unit")?;
            let src = find_unit(from_u).ok_or_else(|| CoreError::InvalidInput(format!("Unknown unit '{from_u}'")))?;
            let mut rows = Vec::new();
            for dst in UNITS.iter().filter(|u| u.category == src.category) {
                let converted = convert_units(value, src.id, dst.id)?;
                rows.push(json!({ "unit": dst.id, "name": dst.name, "value": converted }));
            }
            Ok(Some(json!({ "ok": true, "category": src.category, "rows": rows })))
        }
        "units_expression" => {
            let expr = req_str(params, "expression")?;
            let to_u = opt_str(params, "to_unit", "");
            let trimmed = expr.trim();
            let split_idx = trimmed.find(|c: char| !c.is_ascii_digit() && c != '.' && c != '-' && c != 'e' && c != 'E')
                .unwrap_or(trimmed.len());
            let (num_s, unit_s) = trimmed.split_at(split_idx);
            let magnitude = num_s.trim().parse::<f64>().map_err(|err| CoreError::InvalidInput(format!("Invalid numeric prefix in '{expr}': {err}")))?;
            let src_u = unit_s.trim();
            let out = if to_u.is_empty() {
                let (factor, dims) = parse_compound_unit(src_u)?;
                json!({ "ok": true, "si_value": magnitude * factor, "dims": dims, "unit": src_u })
            } else {
                let converted = convert_units(magnitude, src_u, to_u)?;
                json!({ "ok": true, "value": converted, "from_unit": src_u, "to_unit": to_u })
            };
            Ok(Some(out))
        }
        _ => Ok(None),
    }
}
