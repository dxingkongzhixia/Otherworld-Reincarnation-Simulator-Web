# Project status and unfinished work

This page lists work that is not part of the completed core project. It distinguishes items intentionally deferred from verification and documentation work that remains open. Current implementation facts belong in the generated code map and domain guides; this page is a planning summary.

## Deferred by project scope

These items are intentionally not active milestones unless the project owner reopens them:

- AI provider integration, request routing, audit/UI, and player-facing AI. The contracts and policy boundary exist; routes remain unwired and the feature is disabled.
- Multi-node hosted service, distributed rate limiting/login lockout, device fingerprinting, and CAPTCHA. Hosted storage is a single-instance SQLite deployment.
- Native iOS/Android device smoke testing, including platform safe-area/system UI behavior.
- Broader hosted-service operations beyond the current self-use/small-group deployment scope, including a full TLS/HSTS operational exercise.

## Open verification and research

- Confirm unresolved native details when the required APK and dump inputs are available: attribute-change wording separators, whether native `TalentData` attribute fields are consumed, and the exact `getTalentsCount` semantics.
- Recompute or source native method/RVA totals from the matching dump before presenting them as current measurements. This checkout does not contain `source/*.apk` or native dump inputs.
- Review browser and visual behavior on actual iOS/Android devices; current automated browser coverage is primarily Chrome.

## Documentation audit still in progress

- Audit hosted authentication and resource-recovery statements in `docs/ARCHITECTURE.md` against implementation and focused tests.
- Finish source verification for historical native reverse counts in `docs/PROJECT-OVERVIEW.md` when APK/dump inputs are available.
- Review large historical handovers and remaining domain guides for dated snapshots that are presented as current. Preserve historical evidence and decisions while making current status explicit.

## Next fiction-content work

- North and South regional arcs are long-running, low-frequency stories gated by route markers and broad age windows beyond 60; North includes magic-powered industrialization and its labor/environment effects, while South follows grain transport, city-state debt, relief routes, and resettlement. See [MAGIC-STORY-TRACKER.md](MAGIC-STORY-TRACKER.md).

## Completed checks

- The gate inventory is generated from `tools/check.mjs` and currently contains 67 steps (42 fast, 25 full-only). The generated magic payload is 6,381 events (6,188 base events plus overlays). Magic discipline growth events grant route-specific attribute effects at the adult, longevity-trial, and final-preparation stages; new arcs add northern magic-machinery industrialization, a five-extinction lecture, independent monster groups, the southern crusade, Qi/Strength knight field work, and faction-bargaining evidence. The standing rule is that the Demon King is sealed and cannot command; the Demon Army is a local-creature flag coalition, while dark-world wizards are politically bound to the Demon King's release goal but do not directly command that coalition. The TapTap topics were reviewed; no specific submission was adopted, so all new side-story text is original; `node tools/test_magic_bellfall.mjs` checks route ownership, readable content, and full story paths.
- The latest fast gate passed; five APK-dependent reverse steps skipped because `source/*.apk` is absent.
- Knowledge-map freshness, M4 UI static checks, and documentation UTF-8 checks passed in the current workspace.

See [the documentation drift audit](knowledge/DOCUMENTATION-AUDIT.md) for the review history and [the project overview](PROJECT-OVERVIEW.md) for the current feature summary.
