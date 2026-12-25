# Fiction Content Production Lessons and Checklist

This guide records reusable workflow rules for magic-world overlays. Current canon is in MAGIC-WORLD-STORY-OUTLINE.md; integration status is in MAGIC-STORY-TRACKER.md. Dated counts and superseded proposals belong in history, not evergreen instructions.

## Event graph

```text
normal age pool -> entry -> yes/no
                         -> result A -> normal age pool
                         -> result B -> normal age pool
```

Check every `pid`, `yes`, `no`, and `jump` target. Ordinary results must explicitly return to a normal event pool. Route markers gate later scenes without requiring adjacent-year triggers.

## Age progression

Before changing `years`, inspect `baseYearChange()`, `enter()`, and `proceed()` in `web/core/engine/engine-core.js`. Verify fixed checkpoints and `history.year` values. Avoid double-counting, skipped milestones, or broken long-run endings. Long regional arcs use broad age windows, route markers, and low trigger rates.

## Event data and rewards

Edit `content/events/*.json`; do not hand-edit generated `web/data/magic.js` or `web/data/worlds.js`. Ordinary stat rewards use native fields:

```json
{"str":1,"wit":1,"phy":1,"fam":1,"mag":1,"charm":1,"agi":1,"luck":1}
```

Do not use an unhandled `effects` field for ordinary stat growth. Keep rewards relevant to the selected route.

## UTF-8 and source integrity

Use UTF-8 explicitly for reads and writes. Check actual saved files for literal question-mark placeholder runs, replacement characters, malformed escapes, and invalid JSON. Verify readback after writing; a successful command or console preview does not prove valid text. Avoid shell pipelines that recode non-ASCII source text.

## Current canon rules

- The Demon King is sealed and cannot speak, command, or answer summons.
- Southern city-states and frontier forces issue their own orders. Wizards do not directly command the coalition.
- The Central Continent polity has no proper name: locally the Empire; elsewhere the Central Empire. The Church almost directly owns and completely controls it.
- Angels belong to Aurora and originate from transformed Church members; there is no separate Central Continent angel polity.
- Northern industrialization is magic-powered and accounts for labor injury, leakage, pollution, resource use, and governance.
- Character names and roles must match the current story outline. Search old names and pronouns after a rename.

## Build and review

```powershell
python tools/build_web_data.py data web/data
node tools/test_magic_bellfall.mjs
node tools/build_knowledge.mjs --check
git diff --check
```

Review `git status` before and after the build. Preserve unrelated user changes, especially `web/data/meta-data.js`; do not stage or overwrite it as part of story work.

## Acceptance checklist

- [ ] Entry pools, prerequisites, route markers, and profession conditions are correct.
- [ ] Every choice and jump target exists; each short scene returns to a normal pool.
- [ ] Age windows and cadence fit the long-running story.
- [ ] Rewards use supported native fields.
- [ ] Canon and character details match the story outline.
- [ ] New text contains no encoding damage or stale setting names.
- [ ] Generated output was rebuilt without overwriting unrelated changes.
- [ ] Focused story checks, knowledge-map check, and diff check pass.
