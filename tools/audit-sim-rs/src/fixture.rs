//! Fixed-seed fixture loading/comparison shared by the CLI (`--fixtures`) and `cargo test`.
//!
//! Fixture files live in `tools/audit-sim-rs/fixtures/<world>/*.json` and are generated/refreshed
//! from the Node engine by `node tools/test_audit_sim_rs.mjs --update-fixtures`.

use crate::engine::{Variant, World};
use crate::json::{arr, json_eq, num, obj, s, Json};
use crate::sim::{simulate, Mode, Profile, Scenario, SimOptions};
use std::fs;
use std::path::{Path, PathBuf};

pub const FIXTURE_FORMAT: &str = "isekai-audit-sim-fixture";
pub const FIXTURE_VERSION: i64 = 1;

pub struct Fixture {
    pub name: String,
    pub description: String,
    /// Target world id (`magic`, `xiuxian`, ...); optional in old fixtures, defaults to "magic".
    pub world: String,
    pub mode: Mode,
    pub variant: Variant,
    pub scenario: Scenario,
    pub seed_base: u64,
    pub seeds: u64,
    /// Collect balance extras (false for constant-roll boundary variants, mirroring the Node audit's boundary runs).
    pub collect: bool,
    pub expected: Option<Json>,
}

pub fn parse_fixture(text: &str) -> Result<Fixture, String> {
    let root = crate::json::parse(text)?;
    let format = root.get("format").and_then(|v| v.as_str()).unwrap_or("");
    if format != FIXTURE_FORMAT {
        return Err(format!("fixture format must be '{}'", FIXTURE_FORMAT));
    }
    let version = root.get("version").and_then(|v| v.as_f64()).unwrap_or(0.0);
    if version != FIXTURE_VERSION as f64 {
        return Err(format!("unsupported fixture version {}", version));
    }
    let name = root.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if name.is_empty() {
        return Err("fixture.name is required".to_string());
    }
    let description = root.get("description").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let world = root.get("world").and_then(|v| v.as_str()).unwrap_or("magic").to_string();
    let mode = root
        .get("mode")
        .and_then(|v| v.as_str())
        .and_then(Mode::parse)
        .ok_or_else(|| format!("fixture {}: mode must be natural|noschool", name))?;
    let variant = root
        .get("variant")
        .and_then(|v| v.as_str())
        .and_then(Variant::parse)
        .ok_or_else(|| format!("fixture {}: variant must be natural|maxroll|minroll|alt", name))?;
    let scenario = match root.get("scenario") {
        None | Some(Json::Null) => Scenario::Natural,
        Some(Json::Str(value)) => Scenario::parse(value)
            .ok_or_else(|| format!("fixture {}: scenario must be natural|noschool|contract200|firestone-found|firestone-absorb, got '{}'", name, value))?,
        Some(_) => return Err(format!("fixture {}: scenario must be a string", name)),
    };
    let seed_base = root.get("seedBase").map(|v| v.to_int(0)).unwrap_or(0);
    let seeds = root
        .get("seeds")
        .map(|v| v.to_int(0))
        .filter(|&n| n >= 1)
        .ok_or_else(|| format!("fixture {}: seeds must be a positive integer", name))? as u64;
    if seed_base < 0 {
        return Err(format!("fixture {}: seedBase must be >= 0", name));
    }
    let collect = match root.get("collect") {
        None | Some(Json::Null) => true,
        Some(Json::Bool(b)) => *b,
        Some(_) => return Err(format!("fixture {}: collect must be a boolean", name)),
    };
    let expected = root.get("expected").cloned().filter(|v| !v.is_null());
    Ok(Fixture {
        name,
        description,
        world,
        mode,
        variant,
        scenario,
        seed_base: seed_base as u64,
        seeds,
        collect,
        expected,
    })
}

/// Collect `*.json` fixtures: a single file, `*.json` directly in a directory, plus one level of
/// immediate subdirectories (`fixtures/<world>/*.json`), sorted deterministically.
pub fn fixture_files(path: &Path) -> Result<Vec<PathBuf>, String> {
    if path.is_file() {
        return Ok(vec![path.to_path_buf()]);
    }
    if !path.is_dir() {
        return Err(format!("fixtures path does not exist: {}", path.display()));
    }
    let mut files: Vec<PathBuf> = Vec::new();
    let entries = fs::read_dir(path).map_err(|e| format!("cannot read fixtures dir {}: {}", path.display(), e))?;
    for entry in entries.filter_map(|entry| entry.ok().map(|e| e.path())) {
        if entry.is_file() && entry.extension().and_then(|x| x.to_str()) == Some("json") {
            files.push(entry);
        } else if entry.is_dir() {
            if let Ok(sub) = fs::read_dir(&entry) {
                for child in sub.filter_map(|e| e.ok().map(|e| e.path())) {
                    if child.is_file() && child.extension().and_then(|x| x.to_str()) == Some("json") {
                        files.push(child);
                    }
                }
            }
        }
    }
    files.sort();
    if files.is_empty() {
        return Err(format!("no *.json fixtures found in {}", path.display()));
    }
    Ok(files)
}

fn compare_into(prefix: &str, expected: &Json, actual: &Json, mismatches: &mut Vec<String>) {
    match (expected, actual) {
        (Json::Obj(exp_entries), Json::Obj(_)) => {
            for (key, exp_val) in exp_entries {
                let act_val = actual.get(key);
                let child = if prefix.is_empty() { key.clone() } else { format!("{}.{}", prefix, key) };
                match act_val {
                    Some(v) => compare_into(&child, exp_val, v, mismatches),
                    None => mismatches.push(format!("{}: missing in actual output", child)),
                }
            }
        }
        (Json::Arr(exp_items), Json::Arr(act_items)) => {
            if exp_items.len() != act_items.len() {
                mismatches.push(format!(
                    "{}: array length expected {}, actual {}",
                    prefix,
                    exp_items.len(),
                    act_items.len()
                ));
            }
            for (i, (e, a)) in exp_items.iter().zip(act_items.iter()).enumerate() {
                let child = format!("{}[{}]", prefix, i);
                if !json_eq(e, a) {
                    // Drill into objects/arrays for a useful message; report scalars directly.
                    if matches!(e, Json::Obj(_)) || matches!(e, Json::Arr(_)) {
                        let before = mismatches.len();
                        compare_into(&child, e, a, mismatches);
                        if mismatches.len() == before {
                            mismatches.push(format!("{}: differs", child));
                        }
                    } else {
                        mismatches.push(format!("{}: expected {}, actual {}", child, e.to_json_string(), a.to_json_string()));
                    }
                }
            }
        }
        _ => {
            if !json_eq(expected, actual) {
                mismatches.push(format!(
                    "{}: expected {}, actual {}",
                    prefix,
                    expected.to_json_string(),
                    actual.to_json_string()
                ));
            }
        }
    }
}

/// Run one fixture against `world` and compare against its embedded `expected` block (if any).
pub fn run_fixture(
    world: &World,
    fixture: &Fixture,
    world_id: &str,
    root_id: i64,
    profile: Profile,
    overlay_add_ids: &[i64],
) -> Json {
    let opts = SimOptions {
        seeds: fixture.seeds,
        seed_base: fixture.seed_base,
        mode: fixture.mode,
        variant: fixture.variant,
        collect: fixture.collect,
        lives: true,
        world_id: world_id.to_string(),
        profile,
        scenario: fixture.scenario,
        overlay_add_ids: overlay_add_ids.to_vec(),
        root_id,
    };
    let result = simulate(world, &opts);
    let actual = result.to_json(world);
    let mut mismatches: Vec<String> = Vec::new();
    let expected_checked = fixture.expected.is_some();
    if let Some(expected) = &fixture.expected {
        if let Some(exp_sim) = expected.get("simulation") {
            if let Some(act_sim) = actual.get("simulation") {
                compare_into("simulation", exp_sim, act_sim, &mut mismatches);
            }
        }
        if let Some(exp_extras) = expected.get("extras") {
            match actual.get("extras") {
                Some(act_extras) => compare_into("extras", exp_extras, act_extras, &mut mismatches),
                None => mismatches.push("extras: missing in actual output".to_string()),
            }
        }
        if let Some(exp_lives) = expected.get("lives") {
            match actual.get("lives") {
                Some(act_lives) => compare_into("lives", exp_lives, act_lives, &mut mismatches),
                None => mismatches.push("lives: missing in actual output".to_string()),
            }
        }
    }
    let expected_ok = mismatches.is_empty();
    let mut entries: Vec<(&str, Json)> = vec![
        ("name", s(&fixture.name)),
        ("description", s(&fixture.description)),
        ("world", s(&fixture.world)),
        ("mode", s(fixture.mode.as_str())),
        ("variant", s(fixture.variant.as_str())),
        ("scenario", s(fixture.scenario.as_str())),
        ("profile", s(profile.as_str())),
        ("seedBase", num(fixture.seed_base as i64)),
        ("seeds", num(fixture.seeds as i64)),
        ("simulation", result.simulation_json()),
    ];
    if let Some(ex) = actual.get("extras") {
        entries.push(("extras", ex.clone()));
    }
    if let Some(lives) = actual.get("lives") {
        entries.push(("lives", lives.clone()));
    }
    entries.push(("expectedChecked", Json::Bool(expected_checked)));
    entries.push(("expectedOk", Json::Bool(expected_ok)));
    entries.push(("mismatches", arr(mismatches.into_iter().map(Json::Str).collect())));
    obj(entries)
}
