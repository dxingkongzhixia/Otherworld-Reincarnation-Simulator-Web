# v2 总测试门禁设计

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：设计完成，P0-0 契约定版已完成，P0-1 `contract-check` 已实现；`check.mjs` 总门禁尚未实现。
>
> 总入口计划为 `node tools/check.mjs`。它负责编排现有测试和 v2 新门禁，不把所有测试逻辑塞进一个大函数。

## 1. 目标

总门禁必须：

- 在本地和未来 CI 使用同一入口；
- 按成本从低到高执行；
- 失败时明确指出阶段和下一步；
- 支持快速检查和完整检查；
- 不自动修改代码、数据或存档；
- 保留每一阶段的机器可读结果。

## 2. 命令行

```powershell
node tools/check.mjs                  # 默认快速门禁
node tools/check.mjs --all            # 全部门禁，包括浏览器 E2E
node tools/check.mjs --contracts      # 只跑契约门禁
node tools/check.mjs --engine         # 只跑纯逻辑门禁
node tools/check.mjs --storage        # 只跑 SQLite/Store 门禁
node tools/check.mjs --browser        # 只跑浏览器门禁
node tools/check.mjs --json            # JSON 报告
node tools/check.mjs --fail-fast       # 首个失败即停止
```

## 3. 门禁层级

### Gate 0：文件和仓库不变量

```text
检查 source/ 没有被任务工具写入
检查 web/data/*.js 没有被手改标记
检查 contracts/ 和 docs/ 文件可读
检查项目根没有新增临时散落物
```

该阶段不依赖 Git；如未来建立 hash manifest，可增加输入文件完整性校验。

### Gate 1：契约

执行：

```powershell
node tools/contract-check.mjs --all
```

检查：

- schema JSON；
- 跨文件 `$ref`；
- valid/invalid 样例；
- 敏感字段；
- 插件权限；
- API 元数据。

### Gate 2：静态语法

检查：

- `web/*.js`；
- `tools/*.mjs`；
- 新增服务端脚本；
- JSON Schema；
- Python 语法。

不得启动浏览器或服务器。

### Gate 3：生成数据完整性

检查：

- `web/data/*.js` 是否能由工具重建；
- 事件字段数量和 `engine.js` 的 F 索引一致；
- 事件 ID 唯一；
- 世界根事件可解析；
- 生成物没有手工格式破坏。

### Gate 4：纯逻辑回归

执行现有：

```powershell
node tools/simulate.mjs 10
```

未来增加：

```text
Session contract tests
AwardRain contract tests
Meta rules tests
SaveSnapshot round-trip tests
Plugin command tests
```

### Gate 5：SQLite / StorePort

覆盖：

```text
schema v4 migration（tools/test_migrate_v3_v4.py）
StorePort compat（tools/test_store_compat.mjs）
双写观察（tools/test_dual_write.mjs、test_dual_write_browser.mjs、test_dual_write_entry.mjs）
v4 主存储入口（tools/test_v4_entry.mjs、tools/e2e_v4.mjs）
local 主存储入口（tools/test_local_entry.mjs、tools/e2e_local.mjs）
remote 主存储入口（tools/test_remote_entry.mjs）
默认 v1/v4 切换（tools/test_store_mode.mjs）
统一 check 门禁（tools/test_check.mjs、tools/check.mjs）
CI fast gate（.github/workflows/ci.yml、deploy/CI.md）
CI full gate / 浏览器依赖参数化（tools/paths.mjs）
开源资源守卫/恢复（tools/repo_guard.py、tools/restore_assets.py、resource-manifest.json）
Hosted 安全加固（tools/test_api_v1.mjs、tools/test_remote_store.mjs）
运维模板/备份恢复（tools/test_backup_restore.py）
reverse-kit 复现门禁（tools/test_reverse_kit.py）
APK 流水线预检（unpack-apk.py --info、plan.py）
reverse-kit stage executor（tools/test_pipeline_executor.py）
reverse-kit evidence（tools/test_reverse_evidence.py）
reverse-kit claim registry（tools/test_claims.py）
reverse-kit method evidence（tools/test_method_evidence.py）
claim × method evidence（tools/test_claims.py）
经验雨持久化（test_v4_entry / e2e_v4 / test_store_compat / test_store_ports / test_remote_store）
Browser/Local StorePort（tools/test_store_ports.mjs）
Runtime/Coordinator（tools/test_runtime.mjs）
engine/meta core 等价性（tools/test_core_equivalence.mjs）
app run-state（tools/test_app_flow.mjs）
app boot（tools/test_app_boot.mjs）
hosted API v1（tools/test_api_v1.mjs）
RemoteSqliteStore（tools/test_remote_store.mjs）
Hosted 浏览器 E2E（tools/test_hosted_browser.mjs）
Hosted 导出/导入（tools/test_export_import.mjs）
插件 manifest/host（tools/test_plugin_manifest.mjs、tools/test_plugin_host.mjs）
插件 manager/UI（tools/test_plugin_manager.mjs、tools/test_plugin_manager_ui.mjs）
插件 source 存储（tools/test_plugin_source.mjs）
插件正式入口（tools/test_plugin_entry.mjs，真实 index.html，ADR-0063）
Hosted 策略纯逻辑（tools/test_hosted_policy.py：Origin/cookie/锁定/清理/IP 白名单，ADR-0058/0059/0064）
AI 边界（tools/test_ai_policy.py、tools/test_ai_service.mjs，fast gate，ADR-0060）
部署模板与健康巡检（tools/test_deploy_templates.py，ADR-0065）
reverse-kit 包装命令（il2cpp-dump / disassemble / scan-strings，ADR-0065）
存储默认与 M6：tools/test_store_default.mjs / test_local_entry.mjs / test_store_mode.mjs / test_dual_write_entry.mjs
checkpoint Coordinator 行为（tools/test_runtime.mjs，ADR-0062）
profile 读写
active_run 保存和清除
recordLife 原子性
revision 成功和冲突
life_events 顺序与 profile_id 一致
award ball 原子入账和幂等
plugin_state 隔离
导入导出
损坏数据库拒绝
```

该阶段不要求联网，使用临时 SQLite 数据库，结束后删除。

### Gate 6：浏览器 Smoke

至少覆盖：

```text
file:// SQLite WASM + IndexedDB
本地服务 SQLite
在线 RemoteStore（测试服务）
主流程
灵魂强化
经验雨
羁绊和礼包码
续玩
导入导出
```

现有 E2E 脚本继续保留，不在第一阶段重写。

## 4. 执行顺序

```text
Gate 0
  ↓
Gate 1 契约
  ↓
Gate 2 静态语法
  ↓
Gate 3 生成数据
  ↓
Gate 4 纯逻辑
  ↓
Gate 5 SQLite / StorePort
  ↓
Gate 6 浏览器
```

默认采用 fail-fast；`--all` 可以生成完整报告但最终仍以失败退出。

## 5. 阶段结果格式

每个阶段返回统一结果：

```json
{
  "name": "storage",
  "ok": true,
  "durationMs": 1234,
  "tests": 18,
  "failures": [],
  "warnings": [],
  "artifacts": []
}
```

总报告：

```json
{
  "tool": "isekai-check",
  "version": 1,
  "ok": false,
  "startedAt": "...",
  "finishedAt": "...",
  "gates": [],
  "artifacts": []
}
```

报告输出到 `_tmp/check/<timestamp>/`，不写入项目根目录。

## 6. 退出码

```text
0  全部通过
1  一个或多个门禁失败
2  命令参数错误
3  环境/依赖缺失
4  测试被中断
5  产物或输入不完整
```

## 7. 测试环境隔离

- 临时 SQLite 放 `_tmp/check/`；
- 浏览器使用独立 profile；
- E2E 服务使用独立端口；
- 不触碰 `saves/isekai.db`；
- 不读写 `source/`；
- 测试结束清理自己生成的临时文件。

## 8. 不做的事

总门禁不负责：

- 自动修复代码；
- 自动重建生成数据；
- 自动迁移用户正式存档；
- 自动安装依赖；
- 自动启动公网服务；
- 自动删除用户文件。

## 9. 实施顺序

1. Gate 1 `contract-check` 已完成（`tools/contract-check.mjs`）；
2. 再实现 Gate 0、Gate 2、Gate 3 的轻量检查；
3. 增加 StorePort contract tests；
4. 最后接入现有 E2E，不替换现有脚本。
