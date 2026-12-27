//! Unified-policy simulation mirroring `simulate()` / `simAllocation()` / `simOverrides()` /
//! `simChoice()` / `simActionWinsFor()` / `summarizeExtras()` in `tools/audit-lib/sim.mjs`
//! (used by `tools/audit_world.mjs` and the legacy `tools/audit_magic_world.mjs` wrapper).
//!
//! Policy selection mirrors `tools/audit-profiles/*.mjs` (`--profile magic|generic`):
//! the magic profile keeps the magic choice-override table, lifespan gates, combat scenes,
//! temporary-marker residue list and progression counters. Other worlds use the generic policy:
//! same allocation / choice heuristics / boundary variants, no magic assertions. Named policy
//! scenarios (`natural`, `noschool`, `contract200`, `firestone-found`, `firestone-absorb`) are
//! selected explicitly and are reusable by any world with the magic profile.

use crate::engine::{Cur, Rec, Session, Variant, World};
use crate::json::{arr, js_parse_int, num, obj, opt_num, s, Json};
use std::collections::{BTreeMap, HashMap, HashSet};

pub const ROOT_ID: i64 = 1000001;
pub const MAX_SIM_STEPS: u64 = 6000;
pub const MAX_YEAR: i64 = 330;
pub const RETIRE_EVENT: i64 = 9020009;
pub const TEMP_MARKERS: [i64; 6] = [9100, 9101, 9102, 9103, 229, 228];

pub const ATTR_KEYS: [&str; 8] = ["str", "wit", "mag", "fam", "phy", "lick", "agi", "charm"];
const COMBAT_ATTR_ORDER: [&str; 7] = ["phy", "str", "wit", "mag", "agi", "fam", "charm"];

pub const AGE_BANDS: [(i64, i64); 7] = [(0, 15), (16, 47), (48, 65), (66, 110), (111, 180), (181, 250), (251, 330)];
const AGE_BAND_LABELS: [&str; 7] = ["0-15", "16-47", "48-65", "66-110", "111-180", "181-250", "251-330"];
pub const AGE_SNAPSHOTS: [i64; 6] = [15, 60, 110, 180, 250, 328];

/// Growth accumulation order: all declared attrs except `lick`, then `lick` if present.
pub fn growth_keys(world: &World) -> Vec<String> {
    let mut out: Vec<String> = world.attr_keys.iter().filter(|k| k.as_str() != "lick").cloned().collect();
    if world.attr_keys.iter().any(|k| k == "lick") {
        out.push("lick".to_string());
    }
    out
}

/// AttrAtAge distribution keys: every declared attr except the `lick` resource (matches Node distKeysOf).
pub fn dist_keys(world: &World) -> Vec<String> {
    let out: Vec<String> = world.attr_keys.iter().filter(|k| k.as_str() != "lick").cloned().collect();
    if out.is_empty() {
        world.attr_keys.iter().take(3).cloned().collect()
    } else {
        out
    }
}

/// Combat entry attribute distribution keys (magic legacy order phy,str,wit,mag,agi,fam,charm).
pub fn combat_attr_keys(world: &World) -> Vec<String> {
    let mut out: Vec<String> = COMBAT_ATTR_ORDER
        .iter()
        .filter(|k| world.attr_keys.iter().any(|x| x == *k))
        .map(|k| k.to_string())
        .collect();
    for k in &world.attr_keys {
        if k != "lick" && !out.contains(k) {
            out.push(k.clone());
        }
    }
    out
}

pub struct GateDef {
    pub id: &'static str,
    pub route: &'static str,
    pub age: i64,
    pub hubs: &'static [i64],
    pub pass: &'static [i64],
    pub pay: &'static [i64],
}

pub const LIFESPAN_GATES: [GateDef; 9] = [
    GateDef { id: "generic-70", route: "generic", age: 70, hubs: &[9022066], pass: &[9022001], pay: &[9022068] },
    GateDef { id: "generic-110", route: "generic", age: 110, hubs: &[9022069], pass: &[9022011], pay: &[9022072] },
    GateDef { id: "generic-180", route: "generic", age: 180, hubs: &[9022073], pass: &[9022021], pay: &[9022076] },
    GateDef { id: "generic-250", route: "generic", age: 250, hubs: &[9022077], pass: &[9022031], pay: &[9022080] },
    GateDef { id: "generic-329", route: "generic", age: 329, hubs: &[9022081], pass: &[9022041], pay: &[9022083] },
    GateDef {
        id: "discipline-110",
        route: "discipline",
        age: 110,
        hubs: &[9020007, 9022084],
        pass: &[9020106, 9020208, 9020306, 9020408, 9020508],
        pay: &[9022093],
    },
    GateDef { id: "discipline-180", route: "discipline", age: 180, hubs: &[9022005], pass: &[9022085], pay: &[9022087] },
    GateDef { id: "discipline-250", route: "discipline", age: 250, hubs: &[9022006], pass: &[9022088], pay: &[9022090] },
    GateDef {
        id: "discipline-329",
        route: "discipline",
        age: 329,
        hubs: &[9020006],
        pass: &[9020107, 9020209, 9020307, 9020409, 9020509],
        pay: &[9022092],
    },
];

pub struct SceneDef {
    pub id: &'static str,
    pub name: &'static str,
    pub entry: i64,
    pub atk: i64,
    pub def: i64,
}

pub const COMBAT_SCENES: [SceneDef; 5] = [
    SceneDef { id: "academy", name: "学院演武", entry: 9030000, atk: 9030003, def: 9030004 },
    SceneDef { id: "prison", name: "罗本岛越狱", entry: 9030200, atk: 9030210, def: 9030211 },
    SceneDef { id: "tree-first", name: "世界之树首战", entry: 9030400, atk: 9030410, def: 9030411 },
    SceneDef { id: "firestone-raid", name: "火炼石突袭", entry: 9030600, atk: 9030610, def: 9030611 },
    SceneDef { id: "tree-fallback", name: "世界之树突袭兜底", entry: 9030800, atk: 9030810, def: 9030811 },
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Natural,
    NoSchool,
}

impl Mode {
    pub fn as_str(self) -> &'static str {
        match self {
            Mode::Natural => "natural",
            Mode::NoSchool => "noschool",
        }
    }

    pub fn parse(s: &str) -> Option<Mode> {
        match s {
            "natural" => Some(Mode::Natural),
            "noschool" => Some(Mode::NoSchool),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Profile {
    Magic,
    Generic,
}

impl Profile {
    pub fn as_str(self) -> &'static str {
        match self {
            Profile::Magic => "magic",
            Profile::Generic => "generic",
        }
    }

    pub fn parse(s: &str) -> Option<Profile> {
        match s {
            "magic" => Some(Profile::Magic),
            "generic" | "default" | "xiuxian" => Some(Profile::Generic),
            _ => None,
        }
    }

    /// Default policy for a world id: `magic` -> magic profile, everything else -> generic.
    pub fn for_world(world_id: &str) -> Profile {
        if world_id == "magic" { Profile::Magic } else { Profile::Generic }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scenario {
    Natural,
    NoSchool,
    Contract200,
    FirestoneFound,
    FirestoneAbsorb,
}

impl Scenario {
    pub fn as_str(self) -> &'static str {
        match self {
            Scenario::Natural => "natural",
            Scenario::NoSchool => "noschool",
            Scenario::Contract200 => "contract200",
            Scenario::FirestoneFound => "firestone-found",
            Scenario::FirestoneAbsorb => "firestone-absorb",
        }
    }

    pub fn parse(s: &str) -> Option<Scenario> {
        match s {
            "natural" => Some(Scenario::Natural),
            "noschool" => Some(Scenario::NoSchool),
            "contract200" => Some(Scenario::Contract200),
            "firestone-found" => Some(Scenario::FirestoneFound),
            "firestone-absorb" => Some(Scenario::FirestoneAbsorb),
            _ => None,
        }
    }

    pub fn available_for(self, profile: Profile) -> bool {
        match self {
            Scenario::Natural | Scenario::NoSchool => true,
            Scenario::Contract200 | Scenario::FirestoneFound | Scenario::FirestoneAbsorb => profile == Profile::Magic,
        }
    }

    pub fn default_mode(self) -> Mode {
        match self {
            Scenario::Natural | Scenario::FirestoneFound | Scenario::FirestoneAbsorb => Mode::Natural,
            Scenario::NoSchool | Scenario::Contract200 => Mode::NoSchool,
        }
    }

    pub fn default_seeds(self) -> Option<u64> {
        match self {
            Scenario::Natural => None,
            Scenario::NoSchool => Some(500),
            Scenario::Contract200 => Some(200),
            Scenario::FirestoneFound | Scenario::FirestoneAbsorb => Some(500),
        }
    }
}

#[derive(Debug, Clone)]
pub struct SimOptions {
    pub seeds: u64,
    pub seed_base: u64,
    pub mode: Mode,
    pub variant: Variant,
    pub collect: bool,
    pub lives: bool,
    pub world_id: String,
    pub profile: Profile,
    pub scenario: Scenario,
    /// Overlay `add` event ids from `content/worlds/<id>.json` overlays (mirrors Node overlayAddIds).
    pub overlay_add_ids: Vec<i64>,
    pub root_id: i64,
}

impl Default for SimOptions {
    fn default() -> Self {
        SimOptions {
            seeds: 60,
            seed_base: 0,
            mode: Mode::Natural,
            variant: Variant::Natural,
            collect: true,
            lives: false,
            world_id: "magic".to_string(),
            profile: Profile::Magic,
            scenario: Scenario::Natural,
            overlay_add_ids: Vec::new(),
            root_id: ROOT_ID,
        }
    }
}

// ---- Policy (must stay in sync with tools/audit-lib/sim.mjs + tools/audit-profiles/magic.mjs) ----

/// `simAllocation(seed, mode)` for the fixed 8 legacy attrs (kept for unit tests).
pub fn apply_allocation(seed: u64, mode: Mode, attrs: &mut [i64; 8]) {
    if mode == Mode::NoSchool {
        attrs[1] = 20; // wit
        return;
    }
    let t = seed % 5;
    if t == 1 {
        attrs[1] = 10; // wit
        attrs[2] = 10; // mag
    } else if t == 0 || t == 2 {
        attrs[1] = 15;
        attrs[2] = 5;
    } else {
        attrs[0] = 10; // str
        attrs[2] = 10; // mag
    }
}

/// Apply the unified allocation to the attributes the world actually declares.
pub fn apply_allocation_world(seed: u64, mode: Mode, attrs: &mut [i64], world: &World) {
    let mut pairs: Vec<(&str, i64)> = Vec::new();
    if mode == Mode::NoSchool {
        pairs.push(("wit", 20));
    } else {
        let t = seed % 5;
        if t == 1 {
            pairs.push(("wit", 10));
            pairs.push(("mag", 10));
        } else if t == 0 || t == 2 {
            pairs.push(("wit", 15));
            pairs.push(("mag", 5));
        } else {
            pairs.push(("str", 10));
            pairs.push(("mag", 10));
        }
    }
    for (key, val) in pairs {
        if let Some(&idx) = world.attr_pos.get(key) {
            attrs[idx] = val;
        }
    }
}

/// `simOverrides(seed, mode)[id]` + named scenario patch (magic profile only; generic has none).
pub fn override_choice_for(seed: u64, mode: Mode, id: i64, profile: Profile, scenario: Scenario) -> Option<bool> {
    if profile != Profile::Magic {
        return None;
    }
    // Named scenario patches take precedence over the base magic table.
    match scenario {
        Scenario::Contract200 if id == 9020300 => return Some(true),
        Scenario::FirestoneFound if id == 1210058 => return Some(false),
        Scenario::FirestoneAbsorb if id == 1210058 => return Some(true),
        Scenario::FirestoneAbsorb if id == 1210060 => return Some(false),
        _ => {}
    }
    let t = seed % 5;
    match mode {
        Mode::NoSchool => match id {
            1100100 => return Some(false),
            9020300 => return Some(false),
            _ => {}
        },
        Mode::Natural => match id {
            1100100 => return Some(true),
            1100103 | 1100104 | 1100105 | 1100106 => return Some(t == 1),
            1100107 => return Some(t != 1),
            9020300 => return Some(t == 2),
            9020400 => return Some(t == 3),
            _ => {}
        },
    }
    let odd = seed % 2 == 1;
    let even = seed % 2 == 0;
    match id {
        1000903 => Some(false),
        1000907 => Some(true),
        1000931 => Some(odd),
        1210058 => Some(true),
        1210060 => Some(true),
        1210186 => Some(seed % 4 == 0),
        1210199 => Some(seed % 4 == 0),
        1210188 => Some(seed % 5 != 0),
        1210196 => Some(even),
        1050041 => Some(even),
        9023200 => Some(even),
        9011120 => Some(even),
        9011110 => Some(seed % 3 == 0),
        9020003 | 9022000 | 9022010 | 9022020 | 9022030 | 9022040 => Some(true),
        _ => None,
    }
}

/// Backward-compatible helper: magic policy table lookup (natural scenario).
pub fn override_choice(seed: u64, mode: Mode, id: i64) -> Option<bool> {
    override_choice_for(seed, mode, id, Profile::Magic, Scenario::Natural)
}

/// `simActionWinsFor`: does the action (8-way jump of combat outcomes) have a winning gated outcome?
pub fn action_wins_for(world: &World, attrs: &[i64], action_id: i64) -> bool {
    let idx = match world.get(action_id) {
        Some(i) => i,
        None => return false,
    };
    let action = &world.events[idx];
    if action.jump.is_empty() {
        return false;
    }
    for part in action.jump.split(',') {
        let outcome_id = js_parse_int(part).unwrap_or(0);
        let oidx = match world.get(outcome_id) {
            Some(i) => i,
            None => continue,
        };
        let outcome = &world.events[oidx];
        let mut is_win = true;
        let mut ok = true;
        let mut has_gate = false;
        for k in 0..8 {
            let v = attrs.get(k).copied().unwrap_or(0);
            let isv = outcome.is_for[k];
            let lessv = outcome.less_for[k];
            if isv > -100000 {
                has_gate = true;
                if !(v >= isv) {
                    ok = false;
                }
            }
            if lessv < 100000 {
                has_gate = true;
                is_win = false;
                if !(v < lessv) {
                    ok = false;
                }
            }
        }
        if has_gate && is_win && ok {
            return true;
        }
    }
    false
}

fn is_action_rec(rec: Option<&Rec>) -> bool {
    match rec {
        Some(r) => !r.jump.is_empty() && r.jump.split(',').count() == 8,
        None => false,
    }
}

/// `simChoice(world, session, overrides, variant)`.
pub fn sim_choice(world: &World, session: &Session, seed: u64, mode: Mode, variant: Variant, profile: Profile, scenario: Scenario) -> bool {
    let rec = match &session.current {
        Some(Cur::World(i)) => &world.events[*i],
        Some(Cur::Error(r)) => r,
        None => return true,
    };
    if let Some(rule) = override_choice_for(seed, mode, rec.id, profile, scenario) {
        return rule;
    }
    if !rec.has_choice {
        return true;
    }
    let y_id = crate::engine::sim_option_id(&rec.yes);
    let n_id = crate::engine::sim_option_id(&rec.no);
    let y_rec = y_id.and_then(|id| world.get(id).map(|i| &world.events[i]));
    let n_rec = n_id.and_then(|id| world.get(id).map(|i| &world.events[i]));
    if is_action_rec(y_rec) || is_action_rec(n_rec) {
        if is_action_rec(n_rec) && action_wins_for(world, &session.attrs, n_id.unwrap()) {
            return false;
        }
        if is_action_rec(y_rec) && action_wins_for(world, &session.attrs, y_id.unwrap()) {
            return true;
        }
        return false;
    }
    let magic = profile == Profile::Magic;
    let dead = |r: Option<&Rec>, tid: Option<i64>| match r {
        Some(rec) => rec.r#type == 1 || rec.r#type == 2 || (magic && tid == Some(RETIRE_EVENT)),
        None => false,
    };
    if dead(y_rec, y_id) && !dead(n_rec, n_id) {
        return false;
    }
    if variant == Variant::Alt {
        return false;
    }
    true
}

fn band_index(year: i64) -> Option<usize> {
    AGE_BANDS.iter().position(|&(a, b)| year >= a && year <= b)
}

// ---- Helpers mirroring JS Math.round / toFixed(1) ----

fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

fn round1(x: f64) -> f64 {
    js_round(x * 10.0) / 10.0
}

fn round2(x: f64) -> f64 {
    js_round(x * 100.0) / 100.0
}

/// `Number((stepSum / finished).toFixed(1))`: exact decimal rounding of the binary double,
/// ties away from zero (e.g. 745.14999999999998 -> 745.1, 1.25 -> 1.3), matching JS toFixed.
fn js_to_fixed1(x: f64) -> f64 {
    if !x.is_finite() { return x; }
    let neg = x < 0.0;
    let ax = x.abs();
    let s = format!("{:.60}", ax);
    let (int_part, frac_part) = s.split_once('.').unwrap_or((s.as_str(), ""));
    let bytes = frac_part.as_bytes();
    let d1 = if bytes.is_empty() { 0u64 } else { (bytes[0] - b'0') as u64 };
    let d2 = if bytes.len() < 2 { 0u64 } else { (bytes[1] - b'0') as u64 };
    let round_up = if d2 >= 5 { 1u64 } else { 0u64 };
    let int_val: u64 = int_part.parse().unwrap_or(0);
    let tenths = int_val * 10 + d1 + round_up;
    let out = tenths as f64 / 10.0;
    if neg { -out } else { out }
}

fn pct(sorted: &[i64], p: f64) -> i64 {
    let n = sorted.len();
    let raw = js_round((n as f64 - 1.0) * p);
    let i = (raw.max(0.0) as usize).min(n - 1);
    sorted[i]
}

fn dist_json(values: &[i64]) -> Option<Json> {
    if values.is_empty() {
        return None;
    }
    let mut sorted = values.to_vec();
    sorted.sort_unstable();
    let n = sorted.len();
    Some(obj(vec![
        ("min", num(sorted[0])),
        ("p10", num(pct(&sorted, 0.1))),
        ("median", num(pct(&sorted, 0.5))),
        ("p90", num(pct(&sorted, 0.9))),
        ("max", num(sorted[n - 1])),
        ("n", num(n as i64)),
    ]))
}

// ---- Extras (collect=true) ----

#[derive(Debug, Clone, Default)]
pub struct LifespanRow {
    pub visited: u64,
    pub pass: u64,
    pub pay: u64,
    pub retire: u64,
    pub other: u64,
}

#[derive(Debug, Clone, Default)]
pub struct CombatRow {
    /// Entries stored in COMBAT_ATTR_ORDER order: phy, str, wit, mag, agi, fam, charm.
    pub entries: Vec<[i64; 7]>,
    pub atk_pass: u64,
    pub def_pass: u64,
    pub either_win: u64,
}

#[derive(Debug, Clone)]
pub struct Extras {
    pub magic: bool,
    pub lifespan: Vec<LifespanRow>,
    pub gate_visits: Vec<u64>,
    pub combat: Vec<CombatRow>,
    /// [band][growth_keys(world) order]
    pub growth: Vec<Vec<i64>>,
    pub growth_events: HashMap<i64, (i64, u64)>,
    /// [snapshot][dist_keys(world) order]
    pub attr_at_age: Vec<Vec<Vec<i64>>>,
    pub d9902: u64,
    pub visited1100107: u64,
    pub r180: u64,
    pub r180_with202: u64,
    pub hub1000928: u64,
    pub hub1000928_ok: u64,
    pub visits1210182: u64,
    pub visits1210183: u64,
    pub visits1210184: u64,
    pub visits1210180: u64,
}

impl Extras {
    pub fn new(world: &World, magic: bool) -> Extras {
        let gate_count = if magic { LIFESPAN_GATES.len() } else { 0 };
        let scene_count = if magic { COMBAT_SCENES.len() } else { 0 };
        let gk = growth_keys(world).len();
        Extras {
            magic,
            lifespan: vec![LifespanRow::default(); gate_count],
            gate_visits: vec![0; gate_count],
            combat: vec![CombatRow::default(); scene_count],
            growth: vec![vec![0; gk]; AGE_BANDS.len()],
            growth_events: HashMap::new(),
            attr_at_age: vec![Vec::new(); AGE_SNAPSHOTS.len()],
            d9902: 0,
            visited1100107: 0,
            r180: 0,
            r180_with202: 0,
            hub1000928: 0,
            hub1000928_ok: 0,
            visits1210182: 0,
            visits1210183: 0,
            visits1210184: 0,
            visits1210180: 0,
        }
    }

    pub fn to_json(&self, world: &World) -> Json {
        let lifespan = if self.magic {
            Json::Obj(
                LIFESPAN_GATES
                    .iter()
                    .enumerate()
                    .map(|(i, g)| {
                        let row = &self.lifespan[i];
                        (
                            g.id.to_string(),
                            obj(vec![
                                ("route", s(g.route)),
                                ("age", num(g.age)),
                                ("visited", num(row.visited as i64)),
                                ("pass", num(row.pass as i64)),
                                ("pay", num(row.pay as i64)),
                                ("retire", num(row.retire as i64)),
                                ("other", num(row.other as i64)),
                            ]),
                        )
                    })
                    .collect(),
            )
        } else {
            Json::Obj(Vec::new())
        };
        let combat_keys = combat_attr_keys(world);
        let combat = if self.magic {
            Json::Obj(
                COMBAT_SCENES
                    .iter()
                    .enumerate()
                    .map(|(i, sc)| {
                        let c = &self.combat[i];
                        let n = c.entries.len() as i64;
                        let attrs = Json::Obj(
                            combat_keys
                                .iter()
                                .enumerate()
                                .map(|(k, key)| {
                                    let col: Vec<i64> = c.entries.iter().map(|e| e[k]).collect();
                                    (key.clone(), dist_json(&col).unwrap_or(Json::Null))
                                })
                                .collect(),
                        );
                        (
                            sc.id.to_string(),
                            obj(vec![
                                ("name", s(sc.name)),
                                ("entry", num(sc.entry)),
                                ("entered", num(n)),
                                ("attrs", attrs),
                                ("atkPass", num(c.atk_pass as i64)),
                                ("defPass", num(c.def_pass as i64)),
                                ("eitherWin", num(c.either_win as i64)),
                                ("atkPct", if n > 0 { Json::Num(round1(c.atk_pass as f64 / n as f64 * 100.0)) } else { Json::Null }),
                                ("defPct", if n > 0 { Json::Num(round1(c.def_pass as f64 / n as f64 * 100.0)) } else { Json::Null }),
                                ("winPct", if n > 0 { Json::Num(round1(c.either_win as f64 / n as f64 * 100.0)) } else { Json::Null }),
                            ]),
                        )
                    })
                    .collect(),
            )
        } else {
            Json::Obj(Vec::new())
        };
        let gkeys = growth_keys(world);
        let growth = Json::Obj(
            AGE_BAND_LABELS
                .iter()
                .enumerate()
                .map(|(b, label)| {
                    let row = &self.growth[b];
                    (
                        label.to_string(),
                        Json::Obj(gkeys.iter().enumerate().map(|(k, key)| (key.clone(), num(row[k]))).collect()),
                    )
                })
                .collect(),
        );
        let mut ge: Vec<(i64, i64, u64)> = self.growth_events.iter().map(|(&id, &(gain, visits))| (id, gain, visits)).collect();
        ge.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        let top_growth = ge
            .into_iter()
            .take(12)
            .map(|(id, gain, visits)| {
                obj(vec![
                    ("id", num(id)),
                    ("gain", num(gain)),
                    ("visits", num(visits as i64)),
                    ("avgGain", Json::Num(round2(gain as f64 / visits as f64))),
                ])
            })
            .collect();
        let dkeys = dist_keys(world);
        let attr_at_age = Json::Obj(
            AGE_SNAPSHOTS
                .iter()
                .enumerate()
                .map(|(i, age)| {
                    let rows = &self.attr_at_age[i];
                    let value = if rows.is_empty() {
                        Json::Null
                    } else {
                        let mut entries: Vec<(String, Json)> = vec![("n".to_string(), num(rows.len() as i64))];
                        for (k, key) in dkeys.iter().enumerate() {
                            let col: Vec<i64> = rows.iter().map(|r| r[k]).collect();
                            entries.push((key.clone(), dist_json(&col).unwrap_or(Json::Null)));
                        }
                        Json::Obj(entries)
                    };
                    (age.to_string(), value)
                })
                .collect(),
        );
        let mut entries: Vec<(String, Json)> = vec![
            ("lifespan".to_string(), lifespan),
            ("combat".to_string(), combat),
            ("growth".to_string(), growth),
            ("topGrowthEvents".to_string(), arr(top_growth)),
            ("attrAtAge".to_string(), attr_at_age),
        ];
        if self.magic {
            entries.push(("d9902".to_string(), num(self.d9902 as i64)));
            entries.push(("visited1100107".to_string(), num(self.visited1100107 as i64)));
            entries.push(("r180".to_string(), num(self.r180 as i64)));
            entries.push(("r180With202".to_string(), num(self.r180_with202 as i64)));
            entries.push(("hub1000928".to_string(), num(self.hub1000928 as i64)));
            entries.push(("hub1000928Ok".to_string(), num(self.hub1000928_ok as i64)));
            entries.push((
                "groups1210181".to_string(),
                obj(vec![
                    ("1210182", num(self.visits1210182 as i64)),
                    ("1210183", num(self.visits1210183 as i64)),
                    ("1210184", num(self.visits1210184 as i64)),
                ]),
            ));
        }
        Json::Obj(entries)
    }
}

// ---- Result structures ----

#[derive(Debug, Clone)]
pub struct LifeRow {
    pub seed: u64,
    pub rng_seed: i32,
    pub status: &'static str,
    pub finished: bool,
    pub reason: String,
    pub year: i64,
    pub steps: u64,
    pub pseudo: bool,
    pub dead_loop: bool,
    pub over330: bool,
    pub history: Vec<i64>,
    pub attrs: Vec<i64>,
    pub resources: Option<Vec<i64>>,
    pub talents: Vec<i64>,
    pub consumed: Vec<i64>,
    pub profession: i64,
    pub site: i64,
    pub events_played: u64,
    pub final_id: Option<i64>,
}

impl LifeRow {
    pub fn to_json(&self, world: &World) -> Json {
        let mut entries: Vec<(String, Json)> = vec![
            ("seed".to_string(), num(self.seed as i64)),
            ("rngSeed".to_string(), num(self.rng_seed as i64)),
            ("status".to_string(), s(self.status)),
            ("finished".to_string(), Json::Bool(self.finished)),
            ("reason".to_string(), s(&self.reason)),
            ("year".to_string(), num(self.year)),
            ("steps".to_string(), num(self.steps as i64)),
            ("pseudo".to_string(), Json::Bool(self.pseudo)),
            ("deadLoop".to_string(), Json::Bool(self.dead_loop)),
            ("over330".to_string(), Json::Bool(self.over330)),
            ("history".to_string(), arr(self.history.iter().map(|&id| num(id)).collect())),
            (
                "attrs".to_string(),
                Json::Obj(
                    world
                        .attr_keys
                        .iter()
                        .enumerate()
                        .map(|(i, k)| (k.clone(), num(self.attrs.get(i).copied().unwrap_or(0))))
                        .collect(),
                ),
            ),
        ];
        if let Some(res) = &self.resources {
            entries.push((
                "resources".to_string(),
                Json::Obj(
                    world
                        .resource_keys
                        .iter()
                        .enumerate()
                        .map(|(i, k)| (k.clone(), num(res.get(i).copied().unwrap_or(0))))
                        .collect(),
                ),
            ));
        }
        entries.push(("talents".to_string(), arr(self.talents.iter().map(|&t| num(t)).collect())));
        entries.push(("consumed".to_string(), arr(self.consumed.iter().map(|&c| num(c)).collect())));
        entries.push(("profession".to_string(), num(self.profession)));
        entries.push(("site".to_string(), num(self.site)));
        entries.push(("eventsPlayed".to_string(), num(self.events_played as i64)));
        entries.push(("finalId".to_string(), opt_num(self.final_id)));
        Json::Obj(entries)
    }
}

#[derive(Debug, Clone)]
pub struct SimResult {
    pub seeds: u64,
    pub mode: Mode,
    pub variant: Variant,
    pub pass: bool,
    pub finished: u64,
    pub reached330: u64,
    pub early_ended: u64,
    pub early_teen: u64,
    pub pseudo_events: u64,
    pub dead_loops: u64,
    pub over330: u64,
    pub residue: u64,
    pub reasons: BTreeMap<String, u64>,
    pub min_year: Option<i64>,
    pub max_year: i64,
    pub avg_steps: f64,
    pub overlay_adds_visited: u64,
    pub overlay_adds_total: u64,
    pub samples_pseudo: Vec<Json>,
    pub samples_loops: Vec<Json>,
    pub samples_over330: Vec<Json>,
    pub samples_residue: Vec<Json>,
    pub extras: Option<Extras>,
    pub lives: Option<Vec<LifeRow>>,
}

impl SimResult {
    pub fn simulation_json(&self) -> Json {
        obj(vec![
            ("seeds", num(self.seeds as i64)),
            ("mode", s(self.mode.as_str())),
            ("variant", s(self.variant.as_str())),
            ("pass", Json::Bool(self.pass)),
            ("finished", num(self.finished as i64)),
            ("reached330", num(self.reached330 as i64)),
            ("earlyEnded", num(self.early_ended as i64)),
            ("earlyTeen", num(self.early_teen as i64)),
            ("pseudoEvents", num(self.pseudo_events as i64)),
            ("deadLoops", num(self.dead_loops as i64)),
            ("over330", num(self.over330 as i64)),
            ("residue", num(self.residue as i64)),
            (
                "reasons",
                Json::Obj(self.reasons.iter().map(|(k, &v)| (k.clone(), num(v as i64))).collect()),
            ),
            ("minYear", opt_num(self.min_year)),
            ("maxYear", num(self.max_year)),
            ("avgSteps", Json::Num(self.avg_steps)),
            ("overlayAddsVisited", num(self.overlay_adds_visited as i64)),
            ("overlayAddsTotal", num(self.overlay_adds_total as i64)),
            (
                "samples",
                obj(vec![
                    ("pseudo", arr(self.samples_pseudo.clone())),
                    ("loops", arr(self.samples_loops.clone())),
                    ("over330", arr(self.samples_over330.clone())),
                    ("residue", arr(self.samples_residue.clone())),
                ]),
            ),
        ])
    }

    pub fn to_json(&self, world: &World) -> Json {
        let mut entries = vec![("simulation".to_string(), self.simulation_json())];
        if let Some(ex) = &self.extras {
            entries.push(("extras".to_string(), ex.to_json(world)));
        }
        if let Some(lives) = &self.lives {
            entries.push(("lives".to_string(), arr(lives.iter().map(|l| l.to_json(world)).collect())));
        }
        Json::Obj(entries)
    }
}

/// Run the unified-policy simulation for seeds `seed_base+1 ..= seed_base+seeds`.
pub fn simulate(world: &World, opts: &SimOptions) -> SimResult {
    let magic = opts.profile == Profile::Magic;
    let gates: &[GateDef] = if magic { &LIFESPAN_GATES } else { &[] };
    let scenes: &[SceneDef] = if magic { &COMBAT_SCENES } else { &[] };
    let overlay_add_ids: HashSet<i64> = opts.overlay_add_ids.iter().copied().collect();
    let gkeys = growth_keys(world);
    let dkeys = dist_keys(world);
    let dist_idx: Vec<Option<usize>> = dkeys.iter().map(|k| world.attr_pos.get(k).copied()).collect();
    let mut res = SimResult {
        seeds: opts.seeds,
        mode: opts.mode,
        variant: opts.variant,
        pass: true,
        finished: 0,
        reached330: 0,
        early_ended: 0,
        early_teen: 0,
        pseudo_events: 0,
        dead_loops: 0,
        over330: 0,
        residue: 0,
        reasons: BTreeMap::new(),
        min_year: None,
        max_year: 0,
        avg_steps: 0.0,
        overlay_adds_visited: 0,
        overlay_adds_total: overlay_add_ids.len() as u64,
        samples_pseudo: Vec::new(),
        samples_loops: Vec::new(),
        samples_over330: Vec::new(),
        samples_residue: Vec::new(),
        extras: if opts.collect { Some(Extras::new(world, magic)) } else { None },
        lives: if opts.lives { Some(Vec::new()) } else { None },
    };
    let mut visited_lives: HashMap<i64, u64> = HashMap::new();
    let mut step_sum: i64 = 0;
    let mut visited_adds: HashSet<i64> = HashSet::new();

    for i in 1..=opts.seeds {
        let seed = opts.seed_base + i;
        let rng_seed = (seed as i64 * 7919 + 13) as i32;
        let mut session = Session::new(world, rng_seed, opts.variant);
        apply_allocation_world(seed, opts.mode, &mut session.attrs, world);

        let mut seen: HashSet<i64> = HashSet::new();
        let mut snapshots: [Option<Vec<i64>>; 6] = std::array::from_fn(|_| None);
        let mut prev_attrs = session.attrs.clone();
        let mut steps: u64 = 0;
        let mut failed = false;
        let mut fail_status: &'static str = "failed";
        let mut over_flagged = false;

        let make_life = |session: &Session, status: &'static str, steps: u64, over330: bool| -> LifeRow {
            let mut talents: Vec<i64> = session.talent_ids.iter().copied().collect();
            talents.sort_unstable();
            let mut consumed: Vec<i64> = session.consumed.iter().copied().collect();
            consumed.sort_unstable();
            let final_id = session.current.as_ref().map(|c| match c {
                Cur::World(idx) => world.events[*idx].id,
                Cur::Error(r) => r.id,
            });
            LifeRow {
                seed,
                rng_seed,
                status,
                finished: session.finished,
                reason: session.reason.clone(),
                year: session.year,
                steps,
                pseudo: status == "pseudo",
                dead_loop: status == "deadloop",
                over330,
                history: session.history.iter().map(|h| h.id).collect(),
                attrs: session.attrs.clone(),
                resources: if world.resource_defs.is_empty() { None } else { Some(session.resources.clone()) },
                talents,
                consumed,
                profession: session.profession,
                site: session.site,
                events_played: session.events_played,
                final_id,
            }
        };

        if !session.start(opts.root_id) {
            res.pseudo_events += 1;
            res.samples_pseudo.push(obj(vec![
                ("seed", num(seed as i64)),
                ("id", num(opts.root_id)),
                ("reason", s("start-failed")),
            ]));
            if let Some(lives) = res.lives.as_mut() {
                lives.push(make_life(&session, "pseudo", 0, false));
            }
            continue;
        }

        while !session.finished && steps < MAX_SIM_STEPS {
            let cur = match &session.current {
                Some(c) => c.clone(),
                None => {
                    failed = true;
                    break;
                }
            };
            let (cur_id, content_pseudo) = {
                let rec = match &cur {
                    Cur::World(idx) => &world.events[*idx],
                    Cur::Error(r) => r,
                };
                (rec.id, rec.content.starts_with("事件目标不可用"))
            };
            if content_pseudo {
                res.pseudo_events += 1;
                if res.samples_pseudo.len() < 8 {
                    res.samples_pseudo.push(obj(vec![("seed", num(seed as i64)), ("id", num(cur_id))]));
                }
                failed = true;
                fail_status = "pseudo";
                break;
            }
            if session.year > MAX_YEAR && !over_flagged {
                over_flagged = true;
                res.over330 += 1;
                if res.samples_over330.len() < 8 {
                    res.samples_over330.push(obj(vec![
                        ("seed", num(seed as i64)),
                        ("year", num(session.year)),
                        ("id", num(cur_id)),
                    ]));
                }
            }
            if overlay_add_ids.contains(&cur_id) {
                visited_adds.insert(cur_id);
            }
            if let Some(ex) = res.extras.as_mut() {
                if seen.insert(cur_id) {
                    *visited_lives.entry(cur_id).or_insert(0) += 1;
                    for (gi, g) in gates.iter().enumerate() {
                        if g.hubs.contains(&cur_id) || g.pass.contains(&cur_id) || g.pay.contains(&cur_id) {
                            ex.gate_visits[gi] += 1;
                        }
                    }
                }
                if let Some(si) = scenes.iter().position(|sc| sc.entry == cur_id) {
                    let mut row = [0i64; 7];
                    for (k, key) in COMBAT_ATTR_ORDER.iter().enumerate() {
                        row[k] = world.attr_pos.get(*key).map(|&idx| session.attrs[idx]).unwrap_or(0);
                    }
                    let atk = scenes[si].atk;
                    let def = scenes[si].def;
                    let atk_ok = action_wins_for(world, &session.attrs, atk);
                    let def_ok = action_wins_for(world, &session.attrs, def);
                    let c = &mut ex.combat[si];
                    c.entries.push(row);
                    if atk_ok {
                        c.atk_pass += 1;
                    }
                    if def_ok {
                        c.def_pass += 1;
                    }
                    if atk_ok || def_ok {
                        c.either_win += 1;
                    }
                }
                for (ai, &age) in AGE_SNAPSHOTS.iter().enumerate() {
                    if session.year >= age && snapshots[ai].is_none() {
                        let mut snap = vec![0i64; dist_idx.len()];
                        for (k, idx) in dist_idx.iter().enumerate() {
                            if let Some(i) = idx {
                                snap[k] = session.attrs[*i];
                            }
                        }
                        snapshots[ai] = Some(snap);
                    }
                }
                let mut event_gain: i64 = 0;
                let band_row = band_index(session.year);
                for (ki, key) in gkeys.iter().enumerate() {
                    let aidx = match world.attr_pos.get(key) {
                        Some(&i) => i,
                        None => continue,
                    };
                    let d = session.attrs[aidx] - prev_attrs[aidx];
                    if d != 0 {
                        if let Some(bi) = band_row {
                            ex.growth[bi][ki] += d;
                        }
                    }
                    if key != "lick" && d > 0 {
                        event_gain += d;
                    }
                }
                if event_gain > 0 {
                    let ge = ex.growth_events.entry(cur_id).or_insert((0, 0));
                    ge.0 += event_gain;
                    ge.1 += 1;
                }
                prev_attrs = session.attrs.clone();
            }

            let has_choice = match &cur {
                Cur::World(idx) => world.events[*idx].has_choice,
                Cur::Error(r) => r.has_choice,
            };
            if has_choice {
                let yes = sim_choice(world, &session, seed, opts.mode, opts.variant, opts.profile, opts.scenario);
                if !session.choose(yes) {
                    res.pseudo_events += 1;
                    if res.samples_pseudo.len() < 8 {
                        res.samples_pseudo.push(obj(vec![
                            ("seed", num(seed as i64)),
                            ("id", num(cur_id)),
                            ("reason", s("choose-failed")),
                        ]));
                    }
                    failed = true;
                    fail_status = "pseudo";
                    break;
                }
            } else if !session.proceed() && !session.finished {
                failed = true;
                break;
            }
            steps += 1;
        }

        if failed {
            if let Some(lives) = res.lives.as_mut() {
                lives.push(make_life(&session, fail_status, steps, over_flagged));
            }
            continue;
        }
        if !session.finished && steps >= MAX_SIM_STEPS {
            res.dead_loops += 1;
            if res.samples_loops.len() < 8 {
                let last_id = session.current.as_ref().map(|c| match c {
                    Cur::World(idx) => world.events[*idx].id,
                    Cur::Error(r) => r.id,
                });
                res.samples_loops.push(obj(vec![
                    ("seed", num(seed as i64)),
                    ("lastId", opt_num(last_id)),
                ]));
            }
            if let Some(lives) = res.lives.as_mut() {
                lives.push(make_life(&session, "deadloop", steps, false));
            }
            continue;
        }
        if let Some(lives) = res.lives.as_mut() {
            lives.push(make_life(&session, "finished", steps, over_flagged));
        }
        step_sum += steps as i64;
        res.finished += 1;
        let year = session.year;
        if year == MAX_YEAR {
            res.reached330 += 1;
        }
        if year < 300 {
            res.early_ended += 1;
            if year <= 16 {
                res.early_teen += 1;
            }
        }
        res.min_year = Some(match res.min_year {
            Some(m) => m.min(year),
            None => year,
        });
        res.max_year = res.max_year.max(year);
        *res.reasons.entry(session.reason.clone()).or_insert(0) += 1;

        if magic && year >= 300 && year <= MAX_YEAR {
            let mut left: Vec<Json> = TEMP_MARKERS
                .iter()
                .filter(|&&m| session.has_talent(m))
                .map(|&m| num(m))
                .collect();
            if session.has_talent(9955) && session.has_talent(9956) {
                left.push(s("9955+9956"));
            }
            if !left.is_empty() {
                res.residue += 1;
                if res.samples_residue.len() < 8 {
                    res.samples_residue.push(obj(vec![
                        ("seed", num(seed as i64)),
                        ("year", num(year)),
                        ("markers", arr(left)),
                    ]));
                }
            }
        }

        if let Some(ex) = res.extras.as_mut() {
            for h in &session.history {
                if seen.insert(h.id) {
                    *visited_lives.entry(h.id).or_insert(0) += 1;
                }
            }
            for (gi, g) in gates.iter().enumerate() {
                let detected = g.hubs.iter().any(|id| seen.contains(id))
                    || g.pass.iter().any(|id| seen.contains(id))
                    || g.pay.iter().any(|id| seen.contains(id));
                if !detected {
                    continue;
                }
                let row = &mut ex.lifespan[gi];
                row.visited += 1;
                if g.pass.iter().any(|id| seen.contains(id)) {
                    row.pass += 1;
                } else if g.pay.iter().any(|id| seen.contains(id)) {
                    row.pay += 1;
                } else if seen.contains(&RETIRE_EVENT) {
                    row.retire += 1;
                } else {
                    row.other += 1;
                }
            }
            for ai in 0..AGE_SNAPSHOTS.len() {
                if let Some(snap) = &snapshots[ai] {
                    ex.attr_at_age[ai].push(snap.clone());
                }
            }
            if magic {
                if session.has_talent(9902) {
                    ex.d9902 += 1;
                }
                if seen.contains(&1100107) {
                    ex.visited1100107 += 1;
                }
                if seen.contains(&1210180) {
                    ex.visits1210180 += 1;
                    ex.r180 += 1;
                    if session.has_talent(202) {
                        ex.r180_with202 += 1;
                    }
                }
                if seen.contains(&1210182) {
                    ex.visits1210182 += 1;
                }
                if seen.contains(&1210183) {
                    ex.visits1210183 += 1;
                }
                if seen.contains(&1210184) {
                    ex.visits1210184 += 1;
                }
                if seen.contains(&1000928) {
                    ex.hub1000928 += 1;
                    if seen.contains(&1000991) && seen.contains(&1000997) {
                        ex.hub1000928_ok += 1;
                    }
                }
            }
        }
    }

    res.avg_steps = if res.finished > 0 { js_to_fixed1(step_sum as f64 / res.finished as f64) } else { 0.0 };
    res.overlay_adds_visited = visited_adds.len() as u64;
    res.pass = res.pseudo_events == 0 && res.dead_loops == 0 && res.over330 == 0 && res.residue == 0;
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allocation_matches_policy_table() {
        let mut a = [0i64; 8];
        apply_allocation(1, Mode::Natural, &mut a);
        assert_eq!((a[1], a[2]), (10, 10));
        a = [0; 8];
        apply_allocation(2, Mode::Natural, &mut a);
        assert_eq!((a[1], a[2]), (15, 5));
        a = [0; 8];
        apply_allocation(3, Mode::Natural, &mut a);
        assert_eq!((a[0], a[2]), (10, 10));
        a = [0; 8];
        apply_allocation(4, Mode::NoSchool, &mut a);
        assert_eq!(a[1], 20);
    }

    #[test]
    fn overrides_match_policy_table() {
        assert_eq!(override_choice(1, Mode::Natural, 1100100), Some(true));
        assert_eq!(override_choice(1, Mode::Natural, 1100103), Some(true));
        assert_eq!(override_choice(2, Mode::Natural, 1100103), Some(false));
        assert_eq!(override_choice(2, Mode::Natural, 9020300), Some(true));
        assert_eq!(override_choice(3, Mode::Natural, 9020400), Some(true));
        assert_eq!(override_choice(4, Mode::Natural, 1210186), Some(true));
        assert_eq!(override_choice(5, Mode::Natural, 1210188), Some(false));
        assert_eq!(override_choice(3, Mode::NoSchool, 1100100), Some(false));
        assert_eq!(override_choice(3, Mode::NoSchool, 9020003), Some(true));
        assert_eq!(override_choice(3, Mode::NoSchool, 1234567), None);
        // Generic worlds have no magic override table; named scenarios patch the magic table only.
        assert_eq!(override_choice_for(1, Mode::Natural, 1100100, Profile::Generic, Scenario::Natural), None);
        assert_eq!(override_choice_for(3, Mode::NoSchool, 9020003, Profile::Generic, Scenario::NoSchool), None);
        assert_eq!(override_choice_for(1, Mode::NoSchool, 9020300, Profile::Magic, Scenario::Contract200), Some(true));
        assert_eq!(override_choice_for(1, Mode::Natural, 1210058, Profile::Magic, Scenario::FirestoneFound), Some(false));
        assert_eq!(override_choice_for(1, Mode::Natural, 1210060, Profile::Magic, Scenario::FirestoneAbsorb), Some(false));
        assert_eq!(override_choice_for(1, Mode::Natural, 1210060, Profile::Magic, Scenario::FirestoneFound), Some(true));
        assert_eq!(override_choice_for(1, Mode::Natural, 9020300, Profile::Generic, Scenario::Natural), None);
    }

    #[test]
    fn rounding_matches_js() {
        assert_eq!(js_to_fixed1(1.25), 1.3);
        assert_eq!(js_to_fixed1(311.26), 311.3);
        assert_eq!(js_to_fixed1(745.15), 745.1);
        assert_eq!(js_to_fixed1(1.35), 1.4);
        assert_eq!(round1(62.5), 62.5);
        assert_eq!(round2(1.005), 1.0);
    }
}
