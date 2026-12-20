import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';

/**
 * 游玩 UI 复原专项（ADR-0072）：PlayingController 行卡、作者面板、行内选项、
 * 三角指示、DeathAnimator 覆盖层与 end_view 分享/重生。
 *
 * 用法：node tools/test_restoration_play_ui.mjs
 */
const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const localStore = await startLocalStore({ name: 'restoration-play-ui' });
const PAGE = pathToFileURL(path.join(PROJECT, 'web', 'index.html')).href + '?' + localStore.query('fast=1');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeout = 8000, step = 40) {
  const started = Date.now();
  for (;;) {
    const value = await fn().catch(() => null);
    if (value) return value;
    if (Date.now() - started > timeout) return null;
    await sleep(step);
  }
}

function pickEvent(page, predicate) {
  return page.evaluate((predicateSource) => {
    const F = window.Isekai.F;
    const rows = window.__WORLD_XIUXIAN__.events;
    const match = new Function('row', 'F', 'return (' + predicateSource + ')(row, F)');
    for (const [id, row] of Object.entries(rows)) {
      if (match(row, F)) {
        return {
          id: Number(id),
          content: String(row[F.content] || ''),
          author: String(row[F.author] || '').trim(),
          like: String(row[F.like] || '0'),
          dislike: String(row[F.dislike] || '0'),
          yes: String(row[F.yes] || ''),
          no: String(row[F.no] || ''),
        };
      }
    }
    return null;
  }, predicate.toString());
}

function seedRun(page, ev) {
  return page.evaluate(async (event) => {
    // 先把 app 侧尚未 flush 的 run checkpoint 落盘，再覆盖 localStorage；
    // 否则随后的 reload 触发 pagehide flush，会把刚写入的 seed run 又覆盖回旧 run。
    try {
      if (window.__isekai && window.__isekai.flushCheckpoint) await window.__isekai.flushCheckpoint();
    } catch (e) { /* 旧入口/无 checkpoint 时忽略 */ }
    const run = {
      world: 'xiuxian',
      rootId: 2000001,
      seed: 42,
      save: {
        version: 1, eventId: event.id, year: 5, ended: false,
        str: 1, wit: 1, physique: 1, fam: 1, phy: 1, lick: 1, agi: 1, charm: 1,
        site: 0, profession: 0,
      },
      extras: {
        talentIds: [],
        consumed: [event.id],
        eventsPlayed: 1,
        history: [{ year: 5, id: event.id, eventId: event.id, content: event.content, delta: '' }],
      },
    };
    await window.Store.saveRun(run);
    await window.Store.flush();
  }, ev);
}

async function openResume(page) {
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__storageBackend === 'sqlite', { timeout: 15000 });
  const visible = await waitFor(() => page.evaluate(() => {
    const b = document.querySelector('#btn-resume');
    return b && !b.hidden;
  }), 6000);
  assert.ok(visible, 'seeded run must show resume button');
  await page.click('#btn-resume');
  await page.waitForFunction(() => document.querySelector('.screen.active')?.id === 'screen-play', { timeout: 5000 });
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
  await page.waitForFunction(() => document.documentElement.classList.contains('ui-art-ready'), { timeout: 20000 });

  /* 1. 行卡 + 作者面板 + 行内选项 */
  const choiceEvent = await pickEvent(page, (row, F) =>
    String(row[F.author] || '').trim() !== '' &&
    (String(row[F.yes] || '').trim() !== '' || String(row[F.no] || '').trim() !== ''));
  assert.ok(choiceEvent, 'xiuxian should have an authored event with a choice');
  await seedRun(page, choiceEvent);
  await openResume(page);

  const rowState = await waitFor(() => page.evaluate(() => {
    const row = document.querySelector('#log .event-row');
    const choices = document.getElementById('choices');
    return row ? {
      rowCount: document.querySelectorAll('#log .event-row').length,
      content: row.querySelector('.row-content')?.textContent || '',
      age: row.querySelector('.row-age')?.textContent || '',
      hasTriangle: !!row.querySelector('.row-triangle'),
      triangleInToggle: !!row.querySelector('.author-toggle .row-triangle'),
      authorToggle: !!row.querySelector('.author-toggle'),
      authorToggleLabel: row.querySelector('.author-toggle')?.getAttribute('aria-label') || '',
      choicesInRow: !!(choices && choices.closest('.event-row') === row &&
        choices.parentElement?.classList.contains('row-choice-slot')),
      choiceCount: choices ? choices.querySelectorAll('button').length : 0,
    } : null;
  }), 5000);
  assert.ok(rowState, 'event row should render');
  assert.equal(rowState.content, choiceEvent.content);
  assert.match(rowState.age, /5岁：/);
  assert.equal(rowState.hasTriangle, true, 'row should carry the triangle indicator');
  assert.equal(rowState.triangleInToggle, true, 'the row triangle itself should be the author toggle');
  assert.equal(rowState.authorToggle, true, 'authored event should expose the author toggle');
  assert.ok(rowState.authorToggleLabel, 'triangle author toggle should have an accessible label');
  assert.equal(rowState.choicesInRow, true, 'choices should render inside the current row');
  assert.ok(rowState.choiceCount >= 1);

  // Wait for SimpleBar enhancement + layout settle before measuring card-relative ratios.
  await page.waitForFunction(() => !!document.querySelector('#log .simplebar-content-wrapper'), { timeout: 5000 });
  await sleep(150);

  /* The reading layout keeps choices with the story text and leaves room for touch targets. */
  const mobileChoiceAlign = await page.evaluate(() => {
    const row = document.querySelector('#log .event-row');
    const content = row?.querySelector('.row-content');
    const choices = row && row.querySelector('.choices.in-row');
    const buttons = choices ? Array.from(choices.querySelectorAll('button')).slice(0, 2) : [];
    if (!content || !choices || buttons.length < 2) return null;
    const cr = content.getBoundingClientRect();
    const ch = choices.getBoundingClientRect();
    const b0 = buttons[0].getBoundingClientRect();
    const b1 = buttons[1].getBoundingClientRect();
    return {
      aligned: Math.abs(ch.left - cr.left) <= 1.5 && Math.abs(ch.right - cr.right) <= 1.5,
      buttonHeights: [b0.height, b1.height],
      proceedVisible: getComputedStyle(document.getElementById('btn-proceed')).visibility !== 'hidden',
    };
  });
  assert.ok(mobileChoiceAlign, 'mobile choices should exist');
  assert.ok(mobileChoiceAlign.aligned, 'mobile choices should align with the event text');
  assert.ok(mobileChoiceAlign.buttonHeights.every((height) => height >= 44),
    'each choice needs a 44px touch target: ' + JSON.stringify(mobileChoiceAlign));
  assert.equal(mobileChoiceAlign.proceedVisible, false, 'the continue button should yield to choices');

  /* Desktop wide layout: choices align with the row content column (compact gap),
     avoiding the awkward far-apart buttons of the portrait APK layout on wide cards. */
  await page.setViewport({ width: 1366, height: 768, deviceScaleFactor: 1 });
  await sleep(120);
  const desktopChoiceAlign = await page.evaluate(() => {
    const row = document.querySelector('#log .event-row');
    const content = row && row.querySelector('.row-content');
    const choices = row && row.querySelector('.choices.in-row');
    const buttons = choices ? Array.from(choices.querySelectorAll('button')).slice(0, 2) : [];
    if (!row || !content || !choices || buttons.length < 2) return null;
    const c = content.getBoundingClientRect();
    const ch = choices.getBoundingClientRect();
    const b0 = buttons[0].getBoundingClientRect();
    const b1 = buttons[1].getBoundingClientRect();
    return {
      contentLeft: c.left, contentRight: c.right,
      choicesLeft: ch.left, choicesRight: ch.right,
      buttonGap: b1.left - b0.right,
      aligned: Math.abs(ch.left - c.left) <= 1.5 && Math.abs(ch.right - c.right) <= 1.5,
    };
  });
  assert.ok(desktopChoiceAlign, 'desktop choices should exist');
  assert.ok(desktopChoiceAlign.aligned,
    'desktop choices must align with the content column: ' + JSON.stringify(desktopChoiceAlign));
  assert.ok(desktopChoiceAlign.buttonGap >= 28 && desktopChoiceAlign.buttonGap <= 52,
    'desktop choice gap should have comfortable breathing room (~41px at 1366px): ' + JSON.stringify(desktopChoiceAlign));
  await page.setViewport({ width: 480, height: 900, deviceScaleFactor: 1 });
  await sleep(120);

  /* The SimpleBar content wrapper must retain native wheel/touch scrolling in art mode. */
  const scrollSetup = await page.evaluate(() => {
    const log = document.getElementById('log');
    const row = log && log.querySelector('.event-row');
    const wrapper = log && log.querySelector('.simplebar-content-wrapper');
    if (!log || !row || !wrapper) return null;
    row.style.minHeight = '1200px';
    window.AppScrollbars.refresh(log);
    wrapper.scrollTop = 0;
    const rect = log.getBoundingClientRect();
    return {
      overflowY: getComputedStyle(wrapper).overflowY,
      touchAction: getComputedStyle(wrapper).touchAction,
      canOverflow: wrapper.scrollHeight > wrapper.clientHeight,
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  });
  assert.ok(scrollSetup, 'log scroll wrapper should exist');
  assert.equal(scrollSetup.overflowY, 'auto', 'log should allow native vertical scrolling');
  assert.equal(scrollSetup.touchAction, 'pan-y', 'log should accept vertical touch gestures');
  assert.equal(scrollSetup.canOverflow, true, 'test row should overflow the log viewport');
  await page.mouse.move(scrollSetup.x, scrollSetup.y);
  await page.mouse.wheel({ deltaY: 400 });
  await sleep(120);
  const scrolledDown = await page.$eval('#log .simplebar-content-wrapper', (el) => el.scrollTop);
  assert.ok(scrolledDown > 0, 'wheel down should scroll the life log');
  await page.mouse.wheel({ deltaY: -400 });
  await sleep(120);
  const scrolledBack = await page.$eval('#log .simplebar-content-wrapper', (el) => el.scrollTop);
  assert.equal(scrolledBack, 0, 'wheel up should scroll the life log back');
  await page.evaluate(() => {
    const log = document.getElementById('log');
    const row = log && log.querySelector('.event-row');
    if (row) row.style.removeProperty('min-height');
    if (log) window.AppScrollbars.refresh(log);
  });

  const choiceFrame = () => page.$eval('.event-row:has(.choices.in-row)', (el) => {
    const style = getComputedStyle(el);
    return [style.borderImageSource, style.borderImageSlice, style.borderImageWidth];
  });
  const frameBefore = await choiceFrame();
  assert.match(frameBefore[0], /boxxiuxian\.png/);
  assert.equal(frameBefore[1], '37 168 112 136 fill');
  const panelBefore = await page.$eval('.row-author-panel', (el) => el.hidden);
  assert.equal(panelBefore, true);
  const triangleBefore = await page.$eval('.author-toggle .row-triangle', (el) => getComputedStyle(el).transform);
  assert.equal(triangleBefore, 'none', 'closed triangle should point down');
  await page.click('.author-toggle');
  assert.deepEqual(await choiceFrame(), frameBefore, 'expanding the author panel must preserve the frame slices');
  const panel = await page.$eval('.row-author-panel', (el) => ({ hidden: el.hidden, text: el.textContent }));
  assert.equal(panel.hidden, false);
  assert.ok(panel.text.includes('作者：' + choiceEvent.author), panel.text);
  assert.ok(panel.text.includes('赞 ' + choiceEvent.like), panel.text);
  assert.ok(panel.text.includes('踩 ' + choiceEvent.dislike), panel.text);
  const toggleOpen = await page.$eval('.author-toggle', (el) => el.getAttribute('aria-expanded'));
  assert.equal(toggleOpen, 'true', 'opening the panel should mark the triangle toggle expanded');
  const triangleOpen = await page.$eval('.author-toggle .row-triangle', (el) => getComputedStyle(el).transform);
  assert.notEqual(triangleOpen, 'none', 'expanded triangle should rotate 180 degrees');

  /* Event votes are bound to world:event and persisted in v6 event_votes/event_stats. */
  const voteState = () => page.evaluate(() => {
    const like = document.querySelector('.row-author-panel .vote-like');
    const dislike = document.querySelector('.row-author-panel .vote-dislike');
    return {
      like: like && like.querySelector('.vote-count').textContent,
      dislike: dislike && dislike.querySelector('.vote-count').textContent,
      likePressed: like && like.getAttribute('aria-pressed'),
      dislikePressed: dislike && dislike.getAttribute('aria-pressed'),
      likeActive: !!(like && like.classList.contains('is-active')),
      dislikeActive: !!(dislike && dislike.classList.contains('is-active')),
    };
  });
  const eventIdStr = String(choiceEvent.id);
  const waitVote = (myVote) => waitFor(() => page.evaluate((id, expected) => {
    const stats = window.EventVotes && window.EventVotes.get('xiuxian', id);
    return stats && stats.loaded && stats.myVote === expected ? stats : null;
  }, eventIdStr, myVote), 5000);
  assert.ok(await waitVote(0), 'initial event stats load should settle with no vote');
  const baseLike = Number(choiceEvent.like);
  const baseDislike = Number(choiceEvent.dislike);
  let votes = await voteState();
  assert.deepEqual(
    [votes.like, votes.dislike, votes.likePressed, votes.dislikePressed],
    [String(baseLike), String(baseDislike), 'false', 'false'],
    'vote counts should start from event base counts'
  );
  await page.click('.row-author-panel .vote-like');
  assert.ok(await waitVote(1), 'like vote should be acknowledged by the store');
  votes = await voteState();
  assert.deepEqual(
    [votes.like, votes.dislike, votes.likePressed, votes.likeActive],
    [String(baseLike + 1), String(baseDislike), 'true', true],
    'like should add one to this event only'
  );
  const storedVote = await page.evaluate(async (id) => {
    await window.Store.flush();
    const snap = await window.__localStore.loadSnapshot();
    const stats = await window.__localStore.getEventStats({ world: 'xiuxian', eventIds: [id] });
    return {
      hasProfileVotes: Object.prototype.hasOwnProperty.call(snap.profile, 'eventVotes'),
      stats: stats[id] || null,
    };
  }, eventIdStr);
  assert.equal(storedVote.hasProfileVotes, false, 'v6 profile JSON must not contain eventVotes');
  assert.equal(storedVote.stats && storedVote.stats.myVote, 1, 'vote should be stored as this profile vote');
  assert.equal(storedVote.stats && storedVote.stats.likeDelta, 1, 'aggregate like delta should include the vote');
  await page.click('.row-author-panel .vote-dislike');
  assert.ok(await waitVote(-1), 'switching to dislike should be acknowledged');
  votes = await voteState();
  assert.deepEqual(
    [votes.like, votes.dislike, votes.likePressed, votes.dislikePressed, votes.dislikeActive],
    [String(baseLike), String(baseDislike + 1), 'false', 'true', true],
    'dislike should switch the vote and adjust both counts'
  );
  await page.click('.row-author-panel .vote-dislike');
  assert.ok(await waitVote(0), 'cancelling the vote should be acknowledged');
  votes = await voteState();
  assert.deepEqual(
    [votes.like, votes.dislike, votes.likePressed, votes.dislikePressed],
    [String(baseLike), String(baseDislike), 'false', 'false'],
    'clicking the active vote again should cancel it'
  );

  const firstChoiceText = await page.$eval('#choices button', (b) => b.textContent);
  await page.click('#btn-exit-world');
  await page.waitForSelector('#screen-home.active');
  await page.waitForSelector('#btn-resume', { visible: true });
  await openResume(page);
  assert.equal(await page.$eval('#choices button', (b) => b.textContent), firstChoiceText,
    'saving and exiting must preserve the unanswered choice across reload');
  await page.click('#choices button');
  const answered = await waitFor(() => page.evaluate((picked) => {
    const oldRow = Array.from(document.querySelectorAll('#log .event-row'))
      .find((r) => r.querySelector('.row-chosen')?.textContent === picked);
    const rows = document.querySelectorAll('#log .event-row');
    if (!oldRow || rows.length <= 1) return null;
    const chosen = oldRow.querySelector('.row-chosen');
    const style = getComputedStyle(chosen);
    return { chosen: chosen.textContent, background: style.backgroundColor, border: style.borderInlineStartWidth };
  }, firstChoiceText), 5000);
  assert.ok(answered, 'chosen option should be shown in-row and the next event appended');
  assert.equal(answered.chosen, firstChoiceText);
  assert.equal(answered.background, 'rgba(0, 0, 0, 0)', 'picked text should sit directly on the event card');
  assert.equal(answered.border, '0px', 'picked text should have no separate border');

  /* 2. end_view：死亡动画、分享、重生 */
  const endEvent = await pickEvent(page, (row, F) =>
    String(row[F.type] || '0') === '1' && String(row[F.yes] || '').trim() === '' &&
    String(row[F.no] || '').trim() === '');
  assert.ok(endEvent, 'xiuxian should have a non-choice type=1 end event');
  await seedRun(page, endEvent);
  await openResume(page);
  await page.click('#log');
  const dying = await waitFor(() => page.evaluate(() => {
    const screen = document.querySelector('.screen.active')?.id;
    const anim = document.getElementById('death-anim');
    return screen === 'screen-death' && anim ? {
      cls: anim.className,
      summaryVisibility: getComputedStyle(document.querySelector('#death-summary')).visibility,
      focused: document.activeElement === anim,
    } : null;
  }), 5000);
  assert.ok(dying, 'tapping the log should advance a non-choice event and show the death animation');
  assert.match(dying.cls, /death-lose/);
  assert.equal(dying.summaryVisibility, 'hidden', 'settlement must not compete with the transition');
  assert.equal(dying.focused, true, 'the transition must accept keyboard input');
  await page.keyboard.press('Escape');
  assert.equal(await page.$('#death-anim'), null, 'Escape should skip the death animation');
  assert.equal(await page.$eval('#screen-death h2', (el) => el === document.activeElement), true);

  const summary = await page.$eval('#death-summary', (el) => el.innerText);
  assert.ok(summary.includes('享年'), summary);
  assert.ok(await page.$('#btn-share'), 'end view should expose the share button');
  assert.ok(await page.$('#btn-again'), 'end view should expose rebirth');
  await page.evaluate(() => {
    try { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } catch (e) {}
    try {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (text) => { window.__sharedText = text; } },
        configurable: true,
      });
    } catch (e) {}
  });
  await page.click('#btn-share');
  const shared = await waitFor(() => page.evaluate(() => window.__sharedText || null), 2000);
  assert.ok(shared && shared.includes('享年'), 'share should copy the life summary when Web Share is unavailable');
  assert.equal(await page.$eval('#death-share-status', (el) => el.textContent), '已复制到剪贴板');

  await page.click('#btn-again');
  await page.waitForFunction(() => document.querySelector('.screen.active')?.id === 'screen-home', { timeout: 5000 });
  assert.equal(await page.$eval('.screen.active', (el) => el.id), 'screen-home');
  assert.equal(await page.$('#death-anim'), null, 'rebirth should clear the death animation');

  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await seedRun(page, endEvent);
  await openResume(page);
  await page.click('#btn-proceed');
  await page.waitForSelector('#screen-death.active');
  assert.equal(await page.$('#death-anim'), null, 'reduced motion should show settlement directly');
  assert.equal(await page.$eval('#death-summary', (el) => getComputedStyle(el).visibility), 'visible');
  assert.equal(errors.length, 0, errors.join(' | '));

  console.log('RESTORATION PLAY UI TEST PASS');
} finally {
  await browser.close();
}
