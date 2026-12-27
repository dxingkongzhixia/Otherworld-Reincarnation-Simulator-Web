//! Exact port of the magic-world subset of `web/core/engine/engine-core.js`:
//! `Rec`, `World`, `Session` (start/enter/choose/proceed/year_change/apply/pickFatherEvent/
//! pickJumpTarget/pickWeighted/baseCanUse) with the default `base` mechanics.
//!
//! The magic payload (`web/data/magic.js`) has no `mechanics`/`attributes`/`resources` and
//! every row is 45 columns, so this port intentionally rejects payloads that use E1/E2
//! extensions instead of silently diverging from the JS engine.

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
}

impl World {
    pub fn from_payload(payload: &Json) -> Result<World, String> {
        for key in ["mechanics", "attributes", "resources"] {
            match payload.get(key) {
                None | Some(Json::Null) => {}
                Some(_) => {
                    return Err(format!(
                        "payload.{} is set: audit-sim-rs only implements the magic base world (8 attrs, no resources/mechanics)",
                        key
                    ))
                }
            }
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
            if row.len() > 45 {
                for extra in &row[45..] {
                    if !extra.is_blank() {
                        return Err(format!(
                            "event {} uses E2 extension columns (effects/resourceEffects/gates/resourceGates) not implemented by audit-sim-rs",
                            key
                        ));
                    }
                }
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
        Ok(World { events, index, pools, roots })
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
    pub attrs: [i64; 8],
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
        Session {
            world,
            seed,
            rng,
            year: 0,
            attrs: [0; 8],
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

    /// `baseCanUse`: eight attr lower/upper gates + talent_id / isprofession / site.
    pub fn base_can_use(&self, rec: &Rec) -> bool {
        for i in 0..8 {
            let v = self.attrs[i];
            if v < rec.is_for[i] {
                return false;
            }
            if v >= rec.less_for[i] {
                return false;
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

    /// `game_state.apply` + `apply_effects` (default base mechanics).
    pub fn apply_event(&mut self, cur: &Cur) {
        let w = self.world;
        let rec = cur_rec(w, cur);
        let delta = rec.delta;
        let is_talent_id = rec.is_talent_id;
        let deltalent = rec.deltalent;
        let profession = rec.profession;
        let issite = rec.issite;
        let ismain = rec.ismain;
        let id = rec.id;
        for i in 0..8 {
            if delta[i] != 0 {
                self.attrs[i] += delta[i];
            }
        }
        if is_talent_id >= 1 {
            self.add_talent_id(is_talent_id);
        }
        if deltalent >= 1 {
            self.remove_talent_id(deltalent);
        }
        if profession >= 1 {
            self.profession = profession;
        }
        if issite >= 1 {
            self.site = issite;
        }
        if ismain == 1 {
            self.consumed.insert(id);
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
}
