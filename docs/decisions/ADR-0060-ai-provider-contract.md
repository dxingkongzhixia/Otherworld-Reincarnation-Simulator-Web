# ADR-0060：AI Provider 边界冻结（P11 第一部分）

- 状态：已接受（P11 第一部分：只冻结边界与预留接口，不实现玩家 AI）
- 日期：2026-12-14
- 关联：`contracts/ai-capability.schema.json`、`contracts/ai-request.schema.json`、
  `contracts/ai-response.schema.json`、`contracts/store-error.schema.json`、
  `server/ai_service.py`、`web/ai/ai-service.js`、`tools/contract-check.mjs`、
  `tools/test_ai_policy.py`、`tools/test_ai_service.mjs`、`tools/check.mjs`、
  `docs/human/V2-AI-PROVIDER.md`、ADR-0003、ADR-0058、ADR-0059

## 背景

ADR-0003 冻结了 AI 的四句话：**玩家 AI 当前不实现，只保留 `AiProvider` / `AiService`；
Key 由服务端统一持有；通过 Provider Adapter 接 OpenAI 兼容接口、OpenCode 等；AI 对话不进存档。**
但直到本轮之前，这四句话没有任何契约、代码或门禁落地，「预留接口」只存在于文档里。
`V2-API-V1.md §11` 同时写着 **API v1 暂不提供 AI 接口**，所以 P11 不能顺手把 `/api/v1/ai/*` 挂上去。

接入真实模型时最容易出错的不是调用（那是几十行），而是下面这些**一旦上线就难改**的边界：

1. Key 从哪里来、能不能出现在 capability 描述、响应体、错误消息、日志里；
2. 客户端能不能给 system prompt、能不能递整份存档、能不能指定模型/温度/候选数；
3. 一次超时重试要不要付两次钱；一个账号能不能烧光运营者的额度；
4. AI 文本会不会被顺手写进 `SaveSnapshot` / `save-bundle`；
5. 错误拒绝是否给出「这个 provider 存在但你没权限」这类枚举信号。

所以第一部分只做这些边界，不接路由、不发任何网络请求、不实现玩家 AI。

## 决策

### 1. 三份契约，枚举冻结

- `ai-capability.schema.json`：服务端下发的能力描述（provider 列表、可服务 task、styleTag、限额）。
  `provider` 只含 `id/kind/label/enabled/baseUrl?/models/defaultModel?/tasks/styleTags`，`additionalProperties:false`。
- `ai-request.schema.json`：客户端 generate 请求。
  `required: requestId, clientVersion, task, input.prompt`；`task` 枚举固定为
  `event-text / npc-dialogue / life-summary`；`styleTag` 枚举固定为
  `neutral / wuxia / xianxia / comedic / tragic / dark`（以枚举代替自由文本 system prompt）；
  请求**没有** `systemPrompt`、`messages`、`snapshot`、`save`、`revision`、`expectedRevision`；
  文本上限 8000 字符、`vars` 最多 16 项且每项 ≤400 字符、`stage` 0..999、
  `temperature` 0..1（发散度由服务端兜底，不允许客户端放大）。
- `ai-response.schema.json`：成功响应 `data`。`outputs` 1..4 条、每条 ≤2000 字符；
  `finishReason` 只能是 `stop / length / filtered`；多余输出会被截断并置 `truncated=true` + `finishReason=length`。
- 7 个错误码进入共享错误契约 `store-error.schema.json`：
  `AI_DISABLED / AI_PROVIDER_DENIED / AI_INPUT_DENIED / AI_QUOTA_EXCEEDED / AI_TIMEOUT / AI_PROVIDER_ERROR / AI_OUTPUT_DENIED`。
  `AI_QUOTA_EXCEEDED / AI_TIMEOUT / AI_PROVIDER_ERROR` 可重试，其余不可。

### 2. 路由只预留，不接

```text
GET  /api/ai/v1/capability
POST /api/ai/v1/generate
```

`server/api_v1.py` **没有**任何 `/api/ai/*` 处理分支；`server/ai_service.py` 的 `startup_report()`
显式输出 `routed:false`。「API v1 暂不提供 AI 接口」保持成立，这两条路由属于独立于 API v1 的预留面，
P11 第二部分才决定挂在哪里（独立 server 还是 api_v1 的可选路由）。

### 3. 凭证只在服务端进程环境里

- 唯一读取点 `resolve_key()`：环境变量 `ISEKAI_AI_KEY_<PROVIDER_ID>`；
  provider 配置（`ISEKAI_AI_PROVIDERS`，JSON 数组）里若出现 key 字段会被**丢弃并告警**，不会被采用。
- capability、响应、启动报告、错误消息在返回前都过 `find_secret_material()` 自检；
  capability/响应若会被迫暴露凭据则直接以 `AI_OUTPUT_DENIED` 拒绝。
- `redact()` 先按形状（`sk-…`、`Bearer …`）再按已知 key 值替换为 `***`。provider 适配器抛出的异常在
  包装成 `AI_PROVIDER_ERROR` 时带上本进程的 key 值做二次擦除——provider 的错误体经常会回显请求头。
- 浏览器侧 `web/ai/ai-service.js` 不持有、不发送任何凭据；请求体里出现 `apiKey/api_key/...` 字段会被
  前端**直接拒绝**（不是静默删除——静默删除会让调用方以为自己的 key 生效了）。

### 4. 一个身份只来自会话，一个拒绝不泄露枚举

- `AI service` 的请求里不允许出现 `userId/accountId/profileId/...`（与 ADR-0058 的顶层拒绝一致），
  身份由调用方传入 `account`（将来由会话解析）。
- 未知 provider、被禁用的 provider、不支持该 task/style 的 provider，**同一错误码同一消息**
  `AI_PROVIDER_DENIED`；`AI_DISABLED` 只在能力面整体关闭时出现。
- 校验顺序固定：形状/禁用字段 → envelope 与 task → 能力面是否开启 → 输入边界 → provider 选择 →
  配额 → replay → 服务端提示词 → 出站计划。配额检查在 provider 选择之后、replay 之前，且**形状错误不计数**。

### 5. 计费与幂等

- `Quota`：按 `(account, 分钟桶)` 限制次数、按 `(account, 日桶)` 限制 token；`requestsPerMinute=0` 是关闭开关，
  负值表示不限。**内存态、单实例、重启清零**，与 ADR-0059 的限速/锁定同样的限制，记录在这里而不是假装没有。
- `ReplayCache`：同一 `requestId` 在 600 秒内重放返回同一结果并置 `cached=true`，不再调用适配器、不再计费。
  V2-API-V1 §10 允许网络错误重试；没有 replay 的话，一个真正到达 provider 的超时会被付两次。
- `AiService.generate()` 会先检查配额再查 replay（顺序见上条），失败不扣配额、不写 replay。

### 6. AI 文本不进存档，且这是门禁不是口号

- AI 请求/响应里不出现 revision 与存档结构；`AiService.generate()` 不调用任何 StorePort。
- `tools/contract-check.mjs` 新增结构性守卫：
  - `ai-*.schema.json` 里出现任何凭据字段名（`aikey/apikey/clientsecret/authorization/...`）→ `schema-meta` 失败；
  - `save-snapshot.schema.json` / `save-bundle.schema.json` 出现 AI 词名字段（`ai/aiChat/prompt/model/provider/...`）
    或 bundle `sections` 出现 AI 段 → `schema-meta` 失败；
  - AI 能力描述的业务规则：provider id 唯一、`defaultProviderId` 必须指向 enabled provider、
    provider 的 `tasks` ⊆ 根 `tasks`、`baseUrl` 必须是裸 HTTPS origin、`defaultModel` 必须在 `models` 里、
    `enabled` 与 enabled provider 的存在性必须一致；
  - AI 请求里出现控制字符 → 业务规则失败；AI 响应 `finishReason=stop` 且 `truncated=true` → 失败；
    `outputs` 出现凭据形状 → 失败。

### 7. 系统提示词只存在于服务端

- `register_system_prompt(store, task, text)` / `system_prompt(store, task)`；未注册时抛 `AiNotWired`（映射为
  `AI_PROVIDER_ERROR`, `retryable=false`）。客户端 `systemPrompt/promptTemplate/messages` 字段直接 `AI_INPUT_DENIED`。
- `plan_request()` 把 `messages[0]` 固定为服务端提示词、`messages[1]` 为客户端有界文本。
- `public_plan()` 给出删掉所有 header 值的版本用于日志/审计；`plan_request()` 是本模块唯一合法带 key 的对象。

### 8. 默认关闭，坏配置不拖垮能力面

- `ISEKAI_AI_ENABLED`（`1/true/on`）才开启；未提供 key 的非本地 provider 自动降级为 `enabled:false` 并告警，
  而不是报错让整个 capability 端点挂掉；`baseUrl` 不合法（非 https、带 userinfo/path、IP 字面量、回环）时
  丢掉 origin 并告警；`local-template` 永远不对外给 origin。
- `build_capability()` 只在「表面开启且至少一个 provider enabled」时 `enabled=true`；关闭时仍返回它将来会服务的
  `tasks` 列表，便于客户端显示「暂不可用」而不是猜。

## 影响

- 新增契约 3 个、合法/非法样例 9 个；`contract-check` 6 个阶段全 PASS（31 个文件、20 个样例）。
- 新增服务端纯逻辑模块 `server/ai_service.py`（纯标准库、Python 3.8+、无网络、无数据库）、
  客户端预留门面 `web/ai/ai-service.js`（经典脚本 IIFE，**未**被 `web/index.html` 加载）、
  两个 fast-gate 测试 `tools/test_ai_policy.py` / `tools/test_ai_service.mjs`。
- `web/index.html`、`server/api_v1.py`、`web/runtime/*`、存档 schema 均未改；`file://` 与 `http` 默认存储
  路径不受影响；无迁移需求。
- `check.mjs` fast gate 增加 `ai-policy` / `ai-service` 两步，fast 现在 25 步（20 pass / 5 skip，skip 全是缺 APK 的 reverse）。

## 验证

```text
node tools/contract-check.mjs --all         CONTRACT CHECK PASS
python tools/test_ai_policy.py              AI POLICY TEST PASS
node tools/test_ai_service.mjs              AI SERVICE TEST PASS
node tools/check.mjs --json                 ok=true（25 步：20 pass / 5 skip）
```

## 仍未闭合 / P11 后续

- 没有真实 provider adapter、没有出网、没有超时重试策略、没有审计落库（`auth_audit` 之外的 AI 审计表）；
- 配额与 replay 都是单实例内存态，重启清零，多实例不共享；
- 路由未接、没有 UI 入口、没有插件可达性设计（插件**不得**直接触达宿主 AiService，将来只通过宿主代理并需 manifest 声明）；
- 成本估算（`tokensPerDay` 目前按响应 usage 记账，预算告警/硬上限策略未定义）；
- 提示词版本管理、输出过滤/审核策略、模型回落、TLS/部署层仍欠。

这些属于 P11 第二部分及以后，本 ADR 只冻结边界。
