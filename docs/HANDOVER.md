# Current handoff

The documentation-system rebuild has a verified first pass and the test/CI inventory audit is complete: generated code facts and gate inventory are in `docs/knowledge/CODE-MAP.md`; findings and remaining audit work are in `docs/knowledge/DOCUMENTATION-AUDIT.md`.



## Current fiction-content handoff (2026-12-24)

- Current canon: `docs/MAGIC-WORLD-STORY-OUTLINE.md`; integration status: `docs/MAGIC-STORY-TRACKER.md`. Original-story and continuation-recon documents are historical references.
- North and South arcs are long-running, low-frequency stories beyond age 60. North standoff: North Kingdom enclave on the Central Continent; magic-powered industrialization includes labor and environmental costs.
- The Central Continent polity has no proper name: locally called the Empire, elsewhere called the Central Empire. The Church almost directly owns and completely controls it. Southern city-states command their own forces; wizards do not command the coalition. The Demon King remains sealed and unable to speak or command.
- Current generated magic payload in this working tree: 6,381 events. Rebuild output is authoritative after edits.
- Preserve the pre-existing `web/data/meta-data.js` user change separately.

## Latest remote update (2026-12-23)

- Remote commit `4c55487` adds four regional childhood evidence branches and five magic disciplines through Aurora's fall; generated magic payload was 6,308 events at that historical checkpoint.
- Magic checkpoints now preserve exact age across multi-decade jumps; legacy snapshots retain their previous restore convention.
- Run `node tools/test_magic_bellfall.mjs` for the added story routes, and rebuild web data after edits to the magic overlays.

## Verified current state

- HEAD is `e2d1c9da02f756311409deafb65dfc6fe4256f16` (`2026-12-22`, death-screen extraction).
- AppPlay has separate log, plugin, setup, and death presentation modules.
- Storage uses local/remote modes with Schema v6; extension platform ADR-0125 M0-M5 is implemented.
- Magic source pack has 6,188 events; generated playable payload was 6,308 at that historical checkpoint after overlays. Xiuxian payload has 4,554.
- `web/data/meta-data.js` has a pre-existing working-tree change and is outside this documentation task.

## Verification through 2026-12-23

- `node tools/check.mjs --json`: latest completed fast-gate run passed before the remote update; five APK-dependent reverse checks skip because `source/*.apk` is absent. Rerun after merge. Current inventory is 67 steps: 42 fast and 25 full-only.
- `node tools/test_magic_bellfall.mjs`: passed against remote commit `4c55487`; five full 330-year lives, eight childhood choices, 32 late paths and retirement.
- `node tools/build_knowledge.mjs --check`: passed as part of the fast gate.
- `python tools/test_m4_ui.py`: passed, including the app module inventory and extracted death UI assertions.
- The archived handover remains a byte-for-byte copy of the tracked original.

## Remaining documentation audit

1. Continue source-by-source review of hosted-auth and resource-recovery security statements in `docs/ARCHITECTURE.md`.
2. Verify historical native RVA/method-count claims against APK/dump inputs when those inputs are available; they are absent from this checkout.
3. Review large historical handovers and domain guides for snapshots presented as current; preserve decision history and evidence.
4. Keep `web/data/meta-data.js` separate from documentation changes when reviewing or committing this work.

## Reading order

1. Read `AGENTS.md` and `docs/INDEX.md`.
2. Read `docs/knowledge/README.md`, the generated `CODE-MAP.md`, and `DOCUMENTATION-AUDIT.md`.
3. Consult the relevant domain guide and ADR for the work being done.
