//! Exact port of the generic base subset of `web/core/engine/engine-core.js`:
//! `Rec`, `World`, `Session` (start/enter/choose/proceed/year_change/apply/pickFatherEvent/
//! pickJumpTarget/pickWeighted/baseCanUse) with the default `base` mechanics.
//!
//! Supported payload shape: any built-in world payload with the default 8 attributes or E2
//! `attributes` / `resources` definitions, event `effects` / `resourceEffects` / `gates` /
//! `resourceGates` maps in extra columns 45..48, and 45-column rows for legacy worlds.
//! E1 `mechanics` (hooks/custom attrs) and E3 `mechanics.script` are NOT implemented: payloads /
//! manifests that declare them are rejected loudly instead of silently diverging from the JS engine.

use crate::json::{format_js_number, js_parse_int, js_to_number, Json};
use crate::rng::{Rng, UnityRandom};
use std::collections::{HashMap, HashSet};

pub const ATTR_KEYS: [&str; 8] = ["str", "wit", "mag", "fam", "phy", "lick", "agi", "charm"];
pub const GATE_MIN: i64 = -2_147_483_648;
pub const GATE_MAX: i64 = 2_147_483_647;

// Compact-row column indexes (engine-core.js `F`).
const F_PID: usize = 0;
const F_CONTENT: usize = 1;
const F_WEIGHT: usize = 2;
const F_YEARS: usize = 3;
const F_JUMP: usize = 4;
const F_YES: usize = 5;
const F_NO: usize = 6;
const F_TYPE: usize = 7;
const F_ISMAIN: usize = 8;
const F_SITE: usize = 9;
const F_ISSITE: usize = 10;
const F_ISPROFESSION: usize = 11;
const F_PROFESSION: usize = 12;
const F_TALENT_ID: usize = 13;
const F_ISTALENT_ID: usize = 14;
const F_DELTALENT: usize = 15;
const F_BRANCHYEARS: usize = 16;
const F_ATTR_BASE: usize = 17;
const F_LESS_BASE: usize = 25;
const F_IS_BASE: usize = 33;
const F_NUMBER: usize = 41;
// ADR-0113 E2 optional extension columns (only present when the event declares them).
const F_EFFECTS: usize = 45;
const F_RESOURCE_EFFECTS: usize = 46;
const F_GATES: usize = 47;
const F_RESOURCE_GATES: usize = 48;

pub fn attr_legacy_index(key: &str) -> Option<usize> {
    ATTR_KEYS.iter().position(|&k| k == key)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeyDef {
    pub key: String,
    pub initial: i64,
    pub min: Option<i64>,
    pub max: Option<i64>,
}

impl KeyDef {
    pub fn clamp(&self, value: i64) -> i64 {
        let mut n = value;
        if let Some(min) = self.min {
            if n < min {
                n = min;
            }
        }
        if let Some(max) = self.max {
            if n > max {
                n = max;
            }
        }
        n
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Variant {
    Natural,
    MaxRoll,
    MinRoll,
    Alt,
}

impl Variant {
    pub fn as_str(self) -> &'static str {
        match self {
            Variant::Natural => "natural",
            Variant::MaxRoll => "maxroll",
            Variant::MinRoll => "minroll",
            Variant::Alt => "alt",
        }
    }

    pub fn parse(s: &str) -> Option<Variant> {
        match s {
            "natural" => Some(Variant::Natural),
            "maxroll" => Some(Variant::MaxRoll),
            "minroll" => Some(Variant::MinRoll),
            "alt" => Some(Variant::Alt),
            _ => None,
        }
    }
}

/// `parseBranchRange` in engine-core.js.
pub fn parse_branch_range(s: &str) -> Option<(i64, i64)> {
    if s.is_empty() {
        return None;
    }
    let parts: Vec<&str> = s.split('-').collect();
    if parts.len() < 2 {
        return None;
    }
    let a = js_parse_int(parts[0])?;
    let b = js_parse_int(parts[1])?;
    Some((a, b))
}

/// `parseJsonMapCell` in engine-core.js: object cell or JSON object string; anything else -> empty.
fn parse_map_cell(cell: &Json) -> Option<Json> {
    match cell {
        Json::Obj(_) => Some(cell.clone()),
        Json::Str(s) => {
            let t = s.trim();
            if t.is_empty() {
                return None;
            }
            match crate::json::parse(t) {
                Ok(v @ Json::Obj(_)) => Some(v),
                _ => None,
            }
        }
        _ => None,
    }
}

fn parse_int_map(cell: &Json) -> HashMap<String, i64> {
    let mut out = HashMap::new();
    if let Some(Json::Obj(entries)) = parse_map_cell(cell) {
        for (k, v) in entries {
            out.insert(k, v.to_int(0));
        }
    }
    out
}

fn parse_gate_map(cell: &Json) -> HashMap<String, (Option<i64>, Option<i64>)> {
    let mut out = HashMap::new();
    if let Some(Json::Obj(entries)) = parse_map_cell(cell) {
        for (k, gate) in entries {
            if let Json::Obj(fields) = gate {
                let bound = |which: &str| -> Option<i64> {
                    let raw = fields.iter().find(|(name, _)| name == which).map(|(_, v)| v)?;
                    if raw.is_blank() {
                        return None;
                    }
                    raw.to_int_opt(0)
                };
                out.insert(k, (bound("min"), bound("max")));
            }
        }
    }
    out
}

#[derive(Debug, Clone)]
pub struct Rec {
    pub id: i64,
    pub id_key: String,
    pub pid: String,
    pub content: String,
    pub weight: i64,
    pub years: i64,
    pub number: i64,
    pub branchyears: String,
    pub branch_range: Option<(i64, i64)>,
    pub jump: String,
    pub jump_ids: Vec<i64>,
    pub yes: String,
    pub no: String,
    pub has_choice: bool,
    pub r#type: i64,
    pub ismain: i64,
    pub deltalent: i64,
    pub talent_id: i64,
    pub is_talent_id: i64,
    pub is_profession: i64,
    pub profession: i64,
    pub site: i64,
    pub issite: i64,
    pub delta: [i64; 8],
    pub is_for: [i64; 8],
    pub less_for: [i64; 8],
    pub effects: HashMap<String, i64>,
    pub resource_effects: HashMap<String, i64>,
    pub gates: HashMap<String, (Option<i64>, Option<i64>)>,
    pub resource_gates: HashMap<String, (Option<i64>, Option<i64>)>,
}

impl Rec {
    pub fn from_row(id: i64, id_key: &str, row: &[Json]) -> Rec {
        let null = Json::Null;
        let cell = |i: usize| -> &Json { row.get(i).unwrap_or(&null) };
        let branchyears = cell(F_BRANCHYEARS).or_empty_string().trim().to_string();
        let branch_range = parse_branch_range(&branchyears);
        let jump = cell(F_JUMP).or_empty_string().trim().to_string();
        let mut jump_ids = Vec::new();
        if !jump.is_empty() {
            for part in jump.split(',') {
                let n = js_parse_int(part.trim()).unwrap_or(0);
                if n >= 1 {
                    jump_ids.push(n);
                }
            }
        }
        let yes = cell(F_YES).or_empty_string();
        let no = cell(F_NO).or_empty_string();
        let has_choice = !yes.trim().is_empty() || !no.trim().is_empty();
        let mut delta = [0i64; 8];
        let mut is_for = [0i64; 8];
        let mut less_for = [0i64; 8];
        for i in 0..8 {
            delta[i] = cell(F_ATTR_BASE + i).to_int(0);
            let raw_i = cell(F_IS_BASE + i);
            is_for[i] = if raw_i.is_blank() { GATE_MIN } else { raw_i.to_int(0) };
            let raw_l = cell(F_LESS_BASE + i);
            less_for[i] = if raw_l.is_blank() { GATE_MAX } else { raw_l.to_int(0) };
        }
        Rec {
            id,
            id_key: id_key.to_string(),
            pid: cell(F_PID).or_empty_string(),
            content: cell(F_CONTENT).or_empty_string(),
            weight: cell(F_WEIGHT).to_int(0),
            years: cell(F_YEARS).to_int(0),
            number: cell(F_NUMBER).to_int(0),
            branchyears,
            branch_range,
            jump,
            jump_ids,
            yes,
            no,
            has_choice,
            r#type: cell(F_TYPE).to_int(0),
            ismain: cell(F_ISMAIN).to_int(0),
            deltalent: cell(F_DELTALENT).to_int(0),
            talent_id: cell(F_TALENT_ID).to_int(0),
            is_talent_id: cell(F_ISTALENT_ID).to_int(0),
            is_profession: cell(F_ISPROFESSION).to_int(0),
            profession: cell(F_PROFESSION).to_int(0),
            site: cell(F_SITE).to_int(0),
            issite: cell(F_ISSITE).to_int(0),
            delta,
            is_for,
            less_for,
            effects: parse_int_map(cell(F_EFFECTS)),
            resource_effects: parse_int_map(cell(F_RESOURCE_EFFECTS)),
            gates: parse_gate_map(cell(F_GATES)),
            resource_gates: parse_gate_map(cell(F_RESOURCE_GATES)),
        }
    }

    pub fn is_end(&self) -> bool {
        self.r#type == 1 || self.r#type == 2
    }

    /// `Rec.optionId(raw)` in engine-core.js (used by `choose`): trims, parseInt after last '-'.
    pub fn option_id(&self, raw: &str) -> String {
        let s = raw;
        if s.trim().is_empty() {
            return String::new();
        }
        let t = s.trim();
        let i = match t.rfind('-') {
            Some(i) => i,
            None => return String::new(),
        };
        let tail = t[i + 1..].trim();
        match js_parse_int(tail) {
            Some(n) if n >= 1 => n.to_string(),
            _ => String::new(),
        }
    }
}

#[derive(Debug)]
pub struct World {
    pub events: Vec<Rec>,
    pub index: HashMap<i64, usize>,
    pub pools: HashMap<String, Vec<usize>>,
    pub roots: Vec<i64>,
    pub attr_defs: Vec<KeyDef>,
    pub resource_defs: Vec<KeyDef>,
    pub attr_keys: Vec<String>,
    pub resource_keys: Vec<String>,
    pub attr_pos: HashMap<String, usize>,
    pub resource_pos: HashMap<String, usize>,
}

fn parse_key_defs(raw: &Json, where_name: &str) -> Result<Vec<KeyDef>, String> {
    let items = raw.as_arr().ok_or_else(|| format!("{} must be an array", where_name))?;
    if items.is_empty() {
        return Err(format!("{} must be a non-empty array", where_name));
    }
    let mut seen: HashSet<String> = HashSet::new();
    let mut out = Vec::with_capacity(items.len());
    for (i, item) in items.iter().enumerate() {
        if item.as_obj().is_none() {
            return Err(format!("{}[{}] must be an object", where_name, i));
        }
        let key = item
            .get("key")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .ok_or_else(|| format!("{}[{}]: key is required", where_name, i))?;
        if key.is_empty() || key.len() > 32 {
            return Err(format!("{}[{}]: invalid key \"{}\"", where_name, i, key));
        }
        if !seen.insert(key.clone()) {
            return Err(format!("{}: duplicate key \"{}\"", where_name, key));
        }
        let initial = item.get("initial").map(|v| v.to_int(0)).unwrap_or(0);
        let bound = |name: &str| -> Option<i64> {
            let raw = item.get(name)?;
            if raw.is_null() || raw.is_blank() {
                return None;
            }
            raw.to_int_opt(0)
        };
        let min = bound("min");
        let max = bound("max");
        if let (Some(a), Some(b)) = (min, max) {
            if a > b {
                return Err(format!("{}: min must be <= max", where_name));
            }
        }
        out.push(KeyDef { key, initial, min, max });
    }
    Ok(out)
}

impl World {
    pub fn from_payload(payload: &Json) -> Result<World, String> {
        // E1 mechanics: only absent/null/`base` (without hooks/attrs/custom config) is supported.
        match payload.get("mechanics") {
            None | Some(Json::Null) => {}
            Some(Json::Str(id)) if id == "base" => {}
            Some(Json::Obj(entries)) => {
                let id = payload.get("mechanics").and_then(|m| m.get("id")).and_then(|v| v.as_str()).unwrap_or("");
                let forbidden = ["hooks", "attrs", "script", "config", "version"];
                let has_forbidden = entries.iter().any(|(k, v)| forbidden.contains(&k.as_str()) && !v.is_null());
                if id != "base" || has_forbidden {
                    return Err(format!(
                        "payload.mechanics is set (id='{}'): audit-sim-rs only implements the default base mechanics (no E1 hooks/custom attrs/E3 scripts)",
                        id
                    ));
                }
            }
            Some(_) => {
                return Err("payload.mechanics is set: audit-sim-rs only implements the default base mechanics (no E1 hooks/custom attrs/E3 scripts)".to_string())
            }
        }

        let attr_defs = match payload.get("attributes") {
            None | Some(Json::Null) => ATTR_KEYS
                .iter()
                .map(|k| KeyDef { key: k.to_string(), initial: 0, min: None, max: None })
                .collect::<Vec<_>>(),
            Some(raw) => parse_key_defs(raw, "attributes")?,
        };
        let resource_defs = match payload.get("resources") {
            None | Some(Json::Null) => Vec::new(),
            Some(raw) => parse_key_defs(raw, "resources")?,
        };
        let attr_keys: Vec<String> = attr_defs.iter().map(|d| d.key.clone()).collect();
        let resource_keys: Vec<String> = resource_defs.iter().map(|d| d.key.clone()).collect();
        for rk in &resource_keys {
            if attr_keys.contains(rk) {
                return Err(format!("resource key \"{}\" collides with an attribute key", rk));
            }
        }
        let mut attr_pos = HashMap::new();
        for (i, k) in attr_keys.iter().enumerate() {
            attr_pos.insert(k.clone(), i);
        }
        let mut resource_pos = HashMap::new();
        for (i, k) in resource_keys.iter().enumerate() {
            resource_pos.insert(k.clone(), i);
        }

        let events_obj = payload
            .get("events")
            .and_then(|e| e.as_obj())
            .ok_or_else(|| "payload.events must be an object".to_string())?;
        let mut rows: Vec<(i64, String, &[Json])> = Vec::with_capacity(events_obj.len());
        for (key, value) in events_obj {
            let id: i64 = key
                .parse::<i64>()
                .map_err(|_| format!("non-numeric event id key '{}'", key))?;
            let row = value
                .as_arr()
                .ok_or_else(|| format!("event {} row is not an array", key))?;
            if row.len() < 45 {
                return Err(format!("event {} row has {} columns (<45)", key, row.len()));
            }
            rows.push((id, key.clone(), row));
        }
        // JS object integer-like keys iterate in ascending numeric order; keep that order for pools.
        rows.sort_by_key(|(id, _, _)| *id);
        let mut events = Vec::with_capacity(rows.len());
        let mut index = HashMap::with_capacity(rows.len());
        let mut pools: HashMap<String, Vec<usize>> = HashMap::new();
        let mut roots = Vec::new();
        for (pos, (id, key, row)) in rows.iter().enumerate() {
            let rec = Rec::from_row(*id, key, row);
            if rec.pid == rec.id_key {
                roots.push(rec.id);
            }
            pools.entry(rec.pid.clone()).or_default().push(pos);
            index.insert(*id, pos);
            events.push(rec);
        }
        Ok(World { events, index, pools, roots, attr_defs, resource_defs, attr_keys, resource_keys, attr_pos, resource_pos })
    }

    pub fn get(&self, id: i64) -> Option<usize> {
        self.index.get(&id).copied()
    }

    /// Events sharing the root's pid, excluding the root itself (insertion order preserved).
    pub fn pool_of(&self, root_idx: usize) -> Vec<usize> {
        let root = &self.events[root_idx];
        match self.pools.get(&root.pid) {
            Some(list) => list.iter().copied().filter(|&i| self.events[i].id != root.id).collect(),
            None => Vec::new(),
        }
    }
}

#[derive(Debug, Clone)]
pub enum Cur {
    World(usize),
    Error(Rec),
}

/// Borrow a record from either the world or the synthetic error event, independent of `&self`.
fn cur_rec<'c>(world: &'c World, cur: &'c Cur) -> &'c Rec {
    match cur {
        Cur::World(i) => &world.events[*i],
        Cur::Error(rec) => rec,
    }
}

#[derive(Debug, Clone, Copy)]
pub struct HistoryEntry {
    pub year: i64,
    pub id: i64,
}

pub struct Session<'a> {
    pub world: &'a World,
    pub seed: i32,
    pub rng: Rng,
    pub year: i64,
    pub attrs: Vec<i64>,
    pub resources: Vec<i64>,
    pub talent_ids: HashSet<i64>,
    pub profession: i64,
    pub site: i64,
    pub consumed: HashSet<i64>,
    pub current: Option<Cur>,
    pub life_root: Option<usize>,
    pub pool: Vec<usize>,
    pub history: Vec<HistoryEntry>,
    pub finished: bool,
    pub reason: String,
    pub events_played: u64,
}

impl<'a> Session<'a> {
    pub fn new(world: &'a World, seed: i32, variant: Variant) -> Session<'a> {
        let rng = match variant {
            Variant::MaxRoll => Rng::ConstMax,
            Variant::MinRoll => Rng::ConstMin,
            _ => Rng::Unity(UnityRandom::new(seed)),
        };
        let attrs = world.attr_defs.iter().map(|d| d.clamp(d.initial)).collect();
        let resources = world.resource_defs.iter().map(|d| d.clamp(d.initial)).collect();
        Session {
            world,
            seed,
            rng,
            year: 0,
            attrs,
            resources,
            talent_ids: HashSet::new(),
            profession: 0,
            site: 0,
            consumed: HashSet::new(),
            current: None,
            life_root: None,
            pool: Vec::new(),
            history: Vec::new(),
            finished: false,
            reason: String::new(),
            events_played: 0,
        }
    }

    pub fn has_talent(&self, id: i64) -> bool {
        id >= 1 && self.talent_ids.contains(&id)
    }

    pub fn add_talent_id(&mut self, id: i64) -> bool {
        if id < 1 || self.talent_ids.contains(&id) {
            return false;
        }
        self.talent_ids.insert(id);
        true
    }

    pub fn remove_talent_id(&mut self, id: i64) {
        self.talent_ids.remove(&id);
    }

    /// `baseCanUse`: declared attrs (legacy is/less for the 8 standard keys + E2 gates) +
    /// E2 resource gates + talent_id / isprofession / site.
    pub fn base_can_use(&self, rec: &Rec) -> bool {
        for (i, def) in self.world.attr_defs.iter().enumerate() {
            let v = self.attrs[i];
            if let Some(idx) = attr_legacy_index(&def.key) {
                if v < rec.is_for[idx] {
                    return false;
                }
                if v >= rec.less_for[idx] {
                    return false;
                }
            }
            if !rec.gates.is_empty() {
                if let Some((min, max)) = rec.gates.get(&def.key) {
                    if let Some(m) = min {
                        if v < *m {
                            return false;
                        }
                    }
                    if let Some(m) = max {
                        if v >= *m {
                            return false;
                        }
                    }
                }
            }
        }
        if !rec.resource_gates.is_empty() {
            for (i, def) in self.world.resource_defs.iter().enumerate() {
                if let Some((min, max)) = rec.resource_gates.get(&def.key) {
                    let v = self.resources[i];
                    if let Some(m) = min {
                        if v < *m {
                            return false;
                        }
                    }
                    if let Some(m) = max {
                        if v >= *m {
                            return false;
                        }
                    }
                }
            }
        }
        if rec.talent_id >= 1 && !self.has_talent(rec.talent_id) {
            return false;
        }
        if rec.is_profession >= 1 && self.profession != rec.is_profession {
            return false;
        }
        if rec.site >= 1 && self.site != rec.site {
            return false;
        }
        true
    }

    fn pick_weighted(&mut self, cands: &[usize]) -> Option<usize> {
        if cands.is_empty() {
            return None;
        }
        let w = self.world;
        let total: i64 = cands.iter().map(|&i| w.events[i].weight).sum();
        if total <= 0 {
            let idx = (self.rng.next() * cands.len() as f64).floor() as usize;
            return Some(cands[idx.min(cands.len() - 1)]);
        }
        let max: i64 = if total > 0x7fff_fffe { 0x7fff_ffff } else { total + 1 };
        let roll = (self.rng.next() * max as f64).floor() as i64;
        let mut acc: i64 = 0;
        for &i in cands {
            acc += w.events[i].weight;
            if acc >= roll {
                return Some(i);
            }
        }
        cands.last().copied()
    }

    /// `event_database.pick_father_event`: weight>=1, unconsumed, exact year or branchyears roll, canUse.
    pub fn pick_father_event(&mut self, year: i64) -> Option<usize> {
        let w = self.world;
        let mut cands: Vec<usize> = Vec::new();
        for k in 0..self.pool.len() {
            let idx = self.pool[k];
            let rec = &w.events[idx];
            if rec.weight < 1 {
                continue;
            }
            if self.consumed.contains(&rec.id) {
                continue;
            }
            if rec.years != year {
                let (a, b) = match rec.branch_range {
                    Some(r) => r,
                    None => continue,
                };
                if a > year || b < year {
                    continue;
                }
                if ((self.rng.next() * 100.0).floor() as i64) >= rec.number {
                    continue;
                }
            }
            if !self.base_can_use(rec) {
                continue;
            }
            cands.push(idx);
        }
        self.pick_weighted(&cands)
    }

    /// `event_database.pick_jump_target`: exists, unconsumed, canUse, weight>=1, weighted pick.
    pub fn pick_jump_target(&mut self, src: &Cur) -> Option<usize> {
        let w = self.world;
        let jump_ids: Vec<i64> = match src {
            Cur::World(i) => w.events[*i].jump_ids.clone(),
            Cur::Error(rec) => rec.jump_ids.clone(),
        };
        let mut cands: Vec<usize> = Vec::new();
        for key in jump_ids {
            let idx = match w.index.get(&key) {
                Some(&i) => i,
                None => continue,
            };
            let rec = &w.events[idx];
            if self.consumed.contains(&rec.id) {
                continue;
            }
            if !self.base_can_use(rec) {
                continue;
            }
            if rec.weight >= 1 {
                cands.push(idx);
            }
        }
        if cands.is_empty() {
            None
        } else {
            self.pick_weighted(&cands)
        }
    }

    /// `game_state.apply` + `apply_effects` (default base mechanics, incl. E2 effects/resources).
    pub fn apply_event(&mut self, cur: &Cur) {
        let w = self.world;
        let rec = cur_rec(w, cur);
        for (i, def) in w.attr_defs.iter().enumerate() {
            let mut delta = rec.effects.get(&def.key).copied().unwrap_or(0);
            if let Some(idx) = attr_legacy_index(&def.key) {
                delta += rec.delta[idx];
            }
            if delta != 0 {
                self.attrs[i] = def.clamp(self.attrs[i] + delta);
            }
        }
        for (i, def) in w.resource_defs.iter().enumerate() {
            let delta = rec.resource_effects.get(&def.key).copied().unwrap_or(0);
            if delta != 0 {
                self.resources[i] = def.clamp(self.resources[i] + delta);
            }
        }
        if rec.is_talent_id >= 1 {
            self.add_talent_id(rec.is_talent_id);
        }
        if rec.deltalent >= 1 {
            self.remove_talent_id(rec.deltalent);
        }
        if rec.profession >= 1 {
            self.profession = rec.profession;
        }
        if rec.issite >= 1 {
            self.site = rec.issite;
        }
        if rec.ismain == 1 {
            self.consumed.insert(rec.id);
        }
    }

    /// `game_session.year_change` (default base mechanics).
    pub fn year_change(&mut self, cur: &Cur, last_year: i64) {
        let w = self.world;
        let rec = cur_rec(w, cur);
        let is_root = match self.life_root {
            Some(r) => w.events[r].id_key == rec.pid,
            None => false,
        };
        if is_root {
            if !rec.branchyears.is_empty() {
                self.year += 1;
            } else if self.year == last_year {
                self.year = last_year + 1;
            } else {
                self.year += last_year;
            }
        } else if rec.years < 0 {
            self.year += last_year;
        }
    }

    pub fn finish(&mut self, reason: &str) {
        self.finished = true;
        self.reason = reason.to_string();
    }

    /// `game_session.enter`: apply, record history, advance year, auto-chain ismain==2.
    pub fn enter(&mut self, first: Cur, last_year: i64) -> bool {
        let w = self.world;
        let mut cur = first;
        let mut ly = last_year;
        for _ in 0..1000 {
            let (ismain, has_jump, id) = {
                let rec = cur_rec(w, &cur);
                (rec.ismain, !rec.jump_ids.is_empty(), rec.id)
            };
            self.apply_event(&cur);
            self.current = Some(cur.clone());
            self.events_played += 1;
            self.history.push(HistoryEntry { year: self.year, id });
            self.year_change(&cur, ly);
            if ismain != 2 {
                return true;
            }
            if has_jump {
                if let Some(next_idx) = self.pick_jump_target(&cur) {
                    cur = Cur::World(next_idx);
                    ly = w.events[next_idx].years;
                    continue;
                }
            }
            // Auto-chain jump failure falls back to pickFatherEvent(this.year); only an empty pool finishes.
            ly = self.year;
            match self.pick_father_event(ly) {
                Some(next_idx) => {
                    cur = Cur::World(next_idx);
                }
                None => {
                    self.finish("事件池耗尽");
                    return false;
                }
            }
        }
        true
    }

    /// `game_session.start(rootId)`.
    pub fn start(&mut self, root_id: i64) -> bool {
        let w = self.world;
        let root = match w.get(root_id) {
            Some(i) => i,
            None => {
                self.finish("没有人生根事件");
                return false;
            }
        };
        self.life_root = Some(root);
        self.consumed.clear();
        self.pool = w.pool_of(root);
        self.year = 0;
        self.finished = false;
        self.reason.clear();
        self.enter(Cur::World(root), 0)
    }

    /// `game_session.choose(yes)`.
    pub fn choose(&mut self, yes: bool) -> bool {
        if self.finished {
            return false;
        }
        let cur = match &self.current {
            Some(c) => c.clone(),
            None => return false,
        };
        let w = self.world;
        let (has_choice, raw) = {
            let rec = cur_rec(w, &cur);
            (rec.has_choice, if yes { rec.yes.clone() } else { rec.no.clone() })
        };
        if !has_choice {
            return false;
        }
        let rec = cur_rec(w, &cur);
        let option_id = rec.option_id(&raw);
        let target_id = js_parse_int(&option_id).unwrap_or(0);
        let mut next: Option<usize> = if target_id >= 1 { w.index.get(&target_id).copied() } else { None };
        if let Some(n) = next {
            if self.consumed.contains(&w.events[n].id) {
                next = None;
            }
        }
        match next {
            Some(n) => {
                let ny = w.events[n].years;
                self.enter(Cur::World(n), ny)
            }
            None => {
                let err = make_error_event(rec, &option_id);
                self.enter(Cur::Error(err), 0)
            }
        }
    }

    /// `game_session.proceed`.
    pub fn proceed(&mut self) -> bool {
        if self.finished {
            return false;
        }
        let cur = match &self.current {
            Some(c) => c.clone(),
            None => return false,
        };
        let w = self.world;
        let (ended, has_choice, has_jump) = {
            let rec = cur_rec(w, &cur);
            (rec.is_end(), rec.has_choice, !rec.jump.is_empty())
        };
        if ended {
            self.finish("寿终");
            return false;
        }
        if has_choice {
            return false;
        }
        if has_jump {
            if let Some(n) = self.pick_jump_target(&cur) {
                let ny = w.events[n].years;
                return self.enter(Cur::World(n), ny);
            }
        }
        let year = self.year;
        match self.pick_father_event(year) {
            Some(n) => self.enter(Cur::World(n), year),
            None => {
                self.finish("事件池耗尽");
                false
            }
        }
    }
}

/// `Session.makeErrorEvent(source, target)`: synthetic "事件目标不可用" pseudo-event.
pub fn make_error_event(source: &Rec, target: &str) -> Rec {
    let target_str = if target.is_empty() { "0" } else { target };
    Rec {
        id: js_parse_int(target_str).unwrap_or(0),
        id_key: target_str.to_string(),
        pid: source.pid.clone(),
        content: format!("事件目标不可用：{}", target_str),
        weight: 1,
        years: 0,
        number: 0,
        branchyears: String::new(),
        branch_range: None,
        jump: String::new(),
        jump_ids: Vec::new(),
        yes: String::new(),
        no: String::new(),
        has_choice: false,
        r#type: 0,
        ismain: 0,
        deltalent: 0,
        talent_id: 0,
        is_talent_id: 0,
        is_profession: 0,
        profession: 0,
        site: 0,
        issite: 0,
        delta: [0; 8],
        is_for: [GATE_MIN; 8],
        less_for: [100000; 8],
        effects: HashMap::new(),
        resource_effects: HashMap::new(),
        gates: HashMap::new(),
        resource_gates: HashMap::new(),
    }
}

/// Audit `optionIdOf(raw)` (used only by the unified simulation policy's `simChoice`):
/// `Number(raw.slice(lastIndexOf('-') + 1))`. Returns Some(id) only for ids >= 1.
pub fn sim_option_id(raw: &str) -> Option<i64> {
    let t = raw;
    let i = t.rfind('-')?;
    let n = js_to_number(&t[i + 1..])?;
    if n.is_finite() && n >= 1.0 && n.fract() == 0.0 {
        Some(n as i64)
    } else {
        None
    }
}

/// JS `Number(x)`-style id for logging (`optionIdOf` when used in static analysis); unused at runtime.
pub fn option_id_number(raw: &str) -> f64 {
    match raw.rfind('-') {
        Some(i) => js_to_number(&raw[i + 1..]).unwrap_or(f64::NAN),
        None => 0.0,
    }
}

#[allow(dead_code)]
pub fn format_option_number(n: f64) -> String {
    format_js_number(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn branch_range_matches_js() {
        assert_eq!(parse_branch_range("66-329"), Some((66, 329)));
        assert_eq!(parse_branch_range("328-328"), Some((328, 328)));
        assert_eq!(parse_branch_range("66"), None);
        assert_eq!(parse_branch_range(""), None);
        assert_eq!(parse_branch_range("a-b"), None);
    }

    #[test]
    fn option_id_helpers() {
        let rec = Rec::from_row(1, "1", &[]);
        assert_eq!(rec.option_id("接受-123"), "123");
        assert_eq!(rec.option_id(" 接受- 123 "), "123");
        assert_eq!(rec.option_id("无编号"), "");
        assert_eq!(sim_option_id("接受-123"), Some(123));
        assert_eq!(sim_option_id("无编号"), None);
        assert_eq!(sim_option_id("接受-0"), None);
        assert_eq!(sim_option_id("接受-abc"), None);
    }

    #[test]
    fn rejects_e1_mechanics_but_accepts_base() {
        let base = crate::json::parse(r#"{"events":{},"mechanics":"base"}"#).unwrap();
        assert!(World::from_payload(&base).is_ok());
        let inline = crate::json::parse(r#"{"events":{},"mechanics":{"id":"base","hooks":{"canUse":1}}}"#).unwrap();
        assert!(World::from_payload(&inline).is_err());
        let custom = crate::json::parse(r#"{"events":{},"mechanics":{"id":"demo_rules"}}"#).unwrap();
        assert!(World::from_payload(&custom).is_err());
    }

    fn blank_row() -> Vec<Json> {
        vec![Json::Str(String::new()); 45]
    }

    #[test]
    fn e2_attributes_resources_and_extra_columns() {
        let mut root_row = blank_row();
        root_row[0] = Json::Str("1".to_string());
        root_row[1] = Json::Str("root".to_string());
        root_row[2] = Json::Str("1".to_string());
        let mut row2 = blank_row();
        row2[0] = Json::Str("1".to_string());
        row2[1] = Json::Str("gain".to_string());
        row2[2] = Json::Str("1".to_string());
        row2[3] = Json::Str("1".to_string());
        row2[7] = Json::Str("2".to_string());
        // E2 extension columns 45..48.
        row2.push(Json::Str("{\"qi\":4}".to_string()));
        row2.push(Json::Str("{\"stone\":3}".to_string()));
        row2.push(Json::Str("{\"qi\":{\"min\":3}}".to_string()));
        row2.push(Json::Str("{\"stone\":{\"min\":2}}".to_string()));
        let payload = crate::json::parse(r#"{"attributes":[{"key":"str","initial":1},{"key":"qi","initial":2,"min":0,"max":5}],"resources":[{"key":"stone","initial":1,"min":0}]}"#).unwrap();
        let events = Json::Obj(vec![
            ("1".to_string(), Json::Arr(root_row)),
            ("2".to_string(), Json::Arr(row2)),
        ]);
        let payload = match payload {
            Json::Obj(mut entries) => {
                entries.push(("events".to_string(), events));
                Json::Obj(entries)
            }
            _ => unreachable!(),
        };
        let world = World::from_payload(&payload).unwrap();
        assert_eq!(world.attr_keys, vec!["str".to_string(), "qi".to_string()]);
        assert_eq!(world.resource_keys, vec!["stone".to_string()]);
        let ev2 = &world.events[world.get(2).unwrap()];
        assert_eq!(ev2.effects.get("qi"), Some(&4));
        assert_eq!(ev2.resource_effects.get("stone"), Some(&3));
        assert_eq!(ev2.gates.get("qi"), Some(&(Some(3), None)));
        assert_eq!(ev2.resource_gates.get("stone"), Some(&(Some(2), None)));
        let mut s = Session::new(&world, 1, Variant::Natural);
        assert_eq!(s.attrs, vec![1, 2]);
        assert_eq!(s.resources, vec![1]);
        // Gate: qi>=3 fails at 2; after applying event 2, qi=5 (clamped max 5) and stone=3.
        assert!(!s.base_can_use(ev2));
        s.apply_event(&Cur::World(world.get(2).unwrap()));
        assert_eq!(s.attrs, vec![1, 5]);
        assert_eq!(s.resources, vec![4]);
        assert!(s.base_can_use(ev2));
    }
}
