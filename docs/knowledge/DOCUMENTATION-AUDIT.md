# Documentation drift audit

## 2026-12-27 refresh (docs system + Gitee mirror)

Re-audited after the round-12 fiction polish (6,912 events / 160 roots; overlay `magic-bellfall.json` patch 251 / add 587 + `magic-disciplines.json` patch 20 / add 137 = 271 patch entries over 268 unique ids; 87 static + 429 measured POWER claims) and the UI follow-ups (past-lives hidden, GitHub link, Gitee mirror link).

| Area | Drift found | Fix |
|---|---|---|
| Test digests | `docs/TESTING.md` §4 still listed the pre-round-12 `EXPECTED_ENGINE_DIGEST` (`61a4dd4c…`) and omitted the flow digests. | Updated to `66d4686d…` / `e9ef9e50…` and documented `test_m0_baseline` flow digests; historical ADRs/reports left untouched. |
| Punctuation waiver count | `TESTING.md` and `NEW-WORLD-AUTHORING-GUIDE.md` still said 116 events/136 mentions. | Updated to 114 events/132 mentions (round-12 patches cleared `1100112`/`1100113`); `POWER-SYSTEM.md` already had the current value. |
| Step/event counts | `docs/PROJECT-STATUS.md` still claimed 67 steps (42 fast / 25 full-only) and 6,381 magic events; `docs/PROJECT-OVERVIEW.md` still said 6,381 magic events and 2026-12-22. | Updated to 74 steps (47 fast / 27 full-only), 6,912 events / 160 roots, 47-step fast and 74-step full results, and current overview counts/date. |
| Cache-busting version | `AGENTS.md` said the current `?v=` was `20261222-3`. | Updated to `20261227-6` after the UI edit. |
| Current round wording | Tracker still said 第十一轮审计修订; plan said 最新条目（第十一轮） and 第十轮现行口径. | Updated to 第十二轮/现行口径 with matching `test_magic_region_docs` pins. |
| Repository links | No Gitee mirror link; README did not list either repository URL; README plugin row described the retired manifest+js import. | Added GitHub + Gitee mirror links to `README.md`, `docs/INDEX.md`, `docs/HANDOVER.md`, `docs/HANDOVER-V2.md` and the home UI version line; updated plugin row to the v2 ZIP/ADR-0125 platform. |
| Historical snapshots | `PLUGIN-WORLDS.md` digest note and `HANDOVER-V2.md` “已记录至 ADR-0109” read as current. | Marked the M5 digest note as a snapshot and updated the ADR/remote header. |

Checks run in this refresh: `node tools/build_knowledge.mjs --check`, `node tools/audit_world.mjs --world magic --full --strict --json` (0/0/0), `test_audit_world`, `test_audit_magic_world`, `test_audit_sim_rs`, `test_magic_bellfall`, `test_magic_combat`, `test_magic_region_docs`, `python tools/test_content_world.py`, `node tools/check.mjs --json` (47 steps: 42 pass + 5 skip), `node tools/check.mjs --all --json` (74 steps: 69 pass + 5 skip), `git diff --check`, `python tools/repo_guard.py --staged`. Relative-link scan over docs/READMEs found only 5 intentional broken links inside the archived `docs/archive/HANDOVER-LEGACY.md` (historical paths, not rewritten).

## Current findings

| Area | Current shape | Authoritative source | Direction |
|---|---|---|---|
| Active handoff | `docs/HANDOVER.md` had accumulated more than a thousand lines of dated snapshots, repeated instructions, and contradictory status statements. | Current Git state, current test reports, and explicit task status | Active page is now a short status/verification/handoff note. The previous content is preserved byte-for-byte in `docs/archive/HANDOVER-LEGACY.md`. |
| AppPlay module map | Handwritten order omitted `play-death.js`; the first export scan also captured placeholder assignments and missed API object assignments. | `web/index.html` and loaded app module sources | Script order and deduplicated module globals are generated in `CODE-MAP.md`; architecture points to the generated order and the M4 static check validates the documented module list. |
| Gate inventory | `README.md`, `TESTING.md`, `INDEX.md`, and handovers repeated stale totals; `TESTING.md` also retained an obsolete `plugin-source` troubleshooting entry. | `tools/check.mjs` `STEPS` plus each run's JSON report | Current ids/categories/commands/fast selection are generated. The test guide now links to that inventory and describes coverage/dependencies without duplicating the matrix. |
| Event counts | Current generated web payload counts differ from the base source event-pack count. | `web/data/*.js` and `tools/build_web_data.py` for playable output; extraction reports/ADR evidence for original source | Keep provenance explicit. Do not globally replace historical original-APK counts with current generated counts. |
| Current vs historical design | ADRs, milestone reports, handovers, and active guides sometimes repeat current behavior. | Code/tests for current behavior; ADR for the decision and rationale | Keep one current operational explanation; link to ADRs for why. Archive snapshots instead of rewriting history. |

## Document roles

- `AGENTS.md`: short non-negotiable engineering rules and links to current authorities.
- `docs/HANDOVER.md`: current work state only; update when the task or verified state changes.
- `docs/knowledge/CODE-MAP.md`: generated code facts; never hand-edit.
- `docs/knowledge/README.md`: how the knowledge base works and where facts come from.
- `docs/INDEX.md`: navigation only, not a second status report.
- `docs/ARCHITECTURE.md`, `SAVE-FORMAT.md`, `TESTING.md`, `PLUGIN-WORLDS.md`, and other domain guides: current explanatory and operational guidance.
- `docs/decisions/ADR-*.md`: immutable decision context; historical facts are not automatically current behavior.
- `docs/archive/`: superseded handovers and retired designs preserved for traceability.
- `docs/PROJECT-OVERVIEW.md`: audience-facing feature overview; avoid volatile gate totals and duplicated implementation details.

## Drift controls in this pass

1. `tools/build_knowledge.mjs` extracts page script order from `web/index.html`, module globals from loaded app scripts, and gate records from `tools/check.mjs`.
2. `knowledge-map` is the first fast-gate step and runs `node tools/build_knowledge.mjs --check`.
3. `test_m4_ui.py` checks that every documented single-file app module is loaded by the page.
4. Stale gate totals were removed from the quick README commands and overview. More precise historical or APK-source counts remain where their provenance is meaningful.

## Resolved in the current pass

- Removed fixed fast/full gate totals from active guides; the corrected generator now inventories every gate record, including entries with dependency metadata (67 total: 42 fast, 25 full-only).
- Replaced retired `plugin-source` dependency references and stale CI totals; `fake-indexeddb` is now attributed to `plugin-package-library`.
- Documented magic source count (6,188) separately from generated playable payload (6,227, including overlays) and xiuxian payload (4,554). Clarified the resource manifest grouping and separated local source-texture exports from runtime manifest contents.
- Replaced the duplicate hand-written script sequence in `docs/ARCHITECTURE.md` with a link to the generated map; corrected the AppPlay sequence and global-name guidance, including the active `PluginPlay` adapter.
- Replaced the duplicated gate matrix with generated inventory guidance and removed old CI counts and dependency names.
- Preserved the prior handover byte-for-byte in `docs/archive/HANDOVER-LEGACY.md`.

## Remaining audit work

- Continue source-by-source review of security and persistence claims in `docs/ARCHITECTURE.md`, especially hosted auth and resource recovery.
- Verify the remaining reverse evidence/count statements in `docs/PROJECT-OVERVIEW.md` against available source reports; APK and native dump inputs are absent from this checkout, so historical address totals cannot be recomputed here.
- Review large handovers such as `HANDOVER-V2.md` and `HANDOVER-ART.md`; preserve history, but clearly separate current guidance from snapshots.
- Add checks only where a fact has a clear machine-readable source. Do not turn prose into a second schema just to make every paragraph automatic.
