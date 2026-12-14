# ADR-0027：P5 engine/meta core 拆分与入口切换

- 状态：已接受（P5 第二部分）
- 日期：2026-12-14
- 关联：`web/core/engine/`、`web/core/meta/`、`web/index.html`、`tools/test_core_equivalence.mjs`、ADR-0026

## 决策

1. 把 `web/engine.js` 等价复制到 `web/core/engine/engine-core.js`，暴露 `window.IsekaiCore`；`engine-entry.js` 再把它映射回 `window.Isekai`。
2. 把 `web/meta.js` 等价复制到 `web/core/meta/meta-core.js`，暴露 `window.MetaCore`；`meta-entry.js` 映射回 `window.Meta`。
3. `web/index.html` 改为加载 core + entry，不再加载旧 `engine.js` / `meta.js`。
4. 旧 `web/engine.js` / `web/meta.js` 保留为兼容副本，供 `tools/simulate.mjs` 和旧脚本使用；不删除。
5. 切换前用 `tools/test_core_equivalence.mjs` 对比旧/新实现：40 个 engine seed + meta 操作序列；全部一致后才切入口。

## 证据

```text
node tools/test_core_equivalence.mjs
PASS engine-core equivalence (40 seeds)
PASS meta-core equivalence (upgrade/add/reset/bond/code/award/gift)
CORE EQUIVALENCE PASS
```

切换后浏览器 E2E：

```text
node tools/e2e.mjs xiuxian          E2E PASS
node tools/e2e_meta.mjs             META E2E PASS
node tools/e2e_gift.mjs             GIFT E2E PASS
node tools/e2e_media.mjs            MEDIA+STORE E2E PASS
node tools/e2e_run.mjs              RUN E2E PASS（首次 delta 断言偶发，重跑通过）
node tools/e2e_award.mjs            AWARD E2E PASS
```

## 后果

- 入口现在真正使用 core/engine 与 core/meta；`window.Isekai` / `window.Meta` ABI 未变。
- 旧 `engine.js` / `meta.js` 仍是重复实现；在删除前必须保持等价，后续可改为兼容 shim 或删除。
- `app.js` 仍未拆分到 `web/app/`，P5 的 app 流程迁移尚未完成。
- 浏览器 E2E 首次 `e2e_run` 在“属性变化行”断言上偶发失败；已把等待 delta 的推进上限从 24 提到 60，后续仍建议改成事件定向断言。
- `e2e_media` 原先会写正式 `saves/isekai.db`；已改为临时库 `_tmp\isekai_e2e_media.db`，并已验证正式库 hash 保持不变。
