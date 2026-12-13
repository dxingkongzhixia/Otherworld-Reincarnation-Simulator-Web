# AI 工作上下文：v2 架构

## 当前目标

把已完成的 APK 网页复刻整理为可维护、可服务化、可扩展插件和 AI 的浏览器项目。

## 不可破坏的事实

- `source/` 永不修改。
- `web/data/*.js` 是生成物，不能手改。
- Domain Core 不依赖 DOM、fetch、localStorage 或 SQLite。
- file:// 模式必须继续可用，存档改为 SQLite WASM + IndexedDB。
- 本地服务和在线服务都使用 SQLite。
- localStorage 不保存游戏数据，只允许极小运行缓存。
- 在线服务采用客户端计算、服务器存档。
- 在线保存必须带 revision。
- 插件不能直接 SQL 或直接接触密码、登录令牌。
- AI 当前只预留接口，不实现玩家 AI。
- StorePort 统一使用异步契约：`loadSnapshot`、`commitCheckpoint`、`recordLife`、`clearRun`、`listLives`、`exportBundle`、`importBundle`。
- `recordLife` 必须保证 profile、life、life_events、active_run 清理和 revision 递增在一个事务中完成。
- 详细契约见 `docs/decisions/ADR-0004-v2-runtime-store-contract.md`。

## AI 执行规则

1. 动手前先读 `docs/human/V2-DEVELOPMENT.md` 和相关 ADR。
2. 先判断改动属于 Domain、Application、Adapter、UI 还是 Plugin。
3. 不把逆向推测写成事实；没有动态证据时标为 `unverified`。
4. 不直接修改生成数据、APK 输入或在线数据库。
5. 任何存档字段改动必须同步 schema、迁移、导入导出和测试。
6. 任何插件 API 改动必须更新 manifest、权限和版本契约。
7. 改完必须运行对应测试门禁，并记录结果。

## 运行模式

```text
standalone → BrowserSqliteStore → SQLite WASM + IndexedDB
local      → LocalSqliteStore   → tools/serve.py + SQLite
hosted     → RemoteSqliteStore  → HTTPS API + server SQLite
```

## 任务输出要求

每个结构化改动应包含：

- 目标和影响范围；
- 修改文件；
- 新增或变更的契约；
- 测试命令和结果；
- 是否需要迁移旧存档；
- 是否需要更新 ADR。
