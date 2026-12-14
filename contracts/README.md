# v2 Contracts

> JSON Schema 契约目录。当前只定义格式，不代表现有 v1 代码已经接入。

## Schema

| 文件 | 用途 |
|---|---|
| `common.schema.json` | 通用 ID、时间、版本、能力定义 |
| `runtime-context.schema.json` | 三种 Runtime 的环境信息 |
| `save-snapshot.schema.json` | StorePort 的核心存档快照 |
| `save-bundle.schema.json` | SQLite 导入导出的外层元信息 |
| `store-error.schema.json` | 统一失败响应（`ok:false`、`requestId`、`error`、`meta`） |
| `plugin-manifest.schema.json` | 玩家插件清单和权限 |
| `api-v1.schema.json` | API v1 统一成功/失败响应封套 |
| `api-life-complete.schema.json` | `/lives/complete` 请求体（含 `awardRain`） |

样例位于 `contracts/examples/`，包括合法和非法输入。样例文件名以 schema 基名开头：`<schema-base>.valid.json`、`<schema-base>.<variant>.valid.json` 或 `<schema-base>.invalid-*.json`；例如 `plugin-manifest-network.valid.json` 对应 `plugin-manifest.schema.json`。检查器按最长 schema 文件名前缀匹配，找不到对应 schema 视为契约失败。业务 API 的完整请求体设计见 `docs/human/V2-API-V1.md`。

## 规则

- 采用 JSON Schema Draft-07；
- Schema 只描述边界，不包含业务计算；
- **未知字段默认拒绝**，必填字段缺失必须拒绝；确需扩展时显式增加字段并升版本，不做静默忽略；
- 不透明记录 ID（事件、根事件、人生、插件、rain 等）统一按字符串传输；天赋 ID 等小型本地枚举仍可用整数；
- 时间统一使用 UTC ISO 8601；
- 现有 v1 数据必须经过迁移后才能声明符合 v2 schema；
- 修改 schema 必须同时新增 ADR、迁移说明和契约测试。

## 校验顺序

```text
JSON 语法
→ schema 校验
→ 业务范围校验
→ revision 校验
→ 事务写入
```
