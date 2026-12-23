# Current handoff

The documentation-system rebuild has a verified first pass and the test/CI inventory audit is complete: generated code facts and gate inventory are in `docs/knowledge/CODE-MAP.md`; findings and remaining audit work are in `docs/knowledge/DOCUMENTATION-AUDIT.md`.



## Current fiction-content handoff (2026-12-23)

- Magic payload is currently **6,347 events**: 6,188 source events plus overlays. `magic-disciplines.json` contains 92 added events; `magic-bellfall.json` contains the main Bellfall and faction content.
- The Demon King is sealed and cannot speak or command. The Demon Army is a local-creature flag coalition involving southern frontier forces and temporary allies. Dark-world wizards are politically bound to the Demon King's release goal, but do not directly command that coalition.
- Completed recent content: northern magic machinery, monster-history lecture, grey-flag local monsters, southern church crusade, Qi/Strength knight field work, faction bargaining, and frontier officers' hostile attitude toward wizards (including the "underground rats" line).
- Wizard mentor is Edmund Vale (male). The Beirui Lady character line was removed; early wizard spectacle versus Kingdom Magic research is now library evidence.
- **Next unfinished request:** add the North Kingdom political chain: establish a science academy; restrict the capital cathedral; stage Kingdom Knights versus Empire border tension; investigate practical-technology plagiarism and confirm that the kingdom actually stole it; expose the academy's hidden wizard incident and damage its relationship with the local church branch; and show the church publicly calling Caesar IV "ambitious". These six events have not been implemented yet.
- Before continuing fiction work, read `docs/fiction-content-production-lessons.md`. It records the actual workflow, encoding pitfalls, event-return checks, character consistency rules, and the Demon Army canon rule.
- Verified after the latest content changes: `node tools/test_magic_bellfall.mjs`, `node tools/build_knowledge.mjs --check`, and `git diff --check` pass. `web/data/meta-data.js` remains a pre-existing working-tree change and must stay separate.

## Latest remote update (2026-12-23)

- Remote commit `4c55487` adds four regional childhood evidence branches and five magic disciplines through Aurora's fall; generated magic payload is now 6,308 events.
- Magic checkpoints now preserve exact age across multi-decade jumps; legacy snapshots retain their previous restore convention.
- Run `node tools/test_magic_bellfall.mjs` for the added story routes, and rebuild web data after edits to the magic overlays.

## Verified current state

- HEAD is `e2d1c9da02f756311409deafb65dfc6fe4256f16` (`2026-12-22`, death-screen extraction).
- AppPlay has separate log, plugin, setup, and death presentation modules.
- Storage uses local/remote modes with Schema v6; extension platform ADR-0125 M0-M5 is implemented.
- Magic source pack has 6,188 events; current generated playable payload has 6,308 after overlays. Xiuxian payload has 4,554.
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
