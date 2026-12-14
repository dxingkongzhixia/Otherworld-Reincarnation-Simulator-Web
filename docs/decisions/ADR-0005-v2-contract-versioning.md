# ADR-0005：v2 契约和版本管理

## 状态

Accepted

## 决策

v2 建立独立契约层，所有 Runtime、Store、Save Bundle、Plugin Manifest 和 API 都必须带版本。

核心契约：

```text
RuntimeContext
SaveSnapshot
StorePort
SaveBundle
StoreError
PluginManifest
API v1
```

统一规则：

- 未知字段默认拒绝，缺少必填字段拒绝；
- 格式升级必须迁移；
- 不透明记录 ID 用字符串传输，天赋 ID 等小型本地枚举可用整数；
- 时间使用 UTC ISO 8601；
- revision 冲突不自动合并；
- `recordLife` 必须原子提交；
- `collectAwardBall` 必须原子且幂等；
- 插件不能直接访问数据库。

## 原因

没有独立契约时，三种 Store 会产生不同的数据行为，插件和在线 API 也会直接耦合内部实现。契约层可以让本地、浏览器和服务器实现共享测试。

## 影响

- 正式编码前需要建立 `contracts/` 目录和 schema 文件；
- 现有 `window.Store` 需要通过兼容层逐步迁移到异步 StorePort；
- file:// 需要 SQLite WASM + IndexedDB 兼容性测试；
- 导入导出、插件状态和在线 API 必须使用同一份版本规则。

## 验证

- 三种 Store 通过同一份 SaveSnapshot 契约测试；
- file:// 刷新后数据库仍可恢复；
- 导入导出后 profile、activeRun、lives、lifeEvents 和 pluginState 不丢失；
- revision 冲突会被拒绝；
- 一世结算不会出现部分成功。
