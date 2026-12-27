//! Integration tests: every committed fixture must match the Node-engine-derived `expected` block
//! (histories, years, final state, simulation metrics, extras) for its target world.

use audit_sim_rs::engine::{Variant, World};
use audit_sim_rs::fixture::{fixture_files, parse_fixture, run_fixture};
use audit_sim_rs::json::Json;
use audit_sim_rs::sim::{Mode, Profile};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

fn repo_file(rel: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join(rel)
}

fn load_world(env_var: &str, default_rel: &str) -> World {
    let path = match std::env::var(env_var) {
        Ok(p) => PathBuf::from(p),
        Err(_) => repo_file(default_rel),
    };
    let text = fs::read_to_string(&path).unwrap_or_else(|e| panic!("cannot read {}: {}", path.display(), e));
    let payload = audit_sim_rs::parse_payload(&text).expect("world payload parse");
    World::from_payload(&payload).expect("world")
}

/// Collect overlay `add` ids from `content/worlds/<world>.json` (same order/source as Node audit).
fn overlay_add_ids(world_id: &str) -> Vec<i64> {
    let manifest_path = repo_file(&format!("content/worlds/{}.json", world_id));
    let text = match fs::read_to_string(&manifest_path) {
        Ok(t) => t,
        Err(_) => return Vec::new(),
    };
    let manifest = audit_sim_rs::json::parse(&text).expect("manifest parse");
    let mut ids = Vec::new();
    if let Some(Json::Arr(overlays)) = manifest.get("events").and_then(|e| e.get("overlays")) {
        for item in overlays {
            if let Json::Str(rel) = item {
                let overlay_path = repo_file(rel);
                let overlay_text = match fs::read_to_string(&overlay_path) {
                    Ok(t) => t,
                    Err(_) => continue,
                };
                let overlay = audit_sim_rs::json::parse(&overlay_text).expect("overlay parse");
                if let Some(Json::Arr(adds)) = overlay.get("add") {
                    for add in adds {
                        let id = add.get("id").map(|v| v.to_int(0)).unwrap_or(0);
                        if id >= 1 {
                            ids.push(id);
                        }
                    }
                }
            }
        }
    }
    ids
}

struct WorldCase {
    world: World,
    root_id: i64,
    min_events: usize,
    roots: usize,
}

#[test]
fn fixtures_match_node_engine_expectations() {
    let mut worlds: HashMap<String, WorldCase> = HashMap::new();
    let magic = load_world("ISEKAI_MAGIC_JS", "web/data/magic.js");
    assert!(magic.events.len() > 6000, "merged magic world should have >6000 events, got {}", magic.events.len());
    assert_eq!(magic.roots.len(), 160, "magic world roots");
    worlds.insert("magic".to_string(), WorldCase { world: magic, root_id: 1000001, min_events: 6000, roots: 160 });
    let xiuxian = load_world("ISEKAI_XIUXIAN_JS", "web/data/xiuxian.js");
    assert!(xiuxian.events.len() > 4000, "xiuxian world should have >4000 events, got {}", xiuxian.events.len());
    assert_eq!(xiuxian.roots.len(), 3, "xiuxian world roots");
    worlds.insert("xiuxian".to_string(), WorldCase { world: xiuxian, root_id: 2000001, min_events: 4000, roots: 3 });

    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures");
    let files = fixture_files(&dir).expect("fixture files");
    assert!(files.len() >= 10, "expected at least 10 fixtures (magic + xiuxian), got {}", files.len());
    let mut total_lives = 0usize;
    let mut per_world: HashMap<String, usize> = HashMap::new();
    for file in files {
        let text = fs::read_to_string(&file).expect("read fixture");
        let fx = parse_fixture(&text).unwrap_or_else(|e| panic!("{}: {}", file.display(), e));
        let case = worlds.get(&fx.world).unwrap_or_else(|| panic!("fixture {} targets unknown world {}", fx.name, fx.world));
        assert!(case.world.events.len() >= case.min_events);
        assert_eq!(case.world.roots.len(), case.roots);
        let overlay_ids = overlay_add_ids(&fx.world);
        let profile = Profile::for_world(&fx.world);
        let out = run_fixture(&case.world, &fx, &fx.world, case.root_id, profile, &overlay_ids);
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
            *per_world.entry(fx.world.clone()).or_insert(0) += lives.len();
        }
    }
    assert!(total_lives >= 180, "expected >=180 fixture lives across worlds, got {}", total_lives);
    assert!(per_world.get("magic").copied().unwrap_or(0) >= 100, "magic fixtures should keep >=100 lives");
    assert!(per_world.get("xiuxian").copied().unwrap_or(0) >= 60, "xiuxian fixtures should cover >=60 lives");
}
