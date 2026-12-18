> **2026-12-18 最新口径（ADR-0109，取代下文的三模式描述）**：只保留两种模式——**本地一键启动**（`start-local.bat` / `start-local.sh` → 优先系统 Python，缺失时自动解压并调用 `vendor/python` 内置 Windows/Linux x64 运行库 → `tools/serve.py` → `LocalSqliteStore` 同源 RPC）与**服务器模式**（hosted `server/api_v1.py` + Caddy 根路径跳转 `?store=remote` → `RemoteSqliteStore` + 登录浮层；`deploy/run-hosted.sh` 无系统 Python 时同样使用内置 Linux 运行库）。`BrowserSqliteStore` / sql.js / IndexedDB `isekai-wasm-v5` / `FallbackStorePort` / `sqlite-core.js` / `schema-v6.js` / `?store=browser` 模式记忆均已删除；直接 `file://` 打开不再支持（立即显示 `#file-blocked` 静态指引，不加载 app/Store、不发请求；`?localBase=` 与 `?store=remote&remoteBase=` 仅内部测试钩子），旧浏览器存档直接放弃。本地断连显示 `#boot-error` 重试层，remote 未登录停在上层登录浮层且不写本地 guest 存档。Schema 仍为 v6（`db/schema-v6.sql`），v5 自动迁 v6（ADR-0108）。详见 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 与 `vendor/python/README.md`。

> **2026-12-18 存储口径（ADR-0108 取代上一条的 v5 口径；优先于下文历史描述）**：v1 与 v4 仍全盘废弃；当前唯一 `db/schema-v6.sql`（`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}`，`lives`/`life_events`/`save_revisions` 保留；新增 `event_votes`/`event_stats`）。v5 库首次打开自动迁到 v6（`profile.eventVotes` 搬入关系表），v4 及更早直接拒绝 `MIGRATION_REQUIRED`。`file://` 默认 `browser` → `BrowserSqliteStore`（IndexedDB 名沿用 `isekai-wasm-v5`）；`http(s)` → `LocalSqliteStore`（`serve.py` 同源 RPC，默认库 `saves/isekai-v5.db`，内部 schema 自动为 v6）；`?store=remote` → hosted API；`?store=v1` / `?store=v4` / `?dualwrite=1` 与旧存储均已移除。事件投票（ADR-0108）：`browser`/`local` 按 profile，hosted 按 IP 哈希每设备一票，`event_stats` 跨账号聚合；hosted 仅对 `--trusted-proxy` 读取 `X-Forwarded-For`。详见 `docs/decisions/ADR-0106-remove-v1-and-v5-document-state.md`、`ADR-0107-discard-v4-and-browser-mode.md`、`ADR-0108-event-votes-relational-and-ip-limit.md`。

# 项目整体功能清单与评价

> 面向接手者/读者的总览。功能状态截至 2026-12-14（ADR-0065，提交 `ffe0392` 之后）。
> 设计与历史细节看 [HANDOVER-V2.md](HANDOVER-V2.md)、[human/V2-FINAL-DESIGN-STATUS.md](human/V2-FINAL-DESIGN-STATUS.md) 与 `decisions/`。
>
> **定位**：同人向 APK 逆向复刻 + v2 架构重构。v1 玩法完整可玩，v2 的存储、在线服务、插件、AI 预留与工程门禁已落地；
> 剩余增强项按同人项目定位已搁置（见 HANDOVER-V2 §0）。

## 1. 核心玩法（v1 复刻）

- 双世界：魔幻、修仙（都市世界按原版禁用）。
- 一生流程：选世界 → 开局属性 → 选天赋 → 事件推进 → 分支选择 → 结局结算 → 人生流水。
- 属性与天赋：八维属性、天赋池；羁绊天赋 89–93 按 SR 5/15/20、SSR 5/15 阈值解锁。
- 中途续玩：进行中的一世单独保存，主菜单「继续上一世」，刷新/重开可恢复。
- 经验雨：结算经验拆成待收集奖励球，逐球幂等收集，灵元只记一次；刷新后可继续。
- 元进度：灵魂强化（升级/加点/重置）、灵魂羁绊（礼物/对话/好感/升级）、礼包码。
- 人生流水：每世结局与逐条事件历史。
- 表现层：Spine 立绘（3.8.99，78 骨 / 5 段动画）、3 首 BGM + 5 类音效 + 静音开关；
  缺资源时进入程序化简易模式，不白屏。

## 2. 数据与逆向还原规模

- 事件库：魔幻 6188 条 / 修仙 4554 条；反汇编方法地址表 55,832 个；API-MAP 覆盖 434 个业务类。
- 元数据：礼物 14、对话 10、兑换码 3。
- 美术/音频：218 张纹理已导出（15 张接入界面）、8 段音频（3 BGM + 5 类 SFX）。
- `source/` APK 永不修改；生成数据均可由脚本重跑。

## 3. 存档与运行模式（v2）

- `file://` 双击即玩：默认 **v4**（sql.js WASM + IndexedDB，WASM 内嵌，无网络/构建/服务器）；首次自动导入
  v1 localStorage 档案，带备份与一次迁移报告。
- `http(s)` 默认 **local v4**：`python tools/serve.py` 同源挂载 `/api/v1/store/rpc`，落 `saves/isekai-v4.db`
  （`--v4-db` 可换）；store 不可达自动回退 v1 原生 SQLite（`saves/isekai.db`）。
- 显式入口：`?store=v1`（旧 localStorage / serve.py 原生 SQLite，不下载 sql.js/WASM）、`?store=v4`、
  `?store=local`、`?store=remote`（hosted API + 登录/绑定浮层）。
- M6 收窄：v4/local/remote 主入口不再把写入镜像回 legacy；`?dualwrite=1` 仍保留观察模式；
  回滚到 v1 只看到迁移前副本（v4 数据保留）。
- v4 SQLite schema（14 张表）、v3→v4 迁移（dry-run / 备份 / 原子替换 / 回滚校验）、StorePort 兼容层
  （StoreCompat / LegacyStorePort / DualWriteStorePort / Browser·Local·Remote 适配器）。
- 存档导入/导出 UI：SQLite bundle 导出、preview、导入前回滚备份；revision 冲突弹窗（重新载入 / 下载本地快照）。
- 模式判定唯一实现：`web/runtime/store-default.js`，优先级 `显式 ?store= > ?dualwrite=1 > 记忆 > 协议默认`。

## 4. 在线服务与安全（hosted API）

- 账号：游客 bind、login、refresh、logout、session；Argon2id；access 15 分钟 / refresh 30 天旋转。
- 会话：凭证在 `HttpOnly` cookie（页面读不到、localStorage 不存 token）；会话绑定 CSRF；
  Origin/Referer 白名单；Content-Type 强制。
- 限速与防爆破：auth/write 限速、`(账号, IP)` 指数退避锁定（SQLite 持久化，重启保持、同库进程共享；
  锁定期响应与密码错同形）。
- 数据接口：profile、composite checkpoint、run、lives/生命流水、`awards/collect`、`rewards/redeem`、
  按用户 export/import（preview + commit token + revision）、插件状态。
- 一致性：`expectedRevision` 冲突检测、`requestId` 幂等、导出排除密码/token/AI Key/内部 ID。
- 加固：过期 sessions/replays/import tokens 清理、`--bind`、可选 `--ip-allowlist`（回环始终放行）、
  `/health`、错误码体系。
- 配套：hosted 浏览器 E2E、备份/恢复脚本、Caddy/systemd/备份 timer/健康巡检/告警模板与演练 runbook。

## 5. 插件系统

- Manifest 契约：字段/权限/网络域名对齐 schema，未知字段拒绝，入口防穿越。
- 沙箱：sandbox iframe、nonce 握手、postMessage capability API（runtime/session/history/ui/storage/net）。
- 权限：安装前确认；网络经宿主代理（HTTPS origin 白名单 + 方法限制 + 大小/超时）；
  插件拿不到 DOM/Cookie/Token/密码/SQL，也接触不到 AI 门面。
- 管理与持久化：安装/启用/禁用/卸载/刷新自动恢复；源码与 manifest 分库，状态经 StorePort 进 `plugin_state`。
- 正式入口：右上角自挂载插件面板，`web/index.html` 已加载四个插件脚本（ADR-0063）。

## 6. AI 预留（按决定搁置）

- 三份契约 `ai-capability` / `ai-request` / `ai-response` + 7 个 AI 错误码。
- `server/ai_service.py`：默认关闭、Key 只在服务端环境变量、配额与 requestId replay、凭据擦除、
  出站计划与公开计划；`web/ai/ai-service.js` 客户端门面（未加载）。
- **不接路由、不发网络、不实现玩家 AI**；契约门禁保证 AI 不进存档（ADR-0060）。

## 7. 逆向与可复现工具链（reverse-kit）

- APK 信息/安全解包、Il2CppDumper 包装、AArch64 反汇编 / `disassemble` / `scan-strings` 包装、`dump_to_api`。
- 复现门禁：`reproduce` / `verify-manifest`，生成数据逐字节比对，记录 source/input/output hash 与命令。
- 证据体系：pipeline 声明与执行器、evidence 报告、claim registry、method VA/offset evidence。
- 无 `source/` 时测试明确 SKIP 不崩溃；仓库不提交 APK/素材/存档。

## 8. 质量门禁与测试

- 契约门禁 `contract-check`：11 个 schema / 20 个样例 / 44 处 `$ref`，含敏感字段、AI 进存档结构守卫。
- fast gate：26 步，22 pass / 4 skip（skip 均为缺 APK 的 reverse）。
- full gate（本地 `--all`）：49 步，45 pass / 4 skip，含 6 套 v1 浏览器 E2E、v4/local/plugin-entry/hosted 浏览器
  E2E、API、remote store、export/import、插件 host/manager/UI、备份恢复、reverse-kit、部署模板。
- 其他：core 行为摘要自检、`repo_guard` 资源守卫、`test_check` 自检；CI push 跑 fast-gate，
  full-gate 手动触发（云端 full 未跑，按决定不做重点）。

## 9. 文档体系

- **ADR-0001～0066**（连续无缺号；本轮 0061 http 默认 local/M6、0062 app 拆分、0063 插件正式入口、
  0064 hosted 持久化/refresh CSRF、0065 reverse-kit/运维、0066 存档导入/导出与冲突 UI）。
- 14 篇 `docs/human/V2-*`、`contracts/README`、各目录 README、`HANDOVER-V2`、`V2-FINAL-DESIGN-STATUS`、
  `TESTING`、`INDEX`、运行手册；已完成内容均有「契约/ADR + 实现 + 测试」对应。

## 10. 开源与资源边界

- `repo_guard` + `.gitignore`：APK、解包物、`web/assets`、`web/data/spine.js`、存档、截图不入库；
  文字数据可提交。
- `restore_assets.py`：本地/relay/APK/fallback 资源链；clone 后可从 APK 或镜像恢复；缺资源自动简易模式。

---

## 11. 评价

### 总体

对同人复刻项目而言，完成度与工程化程度明显高于同类作品：不仅把 Unity/IL2CPP 手游的数据、公式、文案还原到可玩
网页版，还补齐了多存储模式、在线 API、插件沙箱、契约与 ADR 体系、自动化门禁和开源资源合规。核心体验完整，
没有「演示用半成品」的感觉。

### 优点

1. 还原扎实、有证据链：规则/数值/阈值/文案来自反汇编并有 claim/method evidence；不靠猜或改数值凑体验。
2. 离线优先、门槛极低：双击即玩，无构建/npm/服务器；缺资源进入简易模式不白屏。
3. 架构与演进意识强：StorePort 抽象、渐进迁移、双写观察、M6 收窄、契约先行、65 篇 ADR 记录决策。
4. 安全边界认真：HttpOnly cookie 会话、会话绑定 CSRF、Origin/Referer/Content-Type 三重闸、限速与退避锁定、
   导出不含敏感信息、插件触达不到宿主凭据——在同人项目里少见。
5. 测试与门禁可复用：本地全量 49 步全绿；契约、策略单测、浏览器 E2E、备份恢复、部署模板均有覆盖。
6. AI 预留干净：契约把「Key 只在服务端、客户端不能传 system prompt/存档/revision、AI 不进存档、
   拒绝不泄露枚举」写成机器门禁，未来接真实模型不易做歪。
7. 合规意识：素材/APK/存档不入库，资源恢复走独立链，公开仓库只留代码与文字数据。

### 不足与风险

1. 复杂度偏高：同时存在 v1 旧路、v4 三适配器、hosted、插件、AI 契约与 65 篇 ADR，概念与文档量大，
   长期单人维护成本高。
2. hosted 线上只适合自用/小圈子：单实例 SQLite；多节点分布式限速/锁定、TLS/HSTS 真实演练、设备指纹/
   验证码等未做（已搁置）；文档明言补齐前不应直接公网暴露。
3. AI 目前是空壳：只有契约、策略层与未挂载门面，没有真实 provider/路由/审计/UI。
4. 少量玩法细节未确证：属性变化文案前缀/分隔符、`TalentData` 八维消费路径、都市世界禁玩原因等，
   不影响主流程但影响「100% 还原」的说法。
5. 技术/环境约束：为兼容 `file://` 全部经典脚本 + 全局变量，无模块化/打包；浏览器验证基本只覆盖 Chrome；
   完整复现依赖 APK 或资源 relay，clone 后缺素材只进简易模式。
6. 质量保障依赖本地环境：`_tmp` 依赖（puppeteer/sql.js/argon2）需另备；云端 CI 只跑 fast-gate，
   full-gate 未在云端执行。
7. 规模与需求不完全匹配：按同人项目定位，部分能力（hosted/多实例/插件正式化/完整 reverse-kit 流水线）
   投入大于实际需求，这也是剩余增强项被合理搁置的原因。
8. 版权边界：素材版权归原作者，只能本地研究、不得对外分发——这是项目性质决定的根本限制。

### 综合评价

- 作为可玩复刻：★★★★★ —— 双世界、完整一生循环、元进度、经验雨、续玩、立绘音频齐全，离线即开。
- 作为逆向研究样本：★★★★★ —— 数据、方法地址、公式、文案结构可追溯，claim/evidence 体系完整。
- 作为工程架构示范：★★★★☆ —— 契约/ADR/测试/安全边界扎实，扣分在复杂度与维护成本。
- 作为在线服务：★★★☆☆ —— 功能齐全、安全前提清晰，但单实例 + 未做 TLS/多节点，定位自用/小圈子。
- 作为 AI 能力：★☆☆☆☆ —— 有意只留边界阶段，未实现。

**一句话结论**：完成度很高、工程规范强于绝大多数同人项目的复刻作品；主线玩法与本地体验已完整，
高级项（AI、多节点、插件增强、真实运维演练）对同人项目非必要，搁置合理。
