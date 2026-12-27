# audit-sim-rs — optional Rust high-throughput simulator for the magic-world audit

**Test/QA tooling only** (same family as `tools/audit_magic_world.mjs` and `tools/test_audit_magic_world.mjs`).
It is **not** reverse-engineering toolchain, does not touch `reverse-kit/`, and does not replace the Node
audit v3 — Node stays the canonical default / CI fallback. The Rust binary exists for bulk Monte Carlo
runs (hundreds of thousands of lives) and as an independent implementation that is differentially tested
against `web/core/engine/engine-core.js` and the audit tool's unified simulation policy.

## What it implements (1:1 with the Node side)

- **Payload input**: plain JSON or the generated `web/data/magic.js` assignment
  (`window.__WORLD_MAGIC__={...};` is stripped automatically). Pure `std`, **no third-party crates**.
- **Engine semantics** (`web/core/engine/engine-core.js`, default `base` mechanics):
  - Unity/Mono `System.Random(seed)` sequence (same int32 wrap rules, bit-identical `[0,1)` draws);
  - `Rec` compact-row parsing (45 columns, `parseInt`/`String(v || '')` JS coercions);
  - `pickFatherEvent` (weight ≥ 1, unconsumed, exact `years` or `branchyears` window + `number` roll,
    `canUse`: 8 attribute lower/upper gates, `talent_id`, `isprofession`, `site`);
  - `pickJumpTarget` (exists, unconsumed, `canUse`, weight ≥ 1, weighted pick);
  - `pickWeighted` (`total > 0x7ffffffe ? 0x7fffffff : total + 1`, `total <= 0` fallback);
  - `applyEvent` (attribute deltas, `istalent_id` grant, `deltalent` removal, `profession`, `issite`,
    `ismain == 1` consumed), `enter` (`ismain == 2` auto-chain with jump → same-year father-event fallback),
    `yearChange` (root branchyears +1 / exact-year advance / long-jump `+= lastYear`), `choose` (yes/no,
    `optionId` parsing, synthetic `事件目标不可用` pseudo-event), `proceed`, `finish`.
- **Audit v3 unified policy** (`tools/audit_magic_world.mjs`): `simAllocation`, `simOverrides`,
  `simChoice`/`simActionWinsFor` (8-way combat actions, dead-end avoidance, `alt` variant), the
  `natural` / `noschool` modes and `natural` / `maxroll` / `minroll` / `alt` variants, per-seed
  histories/years/final state, pseudo-event / dead-loop / year>330 / residue detection, and the
  `collect` balance extras (`lifespan`, `combat`, `growth`, `topGrowthEvents`, `attrAtAge`, route counters)
  identical to `summarizeExtras`.

**Intentional limits (fail loudly, never silently diverge):**

- Only the magic payload shape is supported: no `mechanics`/`attributes`/`resources`, no E2 extension columns
  (45..48). `World::from_payload` returns an error if a payload starts using them — extend the port first.
- `overlayAddsVisited` / `overlayAddsTotal` are always `0` (overlay ids live in `content/events/*.json`, which
  the CLI does not read); the Node audit still computes overlay coverage.
- The `minroll` constant-roll boundary variant can pass year 330 and dead-loop by design; like the Node audit's
  boundary runs, extras collection is not meaningful there (use `--no-collect` / `collect: false`).
- Contract-route (`200`-seed) and firestone `stone=found|absorb` policies are not part of the Node audit's
  unified policy and are not simulated here either (they remain covered by `test_magic_bellfall` / POWER claims).
- History entries store `(year, id)`; the UI delta text is not computed (not observable in audit metrics).

## Build & run

```powershell
cd D:\dshWork\isekai-rebirth-simulator-web\tools\audit-sim-rs
cargo build --release
cargo test --release        # unit tests + fixtures/*.json expectations (needs ../../web/data/magic.js)
```

Binary: `target/release/audit-sim-rs.exe` (Windows) / `target/release/audit-sim-rs`.
On Windows machines without the MSVC linker/Windows SDK the test script falls back to the installed
`x86_64-pc-windows-gnu` std + rust-mingw self-contained import libraries with `rust-lld`
(`RUSTFLAGS="-C linker=rust-lld -C link-self-contained=yes -L native=<sysroot>/lib/rustlib/x86_64-pc-windows-gnu/lib/self-contained"`
and `--target x86_64-pc-windows-gnu`). On Linux/macOS/CI (rustup default) plain `cargo build --release` works.

From the repository root:

```powershell
# single run (same policy/metrics as magic-audit --seeds N)
tools\audit-sim-rs\target\release\audit-sim-rs.exe --input web/data/magic.js --seeds 60
tools\audit-sim-rs\target\release\audit-sim-rs.exe --input web/data/magic.js --seeds 60 --json
tools\audit-sim-rs\target\release\audit-sim-rs.exe --input web/data/magic.js --seeds 100000 --seed-base 1000 --json --no-lives --no-collect > D:\dshWork\_tmp\rust100k.json
tools\audit-sim-rs\target\release\audit-sim-rs.exe --input web/data/magic.js --seeds 20 --mode noschool --json
tools\audit-sim-rs\target\release\audit-sim-rs.exe --input web/data/magic.js --seeds 40 --variant maxroll --json --no-collect
tools\audit-sim-rs\target\release\audit-sim-rs.exe --input web/data/magic.js --fixtures tools/audit-sim-rs/fixtures --json --strict
tools\audit-sim-rs\target\release\audit-sim-rs.exe --help

# differential test: builds Rust, runs cargo test, Rust --fixtures vs Node engine, single-run vs audit v3 report
node tools/test_audit_sim_rs.mjs
node tools/test_audit_sim_rs.mjs --update-fixtures   # regenerate fixtures/*.json expected blocks from the Node engine
```

### CLI

| Option | Meaning |
|---|---|
| `--input <path>` | `web/data/magic.js` or extracted plain JSON payload (default: `./web/data/magic.js` if present) |
| `--seeds N` | number of lives (default 60; 1..10,000,000) |
| `--seed-base B` | logical seeds are `B+1 ..= B+N` (default 0 → seeds 1..N like Node); RNG seed = `seed*7919+13` |
| `--mode natural\|noschool` | audit unified policy mode (default `natural`) |
| `--variant natural\|maxroll\|minroll\|alt` | audit boundary variants (default `natural`) |
| `--json` | stdout is a single JSON document (`schema: isekai-audit-sim-rs-report`, `schemaVersion: 1`, `version: 1`) |
| `--strict` | exit 1 when the simulation fails (pseudo-event / dead loop / year>330 / residue) or a fixture expectation mismatches |
| `--no-collect` / `--no-lives` | omit `extras` / per-seed `lives` from JSON |
| `--fixtures <dir\|file>` | run fixtures against `--input`, compare embedded `expected` blocks, output `schema: isekai-audit-sim-fixture-run` |
| `--help`, `-h` | usage, exit 0 |

Exit codes: `0` ok; `1` strict simulation failure or fixture mismatch; `2` CLI/IO/parse error.
`--fixtures --strict` only requires natural-variant fixtures to pass cleanly (constant-roll boundary
variants may legitimately dead-loop / pass year 330, matching the Node audit's `SIM_BOUNDARY_FAIL` policy).

## Fixtures (`fixtures/*.json`)

Generated from the Node engine + audit policy by `node tools/test_audit_sim_rs.mjs --update-fixtures`.
Each file has `{format: "isekai-audit-sim-fixture", version: 1, name, mode, variant, seedBase, seeds, collect,
expected: {simulation, extras?, lives}}`.

| Fixture | Mode / variant | Seeds | Lives | Notes |
|---|---|---|---|---|
| `natural-30.json` | natural / natural | 1–30 | 30 | mirrors `magic-audit --seeds 30` (simulation + extras + histories) |
| `noschool-20.json` | noschool / natural | 1–20 | 20 | no-school policy |
| `natural-seedbase500-25.json` | natural / natural | 501–525 | 25 | locks `--seed-base` |
| `maxroll-20.json` | natural / maxroll | 1–20 | 20 | constant rng 0.9999999, no extras |
| `minroll-12.json` | natural / minroll | 1–12 | 12 | constant rng 0, dead loops / year 331 by design, no extras |
| `alt-20.json` | natural / alt | 1–20 | 20 | alternate-choice variant, no extras |

Total: 6 fixtures / 127 lives. `cargo test` validates every fixture against its committed `expected`
block without needing Node; `tools/test_audit_sim_rs.mjs` additionally re-derives the expectations from
the live Node engine and compares them with the Rust binary (including against
`audit_magic_world.mjs --json --seeds 30` report metrics).

## Sync requirements (important)

The Rust simulator is a **mirror**, not the source of truth. When any of the following changes, update
**both** implementations and regenerate fixtures in the same commit:

1. `web/core/engine/engine-core.js` semantics: RNG, `Rec` parsing, `pickFatherEvent`, `pickJumpTarget`,
   `pickWeighted`, `baseCanUse`, `applyEvent`, `yearChange`, `enter` (ismain=2 chain), `choose`, `proceed`,
   `makeErrorEvent`, error-text prefix `事件目标不可用`.
2. `tools/audit_magic_world.mjs` unified policy/statistics: `simAllocation`, `simOverrides`, `simChoice`,
   `simActionWinsFor`, `simulate` loop/counters/samples, `LIFESPAN_GATES`, `COMBAT_SCENES`, `AGE_BANDS`,
   `AGE_SNAPSHOTS`, `TEMP_MARKERS`, `summarizeExtras`, `avgSteps` rounding.
3. Payload shape: if magic rows start using E2 extension columns or the world declares
   `mechanics`/`attributes`/`resources`, `World::from_payload` fails loudly — port those features first.
4. Run `node tools/test_audit_sim_rs.mjs --update-fixtures`, then `node tools/test_audit_sim_rs.mjs`,
   `node tools/test_audit_magic_world.mjs`, and the magic focused suites.
   Expected values in `fixtures/*.json` changing together with the Node change is a genuine content
   change; committing them is required. Never hand-edit histories.

Gate registration: `tools/check.mjs` step `magic-audit-sim-rs` = `node tools/test_audit_sim_rs.mjs`
(fast + full). If `cargo` is not found the script prints an explicit `SKIP test_audit_sim_rs: ...` line and
exits 0; if cargo is present, build/test failures fail the step (no silent pass). Pass `--require-rust`
(or `ISEKAI_REQUIRE_RUST=1`) to turn a missing cargo into a failure.
