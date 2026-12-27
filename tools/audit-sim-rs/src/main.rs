//! `audit-sim-rs` CLI: optional Rust high-throughput simulator for the content-world audit tooling.
//! Test/QA tooling only. Mirrors the generic Node audit simulation policy and base engine semantics.

use audit_sim_rs::engine::{Variant, World};
use audit_sim_rs::fixture::{fixture_files, parse_fixture, run_fixture};
use audit_sim_rs::json::{arr, num, obj, s, Json};
use audit_sim_rs::sim::{simulate, Mode, SimOptions, ROOT_ID};
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

const TOOL_VERSION: i64 = 2;
const MAX_SEEDS: u64 = 10_000_000;

fn usage() -> String {
    [
        "audit-sim-rs — content-world audit simulator (Rust, optional high-throughput companion)",
        "",
        "Test/QA tooling for the generic world audit (NOT reverse-engineering tooling). It mirrors",
        "tools/audit_world.mjs (v4 generic simulation policy) and web/core/engine/engine-core.js",
        "semantics (Unity System.Random(seed), pickFatherEvent/pickJumpTarget/pickWeighted, canUse,",
        "applyEvent, enter, choose/proceed/yearChange, pseudo-event detection, E2 attributes/resources",
        "and event extra columns 45..48) and prints identical per-seed histories.",
        "",
        "USAGE:",
        "  audit-sim-rs --world <id> [--seeds N] [--seed-base B] [options]",
        "  audit-sim-rs --input <payload.json|web/data/<world>.js> [--world <id>] [options]",
        "  audit-sim-rs --world <id> --fixtures <dir|file.json> [--strict]",
        "",
        "OPTIONS:",
        "  --world <id>          Built-in/content world id: loads web/data/<id>.js (or .json) and",
        "                        content/worlds/<id>.json (defaultRootId + mechanics/script check).",
        "                        magic uses the magic audit policy (choice overrides, lifespan gates,",
        "                        combat scenes, progression counters); other base worlds use the",
        "                        generic policy (same allocation/choice heuristics, no magic extras).",
        "  --input <path>        Explicit merged payload: plain JSON or web/data/<world>.js assignment.",
        "                        If omitted, uses --world resolution or ./web/data/magic.js.",
        "  --root-id <N>         Override the life root id (default: manifest defaultRootId, else",
        "                        payload.roots[0], else 1000001).",
        "  --seeds <N>           Number of lives to simulate (default 60; 1..10000000).",
        "  --seed-base <B>       Logical seeds are B+1..=B+N (default 0; matches Node audit seeds 1..N).",
        "                        Each life's RNG seed is logical_seed*7919+13, as in the Node audit.",
        "  --mode <M>            Policy mode: natural (default) | noschool.",
        "  --variant <V>         natural (default) | maxroll | minroll | alt (boundary variants).",
        "  --json                Print the machine-readable report JSON (stdout is JSON only).",
        "  --strict              Exit 1 when the simulation fails (pseudo-event / dead loop / year>330 /",
        "                        residue), or when a fixture expectation mismatches.",
        "  --no-collect          Skip balance extras (lifespan/combat/growth/attrAtAge counters).",
        "  --no-lives            Omit per-seed histories/final state from JSON (smaller output).",
        "  --fixtures <path>     Run every fixture (*.json in dir or subdirs, or one file) against the",
        "                        loaded world and compare with each fixture's embedded `expected` block.",
        "                        Fixtures must target the loaded world (`world` field, default magic).",
        "  --help, -h            Show this help and exit 0.",
        "",
        "UNSUPPORTED (fails loudly, exit 2): payload/manifest mechanics hooks, custom E1 attrs or E3",
        "mechanics.script. Port them before simulating such worlds.",
        "",
        "EXIT CODES: 0 ok; 1 strict simulation failure or fixture mismatch; 2 CLI/IO/parse/unsupported error.",
        "",
        "EXAMPLES:",
        "  audit-sim-rs --world magic --seeds 60 --json",
        "  audit-sim-rs --world xiuxian --seeds 60 --json",
        "  audit-sim-rs --world magic --seeds 100000 --seed-base 1000 --json --no-lives --no-collect",
        "  audit-sim-rs --world xiuxian --fixtures tools/audit-sim-rs/fixtures/xiuxian --json --strict",
    ]
    .join("\n")
}

struct Args {
    input: Option<String>,
    world: Option<String>,
    root_id: Option<i64>,
    seeds: u64,
    seed_base: u64,
    mode: Mode,
    variant: Variant,
    json: bool,
    strict: bool,
    collect: bool,
    lives: bool,
    fixtures: Option<String>,
    help: bool,
}

fn parse_args(argv: &[String]) -> Result<Args, String> {
    let mut args = Args {
        input: None,
        world: None,
        root_id: None,
        seeds: 60,
        seed_base: 0,
        mode: Mode::Natural,
        variant: Variant::Natural,
        json: false,
        strict: false,
        collect: true,
        lives: true,
        fixtures: None,
        help: false,
    };
    let mut i = 0;
    while i < argv.len() {
        let a = argv[i].as_str();
        let mut next_value = |name: &str| -> Result<String, String> {
            i += 1;
            argv.get(i).cloned().ok_or_else(|| format!("{} requires a value", name))
        };
        match a {
            "--help" | "-h" => args.help = true,
            "--json" => args.json = true,
            "--strict" => args.strict = true,
            "--no-collect" => args.collect = false,
            "--no-lives" => args.lives = false,
            "--input" => args.input = Some(next_value("--input")?),
            "--world" => {
                let v = next_value("--world")?;
                if v.is_empty() || !v.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-') {
                    return Err(format!("--world needs a lowercase world id ([a-z0-9_-]+), got '{}'", v));
                }
                args.world = Some(v);
            }
            "--root-id" => {
                let v = next_value("--root-id")?;
                let n: i64 = v.parse().map_err(|_| format!("--root-id needs a positive integer, got '{}'", v))?;
                if n < 1 {
                    return Err(format!("--root-id needs a positive integer, got {}", n));
                }
                args.root_id = Some(n);
            }
            "--fixtures" => args.fixtures = Some(next_value("--fixtures")?),
            "--seeds" => {
                let v = next_value("--seeds")?;
                let n: u64 = v.parse().map_err(|_| format!("--seeds needs an integer 1..{}, got '{}'", MAX_SEEDS, v))?;
                if n < 1 || n > MAX_SEEDS {
                    return Err(format!("--seeds needs an integer 1..{}, got {}", MAX_SEEDS, n));
                }
                args.seeds = n;
            }
            "--seed-base" => {
                let v = next_value("--seed-base")?;
                let n: u64 = v.parse().map_err(|_| format!("--seed-base needs a non-negative integer, got '{}'", v))?;
                args.seed_base = n;
            }
            "--mode" => {
                let v = next_value("--mode")?;
                args.mode = Mode::parse(&v).ok_or_else(|| format!("--mode must be natural|noschool, got '{}'", v))?;
            }
            "--variant" => {
                let v = next_value("--variant")?;
                args.variant = Variant::parse(&v).ok_or_else(|| format!("--variant must be natural|maxroll|minroll|alt, got '{}'", v))?;
            }
            other => return Err(format!("unknown argument: {}", other)),
        }
        i += 1;
    }
    Ok(args)
}

/// Find a repo-relative file starting from the current directory and walking up a few ancestors
/// (so the binary works from the repo root and from `tools/audit-sim-rs`).
fn find_repo_file(rel: &str) -> Option<PathBuf> {
    let mut dir = std::env::current_dir().ok()?;
    for _ in 0..5 {
        let candidate = dir.join(rel);
        if candidate.is_file() {
            return Some(candidate);
        }
        if !dir.pop() {
            break;
        }
    }
    None
}

fn resolve_input(args: &Args) -> Result<String, String> {
    if let Some(p) = &args.input {
        return Ok(p.clone());
    }
    if let Some(id) = &args.world {
        for rel in [format!("web/data/{}.js", id), format!("web/data/{}.json", id)] {
            if let Some(path) = find_repo_file(&rel) {
                return Ok(path.to_string_lossy().to_string());
            }
        }
        return Err(format!(
            "cannot resolve --world {}: neither web/data/{}.js nor web/data/{}.json exists",
            id, id, id
        ));
    }
    let fallback = PathBuf::from("web/data/magic.js");
    if fallback.is_file() {
        Ok(fallback.to_string_lossy().to_string())
    } else {
        Err("--world or --input is required (no ./web/data/magic.js in the current directory)".to_string())
    }
}

struct ManifestInfo {
    default_root: Option<i64>,
}

/// Read `content/worlds/<id>.json` when present: extract defaultRootId and reject unsupported
/// E1/E3 mechanics declarations loudly.
fn load_manifest(world_id: &str) -> Result<ManifestInfo, String> {
    let rel = format!("content/worlds/{}.json", world_id);
    let path = match find_repo_file(&rel) {
        Some(p) => p,
        None => return Ok(ManifestInfo { default_root: None }),
    };
    let text = fs::read_to_string(&path).map_err(|e| format!("cannot read {}: {}", path.display(), e))?;
    let manifest = audit_sim_rs::json::parse(&text).map_err(|e| format!("failed to parse {}: {}", path.display(), e))?;
    let default_root = manifest
        .get("defaultRootId")
        .map(|v| v.to_int(0))
        .filter(|&n| n >= 1);
    if let Some(mech) = manifest.get("mechanics") {
        if !mech.is_null() {
            let (id, unsupported) = match mech {
                Json::Str(id) => (id.clone(), id != "base"),
                Json::Obj(_) => {
                    let id = mech.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let script = mech.get("script").map(|v| !v.is_null()).unwrap_or(false);
                    let hooks = mech.get("hooks").map(|v| !v.is_null()).unwrap_or(false);
                    let attrs = mech.get("attrs").map(|v| !v.is_null()).unwrap_or(false);
                    (id.clone(), id != "base" || script || hooks || attrs)
                }
                _ => (String::new(), true),
            };
            if unsupported {
                return Err(format!(
                    "manifest {} declares mechanics (id='{}'): audit-sim-rs only implements the default base mechanics (no E1 hooks/custom attrs/E3 mechanics.script)",
                    rel, id
                ));
            }
        }
    }
    Ok(ManifestInfo { default_root })
}

fn run(argv: &[String]) -> Result<ExitCode, String> {
    let args = parse_args(argv)?;
    if args.help {
        println!("{}", usage());
        return Ok(ExitCode::SUCCESS);
    }
    let input = resolve_input(&args)?;
    let text = fs::read_to_string(&input).map_err(|e| format!("cannot read input {}: {}", input, e))?;
    let payload = audit_sim_rs::parse_payload(&text).map_err(|e| format!("failed to parse {}: {}", input, e))?;
    let payload_world = payload.get("world").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let world_id = match &args.world {
        Some(w) => w.clone(),
        None => if payload_world.is_empty() { "magic".to_string() } else { payload_world },
    };
    let manifest = load_manifest(&world_id)?;
    let payload_root = payload
        .get("roots")
        .and_then(|v| v.as_arr())
        .and_then(|arr| arr.first())
        .map(|v| v.to_int(0))
        .filter(|&n| n >= 1);
    let root_id = args.root_id.or(manifest.default_root).or(payload_root).unwrap_or(ROOT_ID);
    let world = World::from_payload(&payload).map_err(|e| format!("{}: {}", input, e))?;

    if let Some(fixtures_path) = &args.fixtures {
        let files = fixture_files(&PathBuf::from(fixtures_path))?;
        let mut results = Vec::new();
        let mut passed = 0u64;
        let mut failed = 0u64;
        let mut strict_fail = false;
        for file in files {
            let text = fs::read_to_string(&file).map_err(|e| format!("cannot read fixture {}: {}", file.display(), e))?;
            let fx = parse_fixture(&text).map_err(|e| format!("{}: {}", file.display(), e))?;
            if fx.world != world_id {
                return Err(format!(
                    "fixture {} targets world '{}' but the loaded world is '{}' (pass the matching --world/--input or fixtures/<world> dir)",
                    file.display(), fx.world, world_id
                ));
            }
            let out = run_fixture(&world, &fx, &world_id, root_id);
            let ok = out.get("expectedOk").map(|v| matches!(v, Json::Bool(true))).unwrap_or(false);
            let pass = out
                .get("simulation")
                .and_then(|sim| sim.get("pass"))
                .map(|v| matches!(v, Json::Bool(true)))
                .unwrap_or(false);
            if ok {
                passed += 1;
            } else {
                failed += 1;
            }
            if fx.variant == Variant::Natural && !pass {
                // Only natural/no-school runs must pass cleanly; constant-roll boundary variants
                // (maxroll/minroll/alt) may legitimately hit dead loops or year>330.
                strict_fail = true;
            }
            results.push(out);
        }
        let total = passed + failed;
        let ok_all = failed == 0;
        let report = obj(vec![
            ("schema", s("isekai-audit-sim-fixture-run")),
            ("schemaVersion", num(1)),
            ("tool", s("audit-sim-rs")),
            ("version", num(TOOL_VERSION)),
            ("worldId", s(&world_id)),
            ("input", s(&input)),
            ("world", obj(vec![("events", num(world.events.len() as i64)), ("roots", num(world.roots.len() as i64))])),
            ("fixtures", arr(results)),
            (
                "summary",
                obj(vec![
                    ("total", num(total as i64)),
                    ("passed", num(passed as i64)),
                    ("failed", num(failed as i64)),
                    ("ok", Json::Bool(ok_all)),
                ]),
            ),
        ]);
        if args.json {
            println!("{}", report.to_json_string());
        } else {
            println!("audit-sim-rs fixtures [{}]: {} ({} total, {} passed, {} failed)", world_id, if ok_all { "PASS" } else { "FAIL" }, total, passed, failed);
            if let Some(Json::Arr(items)) = report.get("fixtures") {
                for item in items {
                    let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("?");
                    let ok = item.get("expectedOk").map(|v| matches!(v, Json::Bool(true))).unwrap_or(false);
                    let sim = item.get("simulation");
                    let seeds = sim.and_then(|x| x.get("seeds")).and_then(|v| v.as_f64()).unwrap_or(0.0);
                    let finished = sim.and_then(|x| x.get("finished")).and_then(|v| v.as_f64()).unwrap_or(0.0);
                    let pass = sim.and_then(|x| x.get("pass")).map(|v| matches!(v, Json::Bool(true))).unwrap_or(false);
                    println!("  {} {:<24} seeds={} finished={} simPass={}", if ok { "PASS" } else { "FAIL" }, name, seeds, finished, pass);
                    if let Some(Json::Arr(ms)) = item.get("mismatches") {
                        for m in ms.iter().take(12) {
                            if let Json::Str(text) = m {
                                println!("      - {}", text);
                            }
                        }
                    }
                }
            }
        }
        let fail_exit = failed > 0 || (args.strict && strict_fail);
        return Ok(if fail_exit { ExitCode::from(1) } else { ExitCode::SUCCESS });
    }

    let opts = SimOptions {
        seeds: args.seeds,
        seed_base: args.seed_base,
        mode: args.mode,
        variant: args.variant,
        collect: args.collect,
        lives: args.lives,
        world_id: world_id.clone(),
        root_id,
    };
    let result = simulate(&world, &opts);
    let report = obj(vec![
        ("schema", s("isekai-audit-sim-rs-report")),
        ("schemaVersion", num(1)),
        ("tool", s("audit-sim-rs")),
        ("version", num(TOOL_VERSION)),
        ("worldId", s(&world_id)),
        ("input", s(&input)),
        ("world", obj(vec![("events", num(world.events.len() as i64)), ("roots", num(world.roots.len() as i64))])),
        (
            "options",
            obj(vec![
                ("seeds", num(opts.seeds as i64)),
                ("seedBase", num(opts.seed_base as i64)),
                ("mode", s(opts.mode.as_str())),
                ("variant", s(opts.variant.as_str())),
                ("collect", Json::Bool(opts.collect)),
                ("lives", Json::Bool(opts.lives)),
                ("rootId", num(opts.root_id)),
            ]),
        ),
        ("simulation", result.simulation_json()),
    ]);
    let mut report_entries = match report {
        Json::Obj(entries) => entries,
        _ => unreachable!(),
    };
    if let Some(ex) = &result.extras {
        report_entries.push(("extras".to_string(), ex.to_json(&world)));
    }
    if let Some(lives) = &result.lives {
        report_entries.push(("lives".to_string(), arr(lives.iter().map(|l| l.to_json(&world)).collect())));
    }
    let report = Json::Obj(report_entries);

    if args.json {
        println!("{}", report.to_json_string());
    } else {
        println!("audit-sim-rs [{}] {} ({} mode, {} variant, root {})", world_id, if result.pass { "PASS" } else { "FAIL" }, opts.mode.as_str(), opts.variant.as_str(), opts.root_id);
        println!("  world: {} events / {} roots", world.events.len(), world.roots.len());
        println!(
            "  seeds {}-{}: finished={} reached330={} earlyEnded={} earlyTeen={} pseudo={} deadLoops={} over330={} residue={}",
            opts.seed_base + 1,
            opts.seed_base + opts.seeds,
            result.finished,
            result.reached330,
            result.early_ended,
            result.early_teen,
            result.pseudo_events,
            result.dead_loops,
            result.over330,
            result.residue
        );
        println!(
            "  years: min={} max={} avgSteps={}",
            result.min_year.map(|y| y.to_string()).unwrap_or_else(|| "-".to_string()),
            result.max_year,
            result.avg_steps
        );
        if let Some(ex) = &result.extras {
            if world_id == "magic" {
                println!(
                    "  extras: d9902={} visited1100107={} r180={} r180With202={} hub1000928={}/{}",
                    ex.d9902, ex.visited1100107, ex.r180, ex.r180_with202, ex.hub1000928_ok, ex.hub1000928
                );
            } else {
                println!("  extras: growth events={} attrAtAge snapshots collected", ex.growth_events.len());
            }
        }
    }
    let exit_fail = args.strict && !result.pass;
    Ok(if exit_fail { ExitCode::from(1) } else { ExitCode::SUCCESS })
}

fn main() -> ExitCode {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    match run(&argv) {
        Ok(code) => code,
        Err(message) => {
            eprintln!("audit-sim-rs: {}", message);
            eprintln!("Run `audit-sim-rs --help` for usage.");
            ExitCode::from(2)
        }
    }
}
