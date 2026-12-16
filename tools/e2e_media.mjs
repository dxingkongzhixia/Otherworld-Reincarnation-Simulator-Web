import { CHROME, E2E_DEPS, TMP_ROOT } from './paths.mjs';
/**
 * 媒体与存档 e2e：
 *   1. file:// 打开 → 音频/Spine 可用、存档走 localStorage（双击可玩这条底线）
 *   2. http:// 打开（自己拉 tools/serve.py）→ 存档走 SQLite、跨刷新仍在、人生流水落库
 *
 * 用法：node tools/e2e_media.mjs
 * 依赖 puppeteer-core（装在 D:\dshWork\_tmp\e2e，见 docs/TESTING.md）
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const WEB_INDEX = path.join(PROJECT, 'web', 'index.html');
const SERVE = path.join(PROJECT, 'tools', 'serve.py');
const DB = path.join(TMP_ROOT, 'isekai_e2e_media.db');
const PORT = 8791;
const BASE = `http://127.0.0.1:${PORT}/`;
// ADR-0057 made v4 the page default; these gates cover the v1 localStorage and
// serve.py SQLite backends, so pin the mode explicitly.
const V1 = '?store=v1';

const log = (...a) => console.log(...a);
let failures = 0;
function check(name, ok, detail) {
  if (ok) log(`  PASS ${name}`);
  else { failures++; log(`  FAIL ${name}${detail ? ' -> ' + detail : ''}`); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeout = 15000, step = 200) {
  const started = Date.now();
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() - started > timeout) return null;
    await sleep(step);
  }
}

function attach(page, errors, notFound) {
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });
  if (notFound) {
    page.on('response', (res) => {
      if (res.status() === 404) notFound.push(res.url());
    });
  }
}

async function runFileMode(browser) {
  log('\n--- file:// 模式（双击打开）---');
  const page = await browser.newPage();
  const errors = [];
  attach(page, errors);
  await page.setViewport({ width: 480, height: 900 });
  await page.goto('file:///' + WEB_INDEX.replace(/\\/g, '/') + V1, { waitUntil: 'load' });

  await waitFor(() => page.evaluate(() => window.__storageBackend));
  check('存档后端 = local', (await page.evaluate(() => window.__storageBackend)) === 'local');
  check('页面无 JS 报错', errors.length === 0, errors.join(' | '));

  // 音频
  const badge = await page.evaluate(() => {
    const b = document.querySelector('#btn-mute');
    return { text: b ? b.textContent : '', muted: window.GameAudio.muted };
  });
  check('静音按钮存在且未静音', !!badge.text && badge.muted === false, JSON.stringify(badge));
  await page.click('#btn-enter');
  await sleep(300);
  const unlocked = await page.evaluate(() => window.GameAudio.status.unlocked);
  check('首次点击后音频解锁', unlocked === true);

  // 原版 GameFlow.apply_state：只有 GameStates.Playing(5) 才 play_world，
  // 选世界(State=3 Talent)、属性(State=4 Property) 仍播主菜单 BGM。
  await page.click('.world-card[data-world="magic"]');
  await sleep(250);
  const menuBgm = await page.evaluate(() => window.GameAudio.status.current);
  check('天赋/属性阶段保持主菜单 BGM', menuBgm === 'home',
    JSON.stringify(await page.evaluate(() => window.GameAudio.status)));

  // 天赋 → 属性 → 进入游玩（Playing=5）才切到魔幻世界 BGM 并开始缓冲
  for (let i = 0; i < 3; i++) {
    const card = await page.$('#talent-list .talent-card:not(.selected)');
    if (!card) break;
    await card.click();
    await sleep(20);
  }
  await page.click('#btn-talent-submit');
  await sleep(200);
  await page.click('#btn-attrs-ok');
  const bgmSwitched = await waitFor(
    () => page.evaluate(() => window.GameAudio.status.current === 'magic'), 8000);
  check('进入游玩切到魔幻世界 BGM', bgmSwitched === true,
    JSON.stringify(await page.evaluate(() => window.GameAudio.status)));
  const bgmBuffered = await waitFor(
    () => page.evaluate(() => window.GameAudio.status.bgmReady.includes('magic')), 10000);
  check('BGM 音频真的开始缓冲', bgmBuffered === true,
    JSON.stringify(await page.evaluate(() => window.GameAudio.status)));

  // 静音开关
  await page.click('#btn-mute');
  const muted = await page.evaluate(() => ({
    muted: window.GameAudio.muted,
    glyph: document.querySelector('#btn-mute').textContent,
    stored: JSON.parse(localStorage.getItem('isekai.audio.v1') || '{}').muted,
  }));
  check('静音开关生效并持久化', muted.muted === true && muted.stored === true, JSON.stringify(muted));
  await page.click('#btn-mute');

  // 进羁绊页看立绘（先回主菜单：重载最省事，属性页没有返回键）
  await page.reload({ waitUntil: 'load' });
  await sleep(500);
  await page.click('#btn-bond');
  const spineFallback = await waitFor(() => page.evaluate(() => window.SpineView && window.SpineView.status === 'failed'), 8000);
  check('file:// 下 Spine 降级为静态立绘（本地图片 WebGL 纹理跨源限制）', spineFallback === true,
    await page.evaluate(() => window.SpineView.status + ' / ' + window.SpineView.lastError));
  const fallbackOk = await page.evaluate(() => {
    const c = document.querySelector('#bd-stage canvas.spine-canvas');
    const stage = document.querySelector('#bd-stage');
    const avatar = document.querySelector('#bd-avatar');
    return {
      noCanvas: !c,
      noSpineOn: !stage.classList.contains('spine-on'),
      avatarVisible: getComputedStyle(avatar).display !== 'none' && avatar.complete && avatar.naturalWidth > 0,
    };
  });
  check('file:// 下静态头像可见且无空白画布', fallbackOk.noCanvas && fallbackOk.noSpineOn && fallbackOk.avatarVisible,
    JSON.stringify(fallbackOk));

  await page.close();
  return errors;
}

async function runHttpMode(browser) {
  log('\n--- http:// 模式（SQLite）---');
  const page = await browser.newPage();
  const errors = [];
  const notFound = [];
  attach(page, errors, notFound);
  await page.setViewport({ width: 480, height: 900 });
  await page.goto(BASE + V1, { waitUntil: 'load' });

  await waitFor(() => page.evaluate(() => window.__storageBackend), 15000);
  check('存档后端 = sqlite', (await page.evaluate(() => window.__storageBackend)) === 'sqlite');
  const badgeText = await page.evaluate(() => document.querySelector('#storage-badge').textContent);
  check('页脚显示 SQLite', /SQLite/.test(badgeText || ''), badgeText);

  // 清一遍存档 + 本地缓存，从干净状态开始
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.evaluate(() => fetch('/api/save', { method: 'DELETE' }));
  await page.reload({ waitUntil: 'load' });
  await waitFor(() => page.evaluate(() => window.__storageBackend === 'sqlite'));
  await sleep(400);

  // 兑一个礼包码，触发写库
  await page.click('#btn-giftcode');
  await page.evaluate(() => {
    const el = document.querySelector('#gift-input');
    el.value = 'test';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('#btn-gift-send');
  await sleep(1200); // 等 push 的 400ms 防抖 + 网络

  const viaApi = await page.evaluate(async () => (await (await fetch('/api/save')).json()).save);
  check('礼包码已写进库', !!(viaApi && viaApi.usedCodes && viaApi.usedCodes.includes('test')),
    JSON.stringify(viaApi && viaApi.usedCodes));
  const expInDb = viaApi && viaApi.player ? viaApi.player.unExperience : -1;
  check('经验已写进库', expInDb >= 100, String(expInDb));

  // 跨刷新仍在（证明读的是库不是 localStorage 幻觉）
  await page.evaluate(() => { try { localStorage.removeItem('isekai.meta.v1'); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await waitFor(() => page.evaluate(() => window.__storageBackend === 'sqlite'));
  await sleep(600);
  const afterReload = await page.evaluate(() => ({
    used: window.Meta.data.usedCodes.slice(),
    exp: window.Meta.data.unExperience,
  }));
  check('刷新后从库里读回兑换记录', afterReload.used.includes('test'), JSON.stringify(afterReload));

  // Spine 在 http 下同样可用
  await page.click('#btn-bond');
  const spineOk = await waitFor(() => page.evaluate(() => window.SpineView.status === 'ready'), 20000);
  check('http 下 Spine 立绘就绪', spineOk === true,
    await page.evaluate(() => window.SpineView.status + ' / ' + window.SpineView.lastError));
  const anims = await page.evaluate(() => window.SpineView.animations.length);
  check('读到 5 段动画', anims === 5, String(anims));
  const canvasOk = await page.evaluate(() => {
    const c = document.querySelector('#bd-stage canvas.spine-canvas');
    if (!c) return null;
    return { w: c.width, h: c.height, on: document.querySelector('#bd-stage').classList.contains('spine-on') };
  });
  check('立绘画布有尺寸且静态头像已隐藏', !!canvasOk && canvasOk.w > 0 && canvasOk.h > 0 && canvasOk.on,
    JSON.stringify(canvasOk));

  // 人生流水
  const lifeOk = await page.evaluate(async () => {
    const r = await fetch('/api/life', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        world: 'magic', seed: 1, rootId: 1000001, years: 16, eventsPlayed: 12,
        reason: 'e2e', expGain: 20, attrs: { str: 9 }, talents: ['测试天赋'],
        events: [{ year: 0, id: 1000001, content: '开始' }, { year: 1, id: 1000002, content: '结束' }],
      }),
    });
    return (await r.json()).ok === true;
  });
  check('人生流水可写入', lifeOk === true);

  const lives = await page.evaluate(async () => (await (await fetch('/api/lives')).json()).lives);
  check('人生流水可查询', Array.isArray(lives) && lives.length >= 1, String(lives && lives.length));

  const db = await page.evaluate(async () => (await (await fetch('/api/lives')).json()).lives[0]);
  const evs = await page.evaluate(async (id) => {
    const r = await fetch('/api/life?life_id=' + id);
    return (await r.json()).events;
  }, db.id);
  check('逐条事件按序落库', Array.isArray(evs) && evs.length === 2 && evs[0].content === '开始',
    JSON.stringify(evs));

  check('http 模式无 JS 报错', errors.length === 0, errors.join(' | '));
  if (notFound.length) log('  (404 URLs: ' + [...new Set(notFound)].join(', ') + ')');
  await page.close();
}

async function main() {
  log('启动 tools/serve.py ...');
  try { fs.unlinkSync(DB); } catch (e) { /* ignore */ }
  try { fs.unlinkSync(DB + '-wal'); } catch (e) { /* ignore */ }
  try { fs.unlinkSync(DB + '-shm'); } catch (e) { /* ignore */ }
  const server = spawn('python', [SERVE, '--port', String(PORT), '--no-open', '--db', DB], {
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
    args: ['--enable-unsafe-swiftshader', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  });

  try {
    await runFileMode(browser);
    await runHttpMode(browser);
  } finally {
    await browser.close();
    server.kill();
  }

  log('\n' + (failures === 0 ? 'MEDIA+STORE E2E PASS' : `MEDIA+STORE E2E FAIL (${failures} 项)`));
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
