import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';
import { startLocalStore } from './lib/test-local-store.mjs';

/**
 * M6/M7 屏幕适配专项（ADR-0084 / ADR-0085）：
 *   - 电脑（≥760px 且 ≥540px 高）：全屏铺满 + 桌面多栏布局（主页左右两栏、世界三列、
 *     天赋两列、属性两列、游玩 8 列 HUD、强化两栏、羁绊左立绘右信息）；
 *   - 手机（390×844）：保持原竖屏单列布局、无横向溢出；
 *   - 异型屏（393×852，安全区 top 47 / bottom 34）：内容避开刘海与底部指示条；
 *   - 羁绊 Spine 立绘：超采样画布清晰度 + 待机/聊天/换动作后动画不冻结；
 *   - 适龄提示（12+）入口已移除。
 *
 * 用法：node tools/test_screen_adaptation.mjs
 */
const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const WEB_DIR = path.join(PROJECT, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 用临时静态 HTTP 服务（file:// 下 Chrome 禁止 WebGL 上传本地图片纹理，Spine 会走静态降级）
const server = await new Promise((resolve) => {
  const s = http.createServer((req, res) => {
    let rel = decodeURIComponent(new globalThis.URL(req.url, 'http://127.0.0.1').pathname);
    if (rel === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, backend: 'local' }));
      return;
    }
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(WEB_DIR, rel));
    if (!file.startsWith(WEB_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end(); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  s.listen(0, '127.0.0.1', () => resolve(s));
});
const localStore = await startLocalStore({ name: 'screen-adaptation' });
const PAGE_URL = `http://127.0.0.1:${server.address().port}/index.html?${localStore.query('intro=0&fast=1')}`;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) process.exitCode = 1;
}
function near(a, b, tol = 1.5) { return Math.abs(a - b) <= tol; }

async function openPage(browser, cfg) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push('console: ' + msg.text()); });
  await page.setViewport({ width: cfg.width, height: cfg.height, deviceScaleFactor: 1 });
  if (cfg.safe) {
    // ADR-0102：用 CDP 覆盖浏览器 safe-area，验证真实 env(safe-area-inset-*) 管线（而非直接改 CSS 变量）。
    const cdp = await page.createCDPSession();
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {
      insets: {
        top: parseFloat(cfg.safe.top) || 0,
        right: parseFloat(cfg.safe.right) || 0,
        bottom: parseFloat(cfg.safe.bottom) || 0,
        left: parseFloat(cfg.safe.left) || 0,
      },
    });
  }
  await page.goto(cfg.normalSpeed ? PAGE_URL.replace('&fast=1', '') : PAGE_URL, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.classList.contains('ui-art-ready'), { timeout: 20000 });
  await sleep(160);
  return { page, errors };
}

function rects(page) {
  return page.evaluate(() => {
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const safe = {};
    const cs = getComputedStyle(document.documentElement);
    for (const k of ['top', 'right', 'bottom', 'left']) safe[k] = parseFloat(cs.getPropertyValue('--safe-' + k)) || 0;
    const firstCell = document.querySelector('#screen-play .hud .cell');
    return {
      vw: innerWidth, vh: innerHeight,
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      sh: document.documentElement.scrollHeight,
      safe,
      art: document.documentElement.classList.contains('ui-art-ready'),
      app: rect('#app'),
      home: rect('#screen-home'),
      hero: rect('.home-hero'),
      side: rect('.home-side'),
      enter: rect('#btn-enter'),
      tools: rect('.home-tools'),
      saveTransfer: rect('#btn-save-transfer'),
      gift: rect('#btn-giftcode'),
      resume: rect('#btn-resume'),
      ageTipsBtn: !!document.querySelector('#btn-age-tips'),
      ageTipsPanel: !!document.querySelector('#age-tips-panel'),
      hud: rect('#screen-play .hud'),
      firstCell: firstCell ? firstCell.getBoundingClientRect().toJSON() : null,
      log: rect('#log'),
      proceed: rect('#btn-proceed'),
      mute: rect('#btn-mute'),
      plugin: rect('#isekai-extension-toggle'),
      giveupDisplay: getComputedStyle(document.querySelector('#btn-giveup')).display,
    };
  });
}

async function selectTalentsAndEnter(page) {
  await page.click('#btn-enter');
  await sleep(120);
  await page.click('.world-card[data-world="xiuxian"]');
  await sleep(180);
  for (let i = 0; i < 3; i++) {
    const card = await page.$('#talent-list .talent-card:not(.selected)');
    if (card) await card.click();
    await sleep(25);
  }
  await page.click('#btn-talent-submit');
  await sleep(130);
  await page.click('#btn-roll');
  await sleep(60);
  await page.click('#btn-attrs-ok');
  await sleep(500);
}

async function stageShot(page, sel) {
  const clip = await page.evaluate((selector) => {
    const r = document.querySelector(selector).getBoundingClientRect();
    return { x: Math.max(0, r.x), y: Math.max(0, r.y), width: Math.min(innerWidth, r.width), height: Math.min(innerHeight, r.height) };
  }, sel);
  return page.screenshot({ clip });
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu'],
});

try {
  const cases = [
    { name: 'desktop 1366×768', width: 1366, height: 768, safe: null, desktop: true, checkAnim: true },
    { name: 'desktop 1024×768', width: 1024, height: 768, safe: null, desktop: true, checkAnim: false },
    { name: 'desktop 1707×817（缩放后浏览器视口）', width: 1707, height: 817, safe: null, desktop: true, checkAnim: false },
    { name: 'desktop 1920×1080', width: 1920, height: 1080, safe: null, desktop: true, checkAnim: false },
    {
      name: 'mobile 390×844', width: 390, height: 844, safe: null, desktop: false, checkAnim: false, checkMobileBond: true,
    },
    {
      name: 'notch 393×852 (safe 47/34)', width: 393, height: 852,
      safe: { top: '47px', bottom: '34px', left: '0px', right: '0px' },
      desktop: false, checkAnim: false,
    },
  ];

  for (const cfg of cases) {
    console.log(`\n--- ${cfg.name} ---`);
    const { page, errors } = await openPage(browser, cfg);
    const home = await rects(page);

    if (cfg.safe) {
      check('env(safe-area-inset-*) 经 CDP 覆盖真实生效',
        near(home.safe.top, parseFloat(cfg.safe.top) || 0, 0.1) &&
        near(home.safe.right, parseFloat(cfg.safe.right) || 0, 0.1) &&
        near(home.safe.bottom, parseFloat(cfg.safe.bottom) || 0, 0.1) &&
        near(home.safe.left, parseFloat(cfg.safe.left) || 0, 0.1),
        JSON.stringify(home.safe));
    }
    check('原版主题已加载', home.art);
    check('无横向溢出', home.sw <= home.cw + 1, `sw=${home.sw} cw=${home.cw}`);
    check('适龄提示入口/弹层已移除', !home.ageTipsBtn && !home.ageTipsPanel);
    check('主页一屏内（不超出视口高度）', home.home.height <= cfg.height + 1, `homeH=${home.home.height.toFixed(1)} vh=${cfg.height}`);
    check('主页附加按钮在视口内', home.saveTransfer.bottom <= cfg.height + 1,
      `bottom=${home.saveTransfer.bottom.toFixed(1)}`);
    if (!cfg.desktop) {
      check('手机端礼包保持靠左，存档导入/导出位于礼包右侧并自身水平居中',
        home.saveTransfer.left >= home.gift.right - 1 &&
        home.gift.left >= home.app.left - 1 && home.gift.left <= home.app.left + 24 &&
        Math.abs((home.saveTransfer.top + home.saveTransfer.bottom) / 2 - (home.gift.top + home.gift.bottom) / 2) <= 4 &&
        Math.abs((home.saveTransfer.left + home.saveTransfer.right) / 2 - cfg.width / 2) <= 2.5,
        `gift=${home.gift.left.toFixed(1)}..${home.gift.right.toFixed(1)} save=${home.saveTransfer.left.toFixed(1)}..${home.saveTransfer.right.toFixed(1)} ` +
        `giftY=${((home.gift.top + home.gift.bottom) / 2).toFixed(1)} saveY=${((home.saveTransfer.top + home.saveTransfer.bottom) / 2).toFixed(1)} ` +
        `saveCenter=${((home.saveTransfer.left + home.saveTransfer.right) / 2).toFixed(1)} vw=${cfg.width}`);
    }

    if (cfg.desktop) {
      check('桌面舞台铺满视口宽（不再居中窄条）', near(home.app.width, cfg.width, 1.5), `appW=${home.app.width.toFixed(1)} vw=${cfg.width}`);
      check('主页为左右两栏（左 logo/剧情，右菜单）',
        home.hero.width > 220 && home.side.width > 200 && home.hero.right <= home.side.left + 1 &&
        home.hero.left >= 0 && home.side.right <= home.cw + 1,
        `hero=${home.hero.left.toFixed(1)}..${home.hero.right.toFixed(1)} side=${home.side.left.toFixed(1)}..${home.side.right.toFixed(1)}`);
      check('桌面菜单按钮在首屏内且足够宽', home.enter.bottom <= cfg.height + 1 && home.enter.width >= 260,
        `bottom=${home.enter.bottom.toFixed(1)} width=${home.enter.width.toFixed(1)}`);
      check('存档导入放在主要操作下方且与菜单左右对齐',
        home.tools.top >= home.enter.top + home.enter.height - 1 &&
        near(home.tools.left, home.enter.left, 1.5) && near(home.tools.right, home.enter.right, 1.5) &&
        home.saveTransfer && near(home.saveTransfer.left, home.tools.left, 1.5) &&
        near(home.saveTransfer.right, home.tools.right, 1.5),
        `tools=${home.tools.left.toFixed(0)}..${home.tools.right.toFixed(0)} y=${home.tools.top.toFixed(0)} enterY=${home.enter.top.toFixed(0)} save=${home.saveTransfer.left.toFixed(0)}..${home.saveTransfer.right.toFixed(0)}`);
      check('开始转生铺满右栏宽（与存档工具/继续按钮左右齐平）',
        near(home.enter.width, home.tools.width, 1.5) &&
        (home.resume.height === 0 || (near(home.resume.left, home.enter.left, 1.5) && near(home.resume.right, home.enter.right, 1.5))),
        `enterW=${home.enter.width.toFixed(0)} toolsW=${home.tools.width.toFixed(0)}`);
      check('礼包兑换有文字且触控高度至少 44px',
        home.gift.height >= 44 && await page.$eval('#btn-giftcode', (button) => button.textContent.trim() === '礼包兑换'),
        `${home.gift.width.toFixed(0)}×${home.gift.height.toFixed(0)}`);

      // 世界选择：原版 WorldSelectPanel（MohuBg 全屏模糊背景 + ChoseWorldBg 居中面板 + 2×2 原版卡片）
      await page.click('#btn-enter');
      await sleep(160);
      const world = await page.evaluate(() => {
        const panelEl = document.querySelector('#screen-world .world-panel');
        const pr = panelEl.getBoundingClientRect();
        const cards = [...document.querySelectorAll('#screen-world .world-card')].map((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          const before = getComputedStyle(el, '::before');
          return {
            cls: el.className, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height,
            bgImage: cs.backgroundImage, bgColor: cs.backgroundColor, beforeContent: before.content,
          };
        });
        return {
          panel: { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom, width: pr.width, height: pr.height },
          cards, sh: document.documentElement.scrollHeight, sw: document.documentElement.scrollWidth,
          worldBg: getComputedStyle(document.querySelector('#screen-world')).backgroundImage,
        };
      });
      const byCls = (name) => world.cards.find((c) => c.cls.includes(name)) || {
        left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, bgImage: '', bgColor: '', beforeContent: '',
      };
      const wx = byCls('w-xiuxian'), wm = byCls('w-magic'), wc = byCls('w-city'), wr = byCls('w-random');
      check('世界选择使用原版 4 卡片（2×2：修仙/魔法/都市/随机）', world.cards.length === 4 &&
        near(wx.top, wm.top, 2) && near(wc.top, wr.top, 2) && near(wc.left, wx.left, 2) && near(wr.left, wm.left, 2) &&
        wm.left > wx.right + 8 && wc.top > wx.bottom + 8,
        world.cards.map((c) => `${c.cls.split(' ')[1]}:${c.left.toFixed(0)},${c.top.toFixed(0)}`).join(' | '));
      check('世界面板居中且比例贴合 ChoseWorldBg', near((world.panel.left + world.panel.right) / 2, cfg.width / 2, 2) &&
        world.panel.width >= 400 && world.panel.width <= 560 && near(world.panel.height / world.panel.width, 836 / 582, 0.02) &&
        world.panel.top >= 0 && world.panel.bottom <= cfg.height + 1,
        `panel=${world.panel.width.toFixed(0)}×${world.panel.height.toFixed(0)} center=${((world.panel.left + world.panel.right) / 2).toFixed(0)}`);
      check('世界卡片使用原版贴图且无网页暗色遮罩/角标', [wx, wm, wc, wr].every((c) =>
        (c.bgImage.includes('choseWorld_') || c.bgImage.includes('PleaseWait_1')) &&
        c.bgColor === 'rgba(0, 0, 0, 0)' && c.beforeContent === 'none'),
        JSON.stringify(world.cards.map((c) => ({ bg: c.bgImage.slice(0, 66), color: c.bgColor, before: c.beforeContent }))));
      check('MohuBg 模糊背景 + 面板内卡片不超出面板', world.worldBg.includes('MohuBg') &&
        world.cards.every((c) => c.left >= world.panel.left && c.right <= world.panel.right && c.top >= world.panel.top && c.bottom <= world.panel.bottom));
      check('世界选择无横向溢出且一屏内', world.sw <= home.cw + 1 && world.sh <= cfg.height + 1, `sh=${world.sh} vh=${cfg.height}`);

      // 天赋：两列网格
      await page.click('.world-card[data-world="xiuxian"]');
      await sleep(220);
      const talents = await page.evaluate(() => {
        const xiuxian = (window.__TALENTS__ && window.__TALENTS__.xiuxian) || [];
        const weightById = {};
        for (const t of xiuxian) weightById[String(t.id)] = Number(t.weight) || 0;
        const rarityOf = (w) => Math.max(0, Math.min(3, Math.trunc(Number(w) || 0)));
        const allCards = [...document.querySelectorAll('#talent-list .talent-card')];
        const cards = allCards.map((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          const line = el.querySelector('.talent-line');
          const rarity = Number(el.dataset.rarity);
          return {
            left: r.left, right: r.right, top: r.top, width: r.width, height: r.height,
            rarity, expectedRarity: rarityOf(weightById[el.dataset.talentId]),
            bgImage: cs.backgroundImage, color: cs.color,
            whiteSpace: line ? getComputedStyle(line).whiteSpace : '',
            descDisplay: el.querySelector('.talent-desc') ? getComputedStyle(el.querySelector('.talent-desc')).display : '',
            lineHeight: line ? line.getBoundingClientRect().height : 0,
            aria: el.getAttribute('aria-label') || '',
            text: (el.textContent || '').trim(),
          };
        });
        const titleEl = document.querySelector('#screen-talents .title-bar');
        const title = titleEl.getBoundingClientRect();
        const footer = document.querySelector('#screen-talents .play-footer').getBoundingClientRect();
        const btn = (sel) => {
          const el = document.querySelector(sel);
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return {
            width: r.width, height: r.height, left: r.left, top: r.top,
            bgImage: cs.backgroundImage, bgSize: cs.backgroundSize,
            disabled: !!el.disabled, fontSize: cs.fontSize,
          };
        };
        return {
          cards, title: { width: title.width, height: title.height, left: title.left, top: title.top },
          footer: { left: footer.left, right: footer.right },
          reroll: btn('#btn-talent-reroll'), all: btn('#btn-talent-all'),
          submit: btn('#btn-talent-submit'), back: btn('#btn-talent-back'),
        };
      });
      check('天赋卡片为原版单行稀有度条（桌面两列网格）', talents.cards.length >= 2 &&
        near(talents.cards[0].top, talents.cards[1].top, 2) && talents.cards[0].right <= talents.cards[1].left + 1 &&
        talents.cards[0].width >= 300 &&
        talents.cards.every((c) => near(c.height / c.width, 64 / 641, 0.025) && c.whiteSpace === 'nowrap'
          && c.descDisplay === 'inline' && c.lineHeight <= c.height * 0.8),
        `c0=${talents.cards[0].width.toFixed(0)}×${talents.cards[0].height.toFixed(0)} c1Left=${talents.cards[1].left.toFixed(0)}`);
      check('天赋卡片按 weight 稀有度用 Border_1..4 且黑白字色与原版一致',
        talents.cards.every((c) => c.rarity === c.expectedRarity) &&
        talents.cards.every((c) => c.bgImage.includes('Border_' + (c.rarity + 1) + '.png')) &&
        talents.cards.every((c) => c.bgImage.indexOf('ContentTalent') < 0) &&
        talents.cards.every((c) => c.color === (c.rarity > 1 ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)')) &&
        talents.cards.every((c) => c.aria.length > 0 && (c.aria === c.text || c.aria.replace(/[()]/g, '') === c.text)),
        talents.cards.slice(0, 4).map((c) => `r${c.rarity}:${c.color}`).join(','));
      check('天赋标题贴图保持等比且不收缩', talents.title.width >= 480 && near(talents.title.width / talents.title.height, 641 / 216, 0.03),
        `${talents.title.width.toFixed(0)}×${talents.title.height.toFixed(0)}`);
      const topBtns = [talents.all, talents.reroll];
      check('天赋底部按钮按原版布局：获取所有天赋左、刷新天赋右、分配属性居中下一行',
        near(topBtns[0].width, topBtns[1].width, 2) && near(topBtns[0].height, topBtns[1].height, 2) &&
        near(topBtns[0].top, topBtns[1].top, 1.5) && topBtns[0].left < topBtns[1].left &&
        near(topBtns[0].width / topBtns[0].height, 330 / 68, 0.12) &&
        topBtns[0].width <= 331 && topBtns[0].height <= 69 &&
        talents.submit.top > topBtns[0].top + topBtns[0].height &&
        near(talents.submit.width / talents.submit.height, 262 / 68, 0.1) &&
        near(talents.submit.left + talents.submit.width / 2, (topBtns[0].left + topBtns[1].left + topBtns[1].width) / 2, 4) &&
        talents.all.bgImage.includes('HaveAllTalent_is.png') &&
        talents.reroll.bgImage.includes('Talent_btn.png') && talents.reroll.bgImage.includes('Shua.png') &&
        talents.submit.bgImage.includes('unAttribute.png') && talents.submit.disabled === true,
        `${topBtns.map((b) => `${b.width.toFixed(0)}×${b.height.toFixed(0)}`).join(' | ')} / submit=${talents.submit.width.toFixed(0)}×${talents.submit.height.toFixed(0)}`);
      check('天赋返回按钮在左上角使用 ReturnUpBtn',
        talents.back.bgImage.includes('ReturnUpBtn.png') &&
        near(talents.back.width / talents.back.height, 49 / 46, 0.15) &&
        talents.back.left < talents.title.left && talents.back.top <= talents.title.top + 24,
        `${talents.back.width.toFixed(0)}×${talents.back.height.toFixed(0)} @${talents.back.left.toFixed(0)},${talents.back.top.toFixed(0)}`);

      for (let i = 0; i < 3; i++) {
        const card = await page.$('#talent-list .talent-card:not(.selected)');
        if (card) await card.click();
        await sleep(25);
      }
      const selectedTalent = await page.evaluate(() => {
        const sel = [...document.querySelectorAll('#talent-list .talent-card.selected')];
        const cs = getComputedStyle(document.querySelector('#btn-talent-submit'));
        return {
          count: sel.length,
          allBorder: sel.every((el) => getComputedStyle(el).backgroundImage.includes('Border_selsected.png')),
          allWhite: sel.every((el) => getComputedStyle(el).color === 'rgb(255, 255, 255)'),
          submitBg: cs.backgroundImage, submitDisabled: !!document.querySelector('#btn-talent-submit').disabled,
        };
      });
      check('天赋选中态使用 Border_selsected + 白字，可提交时切换 isAttribute',
        selectedTalent.count === 3 && selectedTalent.allBorder && selectedTalent.allWhite &&
        selectedTalent.submitBg.includes('isAttribute.png') && selectedTalent.submitDisabled === false,
        JSON.stringify(selectedTalent));
      await page.click('#btn-talent-submit');
      await sleep(150);
      const attrs = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('#attr-list .attr-row')].slice(0, 4).map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, width: r.width };
        });
        const cards = [...document.querySelectorAll('#talent-preview .talent-card')].map((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return {
            left: r.left, right: r.right, top: r.top, width: r.width, height: r.height,
            rarity: Number(el.dataset.rarity), bgImage: cs.backgroundImage, color: cs.color,
            pointerEvents: cs.pointerEvents, tag: el.tagName,
            descDisplay: getComputedStyle(el.querySelector('.talent-desc')).display,
          };
        });
        const ok = document.querySelector('#btn-attrs-ok');
        const back = document.querySelector('#btn-attrs-back');
        const fonts = [ok, back].map((el) => {
          const { fontFamily, fontSize, fontWeight, letterSpacing } = getComputedStyle(el);
          return [fontFamily, fontSize, fontWeight, letterSpacing].join('|');
        });
        return { rows, cards, fonts, panelBg: getComputedStyle(document.querySelector('#attr-list')).backgroundImage, okDisabled: ok.disabled };
      });
      check('属性分配两列网格', attrs.rows.length >= 4 &&
        near(attrs.rows[0].top, attrs.rows[1].top, 2) && attrs.rows[0].right <= attrs.rows[1].left + 1,
        attrs.rows.map((r) => `${r.left.toFixed(0)}..${r.right.toFixed(0)}`).join(' | '));
      check('属性页已选天赋复用天赋选择卡美术（两列、稀有度边框、不可交互）',
        attrs.cards.length === 3 &&
        near(attrs.cards[0].top, attrs.cards[1].top, 2) && attrs.cards[0].right <= attrs.cards[1].left + 1 &&
        attrs.cards[2].top > attrs.cards[0].top + 4 &&
        attrs.cards.every((c) => c.tag === 'DIV' && c.pointerEvents === 'none' && c.descDisplay === 'inline' &&
          c.bgImage.includes('Border_' + (c.rarity + 1) + '.png') &&
          near(c.height / c.width, 64 / 641, 0.03)),
        JSON.stringify(attrs.cards.map((c) => ({ rarity: c.rarity, tag: c.tag, top: Math.round(c.top), w: Math.round(c.width), h: Math.round(c.height) }))));
      check('属性点未分配完时禁止进入转生', attrs.okDisabled === true);
      check('属性边框无叠加底图，底部两个按钮使用同一字体', attrs.panelBg === 'none' &&
        attrs.fonts[0] === attrs.fonts[1] && !attrs.fonts[0].includes('|0px|'), JSON.stringify(attrs.fonts));

      const budget = await page.$eval('#points', (el) => Number(el.textContent));
      const rollWith = (value) => page.evaluate((value) => {
        const random = Math.random;
        Math.random = () => value;
        try { document.querySelector('#btn-roll').click(); }
        finally { Math.random = random; }
        return [...document.querySelectorAll('#attr-list [data-val]')].map((el) => Number(el.textContent));
      }, value);
      const firstRoll = await rollWith(0.25);
      const secondRoll = await rollWith(0.75);
      check('属性点用完仍可重新随机，且总属性不变', budget > 1 &&
        firstRoll.some((value, index) => value !== secondRoll[index]) &&
        firstRoll.reduce((sum, value) => sum + value, 0) === secondRoll.reduce((sum, value) => sum + value, 0),
        `${firstRoll.join(',')} → ${secondRoll.join(',')}`);

      await page.click('#btn-roll');
      await sleep(160);
      const ready = await page.evaluate(() => ({
        points: Number(document.querySelector('#points').textContent),
        disabled: !!document.querySelector('#btn-attrs-ok').disabled,
      }));
      check('属性点全部分配完后进入转生按钮才可用', ready.points === 0 && ready.disabled === false, JSON.stringify(ready));
      await page.click('#btn-attrs-ok');
      await sleep(520);
    } else {
      await selectTalentsAndEnter(page);
    }

    const play = await rects(page);
    const playArt = await page.evaluate(() => ['.hud .attr-str', '#log', '.event-row.entry', '#btn-proceed'].map((selector) => {
      const el = document.querySelector('#screen-play ' + selector);
      if (!el) return '';
      const style = getComputedStyle(el);
      return [style.backgroundImage, style.borderImageSource].join(' ');
    }));
    check('修仙游玩保留原版属性牌、纸纹、行卡和按钮',
      ['xiu_str.png', 'xiuxian_content.png', 'boxbgnobtn.png', 'xiuxian_button.png'].every((asset, i) => playArt[i].includes(asset)),
      playArt.join(' | '));
    const hudLayout = await page.evaluate(() => {
      const hud = document.querySelector('#screen-play .hud');
      return {
        count: hud.querySelectorAll('.cell').length,
        cols: getComputedStyle(hud).gridTemplateColumns.split(' ').length,
        ageLine: getComputedStyle(document.querySelector('#screen-play .age-line')).display,
      };
    });
    check('原版局内 HUD 两排四列、不显示额外统计条',
      hudLayout.count === 8 && hudLayout.cols === 4 && hudLayout.ageLine === 'none', JSON.stringify(hudLayout));
    if (cfg.desktop) {
      check('桌面 HUD 居中并限制宽度', play.hud.width <= 620 &&
        near((play.hud.left + play.hud.right) / 2, (play.app.left + play.app.right) / 2, 2),
        `hudW=${play.hud.width.toFixed(1)}`);
      check('桌面卷轴居中且够宽（≥ 780px）', play.log.width >= 780 && near((play.log.left + play.log.right) / 2, cfg.width / 2, 2),
        `w=${play.log.width.toFixed(1)} center=${((play.log.left + play.log.right) / 2).toFixed(1)}`);
      const playBottomGap = cfg.height - play.safe.bottom - play.proceed.bottom;
      check('桌面游玩页撑满高度，继续按钮贴近底部安全区', playBottomGap >= 8 && playBottomGap <= 56,
        `btnBottom=${play.proceed.bottom.toFixed(1)} vh=${cfg.height} gap=${playBottomGap.toFixed(1)}`);
      check('桌面卷轴吃掉 HUD 与继续按钮之间的剩余高度', play.log.height >= cfg.height * 0.5 &&
        play.proceed.top - play.log.bottom >= 6 && play.proceed.top - play.log.bottom <= 24,
        `logH=${play.log.height.toFixed(1)} logToBtn=${(play.proceed.top - play.log.bottom).toFixed(1)}`);
    } else {
      check('游玩页 HUD 铺满舞台宽', near(play.hud.left, play.app.left, 1.5) && near(play.hud.right, play.app.right, 1.5),
        `hud=${play.hud.left.toFixed(1)}..${play.hud.right.toFixed(1)} app=${play.app.left.toFixed(1)}..${play.app.right.toFixed(1)}`);
      check('内容卷轴在舞台内', play.log.left >= play.app.left - 1 && play.log.right <= play.app.right + 1,
        `log=${play.log.left.toFixed(1)}..${play.log.right.toFixed(1)}`);
      check('游玩页静音/扩展按钮移到左下角（避开手机浏览器右下悬浮球）',
        play.mute.left >= play.app.left - 1 && play.mute.left <= play.app.left + 24 &&
        play.plugin.left >= play.mute.right - 1 && play.plugin.right <= cfg.width + 1,
        `mute=${play.mute.left.toFixed(1)}..${play.mute.right.toFixed(1)} plugin=${play.plugin.left.toFixed(1)}..${play.plugin.right.toFixed(1)} app=${play.app.left.toFixed(1)}..${play.app.right.toFixed(1)}`);
    }
    check('游玩页避开顶部安全区', play.firstCell.top >= play.safe.top,
      `cellTop=${play.firstCell.top.toFixed(1)} safeTop=${play.safe.top}`);
    check('继续按钮在视口及底部安全区内', play.proceed.left >= 0 && play.proceed.right <= cfg.width &&
      play.proceed.bottom <= cfg.height - play.safe.bottom + 1,
      `btnBottom=${play.proceed.bottom.toFixed(1)} limit=${(cfg.height - play.safe.bottom).toFixed(1)}`);
    check('原版主题下隐藏重开按钮', play.giveupDisplay === 'none', play.giveupDisplay);
    check('游玩页静音/插件在底部安全区内',
      play.mute.bottom <= cfg.height - play.safe.bottom + 1 && play.plugin.bottom <= cfg.height - play.safe.bottom + 1,
      `muteBottom=${play.mute.bottom.toFixed(1)} pluginBottom=${play.plugin.bottom.toFixed(1)}`);
    check('无 JS 运行时报错', errors.length === 0, errors.join(' | '));
    await page.close();

    // ---------- 灵魂羁绊：立绘清晰度 + 动画 ----------
    if (cfg.desktop || cfg.checkMobileBond) {
      console.log('  [bond]');
      const bp = await openPage(browser, cfg);
      await bp.page.click('#btn-bond');
      const ready = await bp.page.waitForFunction(() => window.SpineView && window.SpineView.status === 'ready', { timeout: 20000 }).then(() => true).catch(() => false);
      check('Spine 立绘就绪', ready, await bp.page.evaluate(() => (window.SpineView ? window.SpineView.status + ' / ' + window.SpineView.lastError : 'no SpineView')));
      if (ready) {
        const spine = await bp.page.evaluate(() => {
          const c = document.querySelector('#bd-stage canvas.spine-canvas');
          const st = document.querySelector('#bd-stage').getBoundingClientRect();
          const panel = document.querySelector('#screen-bond .meta-panel').getBoundingClientRect();
          const actions = ['#bd-talk-btn', '#bd-gift-open'].map((id) => document.querySelector(id).getBoundingClientRect());
          return {
            cw: c.width, ch: c.height, cssW: st.width, cssH: st.height,
            stage: { left: st.left, right: st.right, top: st.top, bottom: st.bottom, width: st.width, height: st.height },
            panel: { left: panel.left, right: panel.right, width: panel.width },
            sh: document.documentElement.scrollHeight,
            actionBottom: Math.max(...actions.map((rect) => rect.bottom)),
            actionHeight: Math.min(...actions.map((rect) => rect.height)),
            on: document.querySelector('#bd-stage').classList.contains('spine-on'),
          };
        });
        check('立绘画布启用超采样（backing ≥ 1.9× CSS 像素）', spine.cw >= spine.cssW * 1.9 - 1 && spine.ch >= spine.cssH * 1.9 - 1,
          `backing=${spine.cw}×${spine.ch} css=${spine.cssW.toFixed(1)}×${spine.cssH.toFixed(1)}`);
        if (cfg.desktop) {
          check('桌面羁绊左立绘右信息两栏', spine.stage.width >= 380 && spine.stage.height >= 320 &&
            spine.stage.right <= spine.panel.right && spine.panel.width >= 900,
            `stage=${spine.stage.width.toFixed(0)}×${spine.stage.height.toFixed(0)} panelW=${spine.panel.width.toFixed(0)}`);
          check('桌面羁绊页一屏内', spine.sh <= cfg.height + 1, `sh=${spine.sh} vh=${cfg.height}`);
        } else {
          check('手机羁绊动作首屏可触达且保留立绘', spine.stage.height >= 170 && spine.actionHeight >= 44 && spine.actionBottom <= cfg.height + 1,
            `stageH=${spine.stage.height.toFixed(0)} actionH=${spine.actionHeight.toFixed(0)} actionBottom=${spine.actionBottom.toFixed(0)}`);
        }
        if (cfg.checkAnim) {
          const a = await stageShot(bp.page, '#bd-stage');
          await sleep(500);
          const b = await stageShot(bp.page, '#bd-stage');
          check('待机动画持续播放', !a.equals(b), `png=${a.length}/${b.length}`);
          await bp.page.click('#bd-talk-btn');
          await sleep(400);
          const t1 = await stageShot(bp.page, '#bd-stage');
          await sleep(400);
          const t2 = await stageShot(bp.page, '#bd-stage');
          check('聊天动画播放中', !t1.equals(t2));
          await sleep(5600); // animation_3 时长 5.333s，等待播完回到待机
          const r1 = await stageShot(bp.page, '#bd-stage');
          await sleep(450);
          const r2 = await stageShot(bp.page, '#bd-stage');
          check('聊天动画结束后恢复待机循环（不冻结）', !r1.equals(r2), `png=${r1.length}/${r2.length}`);
          await bp.page.click('#bd-anim');
          await sleep(450);
          const c1 = await stageShot(bp.page, '#bd-stage');
          await sleep(450);
          const c2 = await stageShot(bp.page, '#bd-stage');
          check('换动作后动画继续播放', !c1.equals(c2));
        }
      }
      check('羁绊页无横向溢出', await bp.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
      await bp.page.close();
    }
  }

  // 异型屏横屏左右安全区（844×390，低于桌面布局的 540px 高度阈值 → 竖屏舞台居中 + 侧边安全区）
  console.log('\n--- notch 横屏左右安全区 (844×390, safe 0/0/21/21) ---');
  {
    const { page } = await openPage(browser, {
      width: 844, height: 390,
      safe: { top: '0px', bottom: '0px', left: '21px', right: '21px' },
    });
    await selectTalentsAndEnter(page);
    const pl = await rects(page);
    check('env(safe-area-inset-left/right) 经 CDP 覆盖真实生效',
      near(pl.safe.left, 21, 0.1) && near(pl.safe.right, 21, 0.1), JSON.stringify(pl.safe));
    const wantLogLeft = pl.app.left + pl.app.width * 0.06 + 21;
    const wantLogRight = pl.app.right - pl.app.width * 0.06 - 21;
    check('横屏安全区保持 9:16 居中舞台', pl.app.width < 260 && near((pl.app.left + pl.app.right) / 2, 422, 2),
      `appW=${pl.app.width.toFixed(1)} center=${((pl.app.left + pl.app.right) / 2).toFixed(1)}`);
    check('侧边安全区收窄卷轴', near(pl.log.left, wantLogLeft, 2) && near(pl.log.right, wantLogRight, 2),
      `log=${pl.log.left.toFixed(1)}..${pl.log.right.toFixed(1)} want=${wantLogLeft.toFixed(1)}..${wantLogRight.toFixed(1)}`);
    check('无横向溢出', pl.sw <= pl.cw + 1, `sw=${pl.sw} cw=${pl.cw}`);
    await page.close();
  }

  // 手机矮视口（393×700 ≈ 手机浏览器扣除地址栏/工具栏后的可视高度）：属性/天赋/游玩三屏回归
  console.log('\n--- mobile 393×700（浏览器工具栏占用后的可视高度） ---');
  {
    const { page, errors } = await openPage(browser, { width: 393, height: 700 });
    await page.click('#btn-enter');
    await sleep(160);
    await page.click('.world-card[data-world="magic"]');
    await sleep(260);
    const talentLayout = await page.evaluate(() => {
      const r = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height }; };
      const title = r(document.querySelector('#screen-talents .title-bar'));
      const plugin = r(document.querySelector('#isekai-extension-toggle'));
      const mute = r(document.querySelector('#btn-mute'));
      const list = document.querySelector('#talent-list');
      const footer = r(document.querySelector('#screen-talents .play-footer'));
      const cards = [...document.querySelectorAll('#talent-list .talent-card')].map((el) => r(el));
      return {
        title, plugin, mute, footer,
        listScroll: list.scrollHeight > list.clientHeight + 1,
        cardHeights: cards.map((c) => c.height),
        cardTops: cards.map((c) => c.top),
        vh: innerHeight,
      };
    });
    check('天赋页标题避开右上角扩展/音乐按钮',
      talentLayout.title.top >= talentLayout.plugin.bottom && talentLayout.title.top >= talentLayout.mute.bottom &&
      talentLayout.title.top >= 50,
      `titleTop=${talentLayout.title.top.toFixed(1)} pluginBottom=${talentLayout.plugin.bottom.toFixed(1)}`);
    check('天赋页在矮视口下底部按钮完整可见，列表可内部滚动且卡片不被压扁',
      talentLayout.footer.bottom <= talentLayout.vh + 1 && talentLayout.listScroll &&
      talentLayout.cardHeights.length >= 6 && talentLayout.cardHeights.every((h) => h >= 44),
      `footerBottom=${talentLayout.footer.bottom.toFixed(1)} vh=${talentLayout.vh} cards=${talentLayout.cardHeights.map((h) => h.toFixed(1)).join(',')}`);
    for (let i = 0; i < 3; i++) {
      const card = await page.$('#talent-list .talent-card:not(.selected)');
      if (card) await card.click();
      await sleep(25);
    }
    await page.click('#btn-talent-submit');
    await sleep(180);
    const attrsLayout = await page.evaluate(() => {
      const r = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height }; };
      const list = document.querySelector('#attr-list');
      const lr = r(list);
      const rows = [...document.querySelectorAll('#attr-list .attr-row')].map((el) => r(el));
      const title = r(document.querySelector('#screen-attrs .title-bar'));
      const plugin = r(document.querySelector('#isekai-extension-toggle'));
      const cards = [...document.querySelectorAll('#talent-preview .talent-card')].map((el) => ({ ...r(el), tag: el.tagName, descDisplay: getComputedStyle(el.querySelector('.talent-desc')).display }));
      const footer = r(document.querySelector('#screen-attrs .play-footer'));
      const okBtn = r(document.querySelector('#btn-attrs-ok'));
      const backBtn = r(document.querySelector('#btn-attrs-back'));
      return { list: lr, listOverflow: getComputedStyle(list).overflowY, rows, title, plugin, cards, footer, okBtn, backBtn, vh: innerHeight };
    });
    check('属性页标题避开右上角扩展按钮',
      attrsLayout.title.top >= attrsLayout.plugin.bottom && attrsLayout.title.top >= 50,
      `titleTop=${attrsLayout.title.top.toFixed(1)} pluginBottom=${attrsLayout.plugin.bottom.toFixed(1)}`);
    check('属性页属性列表完整展示（不因矮屏被裁切/内部滚动）',
      attrsLayout.listOverflow === 'visible' &&
      attrsLayout.rows.length >= 4 &&
      Math.max(...attrsLayout.rows.map((r) => r.bottom)) <= attrsLayout.list.bottom + 1 &&
      Math.min(...attrsLayout.rows.map((r) => r.top)) >= attrsLayout.list.top - 1,
      `rows=${attrsLayout.rows.length} lastBottom=${Math.max(...attrsLayout.rows.map((r) => r.bottom)).toFixed(1)} listBottom=${attrsLayout.list.bottom.toFixed(1)} overflow=${attrsLayout.listOverflow}`);
    const previewOk = attrsLayout.cards.length === 3 && attrsLayout.cards.every((c, i) => {
      const expected = c.width * 64 / 641;
      const prev = attrsLayout.cards[i - 1];
      return c.tag === 'DIV' && c.descDisplay === 'inline' && near(c.height, expected, 1.5) && (!prev || c.top >= prev.bottom - 1);
    });
    check('属性页已选天赋卡保持原版比例、不重叠且不被压扁',
      previewOk &&
      attrsLayout.cards.every((c) => c.height >= 28 && c.bottom <= attrsLayout.footer.top + 1),
      attrsLayout.cards.map((c) => `${c.width.toFixed(0)}×${c.height.toFixed(1)}@${c.top.toFixed(0)}..${c.bottom.toFixed(0)}`).join(' | '));
    check('属性页底部按钮完整可见且保持 Talent_btn 330:68 原图比例',
      attrsLayout.footer.bottom <= attrsLayout.vh + 1 && attrsLayout.footer.top >= attrsLayout.cards[attrsLayout.cards.length - 1].bottom - 1 &&
      near(attrsLayout.okBtn.width / attrsLayout.okBtn.height, 330 / 68, 0.06) &&
      near(attrsLayout.backBtn.width / attrsLayout.backBtn.height, 330 / 68, 0.06) &&
      attrsLayout.okBtn.left >= attrsLayout.footer.left - 1 && attrsLayout.backBtn.right <= attrsLayout.footer.right + 1 &&
      attrsLayout.okBtn.right <= attrsLayout.backBtn.left + 1,
      `footer=${attrsLayout.footer.top.toFixed(1)}..${attrsLayout.footer.bottom.toFixed(1)} vh=${attrsLayout.vh} ` +
      `ok=${attrsLayout.okBtn.width.toFixed(1)}×${attrsLayout.okBtn.height.toFixed(1)} back=${attrsLayout.backBtn.width.toFixed(1)}×${attrsLayout.backBtn.height.toFixed(1)}`);
    const attrsNoHScroll = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    check('属性页无横向溢出', attrsNoHScroll);
    await page.click('#btn-roll');
    await sleep(100);
    await page.click('#btn-attrs-ok');
    await sleep(600);
    for (let i = 0; i < 8; i++) {
      if (await page.$('#screen-play .choices.in-row button')) break;
      const proceed = await page.$('#btn-proceed');
      if (proceed) await proceed.click();
      await sleep(280);
    }
    await sleep(220);
    const playLayout = await page.evaluate(() => {
      const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height }; };
      const row = [...document.querySelectorAll('#log .event-row')].reverse().find((el) => el.querySelector('.choices.in-row')) || document.querySelector('#log .event-row:last-child');
      const age = row ? row.querySelector('.row-age') : null;
      const content = row ? row.querySelector('.row-content') : null;
      const choices = row ? row.querySelector('.choices.in-row') : null;
      const buttons = choices ? [...choices.querySelectorAll('button')] : [];
      const proceed = document.querySelector('#btn-proceed');
      const exit = document.querySelector('#btn-exit-world');
      return {
        row: r(row), age: r(age), content: r(content), choices: r(choices), log: r(document.querySelector('#log')),
        buttons: buttons.map((b) => ({ rect: r(b), text: (b.textContent || '').trim() })),
        proceedDisplay: getComputedStyle(proceed).display,
        proceedVis: getComputedStyle(proceed).visibility,
        exit: r(exit), footer: r(document.querySelector('#screen-play .play-footer')),
        mute: r(document.querySelector('#btn-mute')), plugin: r(document.querySelector('#isekai-extension-toggle')),
        fullscreen: r(document.querySelector('#isekai-fullscreen-toggle')),
        logStyle: (() => { const cs = getComputedStyle(document.querySelector('#log')); return { src: cs.borderImageSource, slice: cs.borderImageSlice, width: cs.borderImageWidth }; })(),
        app: r(document.querySelector('#app')), vw: innerWidth, vh: innerHeight,
      };
    });
    check('行卡年龄列不贴边、不与正文重叠',
      playLayout.age && playLayout.content && playLayout.age.left >= playLayout.row.left + 8 &&
      playLayout.age.right <= playLayout.content.left - 4,
      playLayout.age ? `age=${playLayout.age.left.toFixed(1)}..${playLayout.age.right.toFixed(1)} contentLeft=${playLayout.content.left.toFixed(1)} rowLeft=${playLayout.row.left.toFixed(1)}` : 'no row');
    check('游玩卷轴用 9-slice 铺满剩余高度且底部按钮贴近控制区（无大块空白）',
      playLayout.log && playLayout.logStyle.src.includes('fantasy_content.png') &&
      /^380 60 280( 60)? fill/.test(playLayout.logStyle.slice) &&
      playLayout.footer.top - playLayout.log.bottom >= 4 && playLayout.footer.top - playLayout.log.bottom <= 14 &&
      playLayout.vh - playLayout.footer.bottom >= 46 && playLayout.vh - playLayout.footer.bottom <= 64,
      playLayout.log ? `log=${playLayout.log.width.toFixed(1)}×${playLayout.log.height.toFixed(1)} gap=${(playLayout.footer.top - playLayout.log.bottom).toFixed(1)} ` +
        `footerBottom=${playLayout.footer.bottom.toFixed(1)} vh=${playLayout.vh} slice=${playLayout.logStyle.slice}` : 'no log');
    check('行内选项位于行卡内并略向两侧延展、触控高度≥43px且按钮保持 click_btn 203:68 原图比例',
      playLayout.choices && playLayout.content && playLayout.row &&
      near(playLayout.choices.left, playLayout.row.left + 6, 2) && near(playLayout.choices.right, playLayout.row.right - 6, 2) &&
      playLayout.choices.left >= playLayout.row.left + 4 && playLayout.choices.right <= playLayout.row.right - 4 &&
      playLayout.buttons.length >= 2 && playLayout.buttons.every((b) => b.rect.height >= 42.5 && near(b.rect.width / b.rect.height, 203 / 68, 0.08)) &&
      playLayout.buttons[0].rect.right <= playLayout.buttons[1].rect.left + 0.5,
      playLayout.choices ? `choices=${playLayout.choices.left.toFixed(1)}..${playLayout.choices.right.toFixed(1)} row=${playLayout.row.left.toFixed(1)}..${playLayout.row.right.toFixed(1)} buttons=${playLayout.buttons.map((b) => b.rect.width.toFixed(0) + '×' + b.rect.height.toFixed(1)).join('|')}` : 'no choices');
    check('出现选项时继续按钮让位，保存退出居中且保持 click_btn 203:68 原图比例',
      playLayout.proceedDisplay === 'none' && playLayout.proceedVis === 'hidden' &&
      playLayout.exit && near((playLayout.exit.left + playLayout.exit.right) / 2, playLayout.vw / 2, 2.5) &&
      playLayout.exit.width <= 204 && near(playLayout.exit.width / playLayout.exit.height, 203 / 68, 0.06),
      playLayout.exit ? `exit=${playLayout.exit.left.toFixed(1)}..${playLayout.exit.right.toFixed(1)} ${playLayout.exit.width.toFixed(1)}×${playLayout.exit.height.toFixed(1)} center=${((playLayout.exit.left + playLayout.exit.right) / 2).toFixed(1)} vw=${playLayout.vw}` : 'no exit');
    check('游玩页音乐/扩展/全屏按钮位于左下角且不与底部按钮重叠',
      playLayout.mute.left >= playLayout.app.left - 1 && playLayout.mute.left <= playLayout.app.left + 24 &&
      playLayout.plugin.left >= playLayout.mute.right - 1 && playLayout.fullscreen &&
      playLayout.fullscreen.left >= playLayout.plugin.right - 1 && playLayout.fullscreen.right <= playLayout.vw + 1 &&
      playLayout.mute.top >= playLayout.footer.bottom && playLayout.plugin.top >= playLayout.footer.bottom &&
      playLayout.fullscreen.top >= playLayout.footer.bottom,
      `mute=${playLayout.mute.left.toFixed(1)}..${playLayout.mute.right.toFixed(1)} y=${playLayout.mute.top.toFixed(1)}..${playLayout.mute.bottom.toFixed(1)} ` +
      `plugin=${playLayout.plugin.left.toFixed(1)}..${playLayout.plugin.right.toFixed(1)} fullscreen=${playLayout.fullscreen ? playLayout.fullscreen.left.toFixed(1) + '..' + playLayout.fullscreen.right.toFixed(1) : 'missing'} ` +
      `footerBottom=${playLayout.footer.bottom.toFixed(1)} vh=${playLayout.vh}`);
    check('手机矮视口三屏无 JS 运行时报错', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  {
    console.log('\n--- mobile advice 393×700 ---');
    const ap = await browser.newPage();
    await ap.setViewport({ width: 393, height: 700, deviceScaleFactor: 1 });
    await ap.goto(PAGE_URL.replace('intro=0&fast=1', 'intro=1&fast=1'), { waitUntil: 'load' });
    await ap.waitForSelector('#screen-advice.active', { timeout: 20000 });
    await sleep(180);
    const adv = await ap.evaluate(() => {
      const el = document.getElementById('advice-art');
      const b = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const fs = document.getElementById('isekai-fullscreen-toggle');
      return {
        vw: innerWidth, vh: innerHeight,
        left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height,
        fit: cs.objectFit, intro: document.getElementById('app').classList.contains('intro-mode'),
        fsDisplay: fs ? getComputedStyle(fs).display : 'missing',
      };
    });
    check('手机健康游戏忠告居中完整显示，不被浏览器顶栏/底栏裁切，启动期间隐藏全屏按钮',
      adv.left >= 0 && adv.right <= adv.vw + 1 && adv.top >= 15 && adv.bottom <= adv.vh - 15 &&
      Math.abs((adv.left + adv.right) / 2 - adv.vw / 2) <= 2 &&
      Math.abs((adv.top + adv.bottom) / 2 - adv.vh / 2) <= 20 &&
      adv.fit === 'contain' && adv.intro && adv.fsDisplay === 'none',
      `art=${adv.left.toFixed(1)},${adv.top.toFixed(1)} ${adv.width.toFixed(1)}×${adv.height.toFixed(1)} centerY=${((adv.top + adv.bottom) / 2).toFixed(1)} vh=${adv.vh} fit=${adv.fit} fs=${adv.fsDisplay}`);
    await ap.close();
  }

  {
    const { page } = await openPage(browser, { width: 360, height: 800, normalSpeed: true });
    const home = await rects(page);
    check('轮回标题和进入转生适配 360×800', home.sw <= home.cw + 1 && home.enter.bottom <= 800);
    const stars = '#screen-home .stars canvas';
    await page.waitForSelector(stars, { visible: true });
    const firstFrame = await page.$eval(stars, (canvas) => canvas.toDataURL());
    await sleep(150);
    check('星海粒子随时间移动', firstFrame !== await page.$eval(stars, (canvas) => canvas.toDataURL()));
    const opening = await page.$eval('#btn-enter', (button) => {
      button.focus();
      button.click();
      return !!document.querySelector('#screen-home.active.orbit-tracing');
    });
    check('进入转生先播放轮回环轨', opening);
    await page.waitForSelector('#screen-world.active');
    await sleep(70);
    const pausedFrame = await page.$eval(stars, (canvas) => canvas.toDataURL());
    await sleep(100);
    check('离开首页时停止更新星海', pausedFrame === await page.$eval(stars, (canvas) => canvas.toDataURL()));
    await page.click('#screen-world [data-back="home"]');
    check('返回主页时轮回环轨已复位', !(await page.$('#screen-home.orbit-tracing')));
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.waitForSelector(stars, { hidden: true });
    check('减少动态效果时回退到静态星海', !(await page.$('#screen-home.has-starfield')));
    check('减少动态效果时立即打开世界选择', await page.$eval('#btn-enter', (button) => {
      button.click();
      return !!document.querySelector('#screen-world.active');
    }));
    await page.close();
  }

  const passed = results.filter((r) => r.ok).length;
  console.log(`\n屏幕适配：${passed}/${results.length} PASS`);
  if (passed !== results.length) process.exitCode = 1;
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
