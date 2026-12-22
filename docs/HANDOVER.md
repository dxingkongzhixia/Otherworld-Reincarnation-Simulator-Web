# Current handoff

The documentation-system rebuild has a verified first pass and the test/CI inventory audit is complete: generated code facts and gate inventory are in `docs/knowledge/CODE-MAP.md`; findings and remaining audit work are in `docs/knowledge/DOCUMENTATION-AUDIT.md`.

## Verified current state

- HEAD is `e2d1c9da02f756311409deafb65dfc6fe4256f16` (`2026-12-22`, death-screen extraction).
- AppPlay has separate log, plugin, setup, and death presentation modules.
- Storage uses local/remote modes with Schema v6; extension platform ADR-0125 M0-M5 is implemented.
- Magic source pack has 6,188 events; current generated playable payload has 6,227 after overlays. Xiuxian payload has 4,554.
- `web/data/meta-data.js` has a pre-existing working-tree change and is outside this documentation task.

## Verification on 2026-12-22

- `node tools/check.mjs --json`: passed; all runnable fast checks passed and five APK-dependent reverse checks skipped because `source/*.apk` is absent. Current gate inventory is 67 steps: 42 fast and 25 full-only.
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
