# ADR-0020：插件沙箱、权限与 postMessage 协议

- 状态：已接受（设计阶段）
- 日期：2026-12-14
- 关联：`human/V2-CONTRACTS.md`、`human/V2-API-SECURITY-PLUGIN.md`

## 背景

v2 第一版允许用户导入本地插件，但插件可能包含任意 JavaScript、联网和持久化状态。若直接运行在游戏页面，插件可读取 cookie、令牌、存档或调用任意 API。

## 决策

1. 每个插件运行在 `sandbox="allow-scripts"` 的 iframe，不授予 same-origin、top-navigation、popups、modals；不能访问宿主 DOM、cookie、存储和 SQLite。
2. manifest 声明最小权限；第一版仅开放脱敏 session/history、受限 UI、自有 storage、声明域名的 network。不存在读 token、写存档、SQL 权限。
3. 插件不得直接 fetch；`net.request` 必须经宿主代理，精确匹配 HTTPS origin，剥离 Cookie/Authorization/Referer，并限制方法、大小、超时和频率。
4. 宿主与 iframe 使用带版本、pluginId、一次性 nonce、request id 的 postMessage 信封；校验 source、origin、nonce 后才分发。未知字段可忽略，未知方法拒绝。
5. 插件状态按 pluginId 隔离并受 quota；崩溃隔离在 iframe，连续崩溃自动禁用。

## 后果

插件能力边界清晰且可审计，但需要实现消息路由、代理和权限确认 UI。未来若采用同源 iframe 或扩展更多权限，必须另开 ADR，不得默认为现有插件放宽能力。
