//! Optional Rust high-throughput simulator for the magic-world audit tool.
//!
//! Test/QA tooling only (not reverse-engineering toolchain). It mirrors the Node audit v3
//! unified-policy simulation and `web/core/engine/engine-core.js` semantics bit-for-bit;
//! `tools/test_audit_sim_rs.mjs` locks that with fixed-seed differential fixtures.

pub mod engine;
pub mod fixture;
pub mod json;
pub mod rng;
pub mod sim;

use crate::json::Json;

/// Extract the merged magic payload from either a plain JSON file or `web/data/magic.js`
/// (`window.__WORLD_MAGIC__={...};`).
pub fn extract_payload_json(text: &str) -> Result<&str, String> {
    let trimmed = text.trim_start_matches('\u{feff}').trim();
    if trimmed.starts_with('{') {
        return Ok(trimmed);
    }
    let rest = trimmed
        .strip_prefix("window.__WORLD_MAGIC__")
        .ok_or_else(|| "input is neither JSON nor `window.__WORLD_MAGIC__=...;`".to_string())?;
    let eq = rest.find('=').ok_or_else(|| "missing '=' after window.__WORLD_MAGIC__".to_string())?;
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
    fn extracts_magic_js_assignment() {
        let js = "\u{feff}window.__WORLD_MAGIC__={\"events\":{}};\n";
        assert_eq!(extract_payload_json(js).unwrap(), "{\"events\":{}}");
        assert_eq!(extract_payload_json(" {\"events\":{}} ").unwrap(), "{\"events\":{}}");
        assert!(extract_payload_json("var x = 1;").is_err());
    }
}
