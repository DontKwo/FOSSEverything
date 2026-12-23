//! Scientific unit converter, dimensionality checker, and compound expression evaluator.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde_json::{json, Value};

use crate::{req_str, CoreError, CoreResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub struct DimVec {
    pub len_m: i8,   // [length]
    pub mass_kg: i8, // [mass]
    pub time_s: i8,  // [time]
    pub amp_a: i8,   // [current]
    pub temp_k: i8,  // [temperature]
    pub lum_cd: i8,  // [luminosity]
    pub bit: i8,     // [information]
}

impl DimVec {
    const fn new(len_m: i8, mass_kg: i8, time_s: i8, amp_a: i8, temp_k: i8, lum_cd: i8, bit: i8) -> Self {
        Self { len_m, mass_kg, time_s, amp_a, temp_k, lum_cd, bit }
    }

    pub fn mul(self, other: Self) -> Self {
        Self {
            len_m: self.len_m + other.len_m,
            mass_kg: self.mass_kg + other.mass_kg,
            time_s: self.time_s + other.time_s,
            amp_a: self.amp_a + other.amp_a,
            temp_k: self.temp_k + other.temp_k,
            lum_cd: self.lum_cd + other.lum_cd,
            bit: self.bit + other.bit,
        }
    }

    pub fn div(self, other: Self) -> Self {
        Self {
            len_m: self.len_m - other.len_m,
            mass_kg: self.mass_kg - other.mass_kg,
            time_s: self.time_s - other.time_s,
            amp_a: self.amp_a - other.amp_a,
            temp_k: self.temp_k - other.temp_k,
            lum_cd: self.lum_cd - other.lum_cd,
            bit: self.bit - other.bit,
        }
    }

    pub fn pow(self, exponent: i8) -> Self {
        Self {
            len_m: self.len_m * exponent,
            mass_kg: self.mass_kg * exponent,
            time_s: self.time_s * exponent,
            amp_a: self.amp_a * exponent,
            temp_k: self.temp_k * exponent,
            lum_cd: self.lum_cd * exponent,
            bit: self.bit * exponent,
        }
    }

    pub fn label(self) -> String {
        let pairs: [(&str, i8); 7] = [
            ("[length]", self.len_m),
            ("[mass]", self.mass_kg),
            ("[time]", self.time_s),
            ("[current]", self.amp_a),
            ("[temperature]", self.temp_k),
            ("[luminosity]", self.lum_cd),
            ("[data]", self.bit),
        ];
        let mut num_dims = Vec::new();
        let mut den_dims = Vec::new();
        for (name, exp_val) in pairs {
            if exp_val > 0 {
                if exp_val == 1 {
                    num_dims.push(name.to_string());
                } else {
                    num_dims.push(format!("{name} ** {exp_val}"));
                }
            } else if exp_val < 0 {
                let abs_exp = -exp_val;
                if abs_exp == 1 {
                    den_dims.push(name.to_string());
                } else {
                    den_dims.push(format!("{name} ** {abs_exp}"));
                }
            }
        }
        if num_dims.is_empty() && den_dims.is_empty() {
            return "dimensionless".to_string();
        }
        if den_dims.is_empty() {
            return num_dims.join(" * ");
        }
        let num_str = if num_dims.is_empty() { "1".to_string() } else { num_dims.join(" * ") };
        let den_str = if den_dims.len() == 1 { den_dims[0].clone() } else { format!("({})", den_dims.join(" * ")) };
        format!("{num_str} / {den_str}")
    }

    pub fn si_base(self) -> String {
        let pairs: [(&str, i8); 7] = [
            ("m", self.len_m),
            ("kg", self.mass_kg),
            ("s", self.time_s),
            ("A", self.amp_a),
            ("K", self.temp_k),
            ("cd", self.lum_cd),
            ("b", self.bit),
        ];
        let mut parts = Vec::new();
        for (unit_sym, exp_val) in pairs {
            if exp_val == 1 {
                parts.push(unit_sym.to_string());
            } else if exp_val != 0 {
                parts.push(format!("{unit_sym}^{exp_val}"));
            }
        }
        if parts.is_empty() { "1".to_string() } else { parts.join(" * ") }
    }
}

#[derive(Debug, Clone, Copy)]
enum ScaleKind {
    Linear(f64),
    TempC,
    TempF,
    TempK,
    TempR,
    ReciprocalFuel(f64), // value_in_L100km = constant / input_value
}

#[derive(Debug, Clone)]
struct UnitSpec {
    id: &'static str,
    label: &'static str,
    symbol: &'static str,
    cat_id: &'static str,
    dim: DimVec,
    scale: ScaleKind,
}

#[derive(Debug, Clone)]
struct CategorySpec {
    id: &'static str,
    name: &'static str,
    description: &'static str,
}

const LEN: DimVec = DimVec::new(1, 0, 0, 0, 0, 0, 0);
const AREA: DimVec = DimVec::new(2, 0, 0, 0, 0, 0, 0);
const VOL: DimVec = DimVec::new(3, 0, 0, 0, 0, 0, 0);
const MASS: DimVec = DimVec::new(0, 1, 0, 0, 0, 0, 0);
const TIME: DimVec = DimVec::new(0, 0, 1, 0, 0, 0, 0);
const TEMP_DIM: DimVec = DimVec::new(0, 0, 0, 0, 1, 0, 0);
const SPEED: DimVec = DimVec::new(1, 0, -1, 0, 0, 0, 0);
const ACCEL: DimVec = DimVec::new(1, 0, -2, 0, 0, 0, 0);
const FORCE: DimVec = DimVec::new(1, 1, -2, 0, 0, 0, 0);
const PRESS: DimVec = DimVec::new(-1, 1, -2, 0, 0, 0, 0);
const ENERGY: DimVec = DimVec::new(2, 1, -2, 0, 0, 0, 0);
const POWER: DimVec = DimVec::new(2, 1, -3, 0, 0, 0, 0);
const ANGLE: DimVec = DimVec::new(0, 0, 0, 0, 0, 0, 0);
const FREQ: DimVec = DimVec::new(0, 0, -1, 0, 0, 0, 0);
const DENS: DimVec = DimVec::new(-3, 1, 0, 0, 0, 0, 0);
const MFLOW: DimVec = DimVec::new(0, 1, -1, 0, 0, 0, 0);
const VFLOW: DimVec = DimVec::new(3, 0, -1, 0, 0, 0, 0);
const DVISC: DimVec = DimVec::new(-1, 1, -1, 0, 0, 0, 0);
const KVISC: DimVec = DimVec::new(2, 0, -1, 0, 0, 0, 0);
const STENS: DimVec = DimVec::new(0, 1, -2, 0, 0, 0, 0);
const TCOND: DimVec = DimVec::new(1, 1, -3, 0, -1, 0, 0);
const HTRANS: DimVec = DimVec::new(0, 1, -3, 0, -1, 0, 0);
const SHEAT: DimVec = DimVec::new(2, 0, -2, 0, -1, 0, 0);
const FUEL: DimVec = DimVec::new(1, 0, 0, 0, 0, 0, 0); // logical marker inside category
const DATA_DIM: DimVec = DimVec::new(0, 0, 0, 0, 0, 0, 1);
const DRATE: DimVec = DimVec::new(0, 0, -1, 0, 0, 0, 1);
const VOLT: DimVec = DimVec::new(2, 1, -3, -1, 0, 0, 0);
const CURR: DimVec = DimVec::new(0, 0, 0, 1, 0, 0, 0);
const OHM_RES: DimVec = DimVec::new(2, 1, -3, -2, 0, 0, 0);
const COND: DimVec = DimVec::new(-2, -1, 3, 2, 0, 0, 0);
const CAP: DimVec = DimVec::new(-2, -1, 4, 2, 0, 0, 0);
const IND: DimVec = DimVec::new(2, 1, -2, -2, 0, 0, 0);
const CHG: DimVec = DimVec::new(0, 0, 1, 1, 0, 0, 0);
const MAGF: DimVec = DimVec::new(0, 1, -2, -1, 0, 0, 0);
const LUX: DimVec = DimVec::new(-2, 0, 0, 0, 0, 1, 0);
const CAND: DimVec = DimVec::new(0, 0, 0, 0, 0, 1, 0);
const DOSE: DimVec = DimVec::new(2, 0, -2, 0, 0, 0, 0);

static CATEGORIES: &[CategorySpec] = &[
    CategorySpec { id: "length", name: "Length", description: "Distances and linear dimensions" },
    CategorySpec { id: "area", name: "Area", description: "Surface areas and real estate plots" },
    CategorySpec { id: "volume", name: "Volume & Capacity", description: "Fluid, gas, and solid space dimensions" },
    CategorySpec { id: "mass", name: "Mass & Weight", description: "Quantities of matter and gravitational weights" },
    CategorySpec { id: "time", name: "Time", description: "Temporal durations and intervals" },
    CategorySpec { id: "temperature", name: "Temperature", description: "Thermal scales and thermodynamic states" },
    CategorySpec { id: "speed", name: "Speed & Velocity", description: "Linear rates of motion" },
    CategorySpec { id: "acceleration", name: "Acceleration", description: "Rates of velocity change" },
    CategorySpec { id: "force", name: "Force", description: "Mechanical forces and loads" },
    CategorySpec { id: "pressure", name: "Pressure & Mechanical Stress", description: "Force per unit area and stress" },
    CategorySpec { id: "energy", name: "Energy, Work & Heat", description: "Thermal, kinetic, electrical, and chemical energy" },
    CategorySpec { id: "power", name: "Power", description: "Rate of doing work or transferring energy" },
    CategorySpec { id: "torque", name: "Torque & Moment", description: "Rotational forces and couples" },
    CategorySpec { id: "angle", name: "Plane Angle", description: "Geometric rotation angles" },
    CategorySpec { id: "frequency", name: "Frequency & Angular Speed", description: "Cyclic repetition rates" },
    CategorySpec { id: "density", name: "Density", description: "Mass per unit volume" },
    CategorySpec { id: "mass_flow", name: "Mass Flow Rate", description: "Rate of mass transit per unit time" },
    CategorySpec { id: "volumetric_flow", name: "Volumetric Flow Rate", description: "Fluid and gas volume displacement rates" },
    CategorySpec { id: "dynamic_viscosity", name: "Dynamic Viscosity", description: "Fluid internal resistance to shear flow" },
    CategorySpec { id: "kinematic_viscosity", name: "Kinematic Viscosity", description: "Fluid momentum diffusivity" },
    CategorySpec { id: "surface_tension", name: "Surface Tension", description: "Interfacial tension per unit length" },
    CategorySpec { id: "thermal_conductivity", name: "Thermal Conductivity", description: "Material thermal conduction coefficient" },
    CategorySpec { id: "heat_transfer", name: "Heat Transfer Coefficient", description: "Convective thermal conductance per unit area" },
    CategorySpec { id: "specific_heat", name: "Specific Heat Capacity", description: "Heat storage capacity per unit mass" },
    CategorySpec { id: "fuel_economy", name: "Fuel Economy", description: "Vehicle fuel efficiency and consumption" },
    CategorySpec { id: "digital_storage", name: "Digital Storage (SI & IEC)", description: "Binary data capacity and file sizing" },
    CategorySpec { id: "data_transfer", name: "Data Transfer Rate", description: "Network and bus bandwidth throughput" },
    CategorySpec { id: "electromagnetism_vcr", name: "Voltage, Current & Resistance", description: "Ohmic electrical circuits" },
    CategorySpec { id: "capacitance_charge", name: "Capacitance, Inductance & Charge", description: "Reactive circuit components and charge" },
    CategorySpec { id: "radiation_optics", name: "Magnetic, Optical & Radiation", description: "Magnetic flux, photometry, and radiation dosage" },
];

struct UnitRegistry {
    units: Vec<UnitSpec>,
    by_key: HashMap<String, usize>,
}

fn build_registry() -> UnitRegistry {
    use ScaleKind::*;
    let unit_defs = vec![
        // Length (base m)
        UnitSpec { id: "m", label: "Meter", symbol: "m", cat_id: "length", dim: LEN, scale: Linear(1.0) },
        UnitSpec { id: "km", label: "Kilometer", symbol: "km", cat_id: "length", dim: LEN, scale: Linear(1e3) },
        UnitSpec { id: "cm", label: "Centimeter", symbol: "cm", cat_id: "length", dim: LEN, scale: Linear(1e-2) },
        UnitSpec { id: "mm", label: "Millimeter", symbol: "mm", cat_id: "length", dim: LEN, scale: Linear(1e-3) },
        UnitSpec { id: "um", label: "Micrometer", symbol: "um", cat_id: "length", dim: LEN, scale: Linear(1e-6) },
        UnitSpec { id: "nm", label: "Nanometer", symbol: "nm", cat_id: "length", dim: LEN, scale: Linear(1e-9) },
        UnitSpec { id: "angstrom", label: "Angstrom", symbol: "A", cat_id: "length", dim: LEN, scale: Linear(1e-10) },
        UnitSpec { id: "in", label: "Inch", symbol: "in", cat_id: "length", dim: LEN, scale: Linear(0.0254) },
        UnitSpec { id: "ft", label: "Foot", symbol: "ft", cat_id: "length", dim: LEN, scale: Linear(0.3048) },
        UnitSpec { id: "yd", label: "Yard", symbol: "yd", cat_id: "length", dim: LEN, scale: Linear(0.9144) },
        UnitSpec { id: "mi", label: "Mile", symbol: "mi", cat_id: "length", dim: LEN, scale: Linear(1609.344) },
        UnitSpec { id: "nautical_mile", label: "Nautical Mile", symbol: "nmi", cat_id: "length", dim: LEN, scale: Linear(1852.0) },
        UnitSpec { id: "light_year", label: "Light Year", symbol: "ly", cat_id: "length", dim: LEN, scale: Linear(9.460_730_472_580_8e15) },
        UnitSpec { id: "parsec", label: "Parsec", symbol: "pc", cat_id: "length", dim: LEN, scale: Linear(3.085_677_581_491_367_3e16) },
        // Area (base m^2)
        UnitSpec { id: "m2", label: "Square Meter", symbol: "m2", cat_id: "area", dim: AREA, scale: Linear(1.0) },
        UnitSpec { id: "km2", label: "Square Kilometer", symbol: "km2", cat_id: "area", dim: AREA, scale: Linear(1e6) },
        UnitSpec { id: "cm2", label: "Square Centimeter", symbol: "cm2", cat_id: "area", dim: AREA, scale: Linear(1e-4) },
        UnitSpec { id: "mm2", label: "Square Millimeter", symbol: "mm2", cat_id: "area", dim: AREA, scale: Linear(1e-6) },
        UnitSpec { id: "ha", label: "Hectare", symbol: "ha", cat_id: "area", dim: AREA, scale: Linear(1e4) },
        UnitSpec { id: "acre", label: "Acre", symbol: "acre", cat_id: "area", dim: AREA, scale: Linear(4046.856_422_4) },
        UnitSpec { id: "in2", label: "Square Inch", symbol: "in2", cat_id: "area", dim: AREA, scale: Linear(0.000_645_16) },
        UnitSpec { id: "ft2", label: "Square Foot", symbol: "ft2", cat_id: "area", dim: AREA, scale: Linear(0.092_903_04) },
        UnitSpec { id: "yd2", label: "Square Yard", symbol: "yd2", cat_id: "area", dim: AREA, scale: Linear(0.836_127_36) },
        UnitSpec { id: "mi2", label: "Square Mile", symbol: "mi2", cat_id: "area", dim: AREA, scale: Linear(2_589_988.110_336) },
        // Volume (base m^3)
        UnitSpec { id: "L", label: "Liter", symbol: "L", cat_id: "volume", dim: VOL, scale: Linear(1e-3) },
        UnitSpec { id: "mL", label: "Milliliter", symbol: "mL", cat_id: "volume", dim: VOL, scale: Linear(1e-6) },
        UnitSpec { id: "m3", label: "Cubic Meter", symbol: "m3", cat_id: "volume", dim: VOL, scale: Linear(1.0) },
        UnitSpec { id: "cm3", label: "Cubic Centimeter", symbol: "cm3", cat_id: "volume", dim: VOL, scale: Linear(1e-6) },
        UnitSpec { id: "uL", label: "Microliter", symbol: "uL", cat_id: "volume", dim: VOL, scale: Linear(1e-9) },
        UnitSpec { id: "gal", label: "Gallon (US)", symbol: "gal", cat_id: "volume", dim: VOL, scale: Linear(0.003_785_411_784) },
        UnitSpec { id: "qt", label: "Quart (US)", symbol: "qt", cat_id: "volume", dim: VOL, scale: Linear(0.000_946_352_946) },
        UnitSpec { id: "pt", label: "Pint (US)", symbol: "pt", cat_id: "volume", dim: VOL, scale: Linear(0.000_473_176_473) },
        UnitSpec { id: "cup", label: "Cup (US)", symbol: "cup", cat_id: "volume", dim: VOL, scale: Linear(0.000_236_588_236_5) },
        UnitSpec { id: "fl_oz", label: "Fluid Ounce (US)", symbol: "fl oz", cat_id: "volume", dim: VOL, scale: Linear(2.957_352_956_25e-5) },
        UnitSpec { id: "tbsp", label: "Tablespoon (US)", symbol: "tbsp", cat_id: "volume", dim: VOL, scale: Linear(1.478_676_478_125e-5) },
        UnitSpec { id: "tsp", label: "Teaspoon (US)", symbol: "tsp", cat_id: "volume", dim: VOL, scale: Linear(4.928_921_593_75e-6) },
        UnitSpec { id: "ft3", label: "Cubic Foot", symbol: "ft3", cat_id: "volume", dim: VOL, scale: Linear(0.028_316_846_592) },
        UnitSpec { id: "in3", label: "Cubic Inch", symbol: "in3", cat_id: "volume", dim: VOL, scale: Linear(1.638_706_4e-5) },
        UnitSpec { id: "bbl", label: "Oil Barrel (US)", symbol: "bbl", cat_id: "volume", dim: VOL, scale: Linear(0.158_987_294_928) },
        // Mass (base kg)
        UnitSpec { id: "kg", label: "Kilogram", symbol: "kg", cat_id: "mass", dim: MASS, scale: Linear(1.0) },
        UnitSpec { id: "g", label: "Gram", symbol: "g", cat_id: "mass", dim: MASS, scale: Linear(1e-3) },
        UnitSpec { id: "mg", label: "Milligram", symbol: "mg", cat_id: "mass", dim: MASS, scale: Linear(1e-6) },
        UnitSpec { id: "ug", label: "Microgram", symbol: "ug", cat_id: "mass", dim: MASS, scale: Linear(1e-9) },
        UnitSpec { id: "t", label: "Metric Ton", symbol: "t", cat_id: "mass", dim: MASS, scale: Linear(1000.0) },
        UnitSpec { id: "lb", label: "Pound", symbol: "lb", cat_id: "mass", dim: MASS, scale: Linear(0.453_592_37) },
        UnitSpec { id: "oz", label: "Ounce", symbol: "oz", cat_id: "mass", dim: MASS, scale: Linear(0.028_349_523_125) },
        UnitSpec { id: "grain", label: "Grain", symbol: "gr", cat_id: "mass", dim: MASS, scale: Linear(6.479_891e-5) },
        UnitSpec { id: "carat", label: "Carat", symbol: "ct", cat_id: "mass", dim: MASS, scale: Linear(2e-4) },
        UnitSpec { id: "slug", label: "Slug", symbol: "slug", cat_id: "mass", dim: MASS, scale: Linear(14.593_902_937_2) },
        UnitSpec { id: "short_ton", label: "Short Ton (US)", symbol: "ton", cat_id: "mass", dim: MASS, scale: Linear(907.184_74) },
        UnitSpec { id: "long_ton", label: "Long Ton (UK)", symbol: "long ton", cat_id: "mass", dim: MASS, scale: Linear(1016.046_908_8) },
        // Time (base s)
        UnitSpec { id: "s", label: "Second", symbol: "s", cat_id: "time", dim: TIME, scale: Linear(1.0) },
        UnitSpec { id: "ms", label: "Millisecond", symbol: "ms", cat_id: "time", dim: TIME, scale: Linear(1e-3) },
        UnitSpec { id: "us", label: "Microsecond", symbol: "us", cat_id: "time", dim: TIME, scale: Linear(1e-6) },
        UnitSpec { id: "ns", label: "Nanosecond", symbol: "ns", cat_id: "time", dim: TIME, scale: Linear(1e-9) },
        UnitSpec { id: "min", label: "Minute", symbol: "min", cat_id: "time", dim: TIME, scale: Linear(60.0) },
        UnitSpec { id: "hr", label: "Hour", symbol: "hr", cat_id: "time", dim: TIME, scale: Linear(3600.0) },
        UnitSpec { id: "day", label: "Day", symbol: "d", cat_id: "time", dim: TIME, scale: Linear(86400.0) },
        UnitSpec { id: "week", label: "Week", symbol: "wk", cat_id: "time", dim: TIME, scale: Linear(604_800.0) },
        UnitSpec { id: "month", label: "Month (30 days)", symbol: "mo", cat_id: "time", dim: TIME, scale: Linear(2_592_000.0) },
        UnitSpec { id: "year", label: "Year (Julian)", symbol: "yr", cat_id: "time", dim: TIME, scale: Linear(31_557_600.0) },
        // Temperature
        UnitSpec { id: "degC", label: "Celsius", symbol: "C", cat_id: "temperature", dim: TEMP_DIM, scale: TempC },
        UnitSpec { id: "degF", label: "Fahrenheit", symbol: "F", cat_id: "temperature", dim: TEMP_DIM, scale: TempF },
        UnitSpec { id: "kelvin", label: "Kelvin", symbol: "K", cat_id: "temperature", dim: TEMP_DIM, scale: TempK },
        UnitSpec { id: "degR", label: "Rankine", symbol: "R", cat_id: "temperature", dim: TEMP_DIM, scale: TempR },
        // Speed
        UnitSpec { id: "m_s", label: "Meters per Second", symbol: "m/s", cat_id: "speed", dim: SPEED, scale: Linear(1.0) },
        UnitSpec { id: "km_h", label: "Kilometers per Hour", symbol: "km/h", cat_id: "speed", dim: SPEED, scale: Linear(1000.0 / 3600.0) },
        UnitSpec { id: "mph", label: "Miles per Hour", symbol: "mph", cat_id: "speed", dim: SPEED, scale: Linear(0.447_04) },
        UnitSpec { id: "knot", label: "Knot", symbol: "kn", cat_id: "speed", dim: SPEED, scale: Linear(1852.0 / 3600.0) },
        UnitSpec { id: "ft_s", label: "Feet per Second", symbol: "ft/s", cat_id: "speed", dim: SPEED, scale: Linear(0.3048) },
        UnitSpec { id: "c", label: "Speed of Light", symbol: "c", cat_id: "speed", dim: SPEED, scale: Linear(299_792_458.0) },
        // Acceleration
        UnitSpec { id: "m_s2", label: "Meters per Second Squared", symbol: "m/s2", cat_id: "acceleration", dim: ACCEL, scale: Linear(1.0) },
        UnitSpec { id: "ft_s2", label: "Feet per Second Squared", symbol: "ft/s2", cat_id: "acceleration", dim: ACCEL, scale: Linear(0.3048) },
        UnitSpec { id: "gravity", label: "Standard Gravity", symbol: "g0", cat_id: "acceleration", dim: ACCEL, scale: Linear(9.80665) },
        UnitSpec { id: "galileo", label: "Galileo", symbol: "Gal", cat_id: "acceleration", dim: ACCEL, scale: Linear(0.01) },
        // Force
        UnitSpec { id: "N", label: "Newton", symbol: "N", cat_id: "force", dim: FORCE, scale: Linear(1.0) },
        UnitSpec { id: "kN", label: "Kilonewton", symbol: "kN", cat_id: "force", dim: FORCE, scale: Linear(1e3) },
        UnitSpec { id: "MN", label: "Meganewton", symbol: "MN", cat_id: "force", dim: FORCE, scale: Linear(1e6) },
        UnitSpec { id: "lbf", label: "Pound-Force", symbol: "lbf", cat_id: "force", dim: FORCE, scale: Linear(4.448_221_615_260_5) },
        UnitSpec { id: "kgf", label: "Kilogram-Force", symbol: "kgf", cat_id: "force", dim: FORCE, scale: Linear(9.80665) },
        UnitSpec { id: "dyn", label: "Dyne", symbol: "dyn", cat_id: "force", dim: FORCE, scale: Linear(1e-5) },
        UnitSpec { id: "poundal", label: "Poundal", symbol: "pdl", cat_id: "force", dim: FORCE, scale: Linear(0.138_254_954_376) },
        // Pressure
        UnitSpec { id: "Pa", label: "Pascal", symbol: "Pa", cat_id: "pressure", dim: PRESS, scale: Linear(1.0) },
        UnitSpec { id: "kPa", label: "Kilopascal", symbol: "kPa", cat_id: "pressure", dim: PRESS, scale: Linear(1e3) },
        UnitSpec { id: "MPa", label: "Megapascal", symbol: "MPa", cat_id: "pressure", dim: PRESS, scale: Linear(1e6) },
        UnitSpec { id: "GPa", label: "Gigapascal", symbol: "GPa", cat_id: "pressure", dim: PRESS, scale: Linear(1e9) },
        UnitSpec { id: "bar", label: "Bar", symbol: "bar", cat_id: "pressure", dim: PRESS, scale: Linear(1e5) },
        UnitSpec { id: "mbar", label: "Millibar", symbol: "mbar", cat_id: "pressure", dim: PRESS, scale: Linear(100.0) },
        UnitSpec { id: "psi", label: "Pounds per Square Inch", symbol: "psi", cat_id: "pressure", dim: PRESS, scale: Linear(6894.757_293_168_361) },
        UnitSpec { id: "ksi", label: "Kilopounds per Square Inch", symbol: "ksi", cat_id: "pressure", dim: PRESS, scale: Linear(6_894_757.293_168_361) },
        UnitSpec { id: "atm", label: "Standard Atmosphere", symbol: "atm", cat_id: "pressure", dim: PRESS, scale: Linear(101_325.0) },
        UnitSpec { id: "torr", label: "Torr", symbol: "Torr", cat_id: "pressure", dim: PRESS, scale: Linear(101_325.0 / 760.0) },
        UnitSpec { id: "mmHg", label: "Millimeters of Mercury", symbol: "mmHg", cat_id: "pressure", dim: PRESS, scale: Linear(133.322_387_415) },
        UnitSpec { id: "inHg", label: "Inches of Mercury", symbol: "inHg", cat_id: "pressure", dim: PRESS, scale: Linear(3386.388_640_341) },
        // Energy
        UnitSpec { id: "J", label: "Joule", symbol: "J", cat_id: "energy", dim: ENERGY, scale: Linear(1.0) },
        UnitSpec { id: "kJ", label: "Kilojoule", symbol: "kJ", cat_id: "energy", dim: ENERGY, scale: Linear(1e3) },
        UnitSpec { id: "MJ", label: "Megajoule", symbol: "MJ", cat_id: "energy", dim: ENERGY, scale: Linear(1e6) },
        UnitSpec { id: "Wh", label: "Watt-Hour", symbol: "Wh", cat_id: "energy", dim: ENERGY, scale: Linear(3600.0) },
        UnitSpec { id: "kWh", label: "Kilowatt-Hour", symbol: "kWh", cat_id: "energy", dim: ENERGY, scale: Linear(3.6e6) },
        UnitSpec { id: "MWh", label: "Megawatt-Hour", symbol: "MWh", cat_id: "energy", dim: ENERGY, scale: Linear(3.6e9) },
        UnitSpec { id: "cal", label: "Calorie (Thermochemical)", symbol: "cal", cat_id: "energy", dim: ENERGY, scale: Linear(4.184) },
        UnitSpec { id: "kcal", label: "Kilocalorie", symbol: "kcal", cat_id: "energy", dim: ENERGY, scale: Linear(4184.0) },
        UnitSpec { id: "BTU", label: "British Thermal Unit", symbol: "BTU", cat_id: "energy", dim: ENERGY, scale: Linear(1055.055_852_62) },
        UnitSpec { id: "therm", label: "Therm (US)", symbol: "therm", cat_id: "energy", dim: ENERGY, scale: Linear(1.054_804e8) },
        UnitSpec { id: "eV", label: "Electronvolt", symbol: "eV", cat_id: "energy", dim: ENERGY, scale: Linear(1.602_176_634e-19) },
        UnitSpec { id: "keV", label: "Kiloelectronvolt", symbol: "keV", cat_id: "energy", dim: ENERGY, scale: Linear(1.602_176_634e-16) },
        UnitSpec { id: "MeV", label: "Megaelectronvolt", symbol: "MeV", cat_id: "energy", dim: ENERGY, scale: Linear(1.602_176_634e-13) },
        UnitSpec { id: "ft_lbf", label: "Foot-Pound Energy", symbol: "ft*lbf", cat_id: "energy", dim: ENERGY, scale: Linear(1.355_817_948_331_400_4) },
        UnitSpec { id: "erg", label: "Erg", symbol: "erg", cat_id: "energy", dim: ENERGY, scale: Linear(1e-7) },
        // Power
        UnitSpec { id: "W", label: "Watt", symbol: "W", cat_id: "power", dim: POWER, scale: Linear(1.0) },
        UnitSpec { id: "kW", label: "Kilowatt", symbol: "kW", cat_id: "power", dim: POWER, scale: Linear(1e3) },
        UnitSpec { id: "MW", label: "Megawatt", symbol: "MW", cat_id: "power", dim: POWER, scale: Linear(1e6) },
        UnitSpec { id: "GW", label: "Gigawatt", symbol: "GW", cat_id: "power", dim: POWER, scale: Linear(1e9) },
        UnitSpec { id: "hp", label: "Mechanical Horsepower", symbol: "hp", cat_id: "power", dim: POWER, scale: Linear(745.699_871_582_270_2) },
        UnitSpec { id: "metric_hp", label: "Metric Horsepower", symbol: "PS", cat_id: "power", dim: POWER, scale: Linear(735.498_75) },
        UnitSpec { id: "BTU_hr", label: "BTU per Hour", symbol: "BTU/h", cat_id: "power", dim: POWER, scale: Linear(1055.055_852_62 / 3600.0) },
        UnitSpec { id: "ton_ref", label: "Ton of Refrigeration", symbol: "TR", cat_id: "power", dim: POWER, scale: Linear(3516.852_842_066_667) },
        // Torque
        UnitSpec { id: "N_m", label: "Newton-Meter", symbol: "N*m", cat_id: "torque", dim: ENERGY, scale: Linear(1.0) },
        UnitSpec { id: "kN_m", label: "Kilonewton-Meter", symbol: "kN*m", cat_id: "torque", dim: ENERGY, scale: Linear(1000.0) },
        UnitSpec { id: "lbf_ft", label: "Pound-Foot", symbol: "lbf*ft", cat_id: "torque", dim: ENERGY, scale: Linear(1.355_817_948_331_400_4) },
        UnitSpec { id: "lbf_in", label: "Pound-Inch", symbol: "lbf*in", cat_id: "torque", dim: ENERGY, scale: Linear(0.112_984_829_027_616_7) },
        UnitSpec { id: "kgf_m", label: "Kilogram-Force Meter", symbol: "kgf*m", cat_id: "torque", dim: ENERGY, scale: Linear(9.80665) },
        // Angle
        UnitSpec { id: "deg", label: "Degree", symbol: "deg", cat_id: "angle", dim: ANGLE, scale: Linear(std::f64::consts::PI / 180.0) },
        UnitSpec { id: "rad", label: "Radian", symbol: "rad", cat_id: "angle", dim: ANGLE, scale: Linear(1.0) },
        UnitSpec { id: "grad", label: "Gradian", symbol: "grad", cat_id: "angle", dim: ANGLE, scale: Linear(std::f64::consts::PI / 200.0) },
        UnitSpec { id: "arcmin", label: "Arcminute", symbol: "'", cat_id: "angle", dim: ANGLE, scale: Linear(std::f64::consts::PI / 10800.0) },
        UnitSpec { id: "arcsec", label: "Arcsecond", symbol: "\"", cat_id: "angle", dim: ANGLE, scale: Linear(std::f64::consts::PI / 648_000.0) },
        UnitSpec { id: "turn", label: "Turn / Revolution", symbol: "tr", cat_id: "angle", dim: ANGLE, scale: Linear(2.0 * std::f64::consts::PI) },
        // Frequency
        UnitSpec { id: "Hz", label: "Hertz", symbol: "Hz", cat_id: "frequency", dim: FREQ, scale: Linear(1.0) },
        UnitSpec { id: "kHz", label: "Kilohertz", symbol: "kHz", cat_id: "frequency", dim: FREQ, scale: Linear(1e3) },
        UnitSpec { id: "MHz", label: "Megahertz", symbol: "MHz", cat_id: "frequency", dim: FREQ, scale: Linear(1e6) },
        UnitSpec { id: "GHz", label: "Gigahertz", symbol: "GHz", cat_id: "frequency", dim: FREQ, scale: Linear(1e9) },
        UnitSpec { id: "THz", label: "Terahertz", symbol: "THz", cat_id: "frequency", dim: FREQ, scale: Linear(1e12) },
        UnitSpec { id: "rpm", label: "Revolutions per Minute", symbol: "RPM", cat_id: "frequency", dim: FREQ, scale: Linear(1.0 / 60.0) },
        // Density
        UnitSpec { id: "kg_m3", label: "Kilograms per Cubic Meter", symbol: "kg/m3", cat_id: "density", dim: DENS, scale: Linear(1.0) },
        UnitSpec { id: "g_cm3", label: "Grams per Cubic Centimeter", symbol: "g/cm3", cat_id: "density", dim: DENS, scale: Linear(1000.0) },
        UnitSpec { id: "g_mL", label: "Grams per Milliliter", symbol: "g/mL", cat_id: "density", dim: DENS, scale: Linear(1000.0) },
        UnitSpec { id: "lb_ft3", label: "Pounds per Cubic Foot", symbol: "lb/ft3", cat_id: "density", dim: DENS, scale: Linear(16.018_463_373_960_138) },
        UnitSpec { id: "lb_in3", label: "Pounds per Cubic Inch", symbol: "lb/in3", cat_id: "density", dim: DENS, scale: Linear(27_679.904_710_203_122) },
        UnitSpec { id: "lb_gal", label: "Pounds per Gallon (US)", symbol: "lb/gal", cat_id: "density", dim: DENS, scale: Linear(119.826_427_316_896_63) },
        // Mass flow
        UnitSpec { id: "kg_s", label: "Kilograms per Second", symbol: "kg/s", cat_id: "mass_flow", dim: MFLOW, scale: Linear(1.0) },
        UnitSpec { id: "kg_h", label: "Kilograms per Hour", symbol: "kg/h", cat_id: "mass_flow", dim: MFLOW, scale: Linear(1.0 / 3600.0) },
        UnitSpec { id: "g_s", label: "Grams per Second", symbol: "g/s", cat_id: "mass_flow", dim: MFLOW, scale: Linear(1e-3) },
        UnitSpec { id: "lb_s", label: "Pounds per Second", symbol: "lb/s", cat_id: "mass_flow", dim: MFLOW, scale: Linear(0.453_592_37) },
        UnitSpec { id: "lb_h", label: "Pounds per Hour", symbol: "lb/h", cat_id: "mass_flow", dim: MFLOW, scale: Linear(0.453_592_37 / 3600.0) },
        UnitSpec { id: "t_h", label: "Metric Tons per Hour", symbol: "t/h", cat_id: "mass_flow", dim: MFLOW, scale: Linear(1000.0 / 3600.0) },
        // Volumetric flow
        UnitSpec { id: "m3_s", label: "Cubic Meters per Second", symbol: "m3/s", cat_id: "volumetric_flow", dim: VFLOW, scale: Linear(1.0) },
        UnitSpec { id: "m3_h", label: "Cubic Meters per Hour", symbol: "m3/h", cat_id: "volumetric_flow", dim: VFLOW, scale: Linear(1.0 / 3600.0) },
        UnitSpec { id: "L_s", label: "Liters per Second", symbol: "L/s", cat_id: "volumetric_flow", dim: VFLOW, scale: Linear(1e-3) },
        UnitSpec { id: "L_min", label: "Liters per Minute", symbol: "L/min", cat_id: "volumetric_flow", dim: VFLOW, scale: Linear(1e-3 / 60.0) },
        UnitSpec { id: "gpm", label: "Gallons per Minute (US)", symbol: "GPM", cat_id: "volumetric_flow", dim: VFLOW, scale: Linear(0.003_785_411_784 / 60.0) },
        UnitSpec { id: "cfm", label: "Cubic Feet per Minute", symbol: "CFM", cat_id: "volumetric_flow", dim: VFLOW, scale: Linear(0.028_316_846_592 / 60.0) },
        UnitSpec { id: "bbl_day", label: "Barrels per Day", symbol: "bpd", cat_id: "volumetric_flow", dim: VFLOW, scale: Linear(0.158_987_294_928 / 86400.0) },
        // Viscosities & Surface tension
        UnitSpec { id: "Pa_s", label: "Pascal-Second", symbol: "Pa*s", cat_id: "dynamic_viscosity", dim: DVISC, scale: Linear(1.0) },
        UnitSpec { id: "mPa_s", label: "Millipascal-Second", symbol: "mPa*s", cat_id: "dynamic_viscosity", dim: DVISC, scale: Linear(1e-3) },
        UnitSpec { id: "P", label: "Poise", symbol: "P", cat_id: "dynamic_viscosity", dim: DVISC, scale: Linear(0.1) },
        UnitSpec { id: "cP", label: "Centipoise", symbol: "cP", cat_id: "dynamic_viscosity", dim: DVISC, scale: Linear(1e-3) },
        UnitSpec { id: "lbf_s_ft2", label: "Pound-Force Second per Sq Foot", symbol: "lbf*s/ft2", cat_id: "dynamic_viscosity", dim: DVISC, scale: Linear(47.880_258_980_335_84) },
        UnitSpec { id: "m2_s", label: "Square Meters per Second", symbol: "m2/s", cat_id: "kinematic_viscosity", dim: KVISC, scale: Linear(1.0) },
        UnitSpec { id: "mm2_s", label: "Square Millimeters per Second", symbol: "mm2/s", cat_id: "kinematic_viscosity", dim: KVISC, scale: Linear(1e-6) },
        UnitSpec { id: "St", label: "Stokes", symbol: "St", cat_id: "kinematic_viscosity", dim: KVISC, scale: Linear(1e-4) },
        UnitSpec { id: "cSt", label: "Centistokes", symbol: "cSt", cat_id: "kinematic_viscosity", dim: KVISC, scale: Linear(1e-6) },
        UnitSpec { id: "ft2_s", label: "Square Feet per Second", symbol: "ft2/s", cat_id: "kinematic_viscosity", dim: KVISC, scale: Linear(0.092_903_04) },
        UnitSpec { id: "N_m_st", label: "Newtons per Meter", symbol: "N/m", cat_id: "surface_tension", dim: STENS, scale: Linear(1.0) },
        UnitSpec { id: "mN_m", label: "Millinewtons per Meter", symbol: "mN/m", cat_id: "surface_tension", dim: STENS, scale: Linear(1e-3) },
        UnitSpec { id: "dyn_cm", label: "Dynes per Centimeter", symbol: "dyn/cm", cat_id: "surface_tension", dim: STENS, scale: Linear(1e-3) },
        UnitSpec { id: "lbf_in_st", label: "Pound-Force per Inch", symbol: "lbf/in", cat_id: "surface_tension", dim: STENS, scale: Linear(175.126_835_246_476_4) },
        // Thermal
        UnitSpec { id: "W_m_K", label: "Watts per Meter-Kelvin", symbol: "W/(m*K)", cat_id: "thermal_conductivity", dim: TCOND, scale: Linear(1.0) },
        UnitSpec { id: "BTU_hr_ft_F", label: "BTU per Hour-Foot-DegF", symbol: "BTU/(h*ft*F)", cat_id: "thermal_conductivity", dim: TCOND, scale: Linear(1.730_734_666) },
        UnitSpec { id: "cal_s_cm_C", label: "Calories per Sec-cm-DegC", symbol: "cal/(s*cm*C)", cat_id: "thermal_conductivity", dim: TCOND, scale: Linear(418.4) },
        UnitSpec { id: "W_m2_K", label: "Watts per Sq Meter-Kelvin", symbol: "W/(m2*K)", cat_id: "heat_transfer", dim: HTRANS, scale: Linear(1.0) },
        UnitSpec { id: "BTU_hr_ft2_F", label: "BTU per Hour-Sq Foot-DegF", symbol: "BTU/(h*ft2*F)", cat_id: "heat_transfer", dim: HTRANS, scale: Linear(5.678_263_341) },
        UnitSpec { id: "J_kg_K", label: "Joules per Kilogram-Kelvin", symbol: "J/(kg*K)", cat_id: "specific_heat", dim: SHEAT, scale: Linear(1.0) },
        UnitSpec { id: "kJ_kg_K", label: "Kilojoules per Kilogram-Kelvin", symbol: "kJ/(kg*K)", cat_id: "specific_heat", dim: SHEAT, scale: Linear(1000.0) },
        UnitSpec { id: "BTU_lb_F", label: "BTU per Pound-DegF", symbol: "BTU/(lb*F)", cat_id: "specific_heat", dim: SHEAT, scale: Linear(4186.8) },
        UnitSpec { id: "cal_g_C", label: "Calories per Gram-DegC", symbol: "cal/(g*C)", cat_id: "specific_heat", dim: SHEAT, scale: Linear(4184.0) },
        // Fuel economy (special reciprocal/direct within fuel_economy)
        UnitSpec { id: "mpg", label: "Miles per Gallon (US)", symbol: "mpg", cat_id: "fuel_economy", dim: FUEL, scale: ReciprocalFuel(235.214583) },
        UnitSpec { id: "km_L", label: "Kilometers per Liter", symbol: "km/L", cat_id: "fuel_economy", dim: FUEL, scale: ReciprocalFuel(100.0) },
        UnitSpec { id: "L_100km", label: "Liters per 100 km", symbol: "L/100km", cat_id: "fuel_economy", dim: FUEL, scale: Linear(1.0) },
        // Digital storage (base bit)
        UnitSpec { id: "bit", label: "Bit", symbol: "b", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(1.0) },
        UnitSpec { id: "byte", label: "Byte", symbol: "B", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8.0) },
        UnitSpec { id: "kbit", label: "Kilobit (SI)", symbol: "kbit", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8e3 / 8.0) },
        UnitSpec { id: "kB", label: "Kilobyte (SI)", symbol: "kB", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8e3) },
        UnitSpec { id: "KiB", label: "Kibibyte (IEC)", symbol: "KiB", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8.0 * 1024.0) },
        UnitSpec { id: "Mbit", label: "Megabit (SI)", symbol: "Mbit", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(1e6) },
        UnitSpec { id: "MB", label: "Megabyte (SI)", symbol: "MB", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8e6) },
        UnitSpec { id: "MiB", label: "Mebibyte (IEC)", symbol: "MiB", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8.0 * 1_048_576.0) },
        UnitSpec { id: "Gbit", label: "Gigabit (SI)", symbol: "Gbit", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(1e9) },
        UnitSpec { id: "GB", label: "Gigabyte (SI)", symbol: "GB", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8e9) },
        UnitSpec { id: "GiB", label: "Gibibyte (IEC)", symbol: "GiB", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8.0 * 1_073_741_824.0) },
        UnitSpec { id: "Tbit", label: "Terabit (SI)", symbol: "Tbit", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(1e12) },
        UnitSpec { id: "TB", label: "Terabyte (SI)", symbol: "TB", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8e12) },
        UnitSpec { id: "TiB", label: "Tebibyte (IEC)", symbol: "TiB", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8.0 * 1_099_511_627_776.0) },
        UnitSpec { id: "PB", label: "Petabyte (SI)", symbol: "PB", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8e15) },
        UnitSpec { id: "PiB", label: "Pebibyte (IEC)", symbol: "PiB", cat_id: "digital_storage", dim: DATA_DIM, scale: Linear(8.0 * 1_125_899_906_842_624.0) },
        // Data rate
        UnitSpec { id: "bps", label: "Bits per Second", symbol: "bps", cat_id: "data_transfer", dim: DRATE, scale: Linear(1.0) },
        UnitSpec { id: "kbps", label: "Kilobits per Second", symbol: "kbps", cat_id: "data_transfer", dim: DRATE, scale: Linear(1e3) },
        UnitSpec { id: "Mbps", label: "Megabits per Second", symbol: "Mbps", cat_id: "data_transfer", dim: DRATE, scale: Linear(1e6) },
        UnitSpec { id: "Gbps", label: "Gigabits per Second", symbol: "Gbps", cat_id: "data_transfer", dim: DRATE, scale: Linear(1e9) },
        UnitSpec { id: "B_s", label: "Bytes per Second", symbol: "B/s", cat_id: "data_transfer", dim: DRATE, scale: Linear(8.0) },
        UnitSpec { id: "kB_s", label: "Kilobytes per Second", symbol: "kB/s", cat_id: "data_transfer", dim: DRATE, scale: Linear(8e3) },
        UnitSpec { id: "KiB_s", label: "Kibibytes per Second", symbol: "KiB/s", cat_id: "data_transfer", dim: DRATE, scale: Linear(8.0 * 1024.0) },
        UnitSpec { id: "MB_s", label: "Megabytes per Second", symbol: "MB/s", cat_id: "data_transfer", dim: DRATE, scale: Linear(8e6) },
        UnitSpec { id: "MiB_s", label: "Mebibytes per Second", symbol: "MiB/s", cat_id: "data_transfer", dim: DRATE, scale: Linear(8.0 * 1_048_576.0) },
        UnitSpec { id: "GB_s", label: "Gigabytes per Second", symbol: "GB/s", cat_id: "data_transfer", dim: DRATE, scale: Linear(8e9) },
        // EM VCR
        UnitSpec { id: "V", label: "Volt", symbol: "V", cat_id: "electromagnetism_vcr", dim: VOLT, scale: Linear(1.0) },
        UnitSpec { id: "mV", label: "Millivolt", symbol: "mV", cat_id: "electromagnetism_vcr", dim: VOLT, scale: Linear(1e-3) },
        UnitSpec { id: "kV", label: "Kilovolt", symbol: "kV", cat_id: "electromagnetism_vcr", dim: VOLT, scale: Linear(1e3) },
        UnitSpec { id: "A", label: "Ampere", symbol: "A", cat_id: "electromagnetism_vcr", dim: CURR, scale: Linear(1.0) },
        UnitSpec { id: "mA", label: "Milliampere", symbol: "mA", cat_id: "electromagnetism_vcr", dim: CURR, scale: Linear(1e-3) },
        UnitSpec { id: "uA", label: "Microampere", symbol: "uA", cat_id: "electromagnetism_vcr", dim: CURR, scale: Linear(1e-6) },
        UnitSpec { id: "kA", label: "Kiloampere", symbol: "kA", cat_id: "electromagnetism_vcr", dim: CURR, scale: Linear(1e3) },
        UnitSpec { id: "ohm", label: "Ohm", symbol: "Ohm", cat_id: "electromagnetism_vcr", dim: OHM_RES, scale: Linear(1.0) },
        UnitSpec { id: "kohm", label: "Kiloohm", symbol: "kOhm", cat_id: "electromagnetism_vcr", dim: OHM_RES, scale: Linear(1e3) },
        UnitSpec { id: "Mohm", label: "Megaohm", symbol: "MOhm", cat_id: "electromagnetism_vcr", dim: OHM_RES, scale: Linear(1e6) },
        UnitSpec { id: "S", label: "Siemens", symbol: "S", cat_id: "electromagnetism_vcr", dim: COND, scale: Linear(1.0) },
        // Capacitance / Charge
        UnitSpec { id: "F", label: "Farad", symbol: "F", cat_id: "capacitance_charge", dim: CAP, scale: Linear(1.0) },
        UnitSpec { id: "uF", label: "Microfarad", symbol: "uF", cat_id: "capacitance_charge", dim: CAP, scale: Linear(1e-6) },
        UnitSpec { id: "nF", label: "Nanofarad", symbol: "nF", cat_id: "capacitance_charge", dim: CAP, scale: Linear(1e-9) },
        UnitSpec { id: "pF", label: "Picofarad", symbol: "pF", cat_id: "capacitance_charge", dim: CAP, scale: Linear(1e-12) },
        UnitSpec { id: "H", label: "Henry", symbol: "H", cat_id: "capacitance_charge", dim: IND, scale: Linear(1.0) },
        UnitSpec { id: "mH", label: "Millihenry", symbol: "mH", cat_id: "capacitance_charge", dim: IND, scale: Linear(1e-3) },
        UnitSpec { id: "uH", label: "Microhenry", symbol: "uH", cat_id: "capacitance_charge", dim: IND, scale: Linear(1e-6) },
        UnitSpec { id: "C", label: "Coulomb", symbol: "C", cat_id: "capacitance_charge", dim: CHG, scale: Linear(1.0) },
        UnitSpec { id: "Ah", label: "Ampere-Hour", symbol: "Ah", cat_id: "capacitance_charge", dim: CHG, scale: Linear(3600.0) },
        UnitSpec { id: "mAh", label: "Milliampere-Hour", symbol: "mAh", cat_id: "capacitance_charge", dim: CHG, scale: Linear(3.6) },
        // Radiation & Optics
        UnitSpec { id: "T", label: "Tesla", symbol: "T", cat_id: "radiation_optics", dim: MAGF, scale: Linear(1.0) },
        UnitSpec { id: "gauss", label: "Gauss", symbol: "G", cat_id: "radiation_optics", dim: MAGF, scale: Linear(1e-4) },
        UnitSpec { id: "lx", label: "Lux", symbol: "lx", cat_id: "radiation_optics", dim: LUX, scale: Linear(1.0) },
        UnitSpec { id: "lm", label: "Lumen", symbol: "lm", cat_id: "radiation_optics", dim: CAND, scale: Linear(1.0) },
        UnitSpec { id: "cd", label: "Candela", symbol: "cd", cat_id: "radiation_optics", dim: CAND, scale: Linear(1.0) },
        UnitSpec { id: "Bq", label: "Becquerel", symbol: "Bq", cat_id: "radiation_optics", dim: FREQ, scale: Linear(1.0) },
        UnitSpec { id: "Ci", label: "Curie", symbol: "Ci", cat_id: "radiation_optics", dim: FREQ, scale: Linear(3.7e10) },
        UnitSpec { id: "Gy", label: "Gray", symbol: "Gy", cat_id: "radiation_optics", dim: DOSE, scale: Linear(1.0) },
        UnitSpec { id: "Sv", label: "Sievert", symbol: "Sv", cat_id: "radiation_optics", dim: DOSE, scale: Linear(1.0) },
    ];

    let mut by_key = HashMap::with_capacity(unit_defs.len() * 4);
    for (idx, unit_spec) in unit_defs.iter().enumerate() {
        by_key.insert(unit_spec.id.to_string(), idx);
        by_key.entry(unit_spec.id.to_ascii_lowercase()).or_insert(idx);
        by_key.entry(unit_spec.symbol.to_string()).or_insert(idx);
        by_key.entry(unit_spec.symbol.to_ascii_lowercase()).or_insert(idx);
    }
    let aliases = [
        ("meter", "m"), ("meters", "m"), ("kilometer", "km"), ("kilometers", "km"),
        ("centimeter", "cm"), ("millimeter", "mm"), ("inch", "in"), ("inches", "in"),
        ("foot", "ft"), ("feet", "ft"), ("yard", "yd"), ("mile", "mi"),
        ("liter", "L"), ("l", "L"), ("milliliter", "mL"), ("ml", "mL"), ("gallon", "gal"),
        ("kilogram", "kg"), ("gram", "g"), ("pound", "lb"), ("ounce", "oz"),
        ("second", "s"), ("sec", "s"), ("minute", "min"), ("hour", "hr"), ("h", "hr"),
        ("celsius", "degC"), ("fahrenheit", "degF"), ("kelvin", "kelvin"), ("K", "kelvin"),
        ("newton", "N"), ("pascal", "Pa"), ("joule", "J"), ("watt", "W"),
        ("degree", "deg"), ("degrees", "deg"), ("radian", "rad"), ("hertz", "Hz"),
        ("kilobyte", "kB"), ("megabyte", "MB"), ("gigabyte", "GB"), ("terabyte", "TB"),
        ("kibibyte", "KiB"), ("mebibyte", "MiB"), ("gibibyte", "GiB"), ("tebibyte", "TiB"),
        ("mile / gallon", "mpg"), ("L / 100 km", "L_100km"),
    ];
    for (alias, target) in aliases {
        if let Some(&idx) = by_key.get(target) {
            by_key.insert(alias.to_string(), idx);
            by_key.entry(alias.to_ascii_lowercase()).or_insert(idx);
        }
    }
    UnitRegistry { units: unit_defs, by_key }
}

static REGISTRY: OnceLock<UnitRegistry> = OnceLock::new();

fn registry() -> &'static UnitRegistry {
    REGISTRY.get_or_init(build_registry)
}

fn lookup_unit(raw_unit: &str) -> CoreResult<&'static UnitSpec> {
    let trimmed = raw_unit.trim();
    let unit_reg = registry();
    if let Some(&idx) = unit_reg.by_key.get(trimmed) {
        return Ok(&unit_reg.units[idx]);
    }
    if let Some(&idx) = unit_reg.by_key.get(&trimmed.to_ascii_lowercase()) {
        return Ok(&unit_reg.units[idx]);
    }
    Err(CoreError::InvalidInput(format!("Unknown unit '{trimmed}'")))
}

fn to_kelvin(temp_val: f64, scale: ScaleKind) -> CoreResult<f64> {
    match scale {
        ScaleKind::TempC => Ok(temp_val + 273.15),
        ScaleKind::TempF => Ok((temp_val - 32.0) * (5.0 / 9.0) + 273.15),
        ScaleKind::TempK => Ok(temp_val),
        ScaleKind::TempR => Ok(temp_val * (5.0 / 9.0)),
        _ => Err(CoreError::InvalidInput("Not a temperature scale".into())),
    }
}

fn from_kelvin(kelvin: f64, scale: ScaleKind) -> CoreResult<f64> {
    match scale {
        ScaleKind::TempC => Ok(kelvin - 273.15),
        ScaleKind::TempF => Ok((kelvin - 273.15) * (9.0 / 5.0) + 32.0),
        ScaleKind::TempK => Ok(kelvin),
        ScaleKind::TempR => Ok(kelvin * (9.0 / 5.0)),
        _ => Err(CoreError::InvalidInput("Not a temperature scale".into())),
    }
}

/// Format numeric value using `standard`, `scientific`, `engineering`, or `fixed` mode.
pub fn format_magnitude(num_val: f64, mode: &str, sig_figs: usize) -> String {
    if num_val == 0.0 || !num_val.is_finite() {
        return "0".to_string();
    }
    let digits = sig_figs.clamp(1, 14);
    let abs_val = num_val.abs();
    match mode {
        "scientific" => format!("{num_val:.prec$e}", prec = digits.saturating_sub(1).max(1)),
        "fixed" => format!("{num_val:.prec$}", prec = digits.min(10)),
        "engineering" => {
            let exp_pow = abs_val.log10().floor() as i32;
            let eng_exp = exp_pow.div_euclid(3) * 3;
            let mantissa = num_val / 10f64.powi(eng_exp);
            format!("{mantissa:.prec$}e{eng_exp:+}", prec = digits.saturating_sub(1).max(1))
        }
        _ => {
            if (0.0001..1_000_000.0).contains(&abs_val) {
                let formatted_num = format!("{num_val:.prec$}", prec = digits);
                if formatted_num.contains('.') {
                    let trimmed = formatted_num.trim_end_matches('0').trim_end_matches('.');
                    return trimmed.to_string();
                }
                formatted_num
            } else {
                format!("{num_val:.prec$e}", prec = digits.saturating_sub(1).max(1))
            }
        }
    }
}

/// Convert scalar value from `from_unit` to `to_unit` cleanly with dimensional validation.
pub fn convert_unit_value(
    value: f64,
    from_unit: &str,
    to_unit: &str,
    fmt_mode: &str,
    sig_figs: usize,
) -> CoreResult<Value> {
    let src_spec = lookup_unit(from_unit)?;
    let dst_spec = lookup_unit(to_unit)?;

    if src_spec.cat_id == "fuel_economy" && dst_spec.cat_id == "fuel_economy" {
        let liters_per_100 = match src_spec.scale {
            ScaleKind::Linear(factor) => value * factor,
            ScaleKind::ReciprocalFuel(coeff) => if value != 0.0 { coeff / value } else { 0.0 },
            _ => value,
        };
        let converted_val = match dst_spec.scale {
            ScaleKind::Linear(factor) => liters_per_100 / factor,
            ScaleKind::ReciprocalFuel(coeff) => if liters_per_100 != 0.0 { coeff / liters_per_100 } else { 0.0 },
            _ => liters_per_100,
        };
        let formatted = format_magnitude(converted_val, fmt_mode, sig_figs);
        return Ok(json!({
            "result": converted_val,
            "formatted": formatted,
            "formula_str": format!("{value} {from_unit} = {formatted} {to_unit}"),
            "dimensionality": "fuel_economy",
            "si_base": "m^3 / m",
        }));
    }

    if src_spec.dim != dst_spec.dim || (src_spec.cat_id == "fuel_economy") != (dst_spec.cat_id == "fuel_economy") {
        return Err(CoreError::InvalidInput(format!(
            "Cannot convert incompatible dimensions: '{}' ({}) -> '{}' ({})",
            from_unit,
            src_spec.dim.label(),
            to_unit,
            dst_spec.dim.label()
        )));
    }

    let converted_val = match (src_spec.scale, dst_spec.scale) {
        (ScaleKind::Linear(src_scale), ScaleKind::Linear(dst_scale)) => value * (src_scale / dst_scale),
        (src_scale, dst_scale) if matches!(src_scale, ScaleKind::TempC | ScaleKind::TempF | ScaleKind::TempK | ScaleKind::TempR) => {
            from_kelvin(to_kelvin(value, src_scale)?, dst_scale)?
        }
        _ => return Err(CoreError::InvalidInput("Incompatible unit scales".into())),
    };

    let formatted = format_magnitude(converted_val, fmt_mode, sig_figs);
    Ok(json!({
        "result": converted_val,
        "formatted": formatted,
        "formula_str": format!("{value} {from_unit} = {formatted} {to_unit}"),
        "dimensionality": src_spec.dim.label(),
        "si_base": src_spec.dim.si_base(),
    }))
}

fn eval_unit_term(term: &str) -> CoreResult<(f64, DimVec)> {
    let trimmed = term.trim();
    if trimmed.is_empty() {
        return Ok((1.0, DimVec::default()));
    }
    let words: Vec<&str> = trimmed.split_whitespace().collect();
    if words.len() > 1 {
        let mut total_mag = 1.0f64;
        let mut total_dim = DimVec::default();
        for word_tok in words {
            let (word_mag, word_dim) = eval_unit_term(word_tok)?;
            total_mag *= word_mag;
            total_dim = total_dim.mul(word_dim);
        }
        return Ok((total_mag, total_dim));
    }
    let mut parts = trimmed.split('^');
    let base_raw = parts.next().unwrap_or("").trim();
    let exp_val = match parts.next() {
        Some(exp_tok) => exp_tok.trim().parse::<i8>().map_err(|_| CoreError::InvalidInput(format!("Invalid exponent in '{term}'")))?,
        None => 1,
    };
    if let Ok(parsed_base) = base_raw.parse::<f64>() {
        return Ok((parsed_base.powi(exp_val as i32), DimVec::default()));
    }
    let unit_spec = lookup_unit(base_raw)?;
    let ScaleKind::Linear(scale) = unit_spec.scale else {
        return Err(CoreError::InvalidInput(format!("Affine unit '{base_raw}' cannot be used in compound product/quotient")));
    };
    Ok((scale.powi(exp_val as i32), unit_spec.dim.pow(exp_val)))
}

fn eval_unit_side(expr: &str) -> CoreResult<(f64, DimVec)> {
    let mut side_mag = 1.0f64;
    let mut side_dim = DimVec::default();
    let normalized = expr.replace("**", "^").replace(" per ", " / ");
    for token in normalized.split('*') {
        let trimmed = token.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut div_iter = trimmed.split('/');
        let first = div_iter.next().unwrap_or("").trim();
        if !first.is_empty() {
            let (term_mag, term_dim) = eval_unit_term(first)?;
            side_mag *= term_mag;
            side_dim = side_dim.mul(term_dim);
        }
        for denom in div_iter {
            let (term_mag, term_dim) = eval_unit_term(denom.trim())?;
            if term_mag == 0.0 {
                return Err(CoreError::InvalidInput("Division by zero in unit expression".into()));
            }
            side_mag /= term_mag;
            side_dim = side_dim.div(term_dim);
        }
    }
    Ok((side_mag, side_dim))
}

/// Evaluate compound expression like `"10 km / 2 h"` optionally into `target_unit`.
pub fn convert_expression(
    expression: &str,
    target_unit: &str,
    fmt_mode: &str,
    sig_figs: usize,
) -> CoreResult<Value> {
    let cleaned = expression.replace("**", "^").replace(" per ", " / ");
    let pieces: Vec<&str> = cleaned.split_whitespace().collect();
    if pieces.is_empty() {
        return Err(CoreError::InvalidInput("Unit expression is empty".into()));
    }
    let mut magnitude = 1.0f64;
    let mut unit_tokens = Vec::new();
    for (idx, token) in pieces.iter().enumerate() {
        if idx == 0 {
            if let Ok(parsed_num) = token.parse::<f64>() {
                magnitude = parsed_num;
                continue;
            }
        }
        unit_tokens.push(*token);
    }
    let expr_body = unit_tokens.join(" ");
    let (si_scale, expr_dim) = if expr_body.trim().is_empty() {
        (1.0, DimVec::default())
    } else {
        eval_unit_side(&expr_body)?
    };
    let si_val = magnitude * si_scale;

    let (converted_res, unit_str) = if target_unit.trim().is_empty() {
        (si_val, expr_dim.si_base())
    } else {
        let (target_scale, target_dim) = eval_unit_side(target_unit)?;
        if target_dim != expr_dim {
            return Err(CoreError::InvalidInput(format!(
                "Incompatible expression dimension ({}) for target '{}' ({})",
                expr_dim.label(),
                target_unit,
                target_dim.label()
            )));
        }
        (si_val / target_scale, target_unit.trim().to_string())
    };
    let formatted_mag = format_magnitude(converted_res, fmt_mode, sig_figs);
    Ok(json!({
        "result": converted_res,
        "unit": unit_str,
        "formatted": format!("{formatted_mag} {unit_str}"),
        "dimensionality": expr_dim.label(),
        "si_base": expr_dim.si_base(),
    }))
}

/// Build the full cached unit catalog with all 30 scientific categories and 20 SI/IEC prefixes.
pub fn get_unit_catalog() -> Value {
    let unit_reg = registry();
    let category_entries: Vec<Value> = CATEGORIES
        .iter()
        .map(|category| {
            let units: Vec<Value> = unit_reg
                .units
                .iter()
                .filter(|unit_def| unit_def.cat_id == category.id)
                .map(|unit_def| {
                    json!({
                        "id": unit_def.id,
                        "label": unit_def.label,
                        "symbol": unit_def.symbol,
                        "expr": unit_def.id,
                        "dimensionality": unit_def.dim.label(),
                    })
                })
                .collect();
            json!({
                "id": category.id,
                "name": category.name,
                "description": category.description,
                "unit_count": units.len(),
                "units": units,
            })
        })
        .collect();

    let prefixes = json!([
        {"name": "yocto", "symbol": "y", "factor": "1e-24"},
        {"name": "zepto", "symbol": "z", "factor": "1e-21"},
        {"name": "atto", "symbol": "a", "factor": "1e-18"},
        {"name": "femto", "symbol": "f", "factor": "1e-15"},
        {"name": "pico", "symbol": "p", "factor": "1e-12"},
        {"name": "nano", "symbol": "n", "factor": "1e-9"},
        {"name": "micro", "symbol": "u", "factor": "1e-6"},
        {"name": "milli", "symbol": "m", "factor": "1e-3"},
        {"name": "centi", "symbol": "c", "factor": "1e-2"},
        {"name": "deci", "symbol": "d", "factor": "1e-1"},
        {"name": "kilo", "symbol": "k", "factor": "1e3"},
        {"name": "mega", "symbol": "M", "factor": "1e6"},
        {"name": "giga", "symbol": "G", "factor": "1e9"},
        {"name": "tera", "symbol": "T", "factor": "1e12"},
        {"name": "peta", "symbol": "P", "factor": "1e15"},
        {"name": "exa", "symbol": "E", "factor": "1e18"},
        {"name": "kibi", "symbol": "Ki", "factor": "1024"},
        {"name": "mebi", "symbol": "Mi", "factor": "1048576"},
        {"name": "gibi", "symbol": "Gi", "factor": "1073741824"},
        {"name": "tebi", "symbol": "Ti", "factor": "1099511627776"},
    ]);

    json!({
        "ok": true,
        "categories": category_entries,
        "prefixes": prefixes,
    })
}

/// Handle unit converter API methods.
pub fn handle_units_method(method: &str, params: &Value) -> CoreResult<Option<Value>> {
    let response = match method {
        "units_catalog" => get_unit_catalog(),
        "units_convert" => {
            let from_unit = req_str(params, "from_unit")?;
            let to_unit = req_str(params, "to_unit")?;
            let input_val = params.get("value").and_then(Value::as_f64).unwrap_or(1.0);
            let mode = params
                .get("format_mode")
                .or_else(|| params.get("fmt_mode"))
                .and_then(Value::as_str)
                .unwrap_or("standard");
            let sig_figs = params.get("sig_figs").and_then(Value::as_u64).unwrap_or(7) as usize;
            let mut payload_obj = convert_unit_value(input_val, from_unit, to_unit, mode, sig_figs)?;
            if let Some(obj_map) = payload_obj.as_object_mut() {
                obj_map.insert("ok".into(), Value::Bool(true));
            }
            payload_obj
        }
        "units_compatible_table" => {
            let from_unit = req_str(params, "from_unit")?;
            let src_spec = lookup_unit(from_unit)?;
            let input_val = params.get("value").and_then(Value::as_f64).unwrap_or(1.0);
            let cat_filter = params.get("category_id").and_then(Value::as_str).unwrap_or("");
            let mode = params
                .get("format_mode")
                .or_else(|| params.get("fmt_mode"))
                .and_then(Value::as_str)
                .unwrap_or("standard");
            let sig_figs = params.get("sig_figs").and_then(Value::as_u64).unwrap_or(7) as usize;
            let unit_reg = registry();
            let mut compatible_items = Vec::new();
            for unit_item in &unit_reg.units {
                let match_cat = if cat_filter.is_empty() {
                    unit_item.dim == src_spec.dim && (unit_item.cat_id == "fuel_economy") == (src_spec.cat_id == "fuel_economy")
                } else {
                    unit_item.cat_id == cat_filter && unit_item.dim == src_spec.dim
                };
                if !match_cat {
                    continue;
                }
                if let Ok(converted) = convert_unit_value(input_val, from_unit, unit_item.id, mode, sig_figs) {
                    compatible_items.push(json!({
                        "id": unit_item.id,
                        "label": unit_item.label,
                        "symbol": unit_item.symbol,
                        "result": converted["result"],
                        "formatted": converted["formatted"],
                        "formula_str": converted["formula_str"],
                        "dimensionality": converted["dimensionality"],
                    }));
                }
            }
            json!({ "ok": true, "items": compatible_items, "count": compatible_items.len() })
        }
        "units_expression" => {
            let expr = req_str(params, "expression")?;
            let target = params.get("target_unit").and_then(Value::as_str).unwrap_or("");
            let mode = params
                .get("format_mode")
                .or_else(|| params.get("fmt_mode"))
                .and_then(Value::as_str)
                .unwrap_or("standard");
            let sig_figs = params.get("sig_figs").and_then(Value::as_u64).unwrap_or(7) as usize;
            let mut payload_obj = convert_expression(expr, target, mode, sig_figs)?;
            if let Some(obj_map) = payload_obj.as_object_mut() {
                obj_map.insert("ok".into(), Value::Bool(true));
            }
            payload_obj
        }
        _ => return Ok(None),
    };
    Ok(Some(response))
}
