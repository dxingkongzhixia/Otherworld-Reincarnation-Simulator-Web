# Project knowledge base

## Purpose

This is the stable fact entry for developers and coding agents. Code paths, script order, and test inventory should be generated from source where practical. Design rationale stays in ADRs; workflow guidance stays in domain docs.

## Reading order

1. Root `AGENTS.md`: engineering constraints.
2. `docs/HANDOVER.md`: current state and recent verification.
3. `CODE-MAP.md`: generated page entry, module exports, and gate inventory.
4. `docs/INDEX.md`: domain documentation navigation.
5. Relevant `docs/decisions/ADR-*.md`: rationale and tradeoffs.

## Documentation audit

See [DOCUMENTATION-AUDIT.md](DOCUMENTATION-AUDIT.md) for current drift findings, authority mapping, and the next review slices.

## Sources and maintenance

| Fact | Source of truth | Update method |
|---|---|---|
| Page script order | `web/index.html` | Generated |
| App module inventory and global exports | `web/index.html`, `web/app/*.js` | Generated |
| Fast/full test ids, categories, commands | `tools/check.mjs` | Generated |
| Module responsibility notes | `web/app/README.md` | Manual; checked against entry scripts |
| Design rationale | `docs/decisions/` | ADR is authoritative |
| Current work state | `docs/HANDOVER.md` | Update current state; do not append history |

Generate and verify the code map:

```powershell
node tools/build_knowledge.mjs
node tools/build_knowledge.mjs --check
```

`CODE-MAP.md` is generated and edits will be overwritten. Historical handover notes are preserved in `docs/archive/HANDOVER-LEGACY.md`.
