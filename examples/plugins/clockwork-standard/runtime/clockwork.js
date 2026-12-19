/* ADR-0125 M3 example: standard flow (host-driven commands + host standard UI).
 * The world writes its own tiny state machine and returns StateView objects; it does
 * not touch the host DOM. Permissions: content:worlds, world:runtime, read:session,
 * write:ui, storage. Try it by zipping this folder into .isekai-plugin and importing
 * through the "扩展" panel.
 */
(() => {
  const sdk = window.IsekaiWorldSDK;
  if (!sdk) throw new Error('IsekaiWorldSDK missing');

  const ATTR_DEFS = [
    { key: 'wit', label: '洞见' },
    { key: 'courage', label: '勇气' },
  ];
  const RES_DEFS = [{ key: 'coins', label: '金币' }];
  const WORLD_NAME = '钟楼纪事';
  let state = null;

  function fresh(seed) {
    return {
      version: 1, seed: Number.isInteger(seed) ? seed : 0, stage: 0, year: 16,
      insight: 0, courage: 0, coins: 0, reason: '', finished: false, history: [],
    };
  }

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  function addLog(content, eventId) {
    state.history.push({ seq: state.history.length, year: state.year, eventId: String(eventId), content });
  }

  function choicesFor() {
    if (state.finished) return [];
    if (state.stage === 1) {
      return [
        { id: 'accept-key', label: '接过钥匙', yes: true },
        { id: 'refuse-key', label: '谢绝好意', yes: false },
      ];
    }
    if (state.stage === 3) {
      return [
        { id: 'wind-clock', label: '给钟楼上发条', yes: true },
        { id: 'leave-hall', label: '离开钟楼', yes: false },
      ];
    }
    return [];
  }

  function buildView(ctx) {
    const choices = choicesFor();
    const log = state.history.map((h) => ({
      seq: h.seq, year: h.year, eventId: h.eventId, content: h.content,
    }));
    const last = log[log.length - 1];
    if (last) {
      last.current = true;
      if (choices.length) last.choices = choices.map((c) => ({ id: c.id, label: c.label, yes: c.yes }));
    }
    const view = {
      phase: state.finished ? 'ended' : 'playing',
      world: { id: ctx.world.id, name: WORLD_NAME },
      year: state.year,
      eventsPlayed: state.history.length,
      finished: !!state.finished,
      reason: state.reason || '',
      attrs: ATTR_DEFS.map((d) => ({ key: d.key, label: d.label, value: d.key === 'wit' ? state.insight : state.courage })),
      resources: RES_DEFS.map((d) => ({ key: d.key, label: d.label, value: state.coins })),
      hud: { attrs: ['wit', 'courage'], resources: ['coins'] },
      log,
      controls: {
        canProceed: !state.finished && choices.length === 0,
        choices: choices.map((c) => ({ id: c.id, label: c.label, yes: c.yes })),
        canGiveUp: !state.finished,
      },
      uiMode: 'host',
    };
    return view;
  }

  function buildTerminal(ctx, forcedReason) {
    const view = buildView(ctx);
    const reason = forcedReason || state.reason || '钟声远去';
    const summary = sdk.flow.finishSummary(view, {
      seed: state.seed,
      talents: [],
      summaryText: [
        state.history.length ? state.history[state.history.length - 1].content : '',
        `享年 ${state.year} 岁（${reason}）`,
        `洞见 ${state.insight}　勇气 ${state.courage}　金币 ${state.coins}`,
        `经历过 ${state.history.length} 个时刻 · 种子 ${state.seed}`,
      ].join('\n'),
    });
    summary.reason = reason;
    return summary;
  }

  function checkpoint(ctx) {
    return { snapshot: clone(state), summary: sdk.flow.checkpointSummary(buildView(ctx)) };
  }

  function finish(ctx, reason, extra) {
    state.finished = true;
    state.reason = reason;
    const view = buildView(ctx);
    const terminal = buildTerminal(ctx, reason);
    // Optional host services: both are permission-gated by the host.
    try { if (ctx.host && ctx.host.notify) ctx.host.notify('钟楼的钟声停息了。').catch(() => {}); } catch (e) { /* ignore */ }
    try { if (ctx.host && ctx.host.storageSet) ctx.host.storageSet('lastFinish', { year: state.year, eventsPlayed: state.history.length, reason }).catch(() => {}); } catch (e) { /* ignore */ }
    return Object.assign({ view, terminal }, checkpoint(ctx), extra || {});
  }

  function result(ctx) {
    const view = buildView(ctx);
    const out = { view, snapshot: clone(state), summary: sdk.flow.checkpointSummary(view) };
    if (state.finished) out.terminal = buildTerminal(ctx);
    return out;
  }

  function validSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return false;
    return Number.isInteger(snapshot.stage) && snapshot.stage >= 0 && snapshot.stage <= 5 && Array.isArray(snapshot.history);
  }

  sdk.defineWorld('clockwork', {
    name: WORLD_NAME,
    flow: 'standard',
    uiMode: 'host',
    runtimeVersion: 'clockwork-1.0.0',
    saveSchemaVersion: 1,
    commands: ['proceed', 'choose', 'giveUp'],

    init(ctx) {
      if (!state) state = fresh(ctx.seed);
    },

    restore(snapshot, ctx) {
      if (!validSnapshot(snapshot)) {
        const err = new Error('钟楼纪事：不支持的存档快照');
        err.code = 'RUN_RESTORE_FAILED';
        err.retryable = false;
        throw err;
      }
      state = clone(snapshot);
      state.seed = Number.isInteger(ctx.seed) ? ctx.seed : state.seed;
    },

    snapshot(ctx) {
      return state ? clone(state) : null;
    },

    onCommand(command, ctx) {
      const cmd = command || {};
      if (cmd.type === 'start') {
        state = fresh(cmd.seed);
        state.year = 16;
        const meta = (cmd.context && cmd.context.host && cmd.context.host.metaSummary) || null;
        addLog('你在钟楼下醒来，齿轮声在耳畔回响。（灵魂等级 ' + (meta && Number.isFinite(Number(meta.level)) ? Number(meta.level) : 0) + '）', 'clock:0');
        return result(ctx);
      }
      if (cmd.type === 'restore') {
        if (!state || state.finished) return result(ctx);
        return result(ctx);
      }
      if (!state) state = fresh(ctx.seed);
      if (state.finished) return result(ctx);

      if (cmd.type === 'giveUp') {
        return finish(ctx, '主动重开');
      }
      if (cmd.type === 'proceed') {
        if (choicesFor().length) return result(ctx);
        if (state.stage === 0) {
          state.stage = 1;
          state.year = 17;
          addLog('老钟表匠递给你一把生锈的钥匙：“它能重新唤醒这座钟楼。”', 'clock:1');
        } else if (state.stage === 2) {
          state.stage = 3;
          state.year = 18;
          addLog('深夜的钟楼发出低鸣，巨大的发条已经停转多年。', 'clock:2');
        } else if (state.stage === 4) {
          state.stage = 5;
          state.year = 19;
          addLog('多年以后，人们仍会在风里听见那一声迟到的钟响。', 'clock:3');
          return finish(ctx, '钟声远去');
        }
        return result(ctx);
      }
      if (cmd.type === 'choose') {
        const yes = cmd.yes === true;
        if (state.stage === 1) {
          if (yes) {
            state.coins += 1;
            state.courage += 1;
            addLog('你接过钥匙，钟表匠塞给你一枚金币作为谢礼。', 'clock:4');
          } else {
            state.courage += 2;
            addLog('你谢绝了钥匙，决定靠自己的双脚寻找答案。', 'clock:5');
          }
          state.stage = 2;
          return result(ctx);
        }
        if (state.stage === 3) {
          if (yes) {
            state.insight += 2;
            addLog('你给钟楼上了发条。齿轮重新转动，你听见了时间的低语。', 'clock:6');
          } else {
            state.coins += 2;
            addLog('你推门离开，把钟楼的秘密卖给了路过的商队。', 'clock:7');
          }
          state.stage = 4;
          state.year = 19;
          return result(ctx);
        }
        return result(ctx);
      }
      return result(ctx);
    },

    dispose() {
      state = null;
    },
  });
})();
