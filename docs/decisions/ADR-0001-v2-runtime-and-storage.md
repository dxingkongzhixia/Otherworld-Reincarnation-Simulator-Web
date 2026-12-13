# ADR-0001：v2 运行模式与 SQLite 主存档

## 状态

Accepted

## 背景

项目需要同时支持离线浏览器游玩、本地服务游玩和在线网页服务。原有 localStorage 存档简单，但无法统一完整人生、插件状态、导入导出和在线存档模型。

## 决策

1. SQLite 是唯一主存档格式。
2. file:// 使用 SQLite WASM + IndexedDB。
3. 本地服务使用原生 SQLite。
4. 在线服务使用单实例服务器 SQLite。
5. localStorage 不保存游戏数据，只保存极小运行缓存。
6. 业务层通过 StorePort 访问存档，不感知具体存储后端。
7. 在线模式采用客户端计算、服务器持久化。
8. 在线写入使用 revision 乐观并发控制。

## 备选方案

### 继续使用 localStorage

放弃。数据结构与在线 SQLite 不一致，完整人生和插件状态扩展困难。

### 所有模式都依赖本地服务

放弃。无法保留 file:// 离线入口。

### 在线直接使用 PostgreSQL

暂缓。项目规模小，SQLite 单实例足够，先保留 Repository 迁移边界。

## 影响

- 需要引入浏览器 SQLite WASM 适配器。
- file:// 需要验证 IndexedDB 持久化兼容性。
- 导入导出以 SQLite 文件为主。
- 在线 API 必须做用户隔离、revision 和 schema 校验。
- 未来迁移 PostgreSQL 时只替换 Repository/Adapter。

## 验证要求

- file:// 创建、刷新、读取 SQLite 数据库；
- file:// 导出和导入数据库；
- 本地服务读写原生 SQLite；
- 在线服务多用户隔离；
- revision 冲突能够拒绝旧写入；
- 三种模式通过同一存档契约测试。
