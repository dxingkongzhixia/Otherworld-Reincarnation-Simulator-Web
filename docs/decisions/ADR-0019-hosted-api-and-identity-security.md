# ADR-0019：Hosted API 与游客身份安全边界

- 状态：已接受（设计阶段）
- 日期：2026-12-14
- 关联：`human/V2-API-V1.md`、`human/V2-CONTRACTS.md`

## 背景

v2 既支持未绑定游客，也支持在线 hosted 存档。原有 API 草案没有明确绑定时是否上传、密码哈希参数、session 生命周期、CSRF 和重放语义，容易把游客 id 当成认证凭据，或将安全字段写入存档。

## 决策

1. 游客首次生成 128-bit opaque `guestId`；未绑定游客只保存在本机，绑定上传必须显式确认。
2. 绑定/登录统一 HTTPS；密码用 Argon2id 哈希，服务端不保存明文；错误统一为 `AUTH_INVALID`，防止账号枚举。
3. access token 15 分钟；refresh token 仅在需要时启用、旋转且只存 hash。浏览器优先 HttpOnly Secure SameSite=Lax cookie，cookie 模式强制 CSRF 和 Origin 校验。
4. 写请求必须携带 requestId 和 expectedRevision；服务端按 account+requestId 幂等 24 小时，冲突不自动合并。
5. password、token、权限、内部 id 等字段出现即拒绝；导出文件永不包含这些字段。

## 后果

需要 session/replay 表、限速和审计；客户端不能依赖 localStorage 保存 token。离线模式不伪造 hosted 身份，迁移通过 SQLite 导入导出完成。
