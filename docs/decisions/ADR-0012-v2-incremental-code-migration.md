# ADR-0012：以兼容 facade 进行渐进式代码迁移

## 状态
Accepted（设计，未实施）

## 背景
现有 `app.js`、`engine.js`、`meta.js`、`store.js` 已可玩且被 `file://`、SQLite、本地 E2E 依赖；一次性重写会破坏 `window.Isekai`、`window.Meta`、`window.Store` 和双后端能力。

## 决策
按 M0–M6 阶段迁移：先冻结 Runtime/StorePort 契约，再以 facade 包住旧实现，逐步抽取 engine/meta/app，最后切换三种 Store。保留只读 Legacy importer，迁移成功后停止旧 localStorage 写入。每阶段用同 seed 回放、E2E、契约测试和 migration marker 验证；失败只切回 active pointer，不反向改旧数据。

## 影响
迁移期间存在 compat 层和双读路径；新增代码必须遵守 Domain Core 无 DOM/SQLite 依赖。验收前不删除旧入口。

## 依据
`docs/human/V2-MIGRATION-OPS-UX.md §2`、`V2-DEVELOPMENT.md §4/§9`。
