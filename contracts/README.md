# v2 Contracts

> JSON Schema 契约目录。当前口径：Schema v6 / 两模式（local、remote），ADR-0108 / ADR-0109；插件世界/扩展契约 v2 按 ADR-0125 M0 固化（见 `docs/PLUGIN-WORLDS.md`）。契约与 `contract-check` 已接入门禁。

## Schema

| 文件 | 用途 |
|---|---|
| `common.schema.json` | 通用 ID、时间、版本、能力定义 |
| `runtime-context.schema.json` | Runtime 的环境信息（现行仅 local / remote 两模式） |
| `save-snapshot.schema.json` | v6 核心存档快照；`activeRun` 支持 core/content 旧结构与 plugin 分支（ADR-0125） |
| `save-bundle.schema.json` | SQLite 导入导出的外层元信息 |
| `store-error.schema.json` | 统一失败响应（`ok:false`、`requestId`、`error`、`meta`） |
| `plugin-manifest.schema.json` | **v2 插件 manifest**（`apiVersion: 2`，`format:"isekai-plugin"`；旧 v1 已退役） |
| `world-entry.schema.json` | 世界条目（runtime/data 恰好一个、flow/uiMode、权限枚举、包内路径、规范世界 id、slot contribution） |
| `plugin-package.schema.json` | 校验/解包后的不可变插件包描述符（manifest + files/hash/MIME + 字节限制） |
| `world-runtime.schema.json` | E5 `RuntimeResult` / `StateView` / `RunContext` / `FinishSummary` / `RunSnapshot` / 命令 / 统一错误码 |
| `wrp-message.schema.json` | WRP v2 宿主↔沙箱运行时消息（envelope、请求/应答约束、各消息 payload） |
| `plugin-run.schema.json` | 插件世界 `activeRun.pluginRun`（opaque snapshot + summary + 版本） |
| `declarative-world.schema.json` | ADR-0125 M4 Declarative World JSON-only世界包字段边界；root/事件引用、属性资源/HUD与可玩性由 package-loader做语义校验 |
| `api-v1.schema.json` | API v1 统一成功/失败响应封套 |
| `api-life-complete.schema.json` | `/lives/complete` 请求体（含 `awardRain`） |
| `ai-capability.schema.json` | 预留 AI 能力描述（provider 清单、task、styleTag、限额；不含 Key），ADR-0060 |
| `ai-request.schema.json` | 预留 AI generate 请求（有界文本，无存档/凭据/system prompt） |
| `ai-response.schema.json` | 预留 AI generate 成功响应 `data`（outputs、usage、cached） |

样例位于 `contracts/examples/`，包括合法和非法输入。样例文件名以 schema 基名开头：`<schema-base>.valid.json`、`<schema-base>.<variant>.valid.json` 或 `<schema-base>.invalid-*.json`；例如 `plugin-manifest-network.valid.json` 对应 `plugin-manifest.schema.json`。检查器按最长 schema 文件名前缀匹配，找不到对应 schema 视为契约失败。现行业务 API 与接口清单见 `server/README.md`；v2 设计期文档 `docs/human/V2-API-V1.md` 为历史参考。

## 规则

- 采用 JSON Schema Draft-07；
- Schema 只描述边界，不包含业务计算；
- **未知字段默认拒绝**，必填字段缺失必须拒绝；确需扩展时显式增加字段并升版本，不做静默忽略；
- 不透明记录 ID（事件、根事件、人生、插件、rain 等）统一按字符串传输；天赋 ID 等小型本地枚举仍可用整数；
- 时间统一使用 UTC ISO 8601；
- 旧 v1/v4 存档已废弃、不迁移（ADR-0106/0107/0109）；当前只接受 v6（v5 库首开自动迁 v6，见 `docs/SAVE-FORMAT.md`）；
- 修改 schema 必须同时新增 ADR、迁移说明和契约测试。
- ADR-0125 M0 起：旧插件 v1 manifest/EventPack 不再接受；新的 `plugin-manifest` / `world-entry` / `plugin-package` / `world-runtime` / `wrp-message` / `plugin-run` 由 `tools/test_extension_contracts.mjs` 锁定常量/限制/旧协议拒绝，逐条 valid/invalid 样例由 `tools/contract-check.mjs --all` 校验。

### AI 边界（ADR-0060）

- `ai-*.schema.json` 里**不得**出现凭据字段名（`apiKey` / `api_key` / `clientSecret` / `authorization` 等）——
  `contract-check` 的 `schema-meta` 阶段直接判失败；
- `save-snapshot.schema.json` 与 `save-bundle.schema.json` 里不得出现 AI 词名字段
  （`ai` / `aiChat` / `prompt` / `model` / `provider` / `usage` 等），bundle `sections` 也不得有 AI 段：
  AI 对话不进存档是门禁不是口号；
- 业务样例规则：`defaultProviderId` 必须指向 enabled provider、provider `tasks` ⊆ 根 `tasks`、
  `baseUrl` 必须裸 HTTPS origin、`defaultModel` 必须在 `models` 里、请求不得含控制字符、
  响应 `finishReason=stop` 不得 `truncated=true`、`outputs` 不得出现凭据形状；
- 非法样例变体名与预期失败关键字：`secret`→`additionalProperties`、`url`→`pattern`、`task`→`enum`、
  `oversize`→`maxLength`、`negative`→`minimum`。

## 校验顺序

```text
JSON 语法
→ schema 校验
→ 业务范围校验
→ revision 校验
→ 事务写入
```
