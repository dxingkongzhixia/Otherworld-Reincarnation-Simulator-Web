# Testing and gates

> 当前架构：**local 一键启动 + remote 服务器两模式**、**v6 单一 Schema**（ADR-0108 / ADR-0109）。browser/IndexedDB、v1/v4 存档与旧测试（`test_browser_entry` / `e2e_browser` / `test_fallback_mode` / `e2e_v4` / `e2e_run` / `e2e_award` / `e2e_media` 等）已删除，不要按它们写新测试。
>
> Gate definitions are in `tools/check.mjs`; the generated `docs/knowledge/CODE-MAP.md` lists all current ids, categories, commands, and fast/full selection. Run reports contain results and skip reasons.
> Historical run notes remain archived; they are not current gate counts.

## 1. Running the gate

```powershell
node tools/check.mjs --json                 # fast gate; current inventory and result are generated
node tools/check.mjs --all --json           # full gate; current result is in the report
node tools/check.mjs --only <step-id>       # 只跑某一项（可重复 --only）
node tools/check.mjs --category browser     # 或 --contracts/--logic/--storage/--api/--plugins/--reverse/--browser/--ops
node tools/check.mjs --all --dry-run        # 只列出会跑的步骤
node tools/test_check.mjs                   # check.mjs 自身回归
```

- JSON 报告写到 stdout，同时落 `_tmp/check/<runId>/report.json`（已 gitignore）。
- 用 PowerShell `>` 重定向时注意 Windows PowerShell 5.1 默认写 UTF-16；推荐 `node tools/check.mjs --json > report.json` 后按 UTF-8 读，或直接看 `_tmp/check/` 下的 `report.json`。在本机用 `cmd /c "node tools\check.mjs --json > file.json"` 可得到 UTF-8。
- 单步脚本也可直接 `node tools\<test>.mjs` / `python tools\<test>.py` 运行。

### 1.1 Dependencies (kept outside the repository)

`tools/paths.mjs` 统一解析路径，可用环境变量覆盖：

| 变量 | 默认 | 用途 |
|---|---|---|
| `ISEKAI_DEPS_ROOT` | `<repo>/../_tmp`（CI 为 `<workspace>/_ci_deps`） | 依赖根 |
| `E2E_DEPS` | `%ISEKAI_DEPS_ROOT%/e2e` | `puppeteer-core` |
| `STORE_DEPS` (`SQL_DEPS` alias) | `%ISEKAI_DEPS_ROOT%/sqlite-wasm-validation` | `fake-indexeddb@6` for `plugin-package-library` |
| `CONTRACT_DEPS` | `%ISEKAI_DEPS_ROOT%/contract-check` | `ajv@8` + `ajv-formats@3` |
| `API_LIBS` | `%ISEKAI_DEPS_ROOT%/api-v1/pylibs` | `argon2-cffi`（hosted API 测试） |
| `CHROME_PATH` | 自动探测 `C:\Program Files\Google\Chrome\Application\chrome.exe` 等 | 浏览器测试 |
| `CARGO` / `RUSTFLAGS` | `cargo` 在 `PATH` 或 `~/.cargo/bin`（测试脚本自动探测） | 可选 Rust 模拟器差分测试 `magic-audit-sim-rs`（缺 cargo 显式 SKIP；`ISEKAI_REQUIRE_RUST=1` 改为失败） |

缺依赖时对应非 fast 步骤会被标记为 `skip`（不是 `fail`）；fast 步骤缺失依赖会直接失败。重装示例（PowerShell）：

```powershell
mkdir D:\dshWork\_tmp\e2e; cd D:\dshWork\_tmp\e2e
npm init -y; npm install puppeteer-core

mkdir D:\dshWork\_tmp\sqlite-wasm-validation; cd D:\dshWork\_tmp\sqlite-wasm-validation
npm init -y; npm install fake-indexeddb@6

mkdir D:\dshWork\_tmp\contract-check; cd D:\dshWork\_tmp\contract-check
npm init -y; npm install ajv@8.20.0 ajv-formats@3.0.1

python -m pip install --target D:\dshWork\_tmp\api-v1\pylibs -r server\requirements.txt
```

- Chrome 默认 `C:\Program Files\Google\Chrome\Application\chrome.exe`（可用 `CHROME_PATH` 覆盖）。
- Python 脚本兼容 Python 3.8+；`vendor/pylibs` 是私有 Pillow 10.4（工具脚本自动注入）。
- 浏览器测试不再使用 browser 模式：统一经 `tools/lib/test-local-store.mjs` 起临时 `store_server.py`，页面用 `file://` + `?localBase=...` 测试钩子走真实 local 存储栈，或由测试直接起 `serve.py`（HTTP）。hosted 测试起 `server/api_v1.py` + `PYTHONPATH=API_LIBS`。

### 1.2 Test-only URL hooks

- `?localBase=http://127.0.0.1:<port>`：`file://` 或 HTTP 页面把 `LocalSqliteStore` 指向临时 `store_server.py`。
- `?store=remote&remoteBase=http://127.0.0.1:<port>/api/v1`：hosted 测试夹具（CORS 回环兼容保留）。
- `?intro=0` 跳过启动流程、`?intro=1` 强制启动流程、`webdriver` 默认跳过。
- `?fast=1` 跳过 0.4s 推进闸门、WorldCutTo、加速经验雨/对话隐藏等（不改变动画数值测试本身）。
- 真实产品入口：`start-local.bat`/`start-local.sh` → `http://127.0.0.1:8787/`（loopback 默认 local）；hosted 非回环 http(s) 的 `/`、`/index.html` 或 `?store=remote`（remote）；`?store=local` 强制本地（如局域网 IP 访问本地启动器）。直接 `file://` 无测试钩子时显示 `#file-blocked` 静态指引。

## 2. Gate inventory and coverage

`tools/check.mjs` is the source of truth for gate ids, commands, categories, and fast/full selection. The generated [code map](knowledge/CODE-MAP.md#-automatic-gate-inventory) contains the complete current inventory; `node tools/check.mjs --json` and `--all --json` reports record actual results and dependency skips.

Fast-gate coverage includes contract validation, simulation and engine behavior, the generic content-world auxiliary audit v4 (`world-audit-selftest` = `tools/test_audit_world.mjs` covering magic/xiuxian/city, named scenarios, the profile template/auto-discovery/generic fallback notice + a synthetic E2/E3 demo world, `world-audit-xiuxian` = `tools/audit_world.mjs --world xiuxian --json`), the magic profile via its backward-compatible wrapper (`magic-audit` = `tools/audit_magic_world.mjs --json` in fast mode, plus `magic-audit-selftest` = `tools/test_audit_magic_world.mjs`; test/QA tooling, not reverse tooling), the optional Rust simulator differential test (`magic-audit-sim-rs` = `tools/test_audit_sim_rs.mjs`; builds `tools/audit-sim-rs/` with cargo, runs `cargo test`, and compares Rust vs the Node engine/audit policy for magic + xiuxian + named scenarios + `--profile generic` on fixed-seed fixtures and the audit report metrics — explicit `SKIP` notice when cargo is absent, hard failure when cargo is present but build/test fails), designer and app logic, restoration/UI static checks, store/runtime behavior, embedded Python, extension contracts/runtime, AI policy/service, backup/restore, resource policy, deployment templates, and reverse-tool checks. Reverse checks requiring `source/*.apk` skip when those inputs are absent; `tools/test_check.mjs` guards the missing `source/` directory and verifies those explicit skips.

The full gate adds hosted API/store integration, browser end-to-end tests, the heavy local magic audit (`magic-audit-full` = `tools/audit_magic_world.mjs --full --json`, 1000 natural + 500 no-school seeds and POWER-SYSTEM measured-claim checks), and the heavy generic audit (`world-audit-full` = `tools/test_audit_world.mjs --full`, generic `--full` runs for magic + xiuxian). Browser tests require Chrome and `puppeteer-core`; hosted integration tests also require `argon2-cffi`. Missing dependencies on full-only steps are reported as skips; missing dependencies on fast steps fail the gate. See section 1.1 for dependency setup.

Focused commands use `node tools/check.mjs --only <step-id>` or `--category <name>`. Use the JSON report to confirm the selected step, result, duration, and skip reason for a particular run.

## 3. Gate lookup by area

- **玩法规则**：`simulate`、`world-audit-selftest`（通用世界辅助审查 v4 自测：magic/xiuxian/city、命名场景、profile 模板/自动发现/无 profile 回退提示 + 临时 demo 世界 E2/E3/重建漂移，fast）、`world-audit-xiuxian`（`node tools/audit_world.mjs --world xiuxian --json`，fast；仅 P0 阻断）、`magic-audit`（魔幻世界辅助审查 v3 兼容包装，fast 模式 60 种子；仅 P0 阻断，`--strict` 才阻断 P1）、`magic-audit-selftest`（审查工具自测 + 夹具反例，fast）、`magic-audit-sim-rs`（可选 Rust 高吞吐模拟器差分测试：`cargo test` + Node/Rust 对 magic+xiuxian+命名场景+`--profile generic` 逐种子历史/终态/模拟指标/overlay 计数对拍 + 与审查报告指标对拍，fast；缺 cargo 时显式 SKIP）、`core-equivalence`、`restoration-m1/m2/bond/m3`、`gen` 后的真实数据回归。`magic-audit-full`（`--full` 1000 自然 + 500 无主修种子 + 实测声明核对）与 `world-audit-full`（`node tools/test_audit_world.mjs --full`，通用 `--full` 跑 magic+xiuxian）为 full-only 步骤。
- **存储/存档**：`store-default`、`store-compat`、`store-runtime`、`store-ports`、`save-transfer`、`app-boot`、`app-flow`。
- **本地入口/运维**：`embedded-python`、`local-entry`、`e2e-local`、`backup-restore`、`deploy-templates`、`resource-guard`。
- **Hosted/安全/投票**：`hosted-policy`、`api-v1`、`remote-store`、`export-import`、`hosted-votes`、`remote-entry`、`hosted-browser`。
- **插件世界/扩展平台（ADR-0125）**：M0–M5 已交付并接入 fast/full：`contract-check` / `extension-contracts` / `m0-baseline` / `local-core-runtime` / `sdk-kernel` / `plugin-package-library` / `plugin-world-runtime` / `declarative-world` / `slot-host`（fast），`extensions-browser` / `plugin-world-browser` / `declarative-world-browser`（full）。旧 8 个 `test_plugin_*` 已退役并从门禁摘除，旧入口/旧实现/旧存储读写已删除；URL 仍含 `plugin` 的是新平台测试名，不是旧平台兼容层。
- **事件设计器/后台**：`event-designer`、`event-designer-browser`、`hosted-policy`（管理员 Key 校验）。
- **前端/UI/美术/适配**：`m4-ui`、`screen-adaptation`、`e2e`、`restoration-play-ui/intro-ui/audio-triggers/worldcut/strengthen/bond-ui`、`e2e-meta`、`e2e-gift`、`resource-chain`、`resource-cache-protocols`。
- **AI 预留**：`ai-policy`、`ai-service`（不接路由、不联网）。
- **逆向工具链**：`reverse-kit`、`reverse-evidence`、`claims`、`method-evidence`、`reverse-m3-tools`、`pipeline-executor`。

## 4. Core behavior digest

`tools/test_core_equivalence.mjs` 锁定行为摘要（ADR-0122 起含 xiuxian）：

- `EXPECTED_ENGINE_DIGEST = 66d4686d3b7cbb9efc1eec22225834969082de96d54f72e12376acbd0760efbf`（ADR-0098 起 RNG 为 Unity Mono `System.Random(seed)` 等价实现；2026-12-27 第十二轮叙事润色与施法者术语统一后更新，6,912 事件）
- `EXPECTED_XIUXIAN_DIGEST = 036b51e23ed3df72226eb5fdf46d4c3b63e8e4ffc2345157eb76fa3a12326097`（40 seeds，4554 事件/3 根，覆盖分支年份热路径）
- `EXPECTED_META_DIGEST = b2ff63d9dbbb2a7623f055dda1082184189074ba8ad74e9150d72cb149beb170`
- `test_m0_baseline.mjs` 另锁定固定种子事件流摘要：`EXPECTED_MAGIC_FLOW_DIGEST = e9ef9e50bb20e3e99f125aeeef54ddb0d466c81fd15c8fe3b54b70a357771661`、`EXPECTED_XIUXIAN_FLOW_DIGEST = 4497d33e11387ad1e1f764c95ff6ed02d129060045e3d973aef89cde12fae1fc`（同样随 2026-12-27 第十二轮更新）。

同一入口还会调用 `tools/schema_consistency.mjs` 比对引擎/构建器/事件包/设计器/play.js 的事件列与旧八维 key。有意改变引擎/元进度行为时同步更新摘要并在 `docs/decisions/` 写 ADR；先确认不是回归。

## 5. Focused regression suites

Choose a focused regression by gate id from the generated [code map](knowledge/CODE-MAP.md#-automatic-gate-inventory). The test source is authoritative for assertions; ADRs explain why behavior is protected. Run the gate command when environment and dependencies match the target path.

Core behavior changes should pass `core-equivalence` and the relevant engine/restoration suites. Store changes should include the applicable store-port, runtime, transfer, and API tests. UI and browser behavior should use the matching restoration/E2E step. Extension changes should cover contracts, package/runtime, and browser/slot steps as applicable.

Historical milestone notes and old results remain in their dated ADRs and archived handovers; they are not a current test matrix.

## 6. CI

- `fast-gate`（ubuntu-latest，Node 24 + Python 3.12）：`repo_guard` → 确认文字数据 → 安装依赖 → `node tools/check.mjs --json`（自动包含通用审查 `world-audit-selftest`/`world-audit-xiuxian`、魔幻审查 `magic-audit`/`magic-audit-selftest` 与 `magic-audit-sim-rs`；后者在 runner 有 cargo 时构建并运行 Rust 差分测试，无 cargo 时打印显式 SKIP）→ 上传报告。
- `embedded-python-windows`（windows-latest）：真实解压 Windows 运行库并 import `sqlite3`/`argon2`，验证 `start-local.bat` 强制内置路径。
- `full-gate`（仅 `workflow_dispatch` + `inputs.full=true`，ubuntu-latest + Chrome）：恢复资源（relay secret）→ `--verify` → 安装依赖 → `node tools/check.mjs --all --json`（另含 full-only 的 `magic-audit-full` 与 `world-audit-full`）→ 上传报告/截图。

`deploy/CI.md` 记录工作流细节与本地等价命令。

## 7. Procedural fallback and original-art acceptance

- Clean checkouts without restored UI resources are evaluated in the procedural fallback mode.
- To verify original art, restore the current manifest resources, run `python tools/restore_assets.py --verify`, and confirm the page has `html.ui-art-ready`. Relevant browser checks include `restoration-strengthen`, `restoration-bond-ui`, and `screen-adaptation`.
- Generic content-world auxiliary audit (test/QA tooling, not reverse-engineering toolchain): `tools/audit_world.mjs` (v4, `schema: isekai-world-audit-report`, `schemaVersion: 1`, `tool: audit_world`, `version: 4`, `world`, `profile`, plus `profileSource`/`profileFallback`, `scenario`, `scenarios`) works for any `content/worlds/<id>.json` by loading `web/data/<id>.js`/`<id>.json` (registry `web/data/worlds.js`) and the real engine core (incl. E2 attributes/resources and event extra columns 45..48; optional E3 script via the whitelisted loader path). CLI: `--world <id>` (default magic), `--root-id <N>`, `--full`, `--strict`, `--json`, `--format text|json|markdown`, `--out <dir>`, `--seeds N`, `--scenario <NAME>`, `--help`; exit codes 0 pass / 1 P0 (or P1 under `--strict`) / 2 CLI/IO / 3 internal. Generic sections: data integrity/rebuild drift (overlay add/patch/remove fields vs generated payload), reachability/missing targets/weights, markers, unified-policy simulation, text/numeric heuristics, balance stats, age coverage, docs drift. World-specific assertions are auto-discovered profile plugins under `tools/audit-profiles/<world>.mjs` (`magic.mjs`: canon/retired terms, key routes 202/1220005/9023010–9023014, 9 lines/27 milestones, POWER-SYSTEM static claims (87) + 429 deterministic measured claims (counts/attrs exact, rates ±0.05pp; includes 15/60/110/180/250/328 full non-lick attr distributions, 66–330 growth-band totals, contract200 combat-entry attribute maxima and the claim-only `target1-500` forced target-1 500-seed scenario), explicit legacy allowlists/waivers with rationale for base markers/dead pools/placeholders/bracket mismatches (120/99 incl. 9 separator-less brackets/21 attr mentions)/weight leaks/legacy punctuation (114 events/132 mentions after the round-12 term patches cleared `1100112`/`1100113`)/option false positives and the 6 legacy 9103 record nodes (`LEGACY_UNREACHABLE_9103`), magic simulation overrides; `xiuxian.mjs`: generic, no magic rules); worlds without a profile file fall back to the generic default profile (all generic checks still run; world-specific canon/route/claims checks are skipped and a P2 `PROFILE_GENERIC_FALLBACK` finding is emitted; `profileSource: "builtin:generic"`). New worlds copy `tools/audit-profiles/_template.mjs` (documented scaffold, ignored by auto-discovery because of the leading underscore). Named policy scenarios are declarative in `sim.scenarios` (`{ description, mode, seeds, overrides, combatThresholdCheck?, rareRouteCheck? }`): every world has `natural`/`noschool`; magic adds `contract200` (no-school + 9020300 accept Hedie contract, 200 seeds, `combatThresholdCheck:false` because the contract line lacks 9020400 martial attrs), `firestone-found` (1210058 picked-up stone, 500 seeds), `firestone-absorb` (1210058 gifted -> 1210060 absorbs, 500 seeds); `--scenario` runs one (default seeds unless `--seeds` given; unknown/unavailable exits 2), default fast run stays `natural`. `RARE_ROUTE_UNSAMPLED` is only checked for `natural`/`noschool` (or scenarios with `rareRouteCheck:true`); residue is only counted for finished lives with `300 <= year <= 330` (over-year boundary runs are reported by `over330` only). In full `natural` mode, profile `balance.claimScenarios` (magic: contract200/firestone-found/firestone-absorb plus claim-only `target1-500` forced target-1 500 seeds via `claimScenarioDefs`) are re-simulated for measured POWER claims; deterministic fixed seeds use exact count/value matching and `|Δ|<=0.05pp` for rates. `tools/audit_magic_world.mjs` is the backward-compatible magic wrapper (same CLI/JSON v3 contract, `schema: isekai-magic-audit-report`, `version: 3`, options/top-level shape unchanged). Fast gate runs `world-audit-selftest` (`node tools/test_audit_world.mjs`) and `world-audit-xiuxian` (`node tools/audit_world.mjs --world xiuxian --json`); full gate adds `world-audit-full` (`node tools/test_audit_world.mjs --full`). Xiuxian's legacy base defects (missing targets, out-of-range ages, orphan pids) are reported as P1 legacy/non-blocking findings; only overlay-covered missing targets are P0.
- Optional Rust simulator (test/QA toolchain, not reverse tooling): `tools/audit-sim-rs/` is a pure-std Cargo project that mirrors `web/core/engine/engine-core.js` (default base mechanics, incl. E2 attributes/resources/extra columns 45..48) and the generic audit's unified simulation policy bit-for-bit for bulk Monte Carlo runs. `--world <id>` loads `web/data/<id>.js` + `content/worlds/<id>.json` (default root, mechanics check, overlay add ids for real `overlayAddsVisited/Total`); `--input <path>` still accepts a plain-JSON payload or generated assignment; `--root-id <N>` overrides the life root. Policy is selected explicitly with `--profile/--policy magic|xiuxian|generic|default` (default: `magic` world -> magic, others -> generic); named scenarios `--scenario natural|noschool|contract200|firestone-found|firestone-absorb` (magic-only scenarios require the magic profile, exit 2 otherwise); `--overlay-adds <ids>` can supply overlay add ids for standalone inputs. Payload/manifest mechanics hooks, custom E1 attrs or E3 `mechanics.script` fail loudly with exit 2. Node audit remains the canonical default and CI fallback; static/text/marker/docs/POWER checks stay in Node. Build/run: `cd tools/audit-sim-rs && cargo build --release && cargo test --release`, then `target/release/audit-sim-rs --world xiuxian --seeds N [--seed-base B] [--mode natural|noschool] [--variant natural|maxroll|minroll|alt] [--profile magic|generic] [--scenario <name>] [--json] [--strict] [--fixtures tools/audit-sim-rs/fixtures/xiuxian]`; report JSON adds `worldId`, `profile`, `scenario`, `scenarios` while keeping `world: {events, roots}`. Fixed-seed fixtures live in `tools/audit-sim-rs/fixtures/<world>/*.json` (14 fixtures / 373 lives: magic natural-30, noschool-20, natural-seedbase500-25, maxroll-20, minroll-12 with `collect:true`, alt-20, contract200-40, firestone-found-60, firestone-absorb-60; xiuxian natural-30, noschool-12, natural-seedbase500-20, maxroll-12, alt-12) and their `expected` blocks are generated from the Node engine by `node tools/test_audit_sim_rs.mjs --update-fixtures`. `node tools/test_audit_sim_rs.mjs` (fast gate step `magic-audit-sim-rs`) builds the binary, runs `cargo test`, checks every fixture against fresh Node results for both worlds (incl. overlay counts), compares single runs with `audit_world.mjs --world <id> --json --seeds 30` (`report.simulation` + `report.stats.balance` extras), checks all three magic named scenarios against Node audit reports, checks `--profile generic` (magic payload generic profile, xiuxian `--policy generic`, custom world `--profile magic`), checks legacy magic wrapper parity, and covers no-school, `--seed-base`, plain-JSON input, unsupported mechanics errors, and CLI exit codes. Sync rule: whenever engine semantics or the generic/magic policy, scenario table or statistics change, update both Node and `tools/audit-sim-rs/src/` and regenerate fixtures in the same commit. On Windows without MSVC linker/Windows SDK the test script falls back to `x86_64-pc-windows-gnu` + `rust-lld` + rust-mingw self-contained libs; if `cargo` is missing the step prints an explicit `SKIP test_audit_sim_rs` line (use `--require-rust` to fail instead); if cargo is present, any build/test/diff failure fails the step. Limits: only base-mechanics payload shapes (E1/E3 rejected loudly; Node-only), static/text/marker/docs/POWER checks stay in Node, Rust histories store only `(year, id)` without UI delta text (see `tools/audit-sim-rs/README.md`).
- For magic-story changes, `tools/audit_magic_world.mjs` is an auxiliary data/text/simulation audit (test/QA tooling, not the reverse-engineering toolchain; since v4 a backward-compatible wrapper over `tools/audit_world.mjs` + `tools/audit-profiles/magic.mjs`). Rounds 5–12 of audit/fix practice are distilled into [NEW-WORLD-AUTHORING-GUIDE.md](NEW-WORLD-AUTHORING-GUIDE.md) §“多轮审计复盘 / 增量检查清单”（tool positioning, weight-leak priority, measured claims, threshold re-labelling, scenario noise, legacy waivers, Node/Rust parity, doc pins）. Fast mode runs in the fast gate as `magic-audit` (`node tools/audit_magic_world.mjs --json`, 60 seeds, a few seconds; only P0 blocks, `--strict` also blocks P1), and `magic-audit-selftest` runs `node tools/test_audit_magic_world.mjs` (schema/exit-code checks + seeded-defect fixtures). Heavy local mode is `node tools/audit_magic_world.mjs --full --json` (or `--all-gates`; 1000 natural + 500 no-school seeds, POWER-SYSTEM measured-claim checks; also the full-only gate step `magic-audit-full`). Other forms: `--format text|json|markdown`, `--out <dir>` (writes `report.json` + `report.md`), `--seeds N`, `--help`. JSON is versioned (`schema: isekai-magic-audit-report`, `schemaVersion: 1`, `version: 3`, `mode: fast|full`); exit codes are 0 pass, 1 blocking findings, 2 CLI/IO error, 3 internal error. Finding codes are stable uppercase identifiers (e.g. `WEIGHT_LEAK`, `MAXROLL_BOUNDARY_FAIL`, `ROUTE_UNREACHABLE`, `MARKER_GRANT_ONLY`, `OPTION_LABEL_MISMATCH`, `BRACKET_MISMATCH`, `PATCH_FIELD_UNKNOWN`, `COMBAT_GATE_MISMATCH`, `POWER_CLAIM_MISMATCH`, `DATA_REBUILD_STALE`; full list in the `audit_world.mjs` / profile headers). Still run the focused suites `node tools/test_magic_bellfall.mjs`, `node tools/test_magic_combat.mjs`, `node tools/test_magic_region_docs.mjs` (the audit does not replace them). Limitations: the audit is heuristic and cannot judge narrative/setting semantics, intentional option wording beyond the documented whitelist, or POWER-SYSTEM prose beyond the enumerated static/measured claims; its unified-policy simulation is deterministic on fixed seeds, and measured POWER claims are checked exactly (count/value exact, rate ±0.05pp; mismatches are P2); the named `contract200`/`firestone-found`/`firestone-absorb` scenarios are available via `audit_world.mjs --world magic --scenario <name>` and Rust, and full natural mode re-runs them to verify the documented numbers. Human/subagent review is still required for canon, prose, narrative consistency, and any P2 judgement call.

## 7. Troubleshooting

| 现象 | 处理 |
|---|---|
| 浏览器测试 skip | 缺 `puppeteer-core`（`_tmp/e2e`）或 Chrome；按 §1.1 安装/设置 `CHROME_PATH` |
| hosted 测试失败/跳过 | 缺 `API_LIBS` 的 `argon2-cffi`；`python -m pip install --target <API_LIBS> -r server/requirements.txt` |
| `contracts` 缺 ajv | 安装到 `_tmp/contract-check` 或设置 `CONTRACT_DEPS` |
| `plugin-package-library` fails | Install `fake-indexeddb@6` under `_tmp/sqlite-wasm-validation` (`STORE_DEPS`). |
| 端口被占用 | 测试脚本会自选端口；固定端口冲突时按端口找 PID 结束（不要全局杀 node/python） |
| PowerShell 报告乱码 | 用 `cmd /c` 重定向或直接读取 `_tmp/check/<runId>/report.json` |
| 浏览器测试 `click({ clickCount: 3 })` 没有全选文本 | Chrome 158 + puppeteer-core 26 下三击不再触发 `textarea` 文本选择；改用 `handle.click()` + `handle.evaluate((el) => el.select())`（参见 `test_event_designer_browser.mjs`） |
