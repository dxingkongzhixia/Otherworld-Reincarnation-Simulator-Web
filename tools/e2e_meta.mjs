import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';
/**
 * 元进度端到端测试：灵魂强化（升级 / 加点 / 重置）+ 灵魂羁绊（送礼涨好感）。
 * 用法： node tools/e2e_meta.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const localStore = await startLocalStore({ name: 'e2e-meta' });
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href + '?' + localStore.query('');
const shotDir = path.join(PROJECT, 'docs', 'shots', 'web');
fs.mkdirSync(shotDir, { recursive: true });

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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const active = () => page.$eval('.screen.active', (el) => el.id).catch(() => 'none');
const GIFT_SEL = '#bd-gifts .talent-card';

await page.goto(PAGE, { waitUntil: 'load' });
await page.evaluate(() => localStorage.removeItem('isekai.meta.v1'));
await page.reload({ waitUntil: 'load' });
await wait(300);

// 先塞一批经验（模拟多世积累）
await page.evaluate(() => { window.Meta.load(); window.Meta.data.unExperience = 50000; window.Meta.save(); });

await page.click('#btn-strengthen');
await wait(200);
console.log('灵魂强化界面:', await active());
const before = await page.evaluate(() => ({ ...window.Meta.data }));
await page.screenshot({ path: path.join(shotDir, '05-strengthen-before.png') });

// 原版每次「吸收」只转 level_exp/100 点经验（配合长按连发），这里直接循环 600 次
await page.evaluate(() => { for (let i = 0; i < 600; i++) window.Meta.upgradeOnce(); });
await page.click('#btn-st-back');
await page.click('#btn-strengthen');
await wait(200);
const afterUp = await page.evaluate(() => ({ ...window.Meta.data }));
console.log(`升级前 Lv${before.level} 经验${before.unExperience} → 升级后 Lv${afterUp.level} 可用点${afterUp.attribute}`);

const plus = await page.$('#st-attrs button[data-f="powerAtt"]');
if (plus) { await plus.click(); await wait(60); }
const plus2 = await page.$('#st-attrs button[data-f="powerAtt"]');
if (plus2) { await plus2.click(); await wait(60); }
const afterPoint = await page.evaluate(() => ({ ...window.Meta.data }));
console.log(`加点后 力量=${afterPoint.powerAtt} 剩余点=${afterPoint.attribute}`);
await page.screenshot({ path: path.join(shotDir, '06-strengthen-after.png') });

await page.click('#btn-st-reset');
await wait(120);
const afterReset = await page.evaluate(() => ({ ...window.Meta.data }));
console.log(`重置后 力量=${afterReset.powerAtt} 可用点=${afterReset.attribute} 剩余重置=${afterReset.resetUnmber}`);

await page.click('#btn-st-back');
await page.click('#btn-bond');
await wait(250);
console.log('灵魂羁绊界面:', await active());
const ssrLockUi = await page.evaluate(() => {
  const tab = document.getElementById('bd-tab-ssr');
  if (tab) tab.click();
  return {
    locked: !!tab && tab.classList.contains('is-locked'),
    name: (document.getElementById('bd-name') || {}).textContent || '',
    status: (document.getElementById('bd-status') || {}).textContent || '',
    giftCount: (document.getElementById('bd-gift-count') || {}).textContent || '',
  };
});
console.log('SSR 锁定页签:', JSON.stringify(ssrLockUi));
const bondBefore = await page.evaluate(() => JSON.parse(JSON.stringify(window.Meta.data.roles[0])));

// 原版 GiftButton -> open_gift_panel：礼物网格在面板里，打开后才会重建
await page.click('#bd-gift-open');
await wait(120);
const gift1 = await page.$(GIFT_SEL);
if (gift1) { await gift1.click(); await wait(150); }
const gift2 = await page.$(GIFT_SEL);
if (gift2) { await gift2.click(); await wait(150); }

const bondAfter = await page.evaluate(() => JSON.parse(JSON.stringify(window.Meta.data.roles[0])));
console.log(`送礼前 Lv${bondBefore.level} exp${bondBefore.exp} → 送礼后 Lv${bondAfter.level} exp${bondAfter.exp}`);
const status = await page.$eval('#bd-status', (el) => el.textContent).catch(() => '');
console.log('状态提示:', status);
await page.screenshot({ path: path.join(shotDir, '07-bond.png') });

// 羁绊天赋 89–93：档位到了就解锁（friendship_store.apply_talents 的阈值 5/15/20 与 5/15）
const talentLadder = await page.evaluate(() => {
  const M = window.Meta;
  const set = (sr, ssr) => { M.data.roles[0].level = sr; M.data.roles[1].level = ssr; return M.bondTalentIds(); };
  const out = { sr5: set(5, 0), sr15: set(15, 0), sr20: set(20, 0), ssr5: set(20, 5), ssr15: set(20, 15) };
  M.save();
  return out;
});
console.log('羁绊天赋阶梯:', JSON.stringify(talentLadder));
await page.click('#bd-gift-close');
await wait(80);
await page.click('#btn-bd-back');
await page.click('#btn-bond');
await wait(200);
const talentRow = await page.$eval('#bd-talents', (el) => el.textContent).catch(() => '');
console.log('羁绊页天赋行:', talentRow);

// SSR 解锁后可切页签，两个角色各自保留礼物次数
const ssrTab = await page.evaluate(async () => {
  const meta = window.Meta;
  meta.data.unExperience = 100000;
  meta.data.roles[0].giftNumber = 5;
  meta.data.roles[1].giftNumber = 5;
  meta.save();
  const tab = document.getElementById('bd-tab-ssr');
  tab.click();
  await new Promise((r) => setTimeout(r, 60));
  const before = document.getElementById('bd-name').textContent;
  document.getElementById('bd-gift-open').click();
  await new Promise((r) => setTimeout(r, 80));
  const card = document.querySelector('#bd-gifts .talent-card');
  if (card) card.click();
  await new Promise((r) => setTimeout(r, 60));
  return {
    name: before,
    srGift: meta.data.roles[0].giftNumber,
    ssrGift: meta.data.roles[1].giftNumber,
    count: document.getElementById('bd-gift-count').textContent,
  };
});
console.log('SSR 页签送礼:', JSON.stringify(ssrTab));

await browser.close();

const ok =
  afterUp.level > before.level &&
  afterUp.attribute > 0 &&
  afterPoint.powerAtt > before.powerAtt &&
  afterReset.attribute > afterPoint.attribute &&
  typeof afterReset.unUsedTime === 'string' && afterReset.unUsedTime.length > 0 &&
  (bondAfter.exp !== bondBefore.exp || bondAfter.level > bondBefore.level) &&
  JSON.stringify(talentLadder.sr5) === '[89]' &&
  JSON.stringify(talentLadder.sr15) === '[89,90]' &&
  JSON.stringify(talentLadder.sr20) === '[89,90,91]' &&
  JSON.stringify(talentLadder.ssr15) === '[89,90,91,92,93]' &&
  /SR/.test(talentRow) &&
  ssrLockUi.locked && /SR/.test(ssrLockUi.name) && ssrLockUi.status.includes('未解锁') &&
  /SSR/.test(ssrTab.name) && ssrTab.srGift === 5 && ssrTab.ssrGift === 4 &&
  errors.length === 0;

console.log('\nJS 错误:', errors.length ? errors.join('\n') : '无');
console.log(ok ? 'META E2E PASS' : 'META E2E FAIL');
process.exit(ok ? 0 : 1);
