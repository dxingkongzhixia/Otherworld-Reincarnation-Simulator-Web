# 项目整体功能清单与评价（2026-12-27 更新）

> Audience overview of the current project. As of 2026-12-27; see ADR-0109 and ADR-0126 for storage modes, ADR-0108 for the v6 vote schema, and ADR-0125 for the v2 plugin/extension platform.
> 设计史见 [HANDOVER-V2.md](HANDOVER-V2.md)、[decisions/](decisions/) 与 [HANDOVER.md](HANDOVER.md)。
>
> **定位**：同人向 APK 逆向复刻 + v2 架构重构。玩法、本地一键启动、hosted 服务器、插件、AI 预留与工程门禁已落地；
> 剩余增强项（多节点、AI 实际路由等）按同人项目定位已搁置。

## 1. 核心玩法

- Worlds: current playable payloads contain 6,912 magic events / 160 roots (6,188 in the base source pack plus 724 overlay adds; 271 patch entries over 268 unique ids) and 4,554 xiuxian events; the city world remains disabled as in the original. The magic world's five-continent story lines, 87 static + 429 measured balance claims and round-12 narrative/terminology pass are locked by `tools/test_magic_bellfall.mjs`, `tools/test_magic_combat.mjs`, `tools/test_magic_region_docs.mjs` and `tools/audit_world.mjs --world magic --full --strict` (0 P0/P1/P2).
- 一生流程：选世界 → 天赋（10 抽 / 3 选 / 重抽 / 全都要）→ 属性分配（20 点 / 长按 / 随机）→ 事件推进（分支/行内选项/属性变化）→ 结算 → 分享/再次转生。
- 八维属性与天赋池；羁绊天赋 89–93 按 SR 5/15/20、SSR 5/15 阈值解锁（只进本局天赋 id 集合）。
- 中途续玩：进行中的一世存 v6 `save_state.data_json.activeRun`，主菜单「继续上一世」。
- 结算灵元：核心世界按本局经历事件数计算，在人生记录保存成功时一并入账。经验雨是独立的调试或已有存档恢复流程，普通结算不会自动生成经验雨。
- 元进度：灵魂强化（升级/加点/重置，长按 600ms+40ms）、灵魂羁绊（SR/SSR、礼物/对话/好感/升级/心形里程碑）、礼包码。
- 人生流水：每世结局与逐条事件历史（`lives` / `life_events`）。
- 事件点赞/点踩：`event_votes` / `event_stats` 关系表；local 按档案、hosted 按 IP 哈希每设备一票并跨账号聚合；展示 = 静态基数 + 增量。
- 表现层：原版 UI 贴图主题（`html.ui-art-ready`）+ 程序化兜底主题；Spine 3.8.99 立绘（78 骨 / 5 段动画，超采样）；3 首 BGM + 5 类音效 + 静音；三档响应式/桌面多栏/安全区；原版启动流程（健康游戏忠告 3s → 加载 0.4+2.0+0.3s，12+ 提示入口已按用户要求移除）。

## 2. 数据与逆向还原规模

- Event data: the same source and playable payload counts are documented above. The generated API map indexes 434 business types; native RVA totals are historical dump-derived figures.
- 元数据：礼物 14、对话 10 等级 × 7 天、兑换码 3。
- Resource manifest: 204 entries: 157 mapped original UI/world/HUD textures, 34 relay-only AI-upscaled variants, one font, eight audio clips, three Spine files, and generated `web/data/spine.js`. The 218 exported source textures are local research inputs; they are not all runtime assets.
- `source/` APK 永不修改；生成数据可由脚本重跑；文字数据（`data/`、`web/data/*.js` 除 spine）可提交，素材不入库。

## 3. Save data and runtime modes (two modes; default selection updated by ADR-0126)

- **local（默认，一键启动）**：`start-local.bat`（Windows）/ `start-local.sh`（Linux/macOS）优先系统 Python 3.8+ 且可 `import sqlite3`；否则自动解压 `vendor/python/` 内置运行库（Windows x64 Python 3.12.10 / Linux x64 3.12.16，含 sqlite3 + argon2-cffi）→ `tools/serve.py`（默认 `127.0.0.1:8787`，端口占用明确报错退出；`--port`/`--db`/`--no-open`）→ `LocalSqliteStore` 同源 `POST /api/v1/store/rpc` → `saves/isekai-v5.db`（文件名沿用，schema v6）。断连显示 `#boot-error` 重试层，不静默回退。
- **remote（服务器模式）**：`server/api_v1.py` + Caddy（`/` 302 到 `/index.html?store=remote`）→ `RemoteSqliteStore` + 登录/绑定浮层。会话凭证为服务端下发 `HttpOnly` cookie（页面读不到、localStorage 不存 token）；未登录停在 `RemoteSqliteStore`(closed) + 登录浮层（零 401、不写本地 guest 存档）；登录后主页常驻「云端 · 名字 · 退出云端」。
- **已删除**：`BrowserSqliteStore` / `sql.js` / IndexedDB 离线模式 / `FallbackStorePort` / v1 localStorage / v4/v5 旧库读写（v5 库首开自动迁 v6）/ `?store=browser|v1|v4` 模式记忆。直接 `file://` 仅显示 `#file-blocked` 静态指引。
- **Schema v6**：`db/schema-v6.sql`；`save_state.data_json` 存 `{profile, activeRun, awardRain, pluginState}`；`lives`/`life_events`/`save_revisions`/`event_votes`/`event_stats` 关系表；hosted 另有 `accounts`/`auth_*` 认证表。v4 及更早拒绝 `MIGRATION_REQUIRED`。
- 存档导入/导出 UI（整库 bundle / hosted 按用户 preview + commit token）、revision 冲突弹窗、`requestId` 幂等。

## 4. 在线服务与安全（hosted API）

- 账号：游客 bind、login、refresh、logout、session；Argon2id；access 15 分钟 / refresh 30 天旋转（带 CSRF 完整旋转，无 token 自举只换 access）。
- 会话：`HttpOnly` cookie（`isekai_at` / `isekai_rt`）；CSRF token 绑定会话；Origin/Referer 白名单；`Content-Type: application/json` 强制；Bearer 与 cookie 冲突 `AUTH_CONFLICT`。
- 限速与防爆破：auth/write 限速、`(账号, IP)` 指数退避锁定（SQLite 持久化，重启与同库实例共享；锁检查在 Argon2 之前，锁定期与密码错同形，防账号枚举）。
- 数据接口：profile、composite checkpoint、run、lives/完成人生、awards/collect、rewards/redeem、按用户 export/import、插件状态、事件投票 event-stats/event-votes。
- 加固：`--bind`、可选 `--ip-allowlist`（回环始终放行）、`--trusted-proxy`（仅投票 voter IP 读取 XFF）、过期 sessions/replays/import tokens 清理、`/health`、错误码体系。
- 配套：hosted 浏览器 E2E、备份/恢复脚本、Caddy/systemd/备份 timer/健康巡检/告警模板与演练 runbook。

## 5. 插件与扩展平台（ADR-0125 M0–M5）

- 契约：v2 manifest / `.isekai-plugin` ZIP / 世界目录 / WRP v2 / plugin-run；导入时校验 ZIP 路径、MIME、包与文件 SHA-256、世界语义引用（declarative）并按 scope 存入独立 IndexedDB `isekai-plugin-library-v2`。
- 沙箱：第三方世界与槽位都在 `sandbox="allow-scripts"` opaque-origin iframe，宿主从不 eval/import 作者代码；WRP 逐条校验 source/origin/nonce/surface/schema/字节/速率/超时/checkpoint ack；契约/交付以 `docs/PLUGIN-WORLDS.md` 为准。
- 权限：安装前确认；网络经宿主代理（HTTPS origin 白名单 + 方法限制 + 大小/超时 + 无 Cookie + 重定向拒绝）；插件拿不到宿主 DOM/Cookie/Token/密码/SQL，也接触不到 AI 门面。
- 管理与生命周期：右上角「扩展」面板导入/启用/禁用/版本切换/卸载；声明式世界无作者 JS；M5 起 `ui/*.html` 小部件可受控挂入四个宿主锚点，世界与槽位均有心跳/崩溃降级，启用态版本切换不得绕过新增权限授权；旧 EventPack/旧插件库/旧入口已退役，不再读写 `plugin_state` 或 `isekai-plugin-sources`。

## 6. AI 预留（按决定搁置）

- 三份契约 `ai-capability` / `ai-request` / `ai-response` + AI 错误码。
- `server/ai_service.py`：默认关闭、Key 只在服务端环境变量、配额与 requestId replay、凭据擦除、出站计划；`web/ai/ai-service.js` 客户端门面（`index.html` 不加载）。
- **不接路由、不发网络、不实现玩家 AI**；契约门禁保证 AI 不进存档（ADR-0060）。

## 7. 逆向与可复现工具链（reverse-kit）

- APK 信息/安全解包、Il2CppDumper 包装、AArch64 反汇编 / disassemble / scan-strings 包装、`dump_to_api`。
- 复现门禁 `reproduce` / `verify-manifest`，生成数据逐字节比对，记录 source/input/output hash 与命令。
- 证据体系：pipeline 声明与执行器、evidence 报告、claim registry、method VA/offset evidence。
- 本机含 `source/` 时 5 个 reverse 步骤真实执行；干净 clone 无源时测试明确 SKIP 不崩溃；仓库不提交 APK/素材/存档。

## 8. Quality gates and tests

- Fast/full step definitions come from `tools/check.mjs`; see the generated [gate inventory](knowledge/CODE-MAP.md#-automatic-gate-inventory).
- Run `node tools/check.mjs --json` for the fast gate or `node tools/check.mjs --all --json` for the full gate. Each run reports pass/fail/skip results and reasons.
- CI runs the fast gate on Ubuntu and validates the embedded Windows runtime on Windows. The full gate is manually dispatched. See `docs/TESTING.md` and `deploy/CI.md`.

## 9. 文档体系

- `AGENTS.md`（项目规则/红线）、`docs/HANDOVER.md`（最新交接在顶部）、`docs/HANDOVER-V2.md`（架构史与阶段结论）、`docs/INDEX.md`（导航）。
- 权威活文档：`ARCHITECTURE.md`、`SAVE-FORMAT.md`、`TESTING.md`、`OPEN-SOURCE-ASSETS.md`、`RESTORATION-MATRIX.md`、`UI-SPEC.md`、`REVERSE.md`、`PIPELINE.md`、`ASSETS.md`、`ANALYSIS.md`、`DATA-MODEL.md`、`API-MAP.md`、`HANDOVER-ART.md`。
- ADRs document accepted decisions and rationale; current implementation status is described in the relevant domain guide and verified against code.

## 10. 开源与资源边界

- `repo_guard` + `.gitignore`：APK、解包物、`reverse/`、`assets/`、`web/assets/`、`web/data/spine.js`、存档、截图、`_tmp/`、`vendor/pylibs/` 不入库；文字数据与 `vendor/python/` 运行库压缩包允许提交。
- `restore_assets.py` restores manifest-listed files from local inputs, relay, or APK. Missing resources use the procedural fallback. The relay contents can change independently of this repository; see `docs/OPEN-SOURCE-ASSETS.md` for recovery policy and manifest scope.

---

## 11. 评价

### 总体

对同人复刻项目而言，完成度与工程化程度很高：把 Unity/IL2CPP 手游的数据、公式、文案还原到可玩网页版，并补齐本地一键启动（含内置 Python 运行库）、hosted API 与安全加固、插件沙箱、契约与 ADR 体系、自动化门禁和开源资源合规。核心体验完整，不是「演示用半成品」。

### 优点

1. **还原扎实、有证据链**：规则/数值/阈值/文案来自反汇编并有 claim/method evidence；不靠猜或改数值凑体验。
2. **上手门槛低、无构建**：一条 `start-local.bat/.sh` 即可玩，无 Node/npm/Python 预装要求（内置运行库），无打包器；缺资源自动简易模式。
3. **架构收敛**：两种存储模式 + v6 单一 Schema + StorePort/StoreCompat 分层，v1/v4/browser 多套遗留已清理，复杂度显著下降。
4. **安全边界认真**：HttpOnly cookie 会话、会话绑定 CSRF、Origin/Referer/Content-Type 三重闸、限速与退避锁定持久化、投票每 IP 一票与 XFF 信任边界、导出不含敏感信息、插件沙箱。
5. **Tests are reusable**: contract checks, policy unit tests, browser E2E, backup/restore, deployment templates, and Windows runtime CI are covered by automated checks.
6. **AI 预留干净**：契约把「Key 只在服务端、客户端不能传 system prompt/存档/revision、AI 不进存档、拒绝不泄露枚举」写成门禁。
7. **合规意识**：素材/APK/存档不入库，资源恢复走独立链，公开仓库只留代码、文字数据与运行库压缩包。

### 不足与风险

1. **仍较复杂**：虽已收敛到两模式，但概念仍多（StoreCompat/Coordinator/Preact 组件与原命令式回退并存、反汇编取证链、reverse-kit、ADR 百篇），长期单人维护成本不低。
2. **hosted 线上只适合自用/小圈子**：单实例 SQLite；多节点分布式限速/锁定、设备指纹/验证码、真实 TLS/HSTS 演练未做（已搁置）。
3. **AI 是空壳**：只有契约、策略层与未挂载门面，无真实 provider/路由/审计/UI。
4. **少量玩法细节未确证**：属性变化文案前缀/分隔符、`TalentData` 八维消费路径、`getTalentsCount` 语义等，不影响主流程。
5. **环境/平台边界**：浏览器验证以 Chrome 为主；真机 iOS/Android 安全区系统 UI 显隐未烟测；内置 Python 运行库只覆盖 Windows x64 + Linux x64（macOS 需系统 Python，arm64/musl 不内置）。
6. **质量保障依赖本地环境**：full gate 依赖 `_tmp` 下的 puppeteer/fake-indexeddb/ajv/argon2-cffi；云端 full-gate 仅手动触发。
7. **资源版权**：素材版权归原作者（aogenai），只能本地研究、不得对外分发。

### 综合评价

- 作为可玩复刻：★★★★★ —— 双世界、完整一生循环、元进度、经验雨、续玩、立绘音频齐全，一键启动。
- 作为逆向研究样本：★★★★★ —— 数据、方法地址、公式、文案结构可追溯，claim/evidence 体系完整。
- 作为工程架构示范：★★★★☆ —— 契约/ADR/测试/安全边界扎实；扣分在概念量与文档体量。
- 作为在线服务：★★★☆☆ —— 功能与安全模型齐全，但单实例 SQLite、未做 TLS/多节点，定位自用/小圈子。
- 作为 AI 能力：★☆☆☆☆ —— 有意只留边界阶段，未实现。

**一句话结论**：完成度很高、工程规范强于绝大多数同人项目的复刻作品；本地一键启动 + hosted 两模式与 v6 存档已完整落地，高级项（AI、多节点、真机烟测）按同人项目定位合理搁置。
