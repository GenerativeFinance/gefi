//! JSON Schema is the wire authority. Validate before typed deserialization.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::sync::OnceLock;

pub const VERSION: &str = "gefi.contracts.v1";
const SCHEMA: &str = include_str!("../../../contracts/v1/service.schema.json");
static VALIDATORS: OnceLock<std::collections::HashMap<String, jsonschema::Validator>> =
    OnceLock::new();

pub fn validate(name: &str, value: &Value) -> Result<(), String> {
    let validators = VALIDATORS.get_or_init(|| {
        let schema: Value = serde_json::from_str(SCHEMA).expect("compiled schema JSON");
        schema["$defs"]
            .as_object()
            .expect("definitions")
            .keys()
            .map(|key| {
                let mut root = schema.clone();
                root["$ref"] = Value::String(format!("#/$defs/{key}"));
                (
                    key.clone(),
                    jsonschema::validator_for(&root).expect("compiled schema"),
                )
            })
            .collect()
    });
    validators
        .get(name)
        .ok_or("unknown contract")?
        .validate(value)
        .map_err(|e| e.to_string())
}

// JSON Schema integer means a mathematical integer; 3.0 is equivalent to 3.
fn integer_u32<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<u32, D::Error> {
    let value = Value::deserialize(deserializer)?;
    let n = value
        .as_f64()
        .ok_or_else(|| serde::de::Error::custom("expected integer"))?;
    if !n.is_finite() || n.fract() != 0.0 || n < 0.0 || n > u32::MAX as f64 {
        return Err(serde::de::Error::custom("integer out of range"));
    }
    Ok(n as u32)
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClientVerifyRequest {
    pub schema_version: String,
    pub public_inputs_hash: String,
    pub proof_uri: String,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AggregationVerifyRequest {
    pub schema_version: String,
    pub round_id: String,
    pub aggregate_commitment: String,
    #[serde(deserialize_with = "integer_u32")]
    pub cohort_size: u32,
    #[serde(deserialize_with = "integer_u32")]
    pub min_cohort_size: u32,
    pub model_version_hash: String,
    pub proof_uri: String,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VerifyResult {
    pub schema_version: String,
    pub verified: bool,
    pub prover: String,
    pub proof_uri: String,
    pub detail: String,
}

pub fn canonical_statement_bytes(value: &Value) -> Result<Vec<u8>, String> {
    validate("PublicStatement", value)?;
    let signed = |v: &Value| {
        v.as_str()
            .ok_or("expected decimal string")?
            .parse::<i64>()
            .map_err(|e| e.to_string())
    };
    let mut out = b"FZKNUM01".to_vec();
    out.extend(1u16.to_le_bytes());
    out.extend(3u16.to_le_bytes());
    out.extend(16u32.to_le_bytes());
    out.extend(signed(&value["weight"])?.to_le_bytes());
    for c in value["clients"].as_array().ok_or("expected clients")? {
        out.extend(signed(&c["x"])?.to_le_bytes());
        out.extend(signed(&c["y"])?.to_le_bytes());
        out.extend((c["count"].as_f64().ok_or("expected count")? as u32).to_le_bytes());
    }
    out.extend(signed(&value["output"])?.to_le_bytes());
    Ok(out)
}
pub fn canonical_statement_digest(value: &Value) -> Result<String, String> {
    let mut h = Sha256::new();
    h.update(b"gefi/statement/v1\0");
    h.update(canonical_statement_bytes(value)?);
    Ok(hex::encode(h.finalize()))
}
pub fn round_even_i64(numerator: &str, denominator: &str) -> Result<String, String> {
    fn canonical(x: &str) -> Result<i128, String> {
        let n = x.parse::<i128>().map_err(|e| e.to_string())?;
        if n.to_string() != x {
            return Err("invalid rational encoding".into());
        }
        Ok(n)
    }
    let n = canonical(numerator)?;
    let d = canonical(denominator)?;
    if d <= 0 || d > i64::MAX as i128 {
        return Err("denominator out of range".into());
    }
    let mut q = n.div_euclid(d);
    let r = n.rem_euclid(d);
    if 2 * r > d || (2 * r == d && q % 2 != 0) {
        q = q.checked_add(1).ok_or("rounding overflow")?;
    }
    Ok(i64::try_from(q).map_err(|e| e.to_string())?.to_string())
}

/// Bounded scale-16 rational export; enforce real [-2,2] before rounding.
pub fn quantize_fzknum(numerator: &str, denominator: &str) -> Result<String, String> {
    validate("Int64", &Value::String(numerator.into()))?;
    validate("Int64", &Value::String(denominator.into()))?;
    let n = numerator.parse::<i128>().map_err(|e| e.to_string())?;
    let d = denominator.parse::<i128>().map_err(|e| e.to_string())?;
    if d <= 0 || n < -2 * d || n > 2 * d {
        return Err("fzknum input out of range".into());
    }
    round_even_i64(&(16 * n).to_string(), denominator)
}
