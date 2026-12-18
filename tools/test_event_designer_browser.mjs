/**
 * ADR-0116 事件设计器浏览器 E2E（full gate step `event-designer-browser`）：
 * 合成小世界 demo，真实浏览器验证：加载与节点图、搜索过滤、增删改/复制、
 * 属性效果与选项编辑、实时校验、撤销重做、拖拽/缩放/自动布局、发动机试玩、
 * 草稿刷新恢复、overlay 导出并可被 build_web_data.py round-trip 接受；
 * 以及服务器模式 ?store=remote 的管理员 key 门（错误/正确 key）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { CHROME, E2E_DEPS } from './paths.mjs';

const require = createRequire(path.join(E2E_DEPS, 'package.json'));
const puppeteer = require('puppeteer-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.dirname(HERE);
const TMP = path.join(PROJECT, '_tmp', 'event-designer-browser');
const WEB = path.join(PROJECT, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildDemo() {
  fs.rmSync(TMP, { recursive: true, force: true });
  const content = path.join(TMP, 'content');
  const outDir = path.join(TMP, 'out');
  fs.mkdirSync(path.join(content, 'events'), { recursive: true });
  for (const name of ['magic.json', 'xiuxian.json', 'city.json']) {
    fs.copyFileSync(path.join(PROJECT, 'content', 'worlds', name), path.join(content, name));
  }
  const events = [
    { id: '9000001', pid: '9000001', content: '演示根事件', weight: '100', years: '0', yes: '出发-9000002', no: '留下-9000003' },
    { id: '9000002', pid: '9000001', content: '演示第一年', weight: '100', years: '1', str: '2' },
    { id: '9000003', pid: '9000001', content: '演示另一条路', weight: '100', years: '1', type: '1' },
  ];
  fs.writeFileSync(path.join(content, 'events', 'demo.events.json'), JSON.stringify({
    format: 'isekai-events-overlay', version: 1, world: 'demo', add: events,
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(content, 'demo.json'), JSON.stringify({
    format: 'isekai-world-pack', version: 1, id: 'demo', name: '设计器演示世界',
    order: 40, playable: true, randomSelectable: true, defaultRootId: '9000001',
    events: { overlays: ['events/demo.events.json'] },
    attributes: [
      { key: 'hp', label: '生命', initial: 10, min: 0, max: 50 },
      { key: 'mana', label: '魔力', initial: 5, min: 0, max: 20 },
      { key: 'str', label: '武力', initial: 0 },
    ],
    resources: [{ key: 'energy', label: '能量', initial: 3, min: 0, max: 20 }],
    property: { points: 10, attrs: [{ attr: 'str' }, { attr: 'mana' }] },
    hud: { attrs: ['str', 'hp'], resources: ['energy'] },
    theme: { worldCut: 'none' },
  }, null, 2), 'utf8');
  const build = spawnSync('python', [
    path.join(PROJECT, 'tools', 'build_web_data.py'),
    path.join(PROJECT, 'data'), outDir, '--content-dir', content,
  ], { cwd: PROJECT, encoding: 'utf8' });
  assert.equal(build.status, 0, 'build_web_data failed: ' + (build.stderr || build.stdout));
  return { content, outDir };
}

async function main() {
  const { content, outDir } = buildDemo();
  const worldsJs = fs.readFileSync(path.join(outDir, 'worlds.js'));
  let verifyCalls = 0;
  const server = await new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const rel = decodeURIComponent(url.pathname);
      if (rel === '/data/worlds.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(worldsJs);
        return;
      }
      if (rel === '/favicon.ico') {
        res.writeHead(204); res.end(); return;
      }
      if (rel === '/api/v1/admin/designer/verify' && req.method === 'POST') {
        verifyCalls += 1;
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(body || '{}'); } catch (e) { parsed = {}; }
          if (parsed.key === 'secret-key') {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: true, data: { designer: true } }));
          } else {
            res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: { code: 'ADMIN_KEY_INVALID', message: 'invalid admin key' } }));
          }
        });
        return;
      }
      if (rel.startsWith('/api/')) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'not found' }));
        return;
      }
      if (rel === '/') {
        res.writeHead(302, { Location: '/index.html' });
        res.end();
        return;
      }
      const file = path.normalize(path.join(WEB, rel));
      if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end(); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-gpu'],
  });
  const errors = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const loc = m.location() || {};
      const url = String(loc.url || '');
      // Expected in this test: wrong admin key -> 403; index.html home probe without a store server -> 404.
      if (url.includes('/api/v1/admin/designer/verify')) return;
      if (url.includes('/api/v1/store/rpc')) return;
      errors.push('console: ' + m.text() + ' @ ' + url);
    });
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/v1/admin/') && !r.url().includes('/favicon.ico')) console.log('HTTP', r.status(), r.url()); });

    /* 1. local designer load + visual graph */
    await page.goto(base + '/designer.html?world=demo', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__isekaiDesigner && window.__isekaiDesigner.getWorldId() === 'demo', { timeout: 20000 });
    await sleep(200);
    const initial = await page.evaluate(() => ({
      gateHidden: document.querySelector('#designer-gate').hidden,
      appHidden: document.querySelector('#designer-app').hidden,
      world: document.querySelector('#d-world-select').value,
      stats: document.querySelector('#d-stats').textContent.replace(/\s+/g, ' ').trim(),
      nodes: [...document.querySelectorAll('#d-nodes .d-node')].map((el) => el.dataset.id),
      listCount: document.querySelectorAll('#d-event-list .d-item').length,
      ageGroups: [...document.querySelectorAll('#d-event-list .d-age-group')].map((el) => el.dataset.ageGroup),
      openAges: [...document.querySelectorAll('#d-event-list .d-age-group.is-open')].map((el) => el.dataset.ageGroup),
      folds: [...document.querySelectorAll('#d-panel-inspector .d-fold')].map((el) => ({ section: el.dataset.section, open: el.open })),
      edges: document.querySelectorAll('#d-edges .d-edge').length,
      inspectorContent: document.querySelector('#d-panel-inspector textarea[data-field="content"]').value,
      bg: getComputedStyle(document.body).backgroundColor,
      fonts: {
        body: getComputedStyle(document.body).fontSize,
        node: getComputedStyle(document.querySelector('.d-node-text')).fontSize,
        item: getComputedStyle(document.querySelector('.d-item-text')).fontSize,
        input: getComputedStyle(document.querySelector('#d-panel-inspector textarea')).fontSize,
      },
    }));
    assert.equal(initial.gateHidden, true);
    assert.equal(initial.appHidden, false);
    assert.equal(initial.world, 'demo');
    assert.deepEqual(initial.nodes.sort(), ['9000001', '9000002', '9000003']);
    // 按岁分组：0岁展开 1 条，1岁折叠；没有一次性全显示
    assert.deepEqual(initial.ageGroups, ['0', '1']);
    assert.deepEqual(initial.openAges, ['0']);
    assert.equal(initial.listCount, 1);
    assert.equal(initial.folds.every((f) => f.open === false), true, JSON.stringify(initial.folds));
    assert.ok(initial.edges >= 2, 'expected at least parent/choice edges: ' + initial.edges);
    assert.equal(initial.inspectorContent, '演示根事件');
    assert.ok(initial.stats.includes('3'), initial.stats);
    assert.equal(initial.bg, 'rgb(23, 21, 31)');
    assert.equal(initial.fonts.body, '15px');
    assert.equal(initial.fonts.node, '15px');
    assert.equal(initial.fonts.item, '14px');
    assert.equal(initial.fonts.input, '15px');
    // 点击 1岁 分组展开，再按岁切换
    await page.click('#d-event-list [data-age-toggle="1"]');
    await sleep(80);
    const age1 = await page.evaluate(() => ({
      open: [...document.querySelectorAll('#d-event-list .d-age-group.is-open')].map((el) => el.dataset.ageGroup),
      ids: [...document.querySelectorAll('#d-event-list .d-item')].map((el) => el.dataset.id),
    }));
    assert.deepEqual(age1, { open: ['1'], ids: ['9000002', '9000003'] });
    await page.evaluate(() => window.__isekaiDesigner.selectEvent('9000001', { focus: true, center: true }));
    await sleep(80);

    /* 2. edit content + choice/attr editing + live node/list update */
    const contentTa = await page.$('#d-panel-inspector textarea[data-field="content"]');
    // Chrome 158 + puppeteer-core 26: click({clickCount:3}) no longer selects the
    // textarea text, so focus + select() explicitly before typing the replacement.
    await contentTa.click();
    await contentTa.evaluate((el) => el.select());
    await contentTa.type('演示根事件（改）');
    await sleep(80);
    const afterContent = await page.evaluate(() => ({
      nodeText: document.querySelector('.d-node[data-id="9000001"] .d-node-text').textContent,
      listText: document.querySelector('.d-item[data-id="9000001"] .d-item-text').textContent,
      overlay: window.__isekaiDesigner.exportOverlay(),
    }));
    assert.equal(afterContent.nodeText, '演示根事件（改）');
    assert.equal(afterContent.listText, '演示根事件（改）');
    assert.equal(afterContent.overlay.patch.length, 1);
    assert.equal(afterContent.overlay.patch[0].id, '9000001');
    assert.equal(afterContent.overlay.patch[0].set.content, '演示根事件（改）');

    // add child event via left button
    await page.click('#d-add-child');
    await sleep(120);
    const added = await page.evaluate(() => ({
      selected: window.__isekaiDesigner.getSelectedId(),
      nodeCount: document.querySelectorAll('#d-nodes .d-node').length,
      content: document.querySelector('#d-panel-inspector textarea[data-field="content"]').value,
      tasks: [...document.querySelectorAll('#d-tasks, #d-stats')].length,
    }));
    assert.equal(added.selected, '9000004');
    assert.equal(added.content, '新事件');
    assert.equal(added.nodeCount, 4);
    // set content/years + attributes (legacy str + custom hp effects/gates) + choice target
    await page.evaluate(() => {
      const panel = document.querySelector('#d-panel-inspector');
      function setInput(sel, value) {
        const el = panel.querySelector(sel);
        if (!el) throw new Error('missing input ' + sel);
        el.value = value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        if (el.tagName === 'SELECT') el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      setInput('textarea[data-field="content"]', '设计器新增事件');
      setInput('input[data-field="years"]', '1');
      setInput('input[data-attr-kind="delta"][data-attr-key="str"]', '5');
      setInput('input[data-attr-kind="delta"][data-attr-key="hp"]', '3');
      setInput('input[data-attr-kind="min"][data-attr-key="hp"]', '2');
      setInput('input[data-attr-kind="max"][data-attr-key="hp"]', '40');
      setInput('input[data-res-kind="delta"][data-res-key="energy"]', '-1');
      setInput('input[data-choice="yes"][data-part="text"]', '继续前进');
      setInput('input[data-choice="yes"][data-part="target"]', '9000002');
      setInput('input[data-choice="no"][data-part="text"]', '回头');
      setInput('input[data-choice="no"][data-part="target"]', '9000001');
    });
    await sleep(120);
    const editedNew = await page.evaluate(() => {
      const ev = window.__isekaiDesigner.getEvents().get('9000004');
      return {
        content: ev.content, years: ev.years, str: ev.str, hpFx: ev.effects && ev.effects.hp,
        hpGate: ev.gates && ev.gates.hp, energyFx: ev.resourceEffects && ev.resourceEffects.energy,
        yes: ev.yes, no: ev.no,
        nodeText: document.querySelector('.d-node[data-id="9000004"] .d-node-text').textContent,
        edgeLabels: [...document.querySelectorAll('#d-edges .d-edge-label')].map((el) => el.textContent),
      };
    });
    assert.equal(editedNew.content, '设计器新增事件');
    assert.equal(editedNew.years, '1');
    assert.equal(editedNew.str, '5');
    assert.equal(Number(editedNew.hpFx), 3);
    assert.equal(Number(editedNew.hpGate.min), 2);
    assert.equal(Number(editedNew.hpGate.max), 40);
    assert.equal(Number(editedNew.energyFx), -1);
    assert.equal(editedNew.yes, '继续前进-9000002');
    assert.equal(editedNew.no, '回头-9000001');
    assert.equal(editedNew.nodeText, '设计器新增事件');
    assert.ok(editedNew.edgeLabels.some((t) => t.includes('继续前进')));

    /* 3. validation: broken jump appears then fixes */
    await page.evaluate(() => {
      const el = document.querySelector('#d-panel-inspector input[data-field="jump"]');
      el.value = '999999';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await sleep(100);
    const withIssue = await page.evaluate(() => ({
      badge: document.querySelector('#d-issues-badge').textContent,
      inline: document.querySelector('#d-inline-issues').textContent,
      nodeErr: document.querySelector('.d-node[data-id="9000004"]').classList.contains('has-error'),
      overlay: window.__isekaiDesigner.exportOverlay(),
    }));
    assert.ok(Number(withIssue.badge) >= 1, JSON.stringify(withIssue));
    assert.ok(withIssue.inline.includes('jump 目标不存在'), withIssue.inline);
    assert.equal(withIssue.nodeErr, true);
    assert.equal(withIssue.overlay.add[0].jump, '999999');
    // check tab shows issue and click jumps to selected
    await page.click('#d-tab-issues');
    await sleep(80);
    const issuePanel = await page.evaluate(() => document.querySelector('#d-panel-issues').textContent);
    assert.ok(issuePanel.includes('jump 目标不存在'), issuePanel);
    await page.click('#d-tab-inspector');
    // fix jump -> issue clears
    await page.evaluate(() => {
      const el = document.querySelector('#d-panel-inspector input[data-field="jump"]');
      el.value = '9000003';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await sleep(100);
    const fixed = await page.evaluate(() => ({
      badge: document.querySelector('#d-issues-badge').textContent,
      nodeErr: document.querySelector('.d-node[data-id="9000004"]').classList.contains('has-error'),
    }));
    assert.equal(fixed.badge, '0');
    assert.equal(fixed.nodeErr, false);

    /* 4. search/filter + select jump */
    await page.type('#d-search', '新增');
    await sleep(80);
    const searchList = await page.evaluate(() => [...document.querySelectorAll('#d-event-list .d-item')].map((el) => el.dataset.id));
    assert.deepEqual(searchList, ['9000004']);
    // select via search result (already selected, click item works)
    await page.click('#d-event-list .d-item[data-id="9000004"]');
    await sleep(80);
    // clear search, filter endings
    await page.evaluate(() => {
      const s = document.querySelector('#d-search');
      s.value = '';
      s.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.click('#d-filters [data-filter="endings"]');
    await sleep(80);
    const endingList = await page.evaluate(() => [...document.querySelectorAll('#d-event-list .d-item')].map((el) => el.dataset.id));
    assert.deepEqual(endingList, ['9000003']);
    await page.click('#d-filters [data-filter="all"]');

    /* 5. undo / redo */
    await page.click('#d-undo');
    await sleep(80);
    const undone = await page.evaluate(() => window.__isekaiDesigner.getEvents().get('9000004').jump);
    assert.equal(undone, '');
    await page.click('#d-redo');
    await sleep(80);
    const redone = await page.evaluate(() => window.__isekaiDesigner.getEvents().get('9000004').jump);
    assert.equal(redone, '9000003');

    /* 6. drag node, zoom, auto layout, minimap */
    const nodeBox = await page.$eval('.d-node[data-id="9000004"]', (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 20 }; });
    const posBefore = await page.evaluate(() => JSON.parse(JSON.stringify(window.__isekaiDesigner.state.positions.get('9000004'))));
    await page.mouse.move(nodeBox.x, nodeBox.y);
    await page.mouse.down();
    await page.mouse.move(nodeBox.x + 90, nodeBox.y + 60, { steps: 6 });
    await page.mouse.up();
    await sleep(100);
    const posAfter = await page.evaluate(() => JSON.parse(JSON.stringify(window.__isekaiDesigner.state.positions.get('9000004'))));
    assert.ok(Math.abs(posAfter.x - posBefore.x) > 20, JSON.stringify({ posBefore, posAfter }));
    await page.click('#d-zoom-in');
    await sleep(60);
    const zoom1 = await page.$eval('#d-zoom-label', (el) => el.textContent);
    assert.notEqual(zoom1, '100%');
    // ADR-0119：缩放必须用 CSS zoom + 外层 left/top 平移，而不是 transform:scale（后者拖动/放大后会位图模糊）
    const zoomStyle = await page.evaluate(() => ({
      layerZoom: document.querySelector('#d-world-layer').style.zoom,
      layerTransform: document.querySelector('#d-world-layer').style.transform,
      viewTransform: document.querySelector('#d-world-view').style.transform,
      viewLeft: document.querySelector('#d-world-view').style.left,
    }));
    assert.ok(parseFloat(zoomStyle.layerZoom) > 1, JSON.stringify(zoomStyle));
    assert.equal(zoomStyle.layerTransform, 'none');
    assert.equal(zoomStyle.viewTransform, 'none');
    assert.ok(/px$/.test(zoomStyle.viewLeft), JSON.stringify(zoomStyle));
    await page.click('#d-layout');
    await sleep(100);
    await page.click('#d-minimap-toggle');
    await sleep(60);
    const minimapVisible = await page.$eval('#d-minimap', (el) => !el.hidden);
    assert.equal(minimapVisible, true);

    /* 7. engine preview modal */
    await page.click('#d-preview');
    await page.waitForFunction(() => !document.querySelector('#d-preview-modal').hidden, { timeout: 5000 });
    const preview1 = await page.evaluate(() => ({
      body: document.querySelector('#d-preview-body').textContent.replace(/\s+/g, ' '),
      actions: [...document.querySelectorAll('#d-preview-actions button')].map((b) => b.dataset.preview),
    }));
    assert.ok(preview1.body.includes('演示根事件（改）'), preview1.body);
    assert.ok(preview1.actions.includes('yes') && preview1.actions.includes('no'), JSON.stringify(preview1.actions));
    await page.click('#d-preview-actions [data-preview="yes"]');
    await sleep(80);
    const preview2 = await page.evaluate(() => ({
      body: document.querySelector('#d-preview-body').textContent.replace(/\s+/g, ' '),
      actions: [...document.querySelectorAll('#d-preview-actions button')].map((b) => b.dataset.preview),
    }));
    assert.ok(preview2.body.includes('演示第一年'), preview2.body);
    assert.ok(preview2.actions.includes('proceed'));
    await page.click('#d-preview-close');
    await sleep(60);
    assert.equal(await page.$eval('#d-preview-modal', (el) => el.hidden), true);

    /* 7.5 AI 检索：自然语言按年龄 + 属性筛选，点击结果跳转 */
    await page.click('#d-ai-open');
    await page.waitForFunction(() => !document.querySelector('#d-ai-modal').hidden, { timeout: 5000 });
    await page.evaluate(() => {
      const input = document.querySelector('#d-ai-search-input');
      input.value = '1岁 武力+2 的事件';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.click('#d-ai-search-run');
    await page.waitForSelector('#d-ai-search-result .d-ai-result-item', { timeout: 5000 });
    const aiSearch = await page.evaluate(() => ({
      explain: document.querySelector('#d-ai-search-result .d-ai-explain').textContent,
      ids: [...document.querySelectorAll('#d-ai-search-result .d-ai-result-item')].map((el) => el.dataset.aiSelect),
    }));
    assert.ok(aiSearch.explain.includes('年龄 = 1') && aiSearch.explain.includes('武力+2'), aiSearch.explain);
    assert.ok(aiSearch.ids.includes('9000002'), JSON.stringify(aiSearch.ids));
    await page.click('#d-ai-search-result [data-ai-select="9000002"]');
    await sleep(100);
    const afterAiSearch = await page.evaluate(() => ({
      modalHidden: document.querySelector('#d-ai-modal').hidden,
      selected: window.__isekaiDesigner.getSelectedId(),
      openAge: window.__isekaiDesigner.state.openAge,
    }));
    assert.deepEqual(afterAiSearch, { modalHidden: true, selected: '9000002', openAge: '1' });

    /* 7.6 AI 添加接手：自然语言生成草稿，预览确认后添加到父事件 */
    await page.evaluate(() => window.__isekaiDesigner.selectEvent('9000001', { focus: true, center: true }));
    await sleep(80);
    await page.click('#d-panel-inspector [data-action="ai-add"]');
    await page.waitForFunction(() => !document.querySelector('#d-ai-modal').hidden && document.querySelector('#d-ai-pane-add').classList.contains('active'), { timeout: 5000 });
    await page.evaluate(() => {
      const ta = document.querySelector('#d-ai-add-input');
      ta.value = '在 #9000001 下新增 2岁事件，正文：你捡到一枚神秘戒指，生命+3，能量+2，选项：戴上-9000002 / 丢掉-9000003';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.click('#d-ai-add-plan');
    await page.waitForSelector('#d-ai-add-confirm', { timeout: 5000 });
    const aiPlanPreview = await page.evaluate(() => document.querySelector('#d-ai-add-result').textContent.replace(/\s+/g, ' '));
    assert.ok(aiPlanPreview.includes('草稿预览') && aiPlanPreview.includes('你捡到一枚神秘戒指'), aiPlanPreview);
    await page.click('#d-ai-add-confirm');
    await sleep(150);
    const aiAdded = await page.evaluate(() => {
      const ev = window.__isekaiDesigner.getEvents().get('9000005');
      return {
        modalHidden: document.querySelector('#d-ai-modal').hidden,
        selected: window.__isekaiDesigner.getSelectedId(),
        ev: ev ? {
          pid: ev.pid, years: ev.years, content: ev.content, hp: ev.effects && ev.effects.hp,
          energy: ev.resourceEffects && ev.resourceEffects.energy, yes: ev.yes, no: ev.no,
        } : null,
        openAge: window.__isekaiDesigner.state.openAge,
        branchSummary: document.querySelector('#d-panel-inspector .d-fold[data-section="branch"] .d-fold-summary').textContent,
        attrSummary: document.querySelector('#d-panel-inspector .d-fold[data-section="attrs"] .d-fold-summary').textContent,
      };
    });
    assert.equal(aiAdded.modalHidden, true);
    assert.equal(aiAdded.selected, '9000005');
    assert.equal(aiAdded.openAge, '2');
    assert.ok(aiAdded.ev, 'AI added event missing');
    assert.equal(aiAdded.ev.pid, '9000001');
    assert.equal(aiAdded.ev.years, '2');
    assert.equal(aiAdded.ev.content, '你捡到一枚神秘戒指');
    assert.equal(Number(aiAdded.ev.hp), 3);
    assert.equal(Number(aiAdded.ev.energy), 2);
    assert.equal(aiAdded.ev.yes, '戴上-9000002');
    assert.equal(aiAdded.ev.no, '丢掉-9000003');
    assert.ok(aiAdded.branchSummary.includes('戴上→9000002'), aiAdded.branchSummary);
    assert.ok(aiAdded.attrSummary.includes('生命+3') && aiAdded.attrSummary.includes('能量+2'), aiAdded.attrSummary);
    // 详情默认折叠，按需展开
    const detailsBefore = await page.$eval('#d-panel-inspector .d-fold[data-section="attrs"]', (el) => el.open);
    assert.equal(detailsBefore, false);
    await page.click('#d-panel-inspector .d-fold[data-section="attrs"] summary');
    await sleep(80);
    const detailsAfter = await page.evaluate(() => ({
      open: document.querySelector('#d-panel-inspector .d-fold[data-section="attrs"]').open,
      hp: document.querySelector('#d-panel-inspector input[data-attr-kind="delta"][data-attr-key="hp"]').value,
    }));
    assert.equal(detailsAfter.open, true);
    assert.equal(detailsAfter.hp, '3');

    /* 8. export overlay + draft autosave/reload */
    await sleep(500);
    const exported = await page.evaluate(() => window.__isekaiDesigner.exportOverlay());
    assert.equal(exported.format, 'isekai-events-overlay');
    assert.equal(exported.version, 1);
    assert.equal(exported.world, 'demo');
    assert.equal(exported.add.length, 2);
    const add9000004 = exported.add.find((a) => a.id === '9000004');
    const add9000005 = exported.add.find((a) => a.id === '9000005');
    assert.ok(add9000004 && add9000005, JSON.stringify(exported.add.map((a) => a.id)));
    assert.equal(add9000004.content, '设计器新增事件');
    assert.equal(add9000004.yes, '继续前进-9000002');
    assert.equal(add9000004.effects.hp, 3);
    assert.equal(add9000004.gates.hp.min, 2);
    assert.equal(add9000004.jump, '9000003');
    assert.equal(add9000004.resourceEffects.energy, -1);
    assert.equal(add9000005.content, '你捡到一枚神秘戒指');
    assert.equal(add9000005.effects.hp, 3);
    assert.equal(add9000005.resourceEffects.energy, 2);
    assert.equal(add9000005.yes, '戴上-9000002');
    assert.equal(exported.patch.length, 1);
    assert.equal(exported.patch[0].set.content, '演示根事件（改）');
    await page.click('#d-tab-export');
    await sleep(80);
    const exportPanel = await page.evaluate(() => ({
      text: document.querySelector('#d-panel-export').textContent.replace(/\s+/g, ' '),
      json: document.querySelector('#d-overlay-json').textContent,
    }));
    assert.ok(exportPanel.text.includes('新增 add') && exportPanel.text.includes('修改 patch'), exportPanel.text);
    assert.ok(exportPanel.json.includes('9000004') && exportPanel.json.includes('9000005'));
    // reload: draft restored
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__isekaiDesigner && window.__isekaiDesigner.getWorldId() === 'demo', { timeout: 20000 });
    await sleep(250);
    const restored = await page.evaluate(() => {
      const evs = window.__isekaiDesigner.getEvents();
      return {
        rootContent: evs.get('9000001').content,
        hasNew: evs.has('9000004'),
        newContent: evs.get('9000004') ? evs.get('9000004').content : '',
        newJump: evs.get('9000004') ? evs.get('9000004').jump : '',
        hasAi: evs.has('9000005'),
        aiContent: evs.get('9000005') ? evs.get('9000005').content : '',
        overlay: window.__isekaiDesigner.exportOverlay(),
      };
    });
    assert.equal(restored.rootContent, '演示根事件（改）');
    assert.equal(restored.hasNew, true);
    assert.equal(restored.newContent, '设计器新增事件');
    assert.equal(restored.newJump, '9000003');
    assert.equal(restored.hasAi, true);
    assert.equal(restored.aiContent, '你捡到一枚神秘戒指');
    assert.equal(restored.overlay.add.length, 2);
    assert.equal(restored.overlay.patch.length, 1);

    /* 9. exported overlay round-trip through build_web_data.py */
    const overlayPath = path.join(content, 'events', 'designer-demo.overlay.json');
    fs.writeFileSync(overlayPath, JSON.stringify(exported, null, 2), 'utf8');
    const packPath = path.join(content, 'demo.json');
    const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
    pack.events.overlays = ['events/demo.events.json', 'events/designer-demo.overlay.json'];
    fs.writeFileSync(packPath, JSON.stringify(pack, null, 2), 'utf8');
    const out2 = path.join(TMP, 'out-after-designer');
    const build2 = spawnSync('python', [
      path.join(PROJECT, 'tools', 'build_web_data.py'),
      path.join(PROJECT, 'data'), out2, '--content-dir', content,
    ], { cwd: PROJECT, encoding: 'utf8' });
    assert.equal(build2.status, 0, 'designer overlay rejected by build_web_data: ' + (build2.stderr || build2.stdout));
    const worlds2 = fs.readFileSync(path.join(out2, 'worlds.js'), 'utf8');
    const demoLine = worlds2.split(/\r?\n/).find((line) => line.startsWith('window.__WORLD_DEMO__='));
    assert.ok(demoLine, 'demo payload missing in rebuilt worlds.js');
    const payload2 = JSON.parse(demoLine.slice('window.__WORLD_DEMO__='.length).replace(/;\s*$/, ''));
    assert.equal(payload2.events['9000001'][1], '演示根事件（改）');
    assert.ok(payload2.events['9000004'], 'new designer event missing after build');
    assert.equal(payload2.events['9000004'][1], '设计器新增事件');
    assert.equal(payload2.events['9000004'].length, 49, 'new event with E2 effects/gates should append 4 extra columns');
    assert.equal(JSON.parse(payload2.events['9000004'][45]).hp, 3);
    assert.equal(JSON.parse(payload2.events['9000004'][46]).energy, -1);
    assert.ok(payload2.events['9000005'], 'AI-added event missing after build');
    assert.equal(payload2.events['9000005'][1], '你捡到一枚神秘戒指');
    assert.equal(payload2.events['9000005'].length, 49);
    assert.equal(JSON.parse(payload2.events['9000005'][45]).hp, 3);
    assert.equal(JSON.parse(payload2.events['9000005'][46]).energy, 2);

    /* 10. server-mode admin key gate (?store=remote) */
    await page.evaluate(() => { try { sessionStorage.removeItem('isekai.designer.adminKey'); } catch (e) { /* ignore */ } });
    await page.goto(base + '/designer.html?world=demo&store=remote', { waitUntil: 'load' });
    await page.waitForFunction(() => !document.querySelector('#designer-gate').hidden, { timeout: 10000 });
    const gateState = await page.evaluate(() => ({
      gateHidden: document.querySelector('#designer-gate').hidden,
      appHidden: document.querySelector('#designer-app').hidden,
      lockVisible: !document.querySelector('#d-lock').hidden,
    }));
    assert.deepEqual(gateState, { gateHidden: false, appHidden: true, lockVisible: true });
    await page.type('#d-gate-key', 'wrong-key');
    await page.click('#d-gate-submit');
    await page.waitForFunction(() => !document.querySelector('#d-gate-error').hidden, { timeout: 5000 });
    const gateError = await page.$eval('#d-gate-error', (el) => el.textContent);
    assert.ok(gateError.includes('管理员 Key 不正确'), gateError);
    assert.equal(await page.$eval('#designer-gate', (el) => el.hidden), false);
    await page.evaluate(() => { document.querySelector('#d-gate-key').value = ''; });
    await page.type('#d-gate-key', 'secret-key');
    await page.click('#d-gate-submit');
    await page.waitForFunction(() => document.querySelector('#designer-app').hidden === false && window.__isekaiDesigner && window.__isekaiDesigner.getWorldId() === 'demo', { timeout: 10000 });
    const gateUnlocked = await page.evaluate(() => ({
      gateHidden: document.querySelector('#designer-gate').hidden,
      appHidden: document.querySelector('#designer-app').hidden,
      stored: sessionStorage.getItem('isekai.designer.adminKey'),
      calls: true,
    }));
    assert.equal(gateUnlocked.gateHidden, true);
    assert.equal(gateUnlocked.appHidden, false);
    assert.equal(gateUnlocked.stored, 'secret-key');
    assert.ok(verifyCalls >= 2, 'verify calls=' + verifyCalls);

    /* 11. local home has designer entry */
    await page.goto(base + '/index.html?intro=0', { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('#btn-designer'), { timeout: 15000 });
    const entry = await page.$eval('#btn-designer', (el) => ({ href: el.getAttribute('href'), text: el.textContent.trim(), visible: !el.hidden }));
    assert.equal(entry.href, 'designer.html');
    assert.equal(entry.text, '事件设计器');
    assert.equal(entry.visible, true);

    assert.deepEqual(errors, [], 'page errors: ' + errors.join(' | '));
    console.log(JSON.stringify({
      initial: { nodes: initial.nodes.length, edges: initial.edges },
      overlaySummary: { add: exported.add.length, patch: exported.patch.length, remove: exported.remove.length },
      preview: { firstHasChoice: preview1.actions.includes('yes'), second: preview2.body.slice(0, 30) },
      gateError, roundTripEventCount: Object.keys(payload2.events).length,
    }, null, 2));
    console.log('EVENT DESIGNER BROWSER TEST PASS');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
