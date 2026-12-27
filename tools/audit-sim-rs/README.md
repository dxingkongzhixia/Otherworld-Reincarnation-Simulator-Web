# audit-sim-rs — optional Rust high-throughput simulator for the content-world audit tooling

**Test/QA tooling only** (same family as `tools/audit_world.mjs`, `tools/audit_magic_world.mjs` and
`tools/test_audit_sim_rs.mjs`). It is **not** reverse-engineering toolchain, does not touch
`reverse-kit/`, and does not replace the Node audit — Node stays the canonical default / CI fallback.
The Rust binary exists for bulk Monte Carlo runs (hundreds of thousands of lives) and as an independent
implementation that is differentially tested against `web/core/engine/engine-core.js` and the generic
audit's unified simulation policy (`tools/audit-lib/sim.mjs` + world profiles).

## What it implements (1:1 with the Node side)

- **Payload input**: `--world <id>` resolves `web/data/<id>.js` (or `.json`) and
  `content/worlds/<id>.json` (default root id, overlay add ids for `overlayAddsVisited/Total`,
  mechanics check); `--input <path>` still accepts a plain-JSON payload or a generated assignment
  (`window.__WORLD_<ID>__={...};` is stripped automatically). Pure `std`, **no third-party crates**.
- **World policies / profile selection** (no `world_id == "magic"` hardcode):
  - `--profile <magic|xiuxian|generic|default>` (alias `--policy`) selects the policy explicitly;
    when omitted, `--world magic` -> magic and any other world id -> generic. Custom worlds can
    reuse the magic override table through `--profile magic` (with `--input`).
  - `magic`: magic audit policy — `simOverrides` choice table, lifespan gates, combat scenes,
    temporary-marker residue list (`9100..9103/229/228`, `9955+9956`), progression counters
    (`d9902`, `visited1100107`, `r180*`, `hub1000928*`, `groups1210181`).
  - `generic` (`xiuxian`, new worlds): generic policy — same allocation / choice heuristics /
    boundary variants, **no** magic override table, **no** lifespan gates/combat scenes/progression
    counters; extras contain `lifespan: {}`, `combat: {}`, `growth`, `topGrowthEvents`, `attrAtAge`
    (all declared non-`lick` attributes at ages 15/60/110/180/250/328, same keys as Node `distKeysOf`).
- **Named policy scenarios** (`--scenario <name>`; declarative in `tools/audit-profiles/magic.mjs`
  `sim.scenarios`, mirrored here):
  - `natural` (default) / `noschool` — available to every profile.
  - `contract200` — magic only: `noschool` mode + `9020300` accepts Hedie's contract, default 200 seeds.
  - `firestone-found` — magic only: `1210058` chooses "picked up on the road" (no 202), default 500 seeds.
  - `firestone-absorb` — magic only: `1210058` gifted -> `1210060` absorbs energy (no 202), default 500 seeds.
  - Scenario mode/seeds apply unless `--seeds` is given explicitly; magic-only scenarios on a
    generic profile exit 2. Fixtures may carry a `scenario` field.
- **Engine semantics** (`web/core/engine/engine-core.js`, default `base` mechanics):
  - Unity/Mono `System.Random(seed)` sequence (same int32 wrap rules, bit-identical `[0,1)` draws);
  - `Rec` compact-row parsing (45 columns + optional E2 `effects` / `resourceEffects` / `gates` /
    `resourceGates` JSON map columns 45..48; `parseInt`/`String(v || '')` JS coercions);
  - E2 `attributes` / `resources` definitions (initial / min / max clamp, legacy 8-key gates plus
    generic gates and resource gates);
  - `pickFatherEvent` (weight ≥ 1, unconsumed, exact `years` or `branchyears` window + `number` roll,
    `canUse`: declared attr lower/upper gates + E2 gates + resource gates + `talent_id` / `isprofession` / `site`);
  - `pickJumpTarget` (exists, unconsumed, `canUse`, weight ≥ 1, weighted pick);
  - `pickWeighted` (`total > 0x7ffffffe ? 0x7fffffff : total + 1`, `total <= 0` fallback);
  - `applyEvent` (attr/resource effects with clamp, `istalent_id` grant, `deltalent` removal, `profession`,
    `issite`, `ismain == 1` consumed), `enter` (`ismain == 2` auto-chain with jump → same-year
    father-event fallback), `yearChange` (root branchyears +1 / exact-year advance / long-jump
    `+= lastYear`), `choose` (yes/no, `optionId` parsing, synthetic `事件目标不可用` pseudo-event),
    `proceed`, `finish`.
- **Audit unified policy** (`tools/audit-lib/sim.mjs` + `tools/audit-profiles/magic.mjs`):
  `simAllocation`, `simOverrides` (magic only), `simChoice`/`simActionWinsFor` (8-way combat actions,
  dead-end avoidance, `alt` variant), `natural` / `noschool` modes and `natural` / `maxroll` /
  `minroll` / `alt` variants, per-seed histories/years/final state, pseudo-event / dead-loop /
  year>330 detection, residue detection only for finished lives with `300 <= year <= 330` (over-year boundary
  runs are counted by `over330` only, matching `tools/audit-lib/sim.mjs`), and `collect` balance extras
  identical to `summarizeExtras` (including `attrAtAge` for every declared non-`lick` attr key).

**Intentional limits (fail loudly, never silently diverge):**

- E1 `mechanics` (hooks / custom attrs / inline definitions) and E3 `mechanics.script` are not
  implemented: `World::from_payload` and the `--world` manifest check return a clear error (CLI exit 2).
  Port the feature before simulating such a world. Node audit remains the only implementation that
  loads E1/E3 worlds.
- Static/text/marker/docs/POWER-SYSTEM checks exist only in Node (`tools/audit_world.mjs` + profiles).
- History entries store `(year, id)`; the UI delta text is not computed (not observable in audit metrics).
- `overlayAddsVisited/Total` come from manifest overlay `add` ids (or `--overlay-adds`); without
  `--world`/manifest data and without `--overlay-adds` they are 0 (use `--overlay-adds` to mirror
  the Node audit for a standalone `--input` payload).
- `minroll` constant-roll boundary variant can dead-loop / pass year 330 by design; `collect:true`
  extras are still collected identically to Node (out-of-band years skip growth bands but still count
  growth events, matching `tools/audit-lib/sim.mjs`).

## Build & run

```powershell
cd D:\dshWork\isekai-rebirth-simulator-web\tools\audit-sim-rs
cargo build --release
cargo test --release        # unit tests + fixtures/<world>/*.json expectations (needs ../../web/data/{magic,xiuxian}.js)
```

Binary: `target/release/audit-sim-rs.exe` (Windows) / `target/release/audit-sim-rs`.
On Windows machines without the MSVC linker/Windows SDK the test script falls back to the installed
`x86_64-pc-windows-gnu` std + rust-mingw self-contained import libraries with `rust-lld`
(`RUSTFLAGS="-C linker=rust-lld -C link-self-contained=yes -L native=<sysroot>/lib/rustlib/x86_64-pc-windows-gnu/lib/self-contained"`
and `--target x86_64-pc-windows-gnu`). On Linux/macOS/CI (rustup default) plain `cargo build --release` works.

From the repository root:

```powershell
# single runs (same policy/metrics as audit_world --world <id> --seeds N)
tools\audit-sim-rs\target\release\audit-sim-rs.exe --world magic --seeds 60 --json
tools\audit-sim-rs\target\release\audit-sim-rs.exe --world xiuxian --seeds 60 --json
tools\audit-sim-rs\target\release\audit-sim-rs.exe --world magic --scenario contract200 --json
tools\audit-sim-rs\target\release\audit-sim-rs.exe --world magic --scenario firestone-found --seeds 60 --json
tools\audit-sim-rs\target\release\audit-sim-rs.exe --world magic --profile generic --seeds 30 --json
tools\audit-sim-rs\target\release\audit-sim-rs.exe --world xiuxian --seeds 100000 --seed-base 1000 --json --no-lives --no-collect
tools\audit-sim-rs\target\release\audit-sim-rs.exe --input web/data/magic.js --seeds 20 --mode noschool --json
tools\audit-sim-rs\target\release\audit-sim-rs.exe --world magic --seeds 40 --variant maxroll --json --no-collect
tools\audit-sim-rs\target\release\audit-sim-rs.exe --world magic --fixtures tools/audit-sim-rs/fixtures/magic --json --strict
tools\audit-sim-rs\target\release\audit-sim-rs.exe --world xiuxian --fixtures tools/audit-sim-rs/fixtures/xiuxian --json --strict
tools\audit-sim-rs\target\release\audit-sim-rs.exe --help

# differential test: builds Rust, runs cargo test, Rust --fixtures vs Node engine (magic + xiuxian), single-run vs audit report
node tools/test_audit_sim_rs.mjs
node tools/test_audit_sim_rs.mjs --update-fixtures   # regenerate fixtures/<world>/*.json expected blocks from the Node engine
```

### CLI

| Option | Meaning |
|---|---|
| `--world <id>` | Built-in/content world id: loads `web/data/<id>.js`/`.json` + `content/worlds/<id>.json` (default root, overlay add ids, mechanics check). Default profile: `magic` -> magic, other worlds -> generic. |
| `--input <path>` | `web/data/<world>.js` or extracted plain JSON payload (if both `--world` and `--input` are given, `--world` selects policy/root/manifest while `--input` selects the file) |
| `--root-id <N>` | override the life root id (default: manifest `defaultRootId`, else `payload.roots[0]`, else 1000001) |
| `--seeds N` | number of lives (default 60, or scenario default when `--scenario` is given without `--seeds`; 1..10,000,000) |
| `--seed-base B` | logical seeds are `B+1 ..= B+N` (default 0 → seeds 1..N like Node); RNG seed = `seed*7919+13` |
| `--mode natural\|noschool` | audit unified policy mode (default `natural`; ignored when `--scenario` sets one) |
| `--variant natural\|maxroll\|minroll\|alt` | audit boundary variants (default `natural`) |
| `--profile`, `--policy <magic\|xiuxian\|generic\|default>` | policy selection independent of world id (`xiuxian`/`default` = generic); custom worlds can reuse magic via `--profile magic` |
| `--scenario <natural\|noschool\|contract200\|firestone-found\|firestone-absorb>` | named policy scenario (magic-only scenarios require magic profile, exit 2 otherwise); sets scenario mode/seeds unless `--seeds` is explicit |
| `--overlay-adds <id,id,...>` | explicit overlay add ids for `overlayAddsVisited/Total` (default: read `content/worlds/<id>.json` overlays) |
| `--json` | stdout is a single JSON document (`schema: isekai-audit-sim-rs-report`, `schemaVersion: 1`, `version: 2`, `worldId`, `profile`, `scenario`, `scenarios`, `world: {events, roots}`) |
| `--strict` | exit 1 when the simulation fails (pseudo-event / dead loop / year>330 / residue) or a fixture expectation mismatches |
| `--no-collect` / `--no-lives` | omit `extras` / per-seed `lives` from JSON |
| `--fixtures <dir\|file>` | run fixtures against the loaded world, compare embedded `expected` blocks, output `schema: isekai-audit-sim-fixture-run`; fixture `world` must match the loaded world |
| `--help`, `-h` | usage, exit 0 |

Exit codes: `0` ok; `1` strict simulation failure or fixture mismatch; `2` CLI/IO/parse error or
unsupported mechanics. `--fixtures --strict` only requires natural-variant fixtures to pass cleanly
(constant-roll boundary variants may legitimately dead-loop / pass year 330, matching the Node audit's
`SIM_BOUNDARY_FAIL` policy).

## Fixtures (`fixtures/<world>/*.json`)

Generated from the Node engine + audit policy by `node tools/test_audit_sim_rs.mjs --update-fixtures`.
Each file has `{format: "isekai-audit-sim-fixture", version: 1, name, description, world, mode, variant,
scenario, seedBase, seeds, collect, expected: {simulation, extras?, lives}}` (`scenario` defaults to
`natural` when omitted).

| Fixture | World | Mode / variant / scenario | Seeds | Lives | Notes |
|---|---|---|---|---|---|
| `magic/natural-30.json` | magic | natural / natural / natural | 1–30 | 30 | mirrors `magic-audit --seeds 30` (simulation + extras + histories + overlay counts) |
| `magic/noschool-20.json` | magic | noschool / natural / natural | 1–20 | 20 | no-school policy |
| `magic/natural-seedbase500-25.json` | magic | natural / natural / natural | 501–525 | 25 | locks `--seed-base` |
| `magic/maxroll-20.json` | magic | natural / maxroll / natural | 1–20 | 20 | constant rng 0.9999999, no extras |
| `magic/minroll-12.json` | magic | natural / minroll / natural | 1–12 | 12 | constant rng 0, dead loops / year 331 by design, **collect:true** extras parity |
| `magic/alt-20.json` | magic | natural / alt / natural | 1–20 | 20 | alternate-choice variant, no extras |
| `magic/contract200-40.json` | magic | noschool / natural / contract200 | 1–40 | 40 | named scenario: accept Hedie contract at 9020300 |
| `magic/firestone-found-60.json` | magic | natural / natural / firestone-found | 1–60 | 60 | named scenario: 1210058 picked-up stone (no 202) |
| `magic/firestone-absorb-60.json` | magic | natural / natural / firestone-absorb | 1–60 | 60 | named scenario: 1210060 absorbs energy (no 202) |
| `xiuxian/natural-30.json` | xiuxian | natural / natural / natural | 1–30 | 30 | generic policy, mirrors `audit_world --world xiuxian --seeds 30` |
| `xiuxian/noschool-12.json` | xiuxian | noschool / natural / natural | 1–12 | 12 | generic no-school policy |
| `xiuxian/natural-seedbase500-20.json` | xiuxian | natural / natural / natural | 501–520 | 20 | locks `--seed-base` |
| `xiuxian/maxroll-12.json` | xiuxian | natural / maxroll / natural | 1–12 | 12 | constant rng 0.9999999, no extras |
| `xiuxian/alt-12.json` | xiuxian | natural / alt / natural | 1–12 | 12 | alternate-choice variant, no extras |

Total: 14 fixtures / 373 lives (magic 9/287, xiuxian 5/86). `expected` includes real
`overlayAddsVisited/Total` computed from `content/worlds/<id>.json` overlay add ids.
`cargo test` validates every fixture against its committed `expected` block without needing Node;
`tools/test_audit_sim_rs.mjs` additionally re-derives the expectations from the live Node engine and
compares them with the Rust binary (including against `audit_world.mjs --world <id> --json --seeds 30`
report metrics, the three magic named scenarios, `--profile generic`, and the legacy magic wrapper).

## Sync requirements (important)

The Rust simulator is a **mirror**, not the source of truth. When any of the following changes, update
**both** implementations and regenerate fixtures in the same commit:

1. `web/core/engine/engine-core.js` semantics: RNG, `Rec` parsing, `pickFatherEvent`, `pickJumpTarget`,
   `pickWeighted`, `baseCanUse`, `applyEvent`, `yearChange`, `enter` (ismain=2 chain), `choose`, `proceed`,
   `makeErrorEvent`, error-text prefix `事件目标不可用`, E2 attributes/resources/extra columns.
2. Generic policy/statistics in `tools/audit-lib/sim.mjs` and magic policy in
   `tools/audit-profiles/magic.mjs`: `simAllocation`, `simOverrides`, `simChoice`, `simActionWinsFor`,
   `simulate` loop/counters/samples, `LIFESPAN_GATES`, `COMBAT_SCENES`, `AGE_BANDS`, `AGE_SNAPSHOTS`,
   `TEMP_MARKERS`, `summarizeExtras`, `avgSteps` rounding (`toFixed(1)` exact decimal rounding),
   named scenario overrides (`scenarios`), and overlay add id collection.
3. Payload shape: if a world starts using E1 `mechanics` hooks/custom attrs or E3 `mechanics.script`,
   `World::from_payload` / the manifest check fails loudly — port those features first.
4. Run `node tools/test_audit_sim_rs.mjs --update-fixtures`, then `node tools/test_audit_sim_rs.mjs`,
   `node tools/test_audit_world.mjs`, `node tools/test_audit_magic_world.mjs`, and the magic focused suites.
   Expected values in `fixtures/<world>/*.json` changing together with the Node change is a genuine
   content change; committing them is required. Never hand-edit histories.

Gate registration: `tools/check.mjs` step `magic-audit-sim-rs` = `node tools/test_audit_sim_rs.mjs`
(fast + full). If `cargo` is not found the script prints an explicit `SKIP test_audit_sim_rs: ...` line
and exits 0; if cargo is present, build/test failures fail the step (no silent pass). Pass `--require-rust`
(or `ISEKAI_REQUIRE_RUST=1`) to turn a missing cargo into a failure.
