import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';
/**
 * 真实浏览器端到端测试：用 Chrome 打开 file:// 的网页版，点完整一条命。
 * 依赖 puppeteer-core（装在 _tmp/e2e，不进项目）。
 *
 * 用法： node tools/e2e.mjs [世界] [截图目录]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const localStore = await startLocalStore({ name: 'e2e' });
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href + '?' + localStore.query('fast=1');
const world = process.argv[2] || 'xiuxian';
const shotDir = process.argv[3] || path.join(PROJECT, 'docs', 'shots', 'web');

fs.mkdirSync(shotDir, { recursive: true });

const log = [];
function step(msg) { log.push(msg); console.log(msg); }

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
});
const page = await browser.newPage();
await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 2 });

const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

await page.goto(PAGE, { waitUntil: 'load' });

const active = async () => page.$eval('.screen.active', (el) => el.id).catch(() => 'none');

step('初始界面: ' + (await active()));

await page.click('#btn-enter');
step('点击进入转生 -> ' + (await active()));

await page.click(`.world-card[data-world="${world}"]`);
await new Promise((r) => setTimeout(r, 200));
step(`选择世界 ${world} -> ` + (await active()));
if ((await active()) !== 'screen-talents') throw new Error('恢复流程应先进入天赋页');

await page.screenshot({ path: path.join(shotDir, '01-talents.png') });
for (let i = 0; i < 3; i++) {
  const card = await page.$('#talent-list .talent-card:not(.selected)');
  if (!card) break;
  await card.click();
  await new Promise((r) => setTimeout(r, 30));
}
await page.click('#btn-talent-submit');
await new Promise((r) => setTimeout(r, 200));
step('天赋确认 -> ' + (await active()));
if ((await active()) !== 'screen-attrs') throw new Error('天赋确认后应进入属性页');
const points = await page.$eval('#points', (el) => Number(el.textContent));
if (points !== 20) throw new Error('属性分配初始可用点数应为 20，实际 ' + points);
if (!(await page.$eval('#btn-attrs-ok', (el) => el.disabled))) {
  throw new Error('属性点未分配完时，进入转生按钮应禁用');
}
const plus = await page.$('#attr-list button[data-d="1"]');
if (plus) await plus.click();
if (!(await page.$eval('#btn-attrs-ok', (el) => el.disabled))) {
  throw new Error('还有可用属性点时，进入转生按钮应保持禁用');
}
const artPreload = await page.evaluate(async (w) => {
  const api = window.IsekaiResources;
  if (!api || typeof api.preloadWorldArt !== 'function') return { ok: false, reason: 'missing preloadWorldArt' };
  const ok = await api.preloadWorldArt(w);
  return { ok, world: w };
}, world);
if (!artPreload.ok) throw new Error('游玩页美术预热失败: ' + JSON.stringify(artPreload));
await page.click('#btn-roll');
const pointsLeft = await page.$eval('#points', (el) => Number(el.textContent));
if (pointsLeft !== 0) throw new Error('随机分配后可用属性应为 0，实际 ' + pointsLeft);
if (await page.$eval('#btn-attrs-ok', (el) => el.disabled)) {
  throw new Error('属性点全部分配完后，进入转生按钮应可用');
}
await page.screenshot({ path: path.join(shotDir, '02-attrs.png') });

await page.click('#btn-attrs-ok');
await new Promise((r) => setTimeout(r, 250));
step('属性确认 -> ' + (await active()));
const scrollUi = await page.evaluate(() => ({
  simplebar: typeof window.SimpleBar,
  app: typeof window.AppScrollbars,
  enhanced: !!document.querySelector('#log.simplebar-enhanced'),
  tracks: document.querySelectorAll('#log .simplebar-track').length,
  viewportScrollable: !!document.querySelector('#log .simplebar-content-wrapper'),
}));
if (scrollUi.simplebar !== 'function' || scrollUi.app !== 'object' || !scrollUi.enhanced || scrollUi.tracks < 1 || !scrollUi.viewportScrollable) {
  throw new Error('life log did not use SimpleBar: ' + JSON.stringify(scrollUi));
}
const previewUi = await page.evaluate(() => ['save-transfer-body', 'store-conflict-body'].map((id) => {
  const el = document.getElementById(id);
  return {
    id,
    enhanced: !!el && el.classList.contains('simplebar-enhanced'),
    wrapper: !!el && !!el.querySelector('.simplebar-content-wrapper'),
  };
}));
if (!previewUi.every((item) => item.enhanced && item.wrapper)) {
  throw new Error('long-text preview panels did not use SimpleBar: ' + JSON.stringify(previewUi));
}
await page.screenshot({ path: path.join(shotDir, '03-play-start.png') });

let clicks = 0;
let choices = 0;
const deadline = Date.now() + 40000;
let stalled = 0;
while (clicks < 800 && Date.now() < deadline) {
  const state = await active();
  if (state === 'screen-death') break;
  const hasChoice = await page.$('#choices button');
  if (hasChoice) {
    await hasChoice.click();
    choices++;
    stalled = 0;
  } else {
    const disabled = await page.$eval('#btn-proceed', (b) => b.disabled).catch(() => true);
    if (disabled) {
      stalled++;
      if (stalled > 200) {
        const dbg = await page.evaluate(() => ({
          screen: document.querySelector('.screen.active')?.id,
          logLines: document.querySelectorAll('#log .entry').length,
          lastText: document.querySelector('#log .entry:last-child')?.innerText?.slice(0, 80),
        }));
        step('卡住：' + JSON.stringify(dbg));
        break;
      }
      await new Promise((r) => setTimeout(r, 20));
      continue;
    }
    await page.click('#btn-proceed');
    clicks++;
    stalled = 0;
  }
  await new Promise((r) => setTimeout(r, 8));
}
step(`推进结束：点击继续 ${clicks} 次，分支选择 ${choices} 次 -> ${await active()}`);

// 结算页先播放死亡动画（#screen-death.is-transitioning 期间隐藏子节点），
// 等动画结束、结算摘要可见后再读取，避免 innerText 为空的假失败。
try {
  await page.waitForFunction(() => {
    const screen = document.getElementById('screen-death');
    if (!screen || !screen.classList.contains('active')) return false;
    if (screen.classList.contains('is-transitioning')) return false;
    const summary = document.getElementById('death-summary');
    return !!(summary && summary.innerText.trim().length > 0);
  }, { timeout: 15000 });
} catch (error) {
  step('等待结算页完成超时：' + error.message);
}

const summary = await page.$eval('#death-summary', (el) => el.innerText).catch(() => '');
step('结算文本长度: ' + summary.length + '\n' + summary.slice(0, 400));
await page.screenshot({ path: path.join(shotDir, '04-death.png'), fullPage: true });

const hud = await page.$eval('#hud', (el) => el.innerText.replace(/\n/g, ' ')).catch(() => '');
step('最终 HUD: ' + hud);

const finalScreen = await active();
await browser.close();

const ok = summary.length > 20 && finalScreen === 'screen-death' && errors.length === 0;
console.log('\n=== 结果 ===');
console.log('返回按钮可用是否成功走完一世:', summary.length > 20 ? '是' : '否');
console.log('JS 错误:', errors.length ? errors.join('\n') : '无');
console.log(ok ? 'E2E PASS' : 'E2E FAIL');
process.exit(ok ? 0 : 1);
