(() => {
/**
 * 异世界转生模拟器 · 网页复刻版 —— 界面与流程
 */
const { ATTRS, World, Session, mulberry32 } = window.Isekai;

const WORLD_DATA = {
  magic: { payload: () => window.__WORLD_MAGIC__, label: '魔幻世界' },
  xiuxian: { payload: () => window.__WORLD_XIUXIAN__, label: '修仙世界' },
};
const TALENTS = window.__TALENTS__ || {};

/** 开局基础属性：原版来自存档（PlayerSaveData 的四项），网页版先用观测到的初始值 */
const BASE_ATTRS = { str: 8, wit: 0, mag: 8, fam: 4, phy: 0, lick: 0, agi: 0, charm: 0 };

const $ = (sel) => document.querySelector(sel);
const allScreens = () => document.querySelectorAll('.screen');
const SFX = window.GameAudio;
const Store = window.Store;

let world = null;
let worldKey = '';
let rootId = 0;
let session = null;
let pendingTalents = [];
let points = 0;
let baseline = {};
/** 进行中的一世（原版 isekai_save.json：save_data + 续玩上下文） */
let runSave = null;

/* ---------------- 音频 ---------------- */

/** 每个页面配一条 BGM：主菜单/选世界一首，进入某个世界就换成该世界的曲子 */
function bgmFor(screenId) {
  if (worldKey && ['attrs', 'talents', 'play', 'death'].indexOf(screenId) !== -1) return worldKey;
  return 'home';
}

let audioUnlocked = false;
function unlockAudio() {
  if (audioUnlocked || !SFX) return;
  audioUnlocked = true;
  SFX.unlock();
}

function initAudio() {
  if (!SFX) return;
  const muteBtn = $('#btn-mute');
  SFX.paint(muteBtn);
  if (muteBtn) {
    muteBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      SFX.toggle();
      SFX.paint(muteBtn);
    });
  }
  // 第一次交互解锁自动播放（浏览器策略），顺手把 BGM 补上
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  document.addEventListener('keydown', unlockAudio, { once: true });
  // 统一音效：默认按钮是 ui，data-sfx 可覆盖
  document.addEventListener('click', (ev) => {
    const el = ev.target && ev.target.closest ? ev.target.closest('button') : null;
    if (!el || el.id === 'btn-mute') return;
    const kind = el.dataset && el.dataset.sfx;
    if (kind === 'none') return;
    unlockAudio();
    SFX.sfx(kind || 'ui');
  }, true);
}

function show(id) {
  allScreens().forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id));
  window.scrollTo(0, 0);
  if (SFX) SFX.bgm(bgmFor(id));
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/* ---------------- 主菜单 ---------------- */
$('#btn-enter').addEventListener('click', () => show('world'));
document.querySelectorAll('[data-back]').forEach((b) => {
  b.dataset.sfx = 'back';
  b.addEventListener('click', () => show(b.dataset.back));
});

/* ---------------- 世界选择 ---------------- */
document.querySelectorAll('.world-card[data-world]').forEach((card) => {
  card.addEventListener('click', () => {
    worldKey = card.dataset.world;
    const payload = WORLD_DATA[worldKey].payload();
    if (!payload) return;
    world = new World(payload);
    // 原版由 load_from_file(path, root_id) 指定人生根；取池子里有年份推进的那一个
    const roots = Session.playableRoots(world);
    rootId = roots.length ? Number(roots[0].root.id) : 0;
    startAttrs();
  });
});

/* ---------------- 属性分配 ---------------- */
function rollTalents() {
  const pool = (TALENTS[worldKey] || []).filter((t) => t.weight > 0);
  const rnd = mulberry32(Date.now() & 0xffffffff);
  const copy = pool.slice();
  const picked = [];
  for (let i = 0; i < 3 && copy.length; i++) {
    const total = copy.reduce((s, t) => s + t.weight, 0);
    let n = rnd() * total;
    let idx = copy.length - 1;
    for (let j = 0; j < copy.length; j++) {
      n -= copy[j].weight;
      if (n <= 0) { idx = j; break; }
    }
    picked.push(copy.splice(idx, 1)[0]);
  }
  return picked;
}

function startAttrs() {
  session = new Session(world, { talents: TALENTS[worldKey] || [] }, Date.now() & 0x7fffffff);
  Object.assign(session.attrs, saveBaseAttrs());
  points = 0;
  baseline = { ...session.attrs };
  pendingTalents = rollTalents();
  renderAttrs();
  show('attrs');
}

function renderAttrs() {
  const list = $('#attr-list');
  list.innerHTML = '';
  for (const a of ATTRS) {
    const row = document.createElement('div');
    row.className = 'attr-row';
    row.innerHTML = `
      <span class="name">${a.label}</span>
      <button data-k="${a.key}" data-d="-1">−</button>
      <span class="val">${session.attrs[a.key]}</span>
      <button data-k="${a.key}" data-d="1">＋</button>`;
    list.appendChild(row);
  }
  list.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      const k = b.dataset.k;
      const d = Number(b.dataset.d);
      if (d > 0 && points <= 0) return;
      if (d < 0 && session.attrs[k] <= baseline[k]) return;
      session.attrs[k] += d;
      points -= d;
      renderAttrs();
    });
  });
  $('#points').textContent = points;
  $('#talent-preview').innerHTML = pendingTalents
    .map((t) => `<div class="talent-chip"><b>${t.name}</b> · ${escapeHtml(t.content)}</div>`)
    .join('');
}

$('#btn-roll').addEventListener('click', () => {
  let left = points;
  const keys = ATTRS.map((a) => a.key);
  while (left-- > 0) session.attrs[keys[Math.floor(Math.random() * keys.length)]] += 1;
  points = 0;
  renderAttrs();
});

$('#btn-attrs-ok').addEventListener('click', () => {
  renderTalents();
  show('talents');
});

/* ---------------- 天赋选择 ---------------- */
function renderTalents() {
  const box = $('#talent-list');
  box.innerHTML = '';
  if (!pendingTalents.length) { beginLife(null); return; }
  for (const t of pendingTalents) {
    const card = document.createElement('button');
    card.className = 'talent-card';
    card.innerHTML = `<b>${t.name}</b><p>${escapeHtml(t.content)}</p>`;
    card.addEventListener('click', () => beginLife(t));
    box.appendChild(card);
  }
}

function beginLife(talent) {
  if (talent) {
    session.addTalentId(talent.id);
  }
  // 羁绊天赋 89–93：friendship_store.apply_talents 在开局前并进本局天赋 id 列表
  for (const id of Meta.bondTalentIds()) session.addTalentId(id);
  session.start(rootId);
  $('#log').innerHTML = '';
  renderHud();
  // start() can autoplay an entire ismain==2 chain.  Render every newly
  // entered event, not only session.current (the final event in the chain).
  renderCurrent(true, 0);
  show('play');
}

/* ---------------- 游玩 ---------------- */
function renderHud() {
  const ageLine = document.createElement('div');
  ageLine.className = 'age-line';
  ageLine.innerHTML = `<span>年龄 <b>${session.year}</b> 岁</span><span class="spacer"></span>` +
    `<span>${world.name} · 第 ${session.eventsPlayed} 条事件</span>`;
  // 年龄条放在属性格上方
  const hud = $('#hud');
  hud.previousElementSibling?.classList.contains('age-line') ? null : hud.before(ageLine);
  const existing = document.querySelector('.age-line');
  if (existing) existing.replaceWith(ageLine);
  hud.innerHTML = ATTRS.map((a) => `<div class="cell">${a.label}<b>${session.attrs[a.key]}</b></div>`).join('');
}

function addLog(content, year, cls) {
  const div = document.createElement('div');
  div.className = 'entry fresh' + (cls ? ' ' + cls : '');
  const age = year !== undefined ? `<span class="age">${year}岁：</span>` : '';
  div.innerHTML = age + escapeHtml(content);
  const log = $('#log');
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

function renderHistory(from) {
  const entries = session.history.slice(Math.max(0, from));
  entries.forEach((h, i) => {
    addLog(h.content, h.year, i === 0 && !from ? 'first' : '');
    if (h.delta) addLog(h.delta, undefined, 'delta');
  });
}

function renderCurrent(initial, historyFrom) {
  const cur = session.current;
  renderHud();
  if (!cur) return endLife();
  // `historyFrom` is supplied by each transition.  This includes all
  // intermediate autoplay events and their individual attribute deltas.
  // Keep the fallback for callers restoring old saves without history.
  if (historyFrom === undefined) {
    const h = session.history[session.history.length - 1];
    if (h) {
      addLog(h.content, h.year, initial ? 'first' : '');
      if (h.delta || session.lastDeltaText) addLog(h.delta || session.lastDeltaText, undefined, 'delta');
    }
  } else {
    renderHistory(historyFrom);
  }

  const choices = $('#choices');
  choices.innerHTML = '';
  if (session.finished) {
    $('#btn-proceed').disabled = true;
    setTimeout(endLife, 500);
    return;
  }
  if (cur.hasChoice) {
    $('#btn-proceed').disabled = true;
    const mk = (raw, yes) => {
      const b = document.createElement('button');
      b.className = 'btn';
      b.textContent = cur.optionText(raw) || (yes ? '是' : '否');
      b.addEventListener('click', () => {
        choices.innerHTML = '';
        const historyFrom = session.history.length;
        session.choose(yes);
        renderCurrent(false, historyFrom);
      });
      return b;
    };
    if (cur.yes) choices.appendChild(mk(cur.yes, true));
    if (cur.no) choices.appendChild(mk(cur.no, false));
  } else {
    $('#btn-proceed').disabled = false;
  }
  persistRun();
}

$('#btn-proceed').addEventListener('click', () => {
  if (session.finished) return;
  const historyFrom = session.history.length;
  session.proceed();
  renderCurrent(false, historyFrom);
});

$('#btn-giveup').addEventListener('click', () => {
  if (session) session.finish('主动重开');
  endLife();
});

/* ---------------- 进行中的一世（原版 isekai_save.json） ---------------- */

/**
 * 落一次「进行中的一世」。
 * save 部分是原版 save_data 的 14 个字段（save_system.save 逐字段照抄）；
 * extras 是网页续玩额外要的上下文：原版 restore 之后消耗集合和天赋 id 都会丢，
 * 不带上这些，续玩会把出过的事件再出一遍。
 */
function persistRun() {
  if (!session || session.finished || !Store || !Store.saveRun) return;
  runSave = {
    world: worldKey,
    rootId: rootId,
    seed: session.seed,
    save: session.toSaveData(),
    extras: {
      talentIds: Array.from(session.talentIds),
      consumed: Array.from(session.consumed),
      eventsPlayed: session.eventsPlayed,
      history: session.history.slice(-80),
    },
  };
  Store.saveRun(runSave);
}

/** 主菜单的「继续上一世」按钮：有存档才显示 */
function paintResume() {
  const btn = $('#btn-resume');
  if (!btn) return;
  const run = runSave;
  if (!run || !run.save || !WORLD_DATA[run.world]) { btn.hidden = true; return; }
  const label = WORLD_DATA[run.world].label;
  const year = run.save.year || 0;
  const played = (run.extras && run.extras.eventsPlayed) || 0;
  btn.hidden = false;
  btn.innerHTML = '继续上一世<small>' + escapeHtml(label) + ' · ' + year + ' 岁 · 第 ' + played + ' 条事件</small>';
}

/** game_session.restore：重开一份 Session，按存档回到当时那条事件 */
function resumeRun() {
  const run = runSave;
  if (!run || !run.save || !WORLD_DATA[run.world]) return false;
  const payload = WORLD_DATA[run.world].payload();
  if (!payload) return false;
  worldKey = run.world;
  world = new World(payload);
  rootId = Number(run.rootId || 0);
  session = new Session(world, { talents: TALENTS[worldKey] || [] }, Number(run.seed || 0));
  const extras = run.extras || {};
  const ok = session.restore(run.save, {
    rootId: rootId,
    seed: run.seed,
    talentIds: extras.talentIds || [],
    consumed: extras.consumed || [],
    history: extras.history || [],
    eventsPlayed: extras.eventsPlayed || 0,
  });
  if (!ok) {
    session = null;
    runSave = null;
    if (Store && Store.clearRun) Store.clearRun();
    paintResume();
    return false;
  }
  $('#log').innerHTML = '';
  // History already contains every event, including autoplay events.  Draw
  // all saved entries; renderCurrent has no new transition to append.
  renderHistory(0);
  renderHud();
  renderCurrent(false, session.history.length);
  show('play');
  return true;
}

function endLife() {
  const s = session;
  if (!s.__awarded) { s.__awarded = true; window.__lastExpGain = Meta.awardLifeExp(s.eventsPlayed); }
  // 这一世结束：进行中的存档作废（原版 save_system.delete 同义）
  runSave = null;
  if (Store && Store.clearRun) Store.clearRun();
  paintResume();
  const talents = s.talents.map((t) => t.name).join('、') || '无';
  const attrText = ATTRS.map((a) => `${a.label} ${s.attrs[a.key]}`).join('　');
  $('#death-summary').innerHTML = `
    <p>${escapeHtml(s.history.length ? s.history[s.history.length - 1].content : '')}</p>
    <p>享年 <b>${s.year}</b> 岁（${escapeHtml(s.reason || '终')}）</p>
    <p>${attrText}</p>
    <p>天赋：<b>${escapeHtml(talents)}</b></p>
    <p>经历事件 <b>${s.eventsPlayed}</b> 条 · 种子 ${s.seed}</p>
     <p>经验雨奖励 <b>+${window.__lastExpGain || 0}</b>（回主菜单 → 灵魂强化收集）</p>`;
  show('death');

  // 记一条人生流水：只在 SQLite 后端下真写库，localStorage 模式直接跳过
  if (Store) {
    Store.recordLife({
      world: worldKey,
      seed: s.seed,
      rootId: rootId,
      years: s.year,
      eventsPlayed: s.eventsPlayed,
      reason: s.reason || '终',
      expGain: window.__lastExpGain || 0,
      attrs: Object.assign({}, s.attrs),
      talents: s.talents.map((t) => t.name),
      events: s.history.map((h) => ({ year: h.year, id: h.id, content: h.content })),
    });
  }
}

$('#btn-again').addEventListener('click', () => {
  session = null;
  show('home');
});

/* ---------------- 灵魂强化 / 灵魂羁绊 ---------------- */
const Meta = window.Meta;
Meta.load();          // 先读 localStorage 那份，保证 Meta.data 永远可用
Meta.refreshDaily();
initAudio();

/** 开局四个基础属性来自存档（powerAtt/wisdomAtt/physiqueAtt/familyAtt） */
function saveBaseAttrs() {
  const d = Meta.data;
  return { str: d.powerAtt, wit: d.wisdomAtt, mag: d.physiqueAtt, fam: d.familyAtt, phy: 0, lick: 0, agi: 0, charm: 0 };
}

function renderAwardRain() {
  const panel = $('#award-panel');
  const stage = $('#award-stage');
  const status = $('#award-status');
  const start = $('#btn-award-start');
  if (!panel || !stage || !status || !start) return;
  const state = Meta.awardRainState && Meta.awardRainState();
  if (!state || !state.balls.length) { panel.hidden = true; return; }
  panel.hidden = false;
  stage.innerHTML = '';
  status.textContent = state.active
    ? `剩余 ${state.remaining} 颗 · 已收集 +${state.collected}`
    : (state.remaining ? `待收集 ${state.remaining} 颗 · 本轮 +${state.collected}` : `已收集全部 · +${state.collected}`);
  start.hidden = state.active || state.remaining === 0;
  start.textContent = state.collected ? '继续收集' : '开始收集';
  if (!state.active) return;
  state.balls.filter((b) => !b.collected).forEach((ball, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'award-drop ' + (ball.gold ? 'gold ' : 'white ') + ball.side;
    el.dataset.ballId = String(ball.id);
    el.dataset.exp = String(ball.value);
    el.style.setProperty('--top', (8 + ((i * 37) % 140)) + 'px');
    el.textContent = '+' + ball.value;
    el.addEventListener('click', () => {
      el.classList.add('collected');
      const result = Meta.collectAward(ball.id);
      if (result.ok) {
        window.__lastAwardCollect = result.value;
        renderAwardRain();
        renderStrengthen();
      }
    });
    stage.appendChild(el);
  });
}

$('#btn-award-start').addEventListener('click', () => {
  if (Meta.startAwardRain()) renderAwardRain();
});

function renderStrengthen() {
  const d = Meta.data;
  $('#st-level').textContent = d.level;
  $('#st-unexp').textContent = d.unExperience;
  $('#st-progress').textContent = d.useProgressExp + ' / ' + Meta.levelExp();
  $('#st-points').textContent = d.attribute;
  $('#st-reset').textContent = d.resetUnmber;
  const box = $('#st-attrs');
  box.innerHTML = '';
  for (const f of Meta.ATTR_FIELDS) {
    const row = document.createElement('div');
    row.className = 'attr-row';
    row.innerHTML = '<span class="name">' + Meta.ATTR_LABEL[f] + '</span><span></span>' +
      '<span class="val">' + d[f] + '</span>' +
      '<button data-f="' + f + '" data-sfx="attr"' + (d.attribute < 1 ? ' disabled' : '') + '>＋</button>';
    box.appendChild(row);
  }
  box.querySelectorAll('button[data-f]').forEach((b) => {
    b.addEventListener('click', () => { Meta.addPoint(b.dataset.f); renderStrengthen(); });
  });
  renderAwardRain();
}

function renderBond() {
  const d = Meta.data;
  const sr = Meta.role(0);
  const tier = Meta.bondTier(sr.level);
  const weekday = new Date().getDay();

  $('#bd-currency').textContent = d.unExperience;
  $('#bd-name').textContent = sr.name + '（SR）';
  $('#bd-level').textContent = sr.level;
  $('#bd-tier').textContent = ['陌生', '熟悉', '亲密', '挚爱'][tier] + '（' + tier + '）';
  const need = Meta.needNext(sr);
  $('#bd-progress').textContent = need ? sr.exp + ' / ' + need : '已满级';
  $('#bd-ssr').textContent = Meta.ssrUnlocked() ? '已解锁' : '未解锁（SR 等级 5 解锁）';

  // 羁绊天赋 89–93：档位到了就并进每一世的初始天赋 id 列表（apply_talents）
  const bondTalents = Meta.bondTalents();
  const got = bondTalents.filter((t) => t.unlocked);
  const next = bondTalents.find((t) => !t.unlocked);
  const talentsEl = $('#bd-talents');
  if (talentsEl) {
    talentsEl.textContent = (got.length ? got.map((t) => t.name.replace('羁绊天赋 · ', '')).join('、') : '无') +
      (next ? '（下一档 ' + (next.role === 0 ? 'SR' : 'SSR') + ' ' + next.need + ' 级）' : '');
  }

  const talkEl = $('#bd-talk');
  if (talkEl) talkEl.textContent = '「' + Meta.talkFor(sr.level, weekday) + '」';

  const box = $('#bd-gifts');
  box.innerHTML = '';
  for (const g of Meta.GIFTS) {
    const exp = Meta.giftExp(g, weekday);
    const card = document.createElement('button');
    card.className = 'talent-card gift-card';
    const soldOut = d.giftsToday >= sr.giftMax;
    card.innerHTML = '<b>' + g.name + '</b><p>' + g.price + ' 灵元 · 今日好感 +' + exp +
      (soldOut ? ' · 次数已用完' : '') + '</p>';
    card.addEventListener('click', () => {
      const r = Meta.sendGift(g.id);
      renderBond();
      setStatus(r.msg);
    });
    box.appendChild(card);
  }
  const status = document.createElement('p');
  status.id = 'bd-status';
  status.className = 'bond-status';
  box.appendChild(status);
}

function setStatus(text) {
  const el = $('#bd-status');
  if (el) el.textContent = text;
}

async function renderLifeHistory() {
  const panel = $('#life-history');
  const list = $('#life-history-list');
  if (!panel || !list || !Store || Store.backend !== 'sqlite' || !Store.lives) return;
  const lives = await Store.lives();
  if (!lives.length) { panel.hidden = true; return; }
  panel.hidden = false;
  list.innerHTML = lives.slice(0, 10).map((life) => {
    const worldLabel = WORLD_DATA[life.world] ? WORLD_DATA[life.world].label : life.world;
    return `<div class="life-row"><span>${escapeHtml(worldLabel)} · ${life.years || 0}岁</span>` +
      `<b>${life.events_played || 0}条 · +${life.exp_gain || 0}</b></div>`;
  }).join('');
}

/**
 * 羁绊页的 Spine 立绘。懒加载 pixi（约 800 KB），第一次进这个页面才加载。
 * 失败就保持静态头像，不影响任何功能。
 */
let spineTried = false;
function mountBondSpine() {
  if (!window.SpineView) return;
  if (spineTried && window.SpineView.status === 'ready') return;
  spineTried = true;
  const stage = $('#bd-stage');
  if (!stage) return;
  window.SpineView.mount(stage).then((handle) => {
    if (!handle) console.info('[spine] 立绘退回静态图：' + window.SpineView.lastError);
  }).catch((e) => {
    console.info('[spine] 立绘初始化异常：' + e.message);
  });
}

$('#btn-strengthen').addEventListener('click', () => { renderStrengthen(); show('strengthen'); });
$('#btn-bond').addEventListener('click', () => { renderBond(); show('bond'); mountBondSpine(); });
$('#btn-resume').addEventListener('click', () => { resumeRun(); });
$('#btn-st-back').dataset.sfx = 'back';
$('#btn-st-back').addEventListener('click', () => show('home'));
$('#btn-giftcode').addEventListener('click', () => {
  const box = $('#gift-result');
  if (box) box.textContent = '';
  show('giftcode');
});
$('#btn-gift-back').dataset.sfx = 'back';
$('#btn-gift-back').addEventListener('click', () => show('home'));
$('#btn-gift-send').addEventListener('click', () => {
  const input = $('#gift-input');
  const r = Meta.redeemCode(input.value);
  const box = $('#gift-result');
  if (box) box.textContent = r.msg;
  if (r.ok) { input.value = ''; renderStrengthen(); }
});
$('#btn-bd-back').dataset.sfx = 'back';
$('#btn-bd-back').addEventListener('click', () => show('home'));
$('#btn-upgrade').dataset.sfx = 'upgrade';
$('#btn-upgrade').addEventListener('click', () => { Meta.upgradeOnce(); renderStrengthen(); });
$('#btn-st-reset').addEventListener('click', () => { Meta.resetPoints(); renderStrengthen(); });
$('#bd-anim').addEventListener('click', () => { if (window.SpineView) window.SpineView.next(); });

show('home');

/* e2e 测试钩子：只读/驱动用，不参与业务逻辑（tools/e2e_run.mjs 依赖） */
window.__isekai = {
  get session() { return session; },
  get runSave() { return runSave; },
  get worldKey() { return worldKey; },
  get rootId() { return rootId; },
  resumeRun,
  persistRun,
  get awardRain() { return Meta.awardRainState ? Meta.awardRainState() : null; },
  startAwardRain: () => { const ok = Meta.startAwardRain(); renderAwardRain(); return ok; },
  collectAward: (id) => { const r = Meta.collectAward(id); renderAwardRain(); renderStrengthen(); return r; },
};

/* ---------------- 启动：探测存档后端 ---------------- */
/**
 * 双击 index.html（file://）时这里几乎立刻返回 local；
 * 用 tools/serve.py 打开（http://）时会探测到 SQLite，然后用库里的存档覆盖内存那份。
 */
async function boot() {
  if (!Store) return;
  let backend = 'local';
  try {
    backend = await Store.init();
  } catch (e) {
    backend = 'local';
  }

  if (backend === 'sqlite') {
    const adopted = Store.hydrate(Meta.data);
    if (adopted) {
      Meta.refreshDaily();
      if (Store.snapshot && Store.snapshot.livesPlayed) {
        window.__livesPlayed = Store.snapshot.livesPlayed;
      }
    }
  }

  // 有没有进行中的一世（原版 isekai_save.json → 网页版 run_save 表 / localStorage）
  if (Store.loadRun) {
    try { runSave = await Store.loadRun(); } catch (e) { runSave = null; }
    paintResume();
  }

  const badge = $('#storage-badge');
  if (badge) {
    badge.textContent = '存档：' + (backend === 'sqlite'
      ? 'SQLite（' + Store.detail + '）'
      : '浏览器本地（双击打开）');
    badge.classList.toggle('is-sqlite', backend === 'sqlite');
  }
  window.__storageBackend = backend;
  document.documentElement.dataset.storage = backend;
  renderLifeHistory();
}

boot();
})();
