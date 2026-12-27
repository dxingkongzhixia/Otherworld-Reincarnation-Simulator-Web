//! Integration tests: every committed fixture must match the Node-engine-derived `expected` block
//! (histories, years, final state, simulation metrics, extras).

use audit_sim_rs::engine::{Variant, World};
use audit_sim_rs::fixture::{fixture_files, parse_fixture, run_fixture};
use audit_sim_rs::json::Json;
use audit_sim_rs::sim::Mode;
use std::fs;
use std::path::PathBuf;

fn repo_magic_js() -> PathBuf {
    if let Ok(p) = std::env::var("ISEKAI_MAGIC_JS") {
        return PathBuf::from(p);
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("web").join("data").join("magic.js")
}

fn load_world() -> World {
    let path = repo_magic_js();
    let text = fs::read_to_string(&path).unwrap_or_else(|e| panic!("cannot read {}: {}", path.display(), e));
    let payload = audit_sim_rs::parse_payload(&text).expect("magic payload parse");
    World::from_payload(&payload).expect("magic world")
}

#[test]
fn fixtures_match_node_engine_expectations() {
    let world = load_world();
    assert!(world.events.len() > 6000, "merged magic world should have >6000 events, got {}", world.events.len());
    assert_eq!(world.roots.len(), 160, "magic world roots");

    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures");
    let files = fixture_files(&dir).expect("fixture files");
    assert!(files.len() >= 5, "expected at least 5 fixtures, got {}", files.len());
    let mut total_lives = 0usize;
    for file in files {
        let text = fs::read_to_string(&file).expect("read fixture");
        let fx = parse_fixture(&text).unwrap_or_else(|e| panic!("{}: {}", file.display(), e));
        let out = run_fixture(&world, &fx);
        let checked = out.get("expectedChecked").and_then(|v| match v {
            Json::Bool(b) => Some(*b),
            _ => None,
        });
        assert_eq!(checked, Some(true), "fixture {} must carry an expected block", fx.name);
        let ok = out.get("expectedOk").and_then(|v| match v {
            Json::Bool(b) => Some(*b),
            _ => None,
        });
        if ok != Some(true) {
            let mismatches = out.get("mismatches").map(|m| m.to_json_string()).unwrap_or_default();
            panic!("fixture {} mismatches: {}", fx.name, mismatches);
        }
        // Constant-roll boundary variants may legitimately hit dead loops / year>330 (see Node audit's
        // SIM_BOUNDARY_FAIL policy); only the natural/no-school runs are required to pass cleanly.
        if fx.mode == Mode::Natural && fx.variant == Variant::Natural {
            let sim_pass = out
                .get("simulation")
                .and_then(|s| s.get("pass"))
                .map(|v| matches!(v, Json::Bool(true)))
                .unwrap_or(false);
            assert!(sim_pass, "fixture {} simulation must pass (no pseudo/deadloop/over330/residue)", fx.name);
        }
        if let Some(Json::Arr(lives)) = out.get("lives") {
            total_lives += lives.len();
        }
    }
    assert!(total_lives >= 100, "expected >=100 fixture lives, got {}", total_lives);
}
