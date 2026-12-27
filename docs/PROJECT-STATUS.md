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

- 五大陆地区长线（中央帝国 / 圣城欧若拉、北陆、南陆、东陆维多利亚与雁潮、西陆精灵王庭与诸族）已全部接入，跨多年低频推进，不限于 60 岁前；五条主修标记、战斗场景、突破寿限与 330 岁终章闭环已完成，并经过 2026-12-27 多轮审计修复与第十二轮叙事润色/施法者术语统一（中央大陆/教会体系称“魔法师”，其余四大陆称“法师”）。当前基线为 **6,912 事件 / 160 根**，`node tools/audit_world.mjs --world magic --full --strict --json` 为 0 P0 / 0 P1 / 0 P2。后续剧情增量按 [NEW-WORLD-AUTHORING-GUIDE.md](NEW-WORLD-AUTHORING-GUIDE.md) 与 [MAGIC-STORY-TRACKER.md](MAGIC-STORY-TRACKER.md) 推进；现行设定见 [MAGIC-WORLD-STORY-OUTLINE.md](MAGIC-WORLD-STORY-OUTLINE.md)。

## Completed checks

- The gate inventory is generated from `tools/check.mjs` and currently contains 74 steps (47 fast, 27 full-only). The generated magic payload is 6,912 events / 160 roots (6,188 base events plus 724 overlay adds; 271 patch entries covering 268 unique ids); xiuxian payload is 4,554 events. Magic's measured/stated balance claims are locked in `tools/audit-profiles/magic.mjs` (87 static + 429 measured, 0 mismatches).
- The latest fast gate passed (47 steps: 42 pass + 5 APK-dependent reverse skips because `source/*.apk` is absent; 0 fail); the full gate passed (74 steps: 69 pass + 5 skips + 0 fail).
- Knowledge-map freshness, M4 UI static checks, and documentation UTF-8 checks passed in the current workspace.

See [the documentation drift audit](knowledge/DOCUMENTATION-AUDIT.md) for the review history and [the project overview](PROJECT-OVERVIEW.md) for the current feature summary.
