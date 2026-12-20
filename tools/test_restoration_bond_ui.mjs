import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';

/**
 * 灵魂羁绊交互专项（ADR-0074）：
 *   - OnEnable / switch_role 隐藏 talk_root，refresh 只预填不开聊天
 *   - refresh_talk：先取 talk_cycle 再 +1，显示后 hide_talk(5s) 自动隐藏
 *   - 礼物卡片：GiftDragItem 拖拽到上方 65% 屏（Unity y > 0.35*height）才触发 drop，
 *     普通 click 仍然送一次；下方拖放不送
 *
 * 用法：node tools/test_restoration_bond_ui.mjs
 */
const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const localStore = await startLocalStore({ name: 'restoration-bond-ui' });
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href + '?' + localStore.query('fast=1');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeout = 8000, step = 30) {
  const started = Date.now();
  for (;;) {
    const value = await fn().catch(() => null);
    if (value) return value;
    if (Date.now() - started > timeout) return null;
    await sleep(step);
  }
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto(PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__storageBackend === 'sqlite', { timeout: 15000 });
  await page.evaluate(() => localStorage.removeItem('isekai.meta.v1'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__storageBackend === 'sqlite', { timeout: 15000 });
  await sleep(200);

  await page.evaluate(() => {
    const M = window.Meta;
    M.load();
    M.data.unExperience = 500000;
    M.data.roles[0].level = 0;
    M.data.roles[0].exp = 0;
    M.data.roles[0].giftNumber = 5;
    M.data.roles[1].level = 0;
    M.data.roles[1].exp = 0;
    M.data.roles[1].giftNumber = 5;
    M.save();
  });

  await page.click('#btn-bond');
  const shown = await waitFor(() => page.evaluate(() => {
    const a = document.querySelector('.screen.active');
    return !!(a && a.id === 'screen-bond');
  }), 5000);
  assert.ok(shown, 'bond screen must open');
  await sleep(100);

  const talkState = () => page.evaluate(() => {
    const el = document.getElementById('bd-talk');
    return { hidden: !!el.hidden, text: el.textContent || '' };
  });
  const expectedTalk = (role, level, offset) => page.evaluate(({ role, level, offset }) => {
    const raw = window.Meta.talkFor(role, level, new Date().getDay(), offset);
    return '「' + String(raw).replace(/<[^>]+>/g, '') + '」';
  }, { role, level, offset });
  const panelState = () => page.evaluate(() => {
    const panel = document.getElementById('bd-gift-panel');
    return {
      hidden: !!panel.hidden,
      title: (document.getElementById('bd-gift-title') || {}).textContent || '',
      count: (document.getElementById('bd-gift-count') || {}).textContent || '',
      cards: document.querySelectorAll('#bd-gifts .gift-card').length,
      locked: document.body.classList.contains('gift-panel-open'),
    };
  });

  /* 1. 进入页面：talk_root 隐藏，refresh 已把文本预填为 day_offset=0 */
  let talk = await talkState();
  assert.equal(talk.hidden, true, 'talk_root hidden on OnEnable');
  assert.ok(talk.text.length > 0, 'refresh prefilled talk_text before showing');
  let panel = await panelState();
  assert.equal(panel.hidden, true, 'gift_panel hidden on OnEnable');
  assert.match(panel.title, /点选礼物.*拖到/, 'gift prompt introduces both input paths');
  assert.equal(panel.count, '礼物次数：5/10', 'gift count is prefilled while hidden');
  assert.equal(panel.cards, 0, 'gift grid is built on open, not on entering the page');

  /* 2. 点聊天：先取 talk_cycle=0 显示，再自增；第二次点击用 1 */
  await page.click('#bd-talk-btn');
  await sleep(20);
  talk = await talkState();
  assert.equal(talk.hidden, false, 'talk_root shown after clicking chat');
  assert.equal(talk.text, await expectedTalk(0, 0, 0), 'first click uses talk_cycle=0');

  await page.click('#bd-talk-btn');
  await sleep(20);
  talk = await talkState();
  assert.equal(talk.hidden, false, 'second click keeps talk_root visible');
  assert.equal(talk.text, await expectedTalk(0, 0, 1), 'second click uses talk_cycle=1');

  await sleep(180);
  talk = await talkState();
  assert.equal(talk.hidden, true, 'hide_talk hides talk_root after the fast 5s window');

  /* 3. 切 SSR：switch_role 隐藏 talk_root 并把 talk_cycle 清 0 */
  await page.evaluate(() => {
    const M = window.Meta;
    M.data.roles[0].level = 5; // unlock SSR
    M.save();
  });
  await page.click('#bd-tab-ssr');
  await sleep(30);
  talk = await talkState();
  assert.equal(talk.hidden, true, 'switch_role hides talk_root');
  const ssrName = await page.evaluate(() => document.getElementById('bd-name').textContent);
  assert.ok(/SSR/.test(ssrName), 'SSR tab switched: ' + ssrName);

  await page.click('#bd-talk-btn');
  await sleep(20);
  talk = await talkState();
  assert.equal(talk.text, await expectedTalk(1, 0, 0), 'switch_role resets talk_cycle to 0');
  await sleep(160);
  assert.equal((await talkState()).hidden, true, 'SSR talk hides again');

  /* 4. 礼物面板：GiftButton 打开，重建 7×2 网格；面板整体位于 65% drop 线以下 */
  await page.click('#bd-gift-open');
  await sleep(80);
  panel = await panelState();
  assert.equal(panel.hidden, false, 'GiftButton opens the gift panel');
  assert.match(panel.title, /点选礼物.*拖到/, 'gift prompt stays visible after use');
  assert.equal(panel.count, '礼物次数：5/10', 'gift count shown in the panel');
  assert.equal(panel.cards, await page.evaluate(() => window.Meta.GIFTS.length), 'open_gift_panel rebuilds the grid');
  assert.equal(panel.locked, true, 'background scroll is locked while the panel is open');
  const layout = await page.evaluate(() => {
    const sheet = document.querySelector('.bond-gift-sheet').getBoundingClientRect();
    const grid = document.getElementById('bd-gifts');
    return {
      sheetTop: sheet.top,
      viewportH: window.innerHeight,
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length,
      htmlOverflow: getComputedStyle(document.documentElement).overflow,
    };
  });
  assert.ok(layout.sheetTop >= layout.viewportH * 0.65 - 1, 'gift sheet stays below the 65% drop line');
  assert.equal(layout.columns, 7, 'original 7-column gift grid');
  assert.equal(layout.htmlOverflow, 'hidden', 'html scroll lock while the panel is open');

  /* 5. 礼物拖拽：从卡片拖到屏幕上方 65% 区（Unity y > 0.35*height）才送 */
  const firstCard = () => page.evaluate(() => {
    const c = document.querySelector('#bd-gifts .gift-card');
    const r = c.getBoundingClientRect();
    return {
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
      id: c.dataset.giftId,
      name: c.dataset.giftName,
    };
  });
  let card = await firstCard();
  const beforeDrag = await page.evaluate(() => window.Meta.data.roles[1].giftNumber);

  await page.mouse.move(card.x, card.y);
  await page.mouse.down();
  await page.mouse.move(card.x, 80, { steps: 6 });
  const ghostDuring = await page.evaluate(() => {
    const g = document.querySelector('.gift-drag-ghost');
    return g ? { text: g.textContent || '', armed: g.classList.contains('is-armed') } : null;
  });
  assert.ok(ghostDuring, 'GiftDragItem ghost appears while dragging');
  assert.equal(ghostDuring.armed, true, 'top 65% is the armed drop zone');
  assert.ok(ghostDuring.text.includes(card.name), 'ghost carries gift name');
  await page.mouse.up();
  await sleep(140);

  assert.equal(await page.evaluate(() => window.Meta.data.roles[1].giftNumber), beforeDrag - 1,
    'drop in top zone calls send_gift exactly once');
  assert.equal(await page.evaluate(() => (document.getElementById('bd-gift-count') || {}).textContent || ''),
    '礼物次数：4/10', 'gift panel count updates after send_gift');
  assert.equal(await page.evaluate(() => !!document.querySelector('.gift-drag-ghost')), false,
    'ghost removed on drag end');
  assert.equal(await page.evaluate(() => !!document.querySelector('.gift-card.is-dragging')), false,
    'is-dragging removed on drag end');
  const statuses = await page.evaluate(() => ({
    main: (document.getElementById('bd-status') || {}).textContent || '',
    gift: (document.getElementById('bd-gift-status') || {}).textContent || '',
  }));
  assert.ok(/好感/.test(statuses.main), 'send_gift main status displayed: ' + statuses.main);
  assert.ok(/好感/.test(statuses.gift), 'send_gift panel status displayed: ' + statuses.gift);
  assert.equal((await panelState()).hidden, false, 'successful gift keeps the panel open');

  /* 6. 拖到屏幕下方：不处于 drop 区，不送礼 */
  const beforeBottom = await page.evaluate(() => window.Meta.data.roles[1].giftNumber);
  card = await firstCard();
  await page.mouse.move(card.x, card.y);
  await page.mouse.down();
  await page.mouse.move(12, 880, { steps: 6 });
  const bottomGhost = await page.evaluate(() => {
    const g = document.querySelector('.gift-drag-ghost');
    return g ? g.classList.contains('is-armed') : null;
  });
  assert.equal(bottomGhost, false, 'bottom area is outside the drop zone');
  await page.mouse.up();
  await sleep(140);
  assert.equal(await page.evaluate(() => window.Meta.data.roles[1].giftNumber), beforeBottom,
    'drop outside the top zone does not send');

  /* 7. 普通 click 仍然送一次（原版 add_gift_cell 同时绑 Button.onClick 和 GiftDragItem.on_drop） */
  const clickCard = await page.$('#bd-gifts .gift-card');
  await clickCard.click();
  await sleep(140);
  assert.equal(await page.evaluate(() => window.Meta.data.roles[1].giftNumber), beforeBottom - 1,
    'plain click still sends a gift');
  assert.equal(await page.evaluate(() => (document.getElementById('bd-gift-count') || {}).textContent || ''),
    '礼物次数：3/10', 'gift panel count updates after the click path too');

  /* 8. 关闭：× / 背景层 / Escape，都释放滚动锁 */
  await page.click('#bd-gift-close');
  await sleep(80);
  panel = await panelState();
  assert.equal(panel.hidden, true, '× closes the gift panel');
  assert.equal(panel.locked, false, '× releases the background scroll lock');

  await page.click('#bd-gift-open');
  await sleep(60);
  await page.mouse.click(12, 12);
  await sleep(80);
  assert.equal((await panelState()).hidden, true, 'clicking the backdrop closes the gift panel');

  await page.click('#bd-gift-open');
  await sleep(60);
  await page.keyboard.press('Escape');
  await sleep(80);
  assert.equal((await panelState()).hidden, true, 'Escape closes the gift panel');

  /* 9. 网页适配：打开时滚到角色处并锁定滚动，关闭后恢复原滚动位置 */
  await page.evaluate(() => window.scrollTo(0, 20));
  const scrollBeforeOpen = await page.evaluate(() => window.scrollY);
  await page.evaluate(() => document.getElementById('bd-gift-open').click());
  await sleep(60);
  assert.equal(await page.evaluate(() => window.scrollY), 0, 'opening scrolls the character into view');
  await page.click('#bd-gift-close');
  await sleep(80);
  assert.equal(await page.evaluate(() => window.scrollY), scrollBeforeOpen, 'closing restores the previous scroll');

  assert.deepEqual(errors, [], 'no console/page errors');
  console.log('RESTORATION BOND UI TEST PASS');
} finally {
  await browser.close();
}
