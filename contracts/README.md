# v2 Contracts

> JSON Schema 契约目录。当前只定义格式，不代表现有 v1 代码已经接入。

## Schema

| 文件 | 用途 |
|---|---|
| `common.schema.json` | 通用 ID、时间、版本、能力定义 |
| `runtime-context.schema.json` | 三种 Runtime 的环境信息 |
| `save-snapshot.schema.json` | StorePort 的核心存档快照 |
| `save-bundle.schema.json` | SQLite 导入导出的外层元信息 |
| `store-error.schema.json` | 统一错误响应 |
| `plugin-manifest.schema.json` | 玩家插件清单和权限 |
| `api-v1.schema.json` | API v1 统一响应封套 |

样例位于 `contracts/examples/`，包括合法和非法输入。业务 API 的完整请求体设计见 `docs/human/V2-API-V1.md`。

## 规则

- 采用 JSON Schema Draft-07；
- Schema 只描述边界，不包含业务计算；
- 未知可选字段可忽略，必填字段缺失必须拒绝；
- ID 统一按字符串传输；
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
