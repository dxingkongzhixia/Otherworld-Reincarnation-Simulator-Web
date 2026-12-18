# v2 迁移、reverse-kit、运维与导入导出设计

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：设计完成，未实施。本文补充 `V2-DEVELOPMENT.md`、`V2-CONTRACTS.md` 的落地顺序与运行手册，不修改现有游戏代码。

## 1. 设计边界与不变量

- 现有 v1 网页继续可玩；迁移采用兼容层，不做一次性重写。
- `window.Isekai`、`window.Meta`、`window.Store` 是过渡期 ABI；新模块通过 facade 接入。
- Domain Core 不依赖 DOM、`window`、`fetch`、SQLite 或 Pixi。
- `unExperience`（灵元）仍是唯一未使用经验字段；不引入 `currency`。
- `activeRun` 与跨世 `profile` 分离；`recordLife`、经验雨入账和 revision 更新必须原子。
- 文档中的命令、目录和服务单元是目标设计，不代表已存在实现。

## 2. app.js / engine.js / meta.js / store.js 迁移计划

### 2.1 目标模块

```text
web/
  core/engine/        # Session、World、规则、toSaveData/restore
  core/meta/          # 元进度、羁绊、礼包码、属性
  app/                # 页面流程与 checkpoint orchestration
  adapters/store/     # Browser/Local/Remote StorePort
  compat/             # window.Isekai/Meta/Store facade（临时）
```

### 2.2 分阶段切分

| 阶段 | 代码动作 | 兼容门禁 |
|---|---|---|
| M0 契约冻结 | 为 RuntimeContext、StorePort、SaveSnapshot 写类型/JSON 样例；建立 contract-check | 现有 `simulate`、全部 E2E 绿；不改行为 |
| M1 Store facade | 将 `store.js` 的后端探测、键名、HTTP 调用包进 `LegacyStoreAdapter`；新增异步 StorePort facade | `window.Store` 方法签名保持；file:// 与 serve.py 均可读旧 v1 |
| M2 engine 提纯 | 从 `engine.js` 抽出 `core/engine`：`Session`、`World`、`applyEvent`、`describeDelta`、`toSaveData`、`restore`；随机数/时钟注入 | 同 seed 事件序列、属性、talentIds、history 与 v1 完全一致 |
| M3 meta 提纯 | 从 `meta.js` 抽出 `MetaState`、`blank`、bond talent ids、消费/礼包码规则；序列化只由 adapter 负责 | `unExperience` 守恒；旧 localStorage 一次性导入成功 |
| M4 app 流程 | 从 `app.js` 抽取 start/resume/choice/finish/award-rain/checkpoint；UI 仅订阅 state/event | 页面 DOM 文案与关键按钮行为不变；recordLife 无部分成功 |
| M5 三 Store | 接 BrowserSqliteStore、LocalSqliteStore、RemoteSqliteStore，实现同一 StorePort | 契约测试矩阵全通过；能力差异只在 capabilities |
| M6 移除旧写路径 | 默认不再写 `isekai.meta.v1`/`isekai.run.v1`；保留只读 importer 和显式 rollback 开关 | 导入报告、备份、回滚演练通过后才删除 compat 写入 |

### 2.3 每个文件的切分清单

- `app.js`：只保留 screen controller、事件绑定、渲染；保存由 `CheckpointCoordinator` 统一防抖，关键操作调用 `commitCheckpoint`。
- `engine.js`：保留纯函数和领域对象；禁止出现 `document`、`localStorage`、`fetch`。`Session.toSaveData()` 输出 `activeRun`，`restore()` 严格校验格式。
- `meta.js`：只维护 profile 领域状态；`blank()` 是唯一默认值来源；`bondTalentIds()` 与展示用 `talents` 分离。
- `store.js`：成为兼容入口；真正实现移至 adapters。旧键映射集中在 `LegacyLocalStorageImporter`，不散落在 UI。

### 2.4 迁移顺序与回滚

1. 先写契约和只读适配器，再切一个流程（resume）作为试点。
2. 每阶段记录 `migration_marker`：`prepared → copied → verified → switched`。
3. 新库写入成功且校验通过后才切换 active pointer；失败保留旧库。
4. 回滚只切 pointer，不反向修改旧数据；删除旧数据需用户确认且完成备份。
5. 任何阶段都不得修改 `source/` 或生成的 `web/data/*.js`。

## 3. reverse-kit 工具集设计

`reverse-kit/` 是可重跑、只读输入、可审计输出的工具集；不把临时探针混入 `tools/`。

```text
reverse-kit/
  README.md
  pyproject.toml
  commands/
    dump-apk.ps1             # 解包、hash、工具版本记录
    extract-serialized.py    # SerializedFile → JSON/TextAsset
    dump-il2cpp.ps1          # Il2CppDumper 产物
    disasm-method.py         # AArch64 分段反汇编
    xref.py                  # bl/b 尾调用交叉引用
    scan-strings.py          # 字面量/metadata usage 对照
    build-manifest.py        # 输入 hash 与输出 manifest
  lib/
    manifest.py              # 可复现运行清单
    paths.py                 # 禁止越界写 source 的路径检查
    reports.py               # Markdown/JSON 报告
  schemas/
    run-manifest.schema.json
    evidence.schema.json
  tests/
```

约束：输入默认为 `source/`、`unpacked/`、`reverse/`；输出只能写 `reverse/`、`data/` 或指定报告目录；命令启动前检查 SHA-256、工具版本和 Python 3.8 兼容性；每个结论带 `evidence`（文件、偏移、命令、时间、输入 hash）。禁止联网下载和修改 APK。CI 门禁：重复运行输出 hash 稳定，`source/` 无 mtime/内容变化，报告 schema 合法。

推荐报告格式：`reports/<run-id>/manifest.json`、`callsites.json`、`methods.md`、`unresolved.md`。不确定结论必须标 `hypothesis`，不能伪装成已证实规则。

## 4. Linux + Caddy + systemd + SQLite 运维基线

### 4.1 拓扑

```text
Internet → Caddy :443 → 127.0.0.1:8793 Python API → /var/lib/isekai/isekai.db
                         └→ /var/www/isekai 静态文件
```

单实例 API、单 SQLite 写入者；不使用 NFS、不做多副本共享数据库。Caddy 负责 TLS、静态文件和 `/api/*` 反代；Python 只监听 loopback。

### 4.2 systemd 约束

服务拆为 `isekai-api.service`（`User=isekai`、`WorkingDirectory=/opt/isekai`、`EnvironmentFile=/etc/isekai/api.env`、`NoNewPrivileges=true`、`PrivateTmp=true`、`ReadWritePaths=/var/lib/isekai`）和可选 `isekai-backup.timer`。API 设置 `Restart=on-failure`、启动前 migration 检查、优雅 SIGTERM。

Caddy 配置要点：`encode gzip`、安全响应头、静态资源缓存 hash 文件；`reverse_proxy 127.0.0.1:8793`；上传大小限制；不把 SQLite 文件目录暴露为静态路径。

### 4.3 SQLite 与备份

- `PRAGMA journal_mode=WAL; foreign_keys=ON; busy_timeout=5000; synchronous=NORMAL`。
- migration 在单独维护命令执行，API 启动发现未完成 migration 时拒绝服务而不是猜测修复。
- 每日在线备份使用 SQLite backup API/`.backup`，不直接复制正在写入的 `-wal` 组合；保留 7 日、4 周、12 月。
- 备份完成后执行 `integrity_check`、`foreign_key_check` 和抽样恢复到临时库；恢复演练至少每月一次。
- 监控：HTTP 5xx、请求延迟、WAL 大小、磁盘剩余、备份年龄、migration 版本、revision conflict 比例。
- 事故顺序：冻结写入 → 保存当前 WAL/日志 → 复制损坏库 → integrity_check → 选择最近可验证备份 → 只读启动验证 → 恢复写入。

## 5. 导入/导出 UX

### 5.1 导出

设置页提供“导出存档”按钮，先显示范围（当前 profile、进行中的一世、人生历史、经验雨、插件状态是否包含）和脱敏声明；默认生成 `isekai-save.sqlite`。导出后展示文件大小、`formatVersion`、`revision`、时间和 SHA-256（仅用于用户核对），不包含密码、token、服务器内部 ID。

导出失败保留原存档不变，提示可重试原因；在线导出从服务器生成流，不让客户端拼接不一致数据。

### 5.2 导入

导入向导五步：

1. **选择文件**：只接受 SQLite bundle；扩展名不是信任边界。
2. **检查**：读取副本执行 `integrity_check`、schema/format 校验、恶意大小/表名/行数限制；服务器绝不挂载上传文件。
3. **迁移**：显示 v3→v4 或旧 localStorage 映射结果、不可迁移字段和警告。
4. **预览**：对比当前与文件的 revision、灵元、礼包码、进行中一世、人生数量、插件权限；明确“本地覆盖服务器”或“服务器覆盖本地”。
5. **确认写入**：要求二次确认，先生成可回滚备份；事务写入后显示新 revision 与摘要。

错误必须可行动：损坏→重新导出；schema 太新→升级客户端；revision 冲突→下载双方并选择覆盖；空间不足→清理空间后重试。禁止静默覆盖、自动合并或把失败文件当作空档案。

### 5.3 冲突与恢复

在线提交带 `expectedRevision`。冲突页并列显示“当前服务器”“本地文件/缓存”，提供下载两份、覆盖服务器、放弃本地三个动作；覆盖必须再次确认并记录审计事件。导入期间浏览器断网时不改变当前快照，恢复后可从预览重新提交。

## 6. 验收门禁

- 迁移：同 seed 回放、旧 localStorage/SQLite v3 导入、失败回滚。
- Store：三实现通过同一契约测试，revision 冲突和 recordLife 原子性覆盖。
- reverse-kit：source hash 不变、重复运行稳定、证据报告可追溯。
- 运维：systemd 重启、Caddy TLS、备份恢复、磁盘/WAL 告警演练。
- UX：导入预览、二次确认、损坏文件、schema 不兼容、冲突和断网场景均有 E2E。

以上均通过后，才可进入代码迁移；本文本身不要求改变现有游戏行为。
