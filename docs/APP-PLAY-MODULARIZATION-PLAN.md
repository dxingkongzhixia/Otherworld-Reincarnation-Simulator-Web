# AppPlay Modularization Plan

Status: P1-P3 implemented and verified; P4 assessed and deferred. This plan targets `web/app/play.js` while preserving the classic-script/IIFE runtime, existing save and plugin contracts, and current gameplay behavior.

## Why split

`web/app/play.js` is about 2,767 lines. `AppPlay.create()` currently owns world selection, setup, plugin runtime lifecycle, event log rendering, run checkpoints, resume, and life completion. The main concern is overlapping ownership and closure state, not line count alone. Moving code into files while every module still shares all mutable state would not solve that coupling.

Goals:

- Keep `play.js` as the flow coordinator and public controller API.
- Give each extracted module a clear state owner, explicit dependencies, and a narrow API.
- Keep event/RNG order, DOM contracts, save shape, WRP protocol, checkpoint order, and retry behavior unchanged.
- Make each phase independently reviewable and reversible.

## Target responsibilities

| Current responsibility | Target | Priority |
|---|---|---|
| Event rows, inline choices, author panel/votes, scroll and row trimming | `web/app/play-log.js` (`AppPlayLog`) | P1 |
| Plugin launch/resume, WRP callbacks, plugin checkpoints, exit/give-up, iframe disposal and retry | `web/app/plugin-play.js` (`PluginPlay`) | P2 |
| World selection, talent selection, property allocation, WorldCutTo and standard/declarative setup | `web/app/play-setup.js` (`PlaySetup`) | P3 |
| Death screen summary, reward/share status, and animation | `web/app/play-death.js` (`AppPlayDeath`) | P4a |
| Core runtime progression, resume orchestration and terminal completion | Keep transaction orchestration in `play.js`; reassess separately | P4b |

## Dependency direction

```text
app.js
  -> AppPlay.create(dependencies)
       -> PlaySetup
       -> AppPlayLog
       -> PluginPlay
       -> AppPlay flow coordinator
            -> AppRunState
            -> CheckpointCoordinator
```

Modules expose classic IIFE factories as `window.AppPlayLog`, `window.PluginPlay`, and `window.PlaySetup`. Pass only needed services and callbacks. Do not pass the whole AppPlay controller, read other modules' closure variables, or add a global state manager/event bus.

## Phases

### P0 - State ownership map

Inventory the functions, state fields, and call direction in `play.js`. Assign each field to one owner: application flow, plugin lifecycle, log presentation, or setup. Record all cross-module writes and checkpoint ordering before moving code.

Done when every candidate state field has one owner and cross-module transitions have explicit interfaces.

### P1 - Extract PlayLog

Move log model and rendering functions: `currentViewLog`, `nextLogSeq`, `viewLogEntries`, `currentViewEntry`, log render/append, choice mounting, author panel/votes, current-row marking, trimming, clearing, and scrolling helpers.

Candidate API:

```text
AppPlayLog.create({ state, world, worldKey, ui, eventVotes, logViewFactory })
  .init()
  .reset()
  .append(entry)
  .showChoices(entry, onChoose)
  .markCurrent(entry)
  .render(view)
  .getLastRow()
```

PlayLog owns row models, sequence numbers, choice DOM, and vote subscription cleanup. It does not dispatch runtime commands, checkpoint, or finish a life. AppPlay calls its narrow methods after runtime results and resets it on world/life changes.

Regression coverage: `test_restoration_play_ui.mjs`, `test_restoration_audio_triggers.mjs`, `test_screen_adaptation.mjs`, `test_app_flow.mjs`; also verify vote updates and long-log scrolling.

Done when `play.js` no longer creates or trims event rows, a row choice dispatches exactly once, and both Preact and static fallback paths work.

### P2 - Extract PluginPlay

Move plugin error/notice/confirmation UI wiring, sandbox creation/disposal, plugin summary and activeRun construction, checkpoint/finish/exit/give-up handling, retry, and terminal recovery.

Candidate API:

```text
PluginPlay.create({ state, launchService, store, checkpoint, appRunState, ui, onView, onFinish })
  .launch(entry, restoreRun?)
  .dispatch(command)
  .resume(run)
  .giveUp()
  .dispose(reason)
  .isActive()
```

PluginPlay owns plugin transient state and iframe lifecycle. The coordinator receives normalized results (`view`, `terminal`, `summary`, `finished`, `error`) and owns screen transitions. All writes continue through the same CheckpointCoordinator. Life completion must still atomically clear activeRun via `recordLife`; a failed checkpoint keeps the last confirmed run.

Concurrency and retry requirements: validate runtime identity on every callback; ignore stale messages; make launch failure and repeated dispose safe; retain the last confirmed snapshot for retry.

Regression coverage: `test_plugin_world_runtime.mjs`, `test_plugin_world_browser.mjs`, `test_declarative_world.mjs`, `test_declarative_world_browser.mjs`, `test_slot_host.mjs`, and `test_app_flow.mjs`.

Done when `play.js` does not construct SandboxWorldRuntime, handle WRP callbacks, or directly own plugin error/confirmation behavior.

### P3 - Extract PlaySetup

Move world selection, root resolution, random world choice, talent roll/selection, property allocation and long press, WorldCutTo, and standard/declarative setup submission. Move pure state transitions first, then DOM binding.

PlaySetup requests runtime start through a callback. It does not finish a life or persist activeRun. Declarative plugin setup remains owned by PluginPlay and dispatches `setup.submitAttrs` there.

Regression coverage: `test_restoration_m1.mjs`, `test_restoration_m2.mjs`, `test_restoration_play_ui.mjs`, `test_content_world_browser.mjs`, `test_declarative_world_browser.mjs`, `test_screen_adaptation.mjs`.

Done when setup can be created and tested independently and core/content/declarative start paths remain unchanged.

### P4a - Extract PlayDeath (implemented)

`play-death.js` owns the death summary, reward/share status copy, death animation lifecycle, share/clipboard fallback, and DeathScreen Preact/DOM fallback. `play.js` passes state and callbacks, requests rendering, and continues to own `recordLife`, terminal checkpoint ordering, reward credit, and retry orchestration.

Regression coverage: `test_restoration_m3.mjs`, `test_restoration_play_ui.mjs`, `test_app_flow.mjs`, `test_m4_ui.py`.

### P4b - Reassess PlayFinish (assessed; deferred)

P1-P3 and P4a are implemented. Keep terminal completion in `play.js` for now. `endLife()` coordinates core and plugin runtimes, the `lifeSeq` stale-operation guard, critical checkpoint ordering, atomic `recordLife` reward credit, durable terminal-run retention after failure, retry state, death-screen status, and sharing. Extracting it now would require passing a broad set of mutable state and callbacks, recreating much of the AppPlay closure as a module API. Reassess only if a narrower boundary can be demonstrated without moving reward or retry ownership.

Preserve these guarantees: reward is applied only after successful `recordLife`; critical writes flush first; failure keeps the death screen and terminal run; retry never duplicates reward; a new life starts only after completion succeeds.

Regression coverage: `test_restoration_m3.mjs`, `test_restoration_play_ui.mjs`, `test_app_flow.mjs`, `e2e_local.mjs`, `e2e_meta.mjs`, remote-entry and hosted-browser tests.

## Loading and compatibility

- Keep classic scripts and IIFEs; add no ESM, bundler, or runtime dependency.
- Load each new file after its dependencies and before `app.js`. When app scripts change, bump all local `?v=` values per project rules.
- `app.js` continues to inject dependencies. Extracted modules do not use `window.__isekai` as a business API.
- Preserve DOM ids/classes, accessibility attributes, visible copy, and no-Preact fallback.
- Plugin worlds continue to launch through WorldLaunchService. App-layer extraction must not alter the SDK kernel bundle.

## Acceptance for each phase

Run the focused tests listed for that phase, then `node tools/check.mjs --json`. After the phases stabilize, run `node tools/check.mjs --all --json`. Also verify:

- Core digests and fixed-seed event order remain unchanged.
- Refresh/pagehide resumes from the last confirmed checkpoint.
- Failed plugin completion remains retryable and does not lose the run.
- Rewards are credited once only.
- `git diff --check` passes and no unrelated generated data/assets/saves change.

P1-P3/P4a verification on 2026-12-22: focused setup, plugin-world, WorldCut and app-flow regressions passed; fast gate passed (`ok=true`, 5 APK-dependent reverse checks skipped). Full browser UI checks that require local `web/assets/l159` remain limited by absent assets. Use test counts reported at execution time; do not freeze pass/skip counts in this plan.

## Out of scope

- Rewriting engine, storage, or WRP protocol.
- Converting all UI to Preact in one pass.
- Mechanically splitting `world-runtime-host.js`, `slot-host.js`, or `designer.js` based only on size; first identify a stable low-coupling responsibility.
- Adding a generic state manager, event bus, or dependency-injection framework.
