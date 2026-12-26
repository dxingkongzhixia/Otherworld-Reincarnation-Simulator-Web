import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';
/**
 * M4: 原版音频触发点对齐（ADR-0079）。
 *
 * 原版 AudioManager 的调用点很少（反汇编直连 BL 扫描）：
 *   - GameFlow.apply_state：State==5 Playing 才 play_world，其余 play_menu
 *   - MenuController.Run：主菜单 6 个 action 统一 click（含 Sound/AgeTips）
 *   - LoadingPage：play_sfx("LaadingAuido")
 *   - SoulBondController：switch_role/refresh_talk/open_gift_panel/send_gift/
 *     toggle_heart_tip click；close_page/close_gift_panel back；send_gift 升级 level_up
 *   - PlayingController.show_end：back
 * 其余按钮（世界/属性/天赋/强化/礼包码等）原版无显式音效调用；
 * 本测试用页面内 AudioGame spy 验证实际触发集合与 BGM 切换时机。
 *
 * 用法：node tools/test_restoration_audio_triggers.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const BASE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href;
const localStore = await startLocalStore({ name: 'restoration-audio-triggers' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 源码级锚点（死亡/加载音效不在本测试的短路径里，但必须保持接线）
const uiSrc = fs.readFileSync(path.join(PROJECT, 'web', 'app', 'ui.js'), 'utf8');
const metaSrc = fs.readFileSync(path.join(PROJECT, 'web', 'app', 'meta-ui.js'), 'utf8');
const deathSrc = fs.readFileSync(path.join(PROJECT, 'web', 'app', 'play-death.js'), 'utf8');
assert.match(uiSrc, /SFX\.sfx\('loading'\)/, 'LoadingPage plays LaadingAuido');
assert.match(deathSrc, /sfx\('back'\);[\s\S]{0,160}show\('death'\);/, 'show_end plays back before death view');
assert.match(metaSrc, /r\.ok && r\.ups >= 1[\s\S]{0,120}sfx\('upgrade'\)/, 'bond level-up plays UpAudio');

async function installSpy(page) {
  await page.evaluate(() => {
    // 先解锁（会触发 unlock 内的 wanted BGM 补播），再安装 spy，避免把补播算进用户点击。
    if (window.GameAudio && !window.GameAudio.status.unlocked) window.GameAudio.unlock();
    window.__audioLog = [];
    if (window.GameAudio.__spied) return;
    window.GameAudio.bgm = function (key) {
      window.__audioLog.push({ type: 'bgm', key });
    };
    window.GameAudio.sfx = function (key) {
      window.__audioLog.push({ type: 'sfx', key });
    };
    window.GameAudio.__spied = true;
  });
}

async function takeLog(page) {
  return page.evaluate(() => {
    const out = window.__audioLog.slice();
    window.__audioLog.length = 0;
    return out;
  });
}

async function clickAndLog(page, selector) {
  await page.click(selector);
  await sleep(60);
  return takeLog(page);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '?' + localStore.query('intro=0&fast=1'), { waitUntil: 'load' });
  await page.waitForFunction(() => window.GameAudio && window.Meta && window.Store, { timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('.screen.active')?.id === 'screen-home', { timeout: 5000 });
  await page.waitForFunction(() => document.documentElement.classList.contains('ui-art-ready'), { timeout: 15000 });
  const fontState = await page.evaluate(() => ({
    loaded: !!(document.fonts && document.fonts.check('16px "Isekai PingFang"')),
    family: getComputedStyle(document.body).fontFamily,
  }));
  assert.equal(fontState.loaded, true, 'Isekai PingFang (pingfang_bold.ttf) loaded: ' + JSON.stringify(fontState));
  assert.match(fontState.family, /Isekai PingFang/, 'art mode applies original font family');
  await sleep(200);
  await installSpy(page);
  await takeLog(page);

  // ---- 适龄提示入口/弹层已移除（ADR-0085）：主页不再有 12+ 按钮 ----
  assert.equal(await page.$('#btn-age-tips'), null, 'age-tips entry removed from home');

  // ---- 灵魂强化：菜单进入 click；升级/重置/返回无音效（原版无 AudioManager 调用） ----
  assert.deepEqual(await clickAndLog(page, '#btn-strengthen'),
    [{ type: 'sfx', key: 'ui' }, { type: 'bgm', key: 'home' }],
    'Strengthen menu button plays click + keeps menu BGM');
  assert.deepEqual(await clickAndLog(page, '#btn-upgrade'), [], 'strengthen upgrade has no click/level_up sound');
  assert.deepEqual(await clickAndLog(page, '#btn-st-reset'), [], 'strengthen reset has no sound');
  assert.deepEqual(await clickAndLog(page, '#btn-st-back'),
    [{ type: 'bgm', key: 'home' }], 'strengthen back has no back sound');

  // ---- 灵魂羁绊：菜单 click；合法切页签 click、锁定 SSR 无音效；聊天/开礼物面板 click；关面板/返回 back ----
  assert.deepEqual(await clickAndLog(page, '#btn-bond'),
    [{ type: 'sfx', key: 'ui' }, { type: 'bgm', key: 'home' }],
    'Bond menu button plays click + keeps menu BGM');
  assert.deepEqual(await clickAndLog(page, '.bond-tab[data-role="1"]'), [],
    'locked SSR tab returns before AudioManager.click');
  assert.deepEqual(await clickAndLog(page, '.bond-tab[data-role="0"]'),
    [{ type: 'sfx', key: 'ui' }], 'valid switch_role plays click');
  const readHeartTips = () => page.evaluate(() =>
    Array.from(document.querySelectorAll('#bd-heart-tips .bond-heart-tip')).map((el) => ({
      hidden: el.hidden,
      text: el.textContent,
    })));
  assert.deepEqual(await readHeartTips(), [
    { hidden: true, text: 'Lv.5 修为+3' },
    { hidden: true, text: 'Lv.15 修为+5' },
    { hidden: true, text: 'Lv.20 修为+8' },
  ], 'SR milestone labels built and hidden initially');
  assert.deepEqual(await clickAndLog(page, '.bond-heart[data-index="0"]'),
    [{ type: 'sfx', key: 'ui' }], 'toggle_heart_tip plays click');
  assert.deepEqual(await readHeartTips(), [
    { hidden: false, text: 'Lv.5 修为+3' },
    { hidden: true, text: 'Lv.15 修为+5' },
    { hidden: true, text: 'Lv.20 修为+8' },
  ], 'clicking heart shows its milestone label');
  assert.equal(await page.$eval('.bond-heart[data-index="0"]', (el) => el.getAttribute('aria-pressed')), 'true');
  assert.deepEqual(await clickAndLog(page, '.bond-heart[data-index="0"]'),
    [{ type: 'sfx', key: 'ui' }], 'clicking same heart still plays click then hides tip');
  assert.deepEqual(await readHeartTips(), [
    { hidden: true, text: 'Lv.5 修为+3' },
    { hidden: true, text: 'Lv.15 修为+5' },
    { hidden: true, text: 'Lv.20 修为+8' },
  ], 'clicking same heart toggles tip off (-1)');
  await clickAndLog(page, '.bond-heart[data-index="1"]');
  assert.deepEqual((await readHeartTips())[1], { hidden: false, text: 'Lv.15 修为+5' },
    'second heart switches visible milestone label');
  assert.deepEqual(await clickAndLog(page, '.bond-tab[data-role="0"]'),
    [{ type: 'sfx', key: 'ui' }], 'switch_role plays click and resets heart_tip');
  assert.deepEqual((await readHeartTips()).map((t) => t.hidden), [true, true, true],
    'switch_role hides all milestone labels');

  // SSR 解锁后页签与里程碑文案：Lv.5/15 羁绊天赋、Lv.20 羁绊满
  await page.evaluate(() => { window.Meta.data.roles[0].level = 5; });
  assert.deepEqual(await clickAndLog(page, '.bond-tab[data-role="1"]'),
    [{ type: 'sfx', key: 'ui' }], 'unlocked SSR switch_role plays click');
  assert.deepEqual(await readHeartTips(), [
    { hidden: true, text: 'Lv.5 羁绊天赋' },
    { hidden: true, text: 'Lv.15 羁绊天赋' },
    { hidden: true, text: 'Lv.20 羁绊满' },
  ], 'SSR milestone labels match update_milestones');
  assert.deepEqual(await clickAndLog(page, '.bond-heart[data-index="2"]'),
    [{ type: 'sfx', key: 'ui' }], 'SSR heart click plays click');
  assert.deepEqual((await readHeartTips())[2], { hidden: false, text: 'Lv.20 羁绊满' },
    'SSR Lv.20 heart shows 羁绊满 label');
  await page.evaluate(() => { window.Meta.data.roles[0].level = 0; });
  assert.deepEqual(await clickAndLog(page, '.bond-tab[data-role="0"]'),
    [{ type: 'sfx', key: 'ui' }], 'switch back to SR resets heart tip and plays click');
  assert.deepEqual(await clickAndLog(page, '#bd-talk-btn'),
    [{ type: 'sfx', key: 'ui' }], 'refresh_talk plays click');
  assert.deepEqual(await clickAndLog(page, '#bd-gift-open'),
    [{ type: 'sfx', key: 'ui' }], 'open_gift_panel plays click');
  assert.deepEqual(await clickAndLog(page, '#bd-gift-close'),
    [{ type: 'sfx', key: 'back' }], 'close_gift_panel plays back');
  assert.deepEqual(await clickAndLog(page, '#btn-bd-back'),
    [{ type: 'sfx', key: 'back' }, { type: 'bgm', key: 'home' }],
    'SoulBondController.close_page plays back once');

  // ---- 礼包码：主菜单入口 click；兑换/返回无音效 ----
  assert.deepEqual(await clickAndLog(page, '#btn-giftcode'),
    [{ type: 'sfx', key: 'ui' }, { type: 'bgm', key: 'home' }],
    'Gift menu button plays click + keeps menu BGM');
  assert.deepEqual(await clickAndLog(page, '#btn-gift-send'), [],
    'GiftCodeController.send has no backend audio call');
  assert.deepEqual(await clickAndLog(page, '#btn-gift-back'),
    [{ type: 'bgm', key: 'home' }], 'Gift page close has no back sound');

  // ---- GameFlow 状态：世界/天赋/属性仍主菜单 BGM，仅进入 Playing 才切世界 BGM ----
  assert.deepEqual(await clickAndLog(page, '#btn-enter'),
    [{ type: 'sfx', key: 'ui' }, { type: 'bgm', key: 'home' }],
    'Menu EnterGame plays click then State=2 menu BGM');
  assert.deepEqual(await clickAndLog(page, '[data-back="home"]'),
    [{ type: 'bgm', key: 'home' }], 'WorldSelect back has no click/back sound');
  await clickAndLog(page, '#btn-enter');
  assert.deepEqual(await clickAndLog(page, '.world-card[data-world="magic"]'),
    [{ type: 'bgm', key: 'home' }], 'WorldSelect calls SetState(3 Talent) -> play_menu, no click sound');
  assert.deepEqual(await clickAndLog(page, '#btn-talent-reroll'),
    [], 'talent reroll has no sound');
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(await clickAndLog(page, '#talent-list .talent-card:not(.selected)'), [],
      'talent selection has no sound');
  }
  assert.deepEqual(await clickAndLog(page, '#btn-talent-submit'),
    [{ type: 'bgm', key: 'home' }], 'Talent submit SetState(4 Property) -> play_menu');
  assert.deepEqual(await clickAndLog(page, '#attr-list button[data-d="1"]'),
    [], 'Property +/- and random have no sound (property_up is unused in APK)');
  assert.deepEqual(await clickAndLog(page, '#btn-roll'),
    [], 'Property random has no sound');
  assert.deepEqual(await clickAndLog(page, '#btn-attrs-ok'),
    [{ type: 'bgm', key: 'magic' }],
    'Property enter_life SetState(5 Playing) -> play_world(magic)');
  assert.equal(await page.$eval('.screen.active', (el) => el.id), 'screen-play');

  // ---- send_gift（失败也先 click）与礼包按钮不额外出声 ----
  // 当前刚进入游玩；用主菜单重载回首页测试礼物点击路径（保持同一页脚本 spy 需重装）。
  await page.goto(BASE + '?' + localStore.query('intro=0&fast=1'), { waitUntil: 'load' });
  await page.waitForFunction(() => window.GameAudio && window.Meta && window.Store, { timeout: 20000 });
  await sleep(200);
  await installSpy(page);
  await takeLog(page);
  await page.click('#btn-bond');
  await sleep(80);
  await takeLog(page);
  await page.click('#bd-gift-open');
  await sleep(80);
  await takeLog(page);
  // 无灵元时 send_gift 校验失败，但原版在拿到非空 item 后已先 click。
  await page.click('#bd-gifts .gift-card');
  await sleep(80);
  assert.deepEqual(await takeLog(page), [{ type: 'sfx', key: 'ui' }],
    'send_gift plays click before validation (even on failure)');
  assert.deepEqual(await clickAndLog(page, '#bd-gift-close'),
    [{ type: 'sfx', key: 'back' }], 'close gift panel still back');

  assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
  console.log('RESTORATION AUDIO TRIGGERS TEST PASS');
} finally {
  await browser.close();
}
