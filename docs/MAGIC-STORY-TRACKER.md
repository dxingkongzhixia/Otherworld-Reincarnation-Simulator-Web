# Magic World Story Integration Tracker

> This document records event integration status only. Canon is defined in [MAGIC-WORLD-STORY-OUTLINE.md](MAGIC-WORLD-STORY-OUTLINE.md). Runtime rules are in [fiction-content-production-lessons.md](fiction-content-production-lessons.md) and [EVENT-AUTHORING-AND-RUNTIME-REVIEW.md](EVENT-AUTHORING-AND-RUNTIME-REVIEW.md).

## Counting rules

- Track the main plot, five discipline routes, standalone side chains, and regional arcs separately.
- Count standalone chains by reachable entry event. Regional arcs are tracked by region and stage.
- Integrated means the overlay contains reachable content with focused validation; it does not mean every player must encounter it.

## Overview

| Category | Status | Notes |
|---|---|---|
| Main story | Main stages integrated | Character revisits, some middle events, and failure branches remain open to expansion. |
| Discipline routes | Five integrated | Kingdom Magic, Qi Knight, Strength Knight, Church miracles, Dark-world wizardry. |
| Standalone side/faction chains | 13 existing entries integrated | Does not include the North and South regional arcs. |
| North regional arc | Integrated | Enclave standoff, verified technology theft, and magic-industrial follow-up. |
| South regional arc | Integrated | Grain, city-state debt, relief routes, and grey-flag resettlement. |

## Standalone side and faction chains

| Chain | Entry | Overlay | Status |
|---|---:|---|---|
| Copper goose calibration | 9020800 | magic-disciplines.json | Integrated |
| Black Cliff tower expedition | 9020810 | magic-disciplines.json | Integrated |
| Night spell class | 9020820 | magic-disciplines.json | Integrated |
| Southern border war and local factions | 9020900 | magic-disciplines.json | Integrated |
| Magic history and local research | 9020910 | magic-disciplines.json | Integrated |
| Grey-flag native monsters | 9020920 | magic-disciplines.json | Integrated |
| Church crusade in the South | 9020930 | magic-disciplines.json | Integrated |
| Knight field operations | 9020940 | magic-disciplines.json | Integrated |
| Holy seal and border-pass investigation | 9020950 | magic-disciplines.json | Integrated |
| Southern envoys, Church, and grey-flag talks | 9020960 | magic-bellfall.json | Integrated |
| Black seal, orders, trade accounts, and passes | 9020963 | magic-bellfall.json | Integrated |
| Border officers and wizard trade | 9020970 | magic-bellfall.json | Integrated |
| Outpost clerk investigates seals and honors | 9020973 | magic-bellfall.json | Integrated |

## Discipline routes

| Route | Marker | Status |
|---|---:|---|
| Kingdom Magic | 9901 | Adult growth, longevity trial, and finale action integrated |
| Qi Knight | 9902 | Adult growth, longevity trial, and finale action integrated |
| Strength Knight | 9903 | Adult growth, longevity trial, and finale action integrated |
| Church miracles | 9904 | Adult growth, longevity trial, and finale action integrated |
| Dark-world wizardry | 9905 | Adult growth, longevity trial, and finale action integrated |

## Regional arcs

| Region | Entry | Integrated stages | Follow-up |
|---|---:|---|---|
| North | 9021000 | Academy founded and Church power restricted; standoff at the North Kingdom enclave on the Central Continent; technology theft verified across independent records; hidden wizard exposed; local Church branch ends cooperation; Church publicly condemns Caesar IV. | 9021010-9021042: Church-authorized envoy and compensation; magic waterworks; magic rail; automaton workshops and industrial cities. Broad age window: 66-329. |
| South | 9021100 | City-states independently requisition grain and troops; grey-flag groups and crusaders intervene; black seals and trade accounts are checked; no unified command is found. | Grain routes, city-state debt, relief voyages, and grey-flag resettlement. Broad age window: 66-329. |

## Acceptance criteria

- Long-run events use broad age windows, low frequency, and route markers; each short scene returns to the normal pool.
- The North Kingdom enclave is on the Central Continent. Empire envoys and border forces act under Church authorization, direction, or approval.
- Northern technology theft is confirmed by multiple records. Exposing the academy's hidden wizard ends cooperation with the local Church branch.
- Southern city-state officers issue their own orders and command their own forces. Wizards do not command the coalition. The sealed Demon King cannot communicate or command.
- Industrialization includes labor, health, leakage, pollution, resource, and governance consequences.

## Maintenance

For each new or revised chain, record entry ID, overlay, prerequisite markers, branches, return target, age window, and focused validation. Treat the generated payload count as a build result, not a permanent tracker fact.
