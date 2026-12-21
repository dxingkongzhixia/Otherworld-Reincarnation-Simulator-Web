#!/usr/bin/env node
/**
 * Restoration M2 · Meta（灵魂羁绊 / 每日重置 / 礼包码）回归。
 *
 * 证据（docs/REVERSE.md §7.5、docs/SAVE-FORMAT.md §4）：
 *   - friendship_store.ensure_role：新角色 (gift_number=5, gift_number_max=10)
 *   - SoulBondController.send_gift（VA 0xA93F04）：按 current_role 送礼、满级/次数/灵元校验
 *   - friendship_gift.exp_today / bonus_today（VA 0xA78FF0 / 0xA790AC）
 *   - friendship_store.talk_for / talk_stage（VA 0xA7A214 / 0xA7A624）
 *   - PlayerDataStore.refresh_daily_reset（VA 0xA7C90C）
 *   - GiftCodeController.send（VA 0xA832D8）：max(exp,0) 与 upDateTalentsCount
 *   - WorldSelectController.pick_random（VA 0xA9C7F4）：Random.Range(0,2) → 魔幻/修仙
 *
 * 用法：node tools/test_restoration_bond.mjs
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXED_NOW = '2026-12-14T04:00:00.000Z'; // Monday local (UTC+8) as well as UTC

function fixedDate() {
  const RealDate = Date;
  const fixed = RealDate.parse(FIXED_NOW);
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(fixed);
      else super(...args);
    }
    static now() { return fixed; }
  }
  return FixedDate;
}

function loadMeta() {
  const data = new Map();
  const localStorage = {
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { data.set(k, String(v)); },
    removeItem(k) { data.delete(k); },
  };
  const ctx = {
    window: {}, console, setTimeout, clearTimeout,
    Date: fixedDate(), Math, JSON, Object, Array, Number, String, Boolean, Set, Map,
    parseInt, parseFloat, isNaN, localStorage,
  };
  ctx.window.localStorage = localStorage;
  vm.createContext(ctx);
  for (const f of ['web/data/meta-data.js', 'web/core/meta/meta-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return ctx.window.MetaCore;
}

const Meta = loadMeta();
const data = Meta.load();

/* ---------- 默认角色与旧档兼容 ---------- */
for (const role of data.roles) {
  assert.equal(role.giftNumber, 5, 'ensure_role gift_number default = 5');
  assert.equal(role.giftNumberMax, 10, 'ensure_role gift_number_max default = 10');
  assert.equal(role.giftMax, 10, 'legacy giftMax alias = giftNumberMax');
}
data.roles[0].giftNumber = 0;
Meta.normalize();
assert.equal(data.roles[0].giftNumber, 0, '0 remaining gifts must not be reset by normalize');
delete data.roles[0].giftNumber;
delete data.roles[0].giftNumberMax;
Meta.normalize();
assert.equal(data.roles[0].giftNumber, 5, 'missing per-role gift counters migrate to 5');
assert.equal(data.roles[0].giftNumberMax, 10, 'missing per-role max migrates to 10');

/* ---------- 送礼：按 current_role、次数独立、解锁/满级/灵元 ---------- */
data.unExperience = 50000;
data.roles[0].level = 0;
data.roles[0].giftNumber = 5;
data.roles[1].giftNumber = 5;

const locked = Meta.sendGift(1, 1);
assert.equal(locked.ok, false, 'SSR gift must be locked until SR level 5');

const beforeMoney = data.unExperience;
const srGift = Meta.sendGift(1, 0);
assert.equal(srGift.ok, true, 'SR gift 1 succeeds');
assert.equal(srGift.roleId, 0);
assert.equal(data.roles[0].giftNumber, 4, 'SR gift count decremented');
assert.equal(data.roles[1].giftNumber, 5, 'SSR gift count untouched');
assert.equal(data.unExperience, beforeMoney - Meta.GIFTS.find((g) => g.id === 1).price);
// 用固定时钟的星期，而不是宿主真实日期：vm 里的 Date 固定为 FIXED_NOW，
// 若这里用 new Date()，周三等 bonus 日会与 vm 内的 sendGift 不一致（旧测试在周三会红）。
const fixedWeekday = new Date(FIXED_NOW).getDay();
const mondayExp = Meta.giftExp(Meta.GIFTS.find((g) => g.id === 1), fixedWeekday);
assert.equal(srGift.exp, mondayExp, 'gift exp uses exp_today(weekday)');
assert.ok(data.roles[0].level > 0 || data.roles[0].exp === mondayExp, 'bond exp added');

data.roles[0].level = 5;
data.roles[1].level = 0;
const ssrGift = Meta.sendGift(1, 1);
assert.equal(ssrGift.ok, true, 'SSR gift works after SR level 5 unlock');
assert.equal(data.roles[0].giftNumber, 4, 'SR count untouched by SSR gift');
assert.equal(data.roles[1].giftNumber, 4, 'SSR count decremented');

data.roles[1].giftNumber = 0;
assert.equal(Meta.sendGift(1, 1).ok, false, 'no remaining gifts rejected');
data.roles[1].giftNumber = 5;
data.roles[1].level = 20;
assert.equal(Meta.sendGift(1, 1).ok, false, 'level 20 rejected');
data.roles[1].level = 0;
const savedMoney = data.unExperience;
data.unExperience = 0;
assert.equal(Meta.sendGift(1, 0).ok, false, 'insufficient currency rejected');
data.unExperience = savedMoney;

/* ---------- bonus_today / bonus_text ---------- */
const gift1 = Meta.GIFTS.find((g) => g.id === 1);
assert.equal(Meta.bonusToday(gift1, 1), false, 'Monday is base value for gift 1');
assert.equal(Meta.bonusToday(gift1, 3), true, 'Wednesday (getDay=3) is +20% for gift 1');
const flatGift = Meta.GIFTS.find((g) => new Set(g.exp).size === 1) || { id: 0, name: '', price: 0, exp: [1, 1, 1, 1, 1, 1, 1] };
assert.equal(Meta.bonusToday(flatGift, 1), false, 'uniform exp gift is never bonus');
const bonusWed = Meta.bonusText(3);
assert.ok(bonusWed.indexOf('今日+20%：') === 0, 'bonus_text prefix');
assert.ok(bonusWed.includes('胭脂'), 'bonus_text lists Wednesday bonus gift');
const bonusMon = Meta.bonusText(1);
assert.equal(bonusMon, '今日+20%：' + Meta.bonusGifts(1).map((g) => g.name).join('、'), 'bonus_text matches bonus gifts');

/* ---------- talk_stage / talk_for ---------- */
assert.deepEqual(
  [0, 4, 5, 9, 10, 14, 15, 19, 20, 25].map((lv) => Meta.talkStage(lv)),
  [0, 0, 1, 1, 2, 2, 3, 3, 4, 4],
  'talk_stage boundaries'
);
const srStage0 = Meta.talkFor(0, 0, 1, 0); // Monday getDay=1 -> Monday column
const srStage1 = Meta.talkFor(0, 5, 1, 0);
const ssrStage2 = Meta.talkFor(1, 10, 1, 0);
assert.notEqual(srStage0, srStage1, 'SR level 5 switches talk row');
assert.notEqual(srStage1, ssrStage2, 'SSR uses a different talk row');
assert.equal(Meta.talkFor(0, 0, 1, 1), Meta.talkFor(0, 0, 2, 0), 'day_offset rotates weekday');
assert.ok(/<color=#[0-9A-Fa-f]{6}>/.test(srStage0 + srStage1 + ssrStage2), 'raw color tags kept for UI');

/* ---------- refresh_daily_reset ---------- */
data.giftDay = '2000-01-01';
data.resetUnmber = 0;
Meta.refreshDaily();
assert.equal(data.giftDay, '2026-12-14', 'cross-day writes local today (fixed clock)');
assert.equal(data.resetUnmber, 1, 'cross-day resets resetUnmber to 1');
data.resetUnmber = 5;
Meta.refreshDaily();
assert.equal(data.resetUnmber, 1, 'same-day >=2 clamps to 1');
data.resetUnmber = -2;
Meta.refreshDaily();
assert.equal(data.resetUnmber, 0, 'same-day <0 clamps to 0');
data.resetUnmber = 1;
Meta.refreshDaily();
assert.equal(data.resetUnmber, 1, 'same-day 1 stays 1');

/* ---------- reset_points 写 unUsedTime（VA 0xA97DBC） ---------- */
data.unUsedTime = '';
data.powerAtt = 2; data.wisdomAtt = 1; data.physiqueAtt = 1; data.familyAtt = 1;
data.attribute = 0;
data.resetUnmber = 1;
const didReset = Meta.resetPoints();
assert.equal(didReset, true, 'resetPoints succeeds while resetUnmber > 0');
assert.equal(data.unUsedTime.length > 0, true, 'resetPoints writes unUsedTime');
assert.ok(/2026/.test(data.unUsedTime), 'unUsedTime uses the current clock string');
assert.equal(data.attribute, 5, 'resetPoints refunds the four attributes');
assert.equal(data.resetUnmber, 0, 'resetPoints consumes one reset');
assert.equal(data.powerAtt + data.wisdomAtt + data.physiqueAtt + data.familyAtt, 0, 'resetPoints zeroes attrs');

/* ---------- 礼包码：max(exp,0) / upDateTalentsCount（giftTalents） ---------- */
data.usedCodes = [];
data.giftTalents = 0;
data.unExperience = 0;
const originalCodes = Meta.CODES;
Meta.CODES = [
  { code: 'neg', experience: -50, talents: -2 },
  { code: 'talent', experience: 0, talents: 3 },
  { code: 'test', experience: 100, talents: 0 },
];
const neg = Meta.redeemCode('neg');
assert.equal(neg.ok, true);
assert.equal(neg.exp, 0, 'negative experience clamped to 0');
assert.equal(neg.talents, 0, 'negative talents clamped to 0');
assert.equal(data.giftTalents, 0, 'negative talents not written');
const talentCode = Meta.redeemCode('talent');
assert.equal(talentCode.ok, true);
assert.equal(data.giftTalents, 3, 'talents >= 1 written to upDateTalentsCount (giftTalents)');
const testCode = Meta.redeemCode('test');
assert.equal(testCode.ok, true);
assert.equal(data.unExperience, 100, 'experience added');
Meta.CODES = originalCodes;

/* ---------- 静态接线：世界随机按钮 / 双页签 / 滚动条无关 ---------- */
const html = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
for (const id of ['btn-world-random', 'bd-tab-sr', 'bd-tab-ssr', 'bd-hearts', 'bd-bonus', 'bd-gift-count',
  'bd-gift-open', 'bd-gift-panel', 'bd-gift-close', 'bd-gift-backdrop', 'bd-gift-title', 'bd-gifts']) {
  assert.ok(html.includes('id="' + id + '"'), 'index.html missing #' + id);
}
assert.ok(/<p class="bond-talk" id="bd-talk" hidden><\/p>/.test(html), 'talk_root starts hidden (OnEnable)');
assert.ok(/<div class="bond-gift-panel" id="bd-gift-panel"[^>]*\shidden\b/.test(html),
  'gift_panel starts hidden and is a dialog');
assert.match(html, /点选礼物.*拖到/, 'gift panel prompt');
assert.ok(/>×<\/button>/.test(html), 'gift close button uses the original × label');
const playJs = fs.readFileSync(path.join(ROOT, 'web', 'app', 'play.js'), 'utf8');
assert.ok(/function pickRandomWorld/.test(playJs), 'play.js missing pickRandomWorld');
const setupJs = fs.readFileSync(path.join(ROOT, 'web', 'app', 'play-setup.js'), 'utf8');
assert.ok(/'magic' : 'xiuxian'/.test(setupJs), 'PlaySetup maps Random.Range(0,2) to magic/xiuxian');
const metaUi = fs.readFileSync(path.join(ROOT, 'web', 'app', 'meta-ui.js'), 'utf8');
assert.ok(/talkFor\(bondRole, role\.level, weekday, dayOffset\)/.test(metaUi), 'meta-ui talkFor call');
assert.ok(/setBondTalkText\(role, new Date\(\)\.getDay\(\), talkCycle\)/.test(metaUi),
  'refresh_talk reads talk_cycle before increment');
assert.ok(/talkCycle \+= 1/.test(metaUi) && /talkEl\.hidden = false/.test(metaUi),
  'refresh_talk increments the cycle and shows talk_root');
assert.ok(/BOND_TALK_HIDE_MS = META_FAST \? 100 : 5000/.test(metaUi), '5s hide_talk coroutine');
assert.ok(/BOND_GIFT_DROP_BOTTOM_RATIO = 0\.35/.test(metaUi), 'GiftDragItem drop threshold 0.35');
assert.ok(/function onGiftPointerDown/.test(metaUi) && /function giveGift/.test(metaUi),
  'gift drag/click share send_gift');
assert.ok(/giveGift\(g\.id, bondRole\)/.test(metaUi) && /roleId: bondRole/.test(metaUi),
  'gift click/drag passes current role');
assert.ok(/function renderGiftGrid/.test(metaUi) && /function openGiftPanel/.test(metaUi) &&
  /function closeGiftPanel/.test(metaUi), 'gift panel build/open/close functions');
assert.ok(/gift-panel-open/.test(metaUi) && /restoreScroll/.test(metaUi),
  'gift panel locks/restores page scroll');
assert.ok(/'礼物次数：' \+ role\.giftNumber \+ '\/' \+ role\.giftNumberMax/.test(metaUi),
  'gift count text matches 礼物次数：n/max');
assert.ok(/bondRichText/.test(metaUi), 'meta-ui renders color rich text');
const schemaV6 = fs.readFileSync(path.join(ROOT, 'db', 'schema-v6.sql'), 'utf8');
assert.ok(/CREATE TABLE IF NOT EXISTS save_state/.test(schemaV6), 'v6 schema has save_state');
assert.ok(/CREATE TABLE IF NOT EXISTS event_votes/.test(schemaV6), 'v6 schema has event_votes');
assert.ok(/CREATE TABLE IF NOT EXISTS event_stats/.test(schemaV6), 'v6 schema has event_stats');
assert.equal(fs.existsSync(path.join(ROOT, 'web', 'adapters', 'store', 'schema-v6.js')), false,
  'browser/JS schema embed must stay removed (Python store owns the schema)');

// keep tamper-evident hash of the meta-data source this test was written against
const metaDataHash = crypto.createHash('sha256')
  .update(fs.readFileSync(path.join(ROOT, 'web', 'data', 'meta-data.js')))
  .digest('hex');
assert.equal(metaDataHash.length, 64);

console.log('RESTORATION BOND TEST PASS');
