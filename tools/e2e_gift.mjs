import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';
/**
 * 礼包码端到端测试。
 * 用法： node tools/e2e_gift.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const localStore = await startLocalStore({ name: 'e2e-gift' });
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
const exp = () => page.evaluate(() => window.Meta.data.unExperience);
const msg = () => page.$eval('#gift-result', (el) => el.textContent).catch(() => '');

async function redeem(code) {
  // 中文无法用 page.type（只发 ASCII 键事件），直接设 value 再触发 input
  await page.$eval('#gift-input', (el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, code);
  await page.click('#btn-gift-send');
  await wait(120);
  return { text: await msg(), exp: await exp() };
}

await page.goto(PAGE, { waitUntil: 'load' });
await page.evaluate(() => localStorage.removeItem('isekai.meta.v1'));
await page.reload({ waitUntil: 'load' });
await wait(300);

await page.click('#btn-giftcode');
await wait(150);
console.log('礼包界面:', await active());

const base = await exp();
const r1 = await redeem('test');
console.log('test     ->', r1.text, '| 经验', base, '→', r1.exp);
const r2 = await redeem('TEST');
console.log('重复兑换 ->', r2.text);
const r3 = await redeem('白洛竹一米五');
console.log('白洛竹一米五 ->', r3.text, '| 经验', r2.exp, '→', r3.exp);
const r4 = await redeem('不存在的码');
console.log('无效码   ->', r4.text);
await page.screenshot({ path: path.join(shotDir, '08-giftcode.png') });

await browser.close();

const ok =
  r1.text.includes('经验 +100') && r1.exp === base + 100 &&
  r2.text.includes('已使用') &&
  r3.text.includes('经验 +1000000') && r3.exp === r1.exp + 1000000 &&
  r4.text.includes('不存在') &&
  errors.length === 0;

console.log('\nJS 错误:', errors.length ? errors.join('\n') : '无');
console.log(ok ? 'GIFT E2E PASS' : 'GIFT E2E FAIL');
process.exit(ok ? 0 : 1);
