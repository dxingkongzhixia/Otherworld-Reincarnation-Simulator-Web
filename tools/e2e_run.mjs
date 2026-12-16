import { CHROME, E2E_DEPS, TMP_ROOT } from './paths.mjs';
/**
 * 进行中的一世 + 羁绊天赋 + 属性变化文案 e2e
 *
 * 覆盖三件事：
 *   1. 羁绊天赋 89–93：档位到了才解锁，开局并进 session.talentIds，真的能过 can_use
 *   2. describe_delta：属性变化文案「属性 力量+3，魅力-1」逐维拼装
 *   3. 中途续玩：每条事件落一份存档（file:// 走 localStorage，http:// 走 run_save 表），
 *      刷新后主菜单出现「继续上一世」，点进去回到原事件、原属性、原消耗集合
 *
 * 用法：node tools/e2e_run.mjs
 * 依赖 puppeteer-core（装在 D:\dshWork\_tmp\e2e，见 docs/TESTING.md）
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const WEB_INDEX = path.join(PROJECT, 'web', 'index.html');
const SERVE = path.join(PROJECT, 'tools', 'serve.py');
const PORT = 8793;
const BASE = `http://127.0.0.1:${PORT}/`;
// ADR-0057 made v4 the page default; these gates cover the v1 localStorage and
// serve.py SQLite backends, so pin the mode explicitly.
const V1 = '?store=v1&fast=1';
const TMP_DB = path.join(TMP_ROOT, 'isekai_e2e_run.db');

const log = (...a) => console.log(...a);
let failures = 0;
function check(name, ok, detail) {
  if (ok) log(`  PASS ${name}`);
  else { failures++; log(`  FAIL ${name}${detail ? ' -> ' + detail : ''}`); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeout = 15000, step = 150) {
  const started = Date.now();
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() - started > timeout) return null;
    await sleep(step);
  }
}

function attach(page, errors) {
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
}

/** 从主菜单走一条新的一世，停在 play 屏（返回 session 快照） */
async function startLife(page, world = 'xiuxian') {
  await page.evaluate(() => {
    const btn = document.querySelector('#btn-resume');
    if (btn) btn.hidden = true;
    try { localStorage.removeItem('isekai.run.v1'); } catch (e) {}
  });
  await page.click('#btn-enter');
  await sleep(120);
  await page.click(`.world-card[data-world="${world}"]`);
  await sleep(120);
  for (let i = 0; i < 3; i++) {
    const card = await page.$('#talent-list .talent-card:not(.selected)');
    if (!card) break;
    await card.click();
    await sleep(30);
  }
  await page.click('#btn-talent-submit');
  await sleep(120);
  await page.click('#btn-attrs-ok');
  await sleep(200);
}

/** 点「继续」若干次（遇到选项就选第一个），返回 session 关键状态 */
async function advance(page, times) {
  for (let i = 0; i < times; i++) {
    const choice = await page.$('#choices button');
    if (choice) { await choice.click(); await sleep(80); continue; }
    const disabled = await page.$eval('#btn-proceed', (b) => b.disabled).catch(() => true);
    if (disabled) break;
    await page.click('#btn-proceed');
    await sleep(80);
  }
  return page.evaluate(() => {
    const s = window.__isekai.session;
    return s ? {
      world: window.__isekai.worldKey,
      rootId: window.__isekai.rootId,
      year: s.year,
      eventId: s.current ? s.current.id : null,
      attrs: { ...s.attrs },
      eventsPlayed: s.eventsPlayed,
      consumed: Array.from(s.consumed),
      talentIds: Array.from(s.talentIds),
      finished: s.finished,
      logRows: document.querySelectorAll('#log .entry').length,
      deltaRows: document.querySelectorAll('#log .entry.delta').length,
      lastDeltaText: s.lastDeltaText,
    } : null;
  });
}

async function fileMode(browser) {
  log('\n--- file:// 模式 ---');
  const page = await browser.newPage();
  const errors = [];
  attach(page, errors);
  await page.setViewport({ width: 480, height: 900 });
  await page.goto('file:///' + WEB_INDEX.replace(/\\/g, '/') + V1, { waitUntil: 'load' });
  await waitFor(() => page.evaluate(() => window.__storageBackend));
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await waitFor(() => page.evaluate(() => window.__storageBackend));
  await sleep(300);

  /* ---- 1. 羁绊天赋 89–93 ---- */
  const ladder = await page.evaluate(() => {
    const M = window.Meta;
    const out = {};
    const set = (sr, ssr) => {
      M.data.roles[0].level = sr;
      M.data.roles[1].level = ssr;
      return M.bondTalentIds();
    };
    out.none = set(0, 0);
    out.sr5 = set(5, 0);
    out.sr15 = set(15, 0);
    out.sr20 = set(20, 0);
    out.ssr5 = set(20, 5);
    out.ssr15 = set(20, 15);
    M.save();
    return out;
  });
  check('好感 0 级：没有羁绊天赋', ladder.none.length === 0, JSON.stringify(ladder.none));
  check('SR 5 级解锁 89', JSON.stringify(ladder.sr5) === '[89]', JSON.stringify(ladder.sr5));
  check('SR 15 级解锁 89/90', JSON.stringify(ladder.sr15) === '[89,90]', JSON.stringify(ladder.sr15));
  check('SR 20 级解锁 89/90/91', JSON.stringify(ladder.sr20) === '[89,90,91]', JSON.stringify(ladder.sr20));
  check('SSR 5 级再加 92', JSON.stringify(ladder.ssr5) === '[89,90,91,92]', JSON.stringify(ladder.ssr5));
  check('SSR 15 级再加 93', JSON.stringify(ladder.ssr15) === '[89,90,91,92,93]', JSON.stringify(ladder.ssr15));

  /* ---- 2. can_use 真的认这些 id（引擎层，不靠随机） ---- */
  const gate = await page.evaluate(() => {
    const { World, Session, ATTRS } = window.Isekai;
    const world = new World(window.__WORLD_XIUXIAN__);
    const rec = Array.from(world.events.values()).find((r) => r.talentId === 89)
      || Array.from(world.events.values()).find((r) => r.talentId === 90);
    if (!rec) return { found: false };
    const s = new Session(world, { talents: window.__TALENTS__.xiuxian || [] }, 12345);
    // 把这条事件的其余门槛都满足，只留「天赋 id」这一个变量
    ATTRS.forEach((a, i) => {
      const lo = rec.isFor(i);
      const hi = rec.lessFor(i);
      s.attrs[a.key] = lo < hi ? lo : 0;
    });
    s.profession = rec.isProfession || 0;
    s.site = rec.site || 0;
    const before = s.canUse(rec);
    s.addTalentId(89);
    const after89 = s.canUse(rec);
    s.addTalentId(rec.talentId);
    return { found: true, id: rec.talentId, before, after89, afterAny: s.canUse(rec) };
  });
  check('修仙事件里存在需要天赋 89/90 的分支', gate.found === true, JSON.stringify(gate));
  check('没有该天赋时 can_use 返回 false', gate.before === false, JSON.stringify(gate));
  check('补上 89 后 can_use 变 true', gate.after89 === true, JSON.stringify(gate));
  check('补上天赋 id 后 can_use 返回 true', gate.afterAny === true, JSON.stringify(gate));

  /* ---- 3. describe_delta 文案 ---- */
  const delta = await page.evaluate(() => {
    const { World, Session } = window.Isekai;
    const world = new World(window.__WORLD_XIUXIAN__);
    const s = new Session(world, { talents: [] }, 7);
    s.attrs.str = 10; s.attrs.charm = 4;
    const before = s.snapshotAttrs();
    s.attrs.str += 3;
    s.attrs.charm -= 2;
    return { text: s.describeDelta(before), none: s.describeDelta(s.snapshotAttrs()) };
  });
  check('多条属性变化按「属性 力量+3，魅力-2」拼', delta.text === '属性 力量+3，魅力-2', JSON.stringify(delta.text));
  check('没有变化时返回空串', delta.none === '', JSON.stringify(delta.none));

  /* ---- 4. 开局带上羁绊天赋 ---- */
  await startLife(page, 'xiuxian');
  const seeded = await page.evaluate(() => Array.from(window.__isekai.session.talentIds));
  check('开局 session.talentIds 含 89–93', [89, 90, 91, 92, 93].every((id) => seeded.includes(id)),
    JSON.stringify(seeded));

  /* ---- 5. 玩到出现属性变化为止，检查日志 ---- */
  let mid = await advance(page, 1);
  let deltaSeen = mid && mid.lastDeltaText ? mid : null;
  for (let i = 0; i < 60 && !deltaSeen && mid && !mid.finished; i++) {
    mid = await advance(page, 1);
    if (mid && mid.lastDeltaText) deltaSeen = mid;
  }
  check('事件日志里出现属性变化行', !!deltaSeen && deltaSeen.deltaRows >= 1,
    JSON.stringify({ rows: mid && mid.logRows, delta: mid && mid.deltaRows }));
  check('lastDeltaText 以「属性 」开头', /^属性 /.test((deltaSeen && deltaSeen.lastDeltaText) || ''),
    JSON.stringify(deltaSeen && deltaSeen.lastDeltaText));
  check('属性变化行的文字与 lastDeltaText 一致',
    !!deltaSeen && (await page.evaluate(() => {
      const rows = document.querySelectorAll('#log .entry.delta');
      const last = rows[rows.length - 1];
      return last ? last.textContent : '';
    })) === deltaSeen.lastDeltaText,
    JSON.stringify(deltaSeen && deltaSeen.lastDeltaText));

  const stored = await page.evaluate(() => {
    const raw = localStorage.getItem('isekai.run.v1');
    return raw ? JSON.parse(raw) : null;
  });
  check('每条事件都落了一份进行中的存档', !!stored, JSON.stringify(stored && stored.world));
  check('存档 eventId 与当前事件一致', stored && stored.save && Number(stored.save.eventId) === Number(mid.eventId),
    JSON.stringify({ save: stored && stored.save && stored.save.eventId, cur: mid.eventId }));
  check('存档带上消耗集合与天赋 id',
    stored && stored.extras && stored.extras.consumed.length === mid.consumed.length,
    JSON.stringify(stored && stored.extras));

  /* ---- 6. 刷新后能续玩 ---- */
  await page.reload({ waitUntil: 'load' });
  await waitFor(() => page.evaluate(() => window.__storageBackend));
  const resumeVisible = await waitFor(() => page.evaluate(() => {
    const b = document.querySelector('#btn-resume');
    return b && !b.hidden ? b.textContent : null;
  }), 6000);
  check('刷新后主菜单出现「继续上一世」', !!resumeVisible && /继续上一世/.test(resumeVisible), String(resumeVisible));

  await page.click('#btn-resume');
  await sleep(300);
  const screen = await page.$eval('.screen.active', (el) => el.id).catch(() => 'none');
  check('点继续后进入游玩屏', screen === 'screen-play', screen);
  const resumed = await page.evaluate(() => {
    const s = window.__isekai.session;
    return s ? {
      year: s.year, eventId: s.current ? s.current.id : null,
      attrs: { ...s.attrs }, eventsPlayed: s.eventsPlayed,
      talentIds: Array.from(s.talentIds),
      logRows: document.querySelectorAll('#log .entry').length,
    } : null;
  });
  check('续玩回到同一条事件', resumed && Number(resumed.eventId) === Number(mid.eventId),
    JSON.stringify({ got: resumed && resumed.eventId, want: mid.eventId }));
  check('续玩属性与存档一致', resumed && JSON.stringify(resumed.attrs) === JSON.stringify(mid.attrs),
    JSON.stringify({ got: resumed && resumed.attrs, want: mid.attrs }));
  check('续玩保留天赋 id 与消耗集合', resumed && resumed.talentIds.length === mid.talentIds.length,
    JSON.stringify(resumed && resumed.talentIds));
  check('续玩把日志也画回来了', resumed && resumed.logRows >= 1, String(resumed && resumed.logRows));

  const after = await advance(page, 2);
  check('续玩后还能继续推进', after && after.eventsPlayed > (resumed ? resumed.eventsPlayed : 0),
    JSON.stringify({ before: resumed && resumed.eventsPlayed, after: after && after.eventsPlayed }));

  /* ---- 7. 结束一世后存档作废 ---- */
  // 「重开」是网页附加调试控件；原版主题模式会隐藏（#btn-giveup display:none），这里用 JS click。
  await page.evaluate(() => document.querySelector('#btn-giveup').click());
  await sleep(400);
  const cleared = await page.evaluate(() => localStorage.getItem('isekai.run.v1'));
  check('主动重开后本地存档被删', cleared === null, String(cleared));
  const hidden = await page.evaluate(() => document.querySelector('#btn-resume').hidden);
  check('存档作废后「继续上一世」隐藏', hidden === true, String(hidden));

  /* ---- 8. endLife 顺序：同一 tick 的 pending run 不能回写 ---- */
  // 开一世，然后在同一个 tick 里再标一条待落盘的 run 并立刻点「重开」。
  // endLife 用 coordinator.critical 先 flush 再 clearRun：没有这一步时，0ms 的
  // run 定时器排在 clearRun 的微任务之后，会把已完成的一世写回 localStorage。
  await page.click('#btn-again');
  await sleep(150);
  await startLife(page, 'xiuxian');
  await advance(page, 1);
  const beforeGiveUp = await page.evaluate(() => ({
    stored: localStorage.getItem('isekai.run.v1') !== null,
  }));
  check('重开场景：已有一条进行中的存档', beforeGiveUp.stored, JSON.stringify(beforeGiveUp));
  await page.evaluate(() => {
    // 跳过经验雨入账：Meta.save() 的 Store.push 会先占用 StoreCompat 队列，让 clearRun 的
    // flush 等到队列排空，反而把 0ms 定时器排到 clearRun 之前，掩盖顺序问题。跳过它之后，
    // pending run 与 clearRun 直接竞争：没有 critical 先 flush 时，0ms 定时器会排在
    // clearRun 之后，把这一世写回 localStorage，本断言就会失败。
    window.__isekai.session.__awarded = true;
    window.__isekai.persistRun();
    document.querySelector('#btn-giveup').click();
  });
  await sleep(600);
  const afterGiveUp = await page.evaluate(() => ({
    localRun: localStorage.getItem('isekai.run.v1'),
    runSave: window.__isekai.runSave,
    resumeHidden: document.querySelector('#btn-resume').hidden,
    screen: document.querySelector('.screen.active') && document.querySelector('.screen.active').id,
  }));
  check('同一 tick 的 pending run 不会在 clearRun 后回写', afterGiveUp.localRun === null, String(afterGiveUp.localRun));
  check('重开后 runSave 清空且「继续上一世」隐藏',
    afterGiveUp.runSave === null && afterGiveUp.resumeHidden === true, JSON.stringify(afterGiveUp));
  check('重开后进入结算屏', afterGiveUp.screen === 'screen-death', String(afterGiveUp.screen));

  check('file:// 模式无 JS 报错', errors.length === 0, errors.join(' | '));
  await page.close();
}

async function httpMode(browser) {
  log('\n--- http:// 模式（run_save 表）---');
  const page = await browser.newPage();
  const errors = [];
  attach(page, errors);
  await page.setViewport({ width: 480, height: 900 });
  await page.goto(BASE + V1, { waitUntil: 'load' });
  await waitFor(() => page.evaluate(() => window.__storageBackend === 'sqlite'), 15000);
  check('存档后端 = sqlite', (await page.evaluate(() => window.__storageBackend)) === 'sqlite');

  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.evaluate(async () => {
    await fetch('/api/run', { method: 'DELETE' });
    await fetch('/api/save', { method: 'DELETE' });
  });
  await page.reload({ waitUntil: 'load' });
  await waitFor(() => page.evaluate(() => window.__storageBackend === 'sqlite'), 15000);
  await sleep(400);

  await startLife(page, 'magic');
  const mid = await advance(page, 5);
  await sleep(1200); // 等 400ms 防抖 + 网络

  const runApi = await page.evaluate(async () => (await (await fetch('/api/run')).json()).run);
  check('run_save 里有一世', !!runApi, JSON.stringify(runApi && runApi.world));
  check('run_save 的 save.eventId 与页面一致',
    runApi && Number(runApi.save.eventId) === Number(mid.eventId),
    JSON.stringify({ db: runApi && runApi.save.eventId, page: mid.eventId }));
  check('run_save 存了原版 14 字段',
    runApi && runApi.save && ['version', 'eventId', 'year', 'ended', 'str', 'wit', 'physique', 'fam',
      'phy', 'lick', 'agi', 'charm', 'site', 'profession'].every((k) => k in runApi.save),
    JSON.stringify(runApi && runApi.save));
  check('run_save 带世界与种子', runApi && runApi.world === 'magic' && typeof runApi.seed === 'number',
    JSON.stringify({ world: runApi && runApi.world, seed: runApi && runApi.seed }));

  // 清掉 localStorage 那份，证明续玩读的是库
  await page.evaluate(() => { try { localStorage.removeItem('isekai.run.v1'); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await waitFor(() => page.evaluate(() => window.__storageBackend === 'sqlite'), 15000);
  const resumeText = await waitFor(() => page.evaluate(() => {
    const b = document.querySelector('#btn-resume');
    return b && !b.hidden ? b.textContent : null;
  }), 6000);
  check('库里那份也能让主菜单出现「继续上一世」', !!resumeText, String(resumeText));

  await page.click('#btn-resume');
  await sleep(400);
  const resumed = await page.evaluate(() => {
    const s = window.__isekai.session;
    return s ? { eventId: s.current ? s.current.id : null, eventsPlayed: s.eventsPlayed } : null;
  });
  check('从 SQLite 续玩回到同一条事件',
    resumed && Number(resumed.eventId) === Number(mid.eventId),
    JSON.stringify({ got: resumed && resumed.eventId, want: mid.eventId }));

  // 结束一世 → 库里的记录也要没（art mode 下 #btn-giveup 隐藏，用 JS click 调试入口）
  await page.evaluate(() => document.querySelector('#btn-giveup').click());
  await sleep(800);
  const afterGiveUp = await page.evaluate(async () => (await (await fetch('/api/run')).json()).run);
  check('一世结束后 run_save 被清掉', afterGiveUp === null, JSON.stringify(afterGiveUp));

  check('http 模式无 JS 报错', errors.length === 0, errors.join(' | '));
  await page.close();
}

async function main() {
  try { fs.unlinkSync(TMP_DB); } catch (e) {}
  log('启动 tools/serve.py ...');
  const server = spawn('python', [SERVE, '--port', String(PORT), '--no-open', '--db', TMP_DB], {
    cwd: PROJECT, stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', () => {});
  server.stderr.on('data', () => {});
  const ready = await waitFor(async () => {
    const res = await fetch(BASE + 'api/health').catch(() => null);
    return res && res.ok;
  }, 20000);
  if (!ready) { server.kill(); throw new Error('本地服务没起来'); }

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu', '--mute-audio'],
  });

  try {
    await fileMode(browser);
    await httpMode(browser);
  } finally {
    await browser.close();
    server.kill();
  }

  log('\n' + (failures === 0 ? 'RUN E2E PASS' : `RUN E2E FAIL (${failures} 项)`));
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
