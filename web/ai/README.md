# web/ai

P11 第一部分的**预留** AI 客户端门面（ADR-0060）。**当前没有被 `web/index.html` 加载**，
页面行为与存档路径不受影响。

- `ai-service.js`：经典脚本 + IIFE，暴露 `window.IsekaiAiService`（`create()` / `AiService`）；
- 只按契约与预留路由 `/api/ai/v1/capability`、`/api/ai/v1/generate` 通信，不持有、不发送任何凭据；
  请求带 `apiKey/api_key/...`、身份字段、存档字段、revision 或 `systemPrompt/messages` 会在 fetch 之前拒绝；
- 传输走 ADR-0058 的宿主会话规则：`credentials: 'include'`、`Content-Type: application/json`、
  写请求带 `X-CSRF-Token`（取自传入的 `session.csrfToken`，不落盘）；
- 不调用 StorePort、不写 localStorage：AI 文本不进存档；
- 插件**不得**通过 postMessage 或宿主全局触达本对象；将来若开放只能由宿主代理并声明权限。

测试：`node tools/test_ai_service.mjs`（fast gate 步骤 `ai-service`）。服务端对应物见 `server/ai_service.py`。
