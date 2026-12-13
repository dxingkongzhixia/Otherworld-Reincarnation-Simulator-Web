# ADR-0004：Runtime / StorePort 契约

## 状态

Accepted

## 背景

v2 同时支持 file://、本地服务和在线服务。若业务代码直接调用 localStorage、SQLite 或 fetch，三种模式会逐渐分叉，插件、导入导出和在线同步也会重复实现。

## 决策

1. 使用 `RuntimeContext` 描述当前运行模式和能力。
2. 使用统一异步 `StorePort` 隔离存档实现。
3. 使用 `SaveSnapshot` 作为跨模式的核心存档对象。
4. 使用 `commitCheckpoint` 处理普通保存，使用事务型 `recordLife` 处理一世结算。
5. 所有在线保存携带 revision，冲突不自动合并。
6. SQLite 是主存档格式，JSON 只用于交换和调试。
7. 通过旧存档 Importer/Migrator 迁移 localStorage v1 和本地 SQLite schema v3。

## 备选方案

### 继续让业务层直接调用 Store 实现

放弃。会把 file://、本地服务和在线服务逻辑混在 UI 和 Meta 中。

### 同步 API 与异步 API 并存

放弃。SQLite WASM、IndexedDB 和 HTTPS 都是异步边界，混用会制造竞态和不一致保存。

### 每个按钮直接保存整份数据库

放弃。普通事件应在浏览器内运行并按 checkpoint 防抖；关键操作才需要事务型立即保存。

## 影响

- 现有 `window.Store` 需要提供兼容包装层。
- `Meta` 和 `app.js` 的同步保存调用需要逐步迁移到异步 Application Service。
- 需要新增 `contracts/` 中的 schema 文件。
- 需要为 file:// 增加 SQLite WASM + IndexedDB 初始化和兼容性测试。

## 验证

- 三种 Store 均通过同一份 SaveSnapshot 契约测试；
- file:// 刷新后数据库仍可恢复；
- 导入导出后 profile、active_run、lives、life_events 和 plugin_state 不丢失；
- revision 冲突会被拒绝；
- 一世结算不会出现部分成功。
