//! Optional Rust high-throughput simulator for the content-world audit tooling.
//!
//! Test/QA tooling only (not reverse-engineering toolchain). It mirrors the generic Node audit
//! simulation policy (`tools/audit-lib/sim.mjs`) and `web/core/engine/engine-core.js` semantics
//! bit-for-bit for base-mechanics worlds (magic, xiuxian, or any payload using the default engine);
//! `tools/test_audit_sim_rs.mjs` locks that with fixed-seed differential fixtures.

pub mod engine;
pub mod fixture;
pub mod json;
pub mod rng;
pub mod sim;

use crate::json::Json;

/// Extract a merged world payload from either a plain JSON file or a generated
/// `web/data/<world>.js` assignment (`window.__WORLD_<ID>__={...};`).
pub fn extract_payload_json(text: &str) -> Result<&str, String> {
    let trimmed = text.trim_start_matches('\u{feff}').trim();
    if trimmed.starts_with('{') {
        return Ok(trimmed);
    }
    if trimmed.starts_with("window.__WORLDS__") {
        return Err("input is the world registry (window.__WORLDS__), not a world payload".to_string());
    }
    let rest = trimmed
        .strip_prefix("window.__WORLD_")
        .ok_or_else(|| "input is neither JSON nor `window.__WORLD_<ID>__=...;`".to_string())?;
    let eq = rest.find('=').ok_or_else(|| "missing '=' after window.__WORLD_<ID>__".to_string())?;
    let body = rest[eq + 1..].trim();
    let body = body.strip_suffix(';').unwrap_or(body).trim();
    Ok(body)
}

pub fn parse_payload(text: &str) -> Result<Json, String> {
    let body = extract_payload_json(text)?;
    json::parse(body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_world_js_assignments() {
        let js = "\u{feff}window.__WORLD_MAGIC__={\"events\":{}};\n";
        assert_eq!(extract_payload_json(js).unwrap(), "{\"events\":{}}");
        let xiuxian = "window.__WORLD_XIUXIAN__={\"events\":{}};\n";
        assert_eq!(extract_payload_json(xiuxian).unwrap(), "{\"events\":{}}");
        assert_eq!(extract_payload_json(" {\"events\":{}} ").unwrap(), "{\"events\":{}}");
        assert!(extract_payload_json("var x = 1;").is_err());
        assert!(extract_payload_json("window.__WORLDS__={};").is_err());
    }
}
