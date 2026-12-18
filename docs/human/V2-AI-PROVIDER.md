# v2 AI Provider 边界（P11 第一部分）

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：**边界已冻结、接口已预留，未接路由、未发网络请求、未实现玩家 AI**。
> 决定记录见 `docs/decisions/ADR-0060-ai-provider-contract.md`；设计边界源头是 ADR-0003。
> 契约文件：`contracts/ai-capability.schema.json`、`contracts/ai-request.schema.json`、`contracts/ai-response.schema.json`。

## 1. 不变的四句话（ADR-0003）

1. 玩家 AI 当前不实现，只保留 `AiProvider` / `AiService` 接口；
2. Key 由服务端统一持有，**永远不下发浏览器**；
3. 通过 Provider Adapter 接 OpenAI 兼容接口、OpenCode 等；
4. AI 对话不进游戏存档。

`V2-API-V1.md §11` 的「API v1 暂不提供 AI 接口」仍然成立：`server/api_v1.py` 没有任何 `/api/ai/*` 路由。

## 2. 预留路由（未挂载）

```text
GET  /api/ai/v1/capability   → 能力描述（ai-capability）
POST /api/ai/v1/generate     → 有界文本生成（ai-request → ai-response）
```

服务端模块的 `startup_report()` 显式输出 `routed: false`。第二部分决定挂在哪里（独立 server 或 api_v1 的可选路由），
届时沿用 ADR-0058 的三道会话闸：Origin/Referer → 凭证（HttpOnly cookie）→ CSRF，写请求 `Content-Type: application/json`。

## 3. 三份契约

| 文件 | 谁发 | 要点 |
|---|---|---|
| `ai-capability.schema.json` | 服务端 → 客户端 | provider 清单、可服务 task、styleTag、限额；**不含 Key** |
| `ai-request.schema.json` | 客户端 → 服务端 | 只有 task + 有界文本；**无** system prompt / 存档 / revision / 凭据字段 |
| `ai-response.schema.json` | 服务端 → 客户端 | outputs 1..4 条、每条 ≤2000 字符；usage；`cached` |

冻结枚举：

```text
task      = event-text | npc-dialogue | life-summary
styleTag  = neutral | wuxia | xianxia | comedic | tragic | dark
world     = magic | xiuxian | city
kind      = openai-compatible | opencode | local-template
finish    = stop | length | filtered
```

请求里**没有** `systemPrompt` / `messages` / `promptTemplate`：系统提示词只有服务端注册表里有。
客户端想影响风格只能传枚举 `styleTag`；`temperature` 上限 1、`candidates` 上限 `min(maxOutputItems, 4)`、
`maxTokens` 上限 2048，服务端可再收紧。

## 4. 校验顺序（服务端 `validate_shape` + `pick_provider` + `AiService.generate`）

```text
1. 形状：非对象 / 凭据字段 / 禁用字段（身份、存档、revision、systemPrompt…）→ AI_INPUT_DENIED
2. envelope：requestId、clientVersion、未知顶层字段、task 枚举
3. 能力面：未开启 → AI_DISABLED
4. 输入：prompt 非空/长度/控制字符、styleTag、world、stage、vars、options
5. provider 选择：未知/禁用/不支持该 task 或 style → 同一 AI_PROVIDER_DENIED
6. 配额（按账号；形状错误不计数、不扣费）
7. replay：同 requestId 600 秒内返回 cached=true，不调适配器、不计费
8. 服务端提示词（未注册 → AiNotWired → AI_PROVIDER_ERROR, retryable=false）
9. 适配器（未注册同样 AiNotWired）；出站计划只在此时构造，Key 只进 header
10. 响应自检：redact、截断标记、凭据自检；扣配额、写 replay
```

## 5. 凭证与擦除

- 唯一读取点：`resolve_key()` 读环境变量 `ISEKAI_AI_KEY_<PROVIDER_ID>`；
- `ISEKAI_AI_PROVIDERS`（JSON 数组）里出现任何 key 字段会被**丢弃并告警**；
- capability / 响应 / 启动报告 / 错误消息在返回前自检 `find_secret_material()`；
- `redact()`：先按形状（`sk-…`、`Bearer …`），再按已知 key 值替换为 `***`；
- 适配器抛出的异常包装成 `AI_PROVIDER_ERROR` 时带上本进程 key 值做二次擦除；
- 浏览器端 `web/ai/ai-service.js` 不持有、不发送凭据；请求里带 `apiKey/api_key/...` 会在 fetch 之前**拒绝**。

## 6. 错误码（已进 `store-error.schema.json`）

| 码 | HTTP | 可重试 | 场景 |
|---|---|---|---|
| `AI_DISABLED` | 409 | 否 | 能力面整体关闭 / provider 无凭据 |
| `AI_PROVIDER_DENIED` | 403 | 否 | 未知、禁用、不支持该 task/style（同一消息） |
| `AI_INPUT_DENIED` | 400 | 否 | 形状非法、越界、控制字符、客户端凭据/身份/存档字段 |
| `AI_QUOTA_EXCEEDED` | 429 | 是 | 分钟次数或日 token 额度用尽 |
| `AI_TIMEOUT` | 504 | 是 | 适配器超时（第二部分接真实调用时使用） |
| `AI_PROVIDER_ERROR` | 502 | 是* | 适配器失败；`AiNotWired` 为否 |
| `AI_OUTPUT_DENIED` | 502 | 否 | 输出为空/非文本/带凭据形状，或响应自检失败 |

## 7. 计费与幂等

- `Quota`：`(account, 分钟)` 次数 + `(account, 日)` token；`requestsPerMinute=0` 是关闭开关；
- `ReplayCache`：`requestId` 幂等窗口 600 秒，重放返回 `cached=true`；
- **都是单实例内存态、重启清零、多实例不共享**——与 ADR-0059 的限速/登录锁定同样的限制。

## 8. 不支持 AI 进存档

- `ai-request.schema.json` 没有 revision / 存档字段；`AiService.generate()` 不调用任何 StorePort；
- `tools/contract-check.mjs` 结构性守卫：`ai-*.schema.json` 不得出现凭据字段名；
  `save-snapshot.schema.json` / `save-bundle.schema.json` 不得出现 `ai/aiChat/prompt/model/provider/...` 词名字段，
  bundle 的 `sections` 不得出现 AI 段。

## 9. 代码与门禁

| 文件 | 作用 |
|---|---|
| `server/ai_service.py` | 预留服务端：`AiService`、`clean_provider`、`build_capability`、`validate_shape`、`pick_provider`、`Quota`、`ReplayCache`、`plan_request`、`public_plan`、`redact`、`create_service` |
| `web/ai/ai-service.js` | 预留客户端门面（经典脚本 IIFE，`window.IsekaiAiService`；**未**被 `web/index.html` 加载） |
| `tools/test_ai_policy.py` | 服务端策略单测（纯逻辑，fast gate 步骤 `ai-policy`） |
| `tools/test_ai_service.mjs` | 客户端门面测试（vm + 假 fetch，fast gate 步骤 `ai-service`） |
| `tools/contract-check.mjs` | AI 契约与「进存档」结构性守卫 |

服务端环境变量：

```text
ISEKAI_AI_PROVIDERS   JSON 数组：provider 配置（不含 key）
ISEKAI_AI_KEY_<ID>    该 provider 的 key
ISEKAI_AI_ENABLED     1/true/on 才开启；默认关闭
```

## 10. 什么时候算 P11 完成（后续部分）

- 接上路由并跑通会话三道闸；真实 `openai-compatible` / `opencode` 适配器、超时与重试策略；
- 审计落库（请求、账号、task、usage，不落 Key）；配额/预算持久化与多实例共享；
- 提示词注册表与版本管理、输出过滤/审核策略、模型回落；
- UI 入口（用户主动触发、可关闭），插件**不能**直接触达宿主 `AiService`（只能经宿主代理并声明权限）；
- 部署层 TLS/HSTS、出网白名单、成本告警。
