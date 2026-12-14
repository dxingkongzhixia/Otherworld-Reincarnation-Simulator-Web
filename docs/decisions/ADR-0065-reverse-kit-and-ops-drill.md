# ADR-0065：P9 逆向命令包装与 P10 监控/告警演练补齐

- 状态：已接受（P9/P10 遗留补齐）
- 日期：2026-12-14
- 关联：`reverse-kit/commands/{il2cpp-dump,disassemble,scan-strings}.py`、`reverse-kit/lib/cliutil.py`、
  `reverse-kit/pipelines/apk-to-web.json`、`tools/a64dis.py`、`tools/test_reverse_kit.py`、
  `tools/test_pipeline_executor.py`、`tools/test_reverse_evidence.py`、`tools/test_claims.py`、
  `tools/test_method_evidence.py`、`tools/hosted_healthcheck.py`、`tools/test_deploy_templates.py`、
  `deploy/{isekai-health.service,isekai-health.timer,isekai-alert@.service,alert-hook.sh,alert.env.example}`、
  `deploy/README.md`、`reverse-kit/README.md`、ADR-0044、ADR-0045、ADR-0046、ADR-0047、ADR-0050、ADR-0051

## 背景

- P9 遗留（ADR-0045/0046/0050）：`reverse-kit/README.md` 写明 APK 解包、Il2CppDumper、AArch64
  反汇编、字符串扫描仍由 `tools/` 和手动流程执行；`tools/a64dis.py` 在缺 capstone/pyelftools 时
  顶层 import 直接 traceback。
- P10 遗留（ADR-0044）：真实 Linux/Caddy/systemd 演练无法在 Windows 本地执行；监控告警、
  `/health` 阈值与告警钩子没有可执行样例；测试里 `source/*.apk` 缺失时直接 `IndexError`，
  而不是明确 skip。
- 仓库没有 `source/*.apk`、`unpacked/`、`reverse/`；所有新增测试必须在无 source 的仓库/CI 跑通，
  缺失输入走 `skip` / `blocked` / `unresolved`，不能崩溃；也不得从本地研究目录复制 APK 或产物。

## 决策

### 1. P9：把剩余逆向步骤脚本化成 reverse-kit 包装命令

新增共享模块 `reverse-kit/lib/cliutil.py`，统一包装命令的退出码与安全边界：

| 退出码 | 含义 |
|---|---|
| `0` | plan 为 `done`/`ready`，或执行成功 |
| `1` | 执行/校验失败 |
| `2` | `blocked`：缺 source/输入产物 |
| `3` | `unresolved`：缺外部工具/依赖，或方法未匹配 |
| `4` | 用法/配置错误（含输出路径不在允许根、试图写 `source/`） |

`blocked` 与 `unresolved` 同时成立时 `status=blocked`（还没东西可处理），缺工具明细仍写入
`dumper.ok=false` / `missingDeps`。`source APK unchanged` 证据在无 source 时记为 `unresolved`，
不伪造成 `pass`。输出只允许落在 `_tmp / unpacked / data / reverse / assets / docs / web`；
报告目录只允许 `_tmp`，默认 `_tmp/reverse-kit/reports/`。

1. **`reverse-kit/commands/il2cpp-dump.py`**（默认 plan，`--execute` 才运行）：
   - 输入 `unpacked/lib/arm64-v8a/libil2cpp.so` + `unpacked/.../global-metadata.dat`，
     输出 `reverse/dump.cs` + `reverse/script.json`；可用 `--so/--metadata/--out` 覆盖；
   - dumper 位置：`--dumper` 优先，否则读 `pipelines/apk-to-web.json` 中 `il2cpp-dump.toolPath`
     （单一来源）；`--dumper` 以 `.py` 结尾时用当前解释器执行（本地适配器/测试用），真实运行用
     Il2CppDumper 可执行文件；
   - plan 状态：缺输入 `blocked`；输出齐 `done`；缺输出且缺 dumper `unresolved`；否则 `ready`；
   - `--execute`：`<dumper> <so> <metadata> <out>`，校验返回码/输出存在/inputs 与 source hash，
     写报告；成功 `done`，失败 `fail` 并退出 1；不写 `source/`。
2. **`reverse-kit/commands/disassemble.py`**（默认 plan，`--execute` 且必须有 `--method`）：
   - 输入 `unpacked/.../libil2cpp.so` + `reverse/script.json`；依赖 capstone/pyelftools；
   - plan 预览 `script.json` 方法数与前 20 个匹配；缺输入 `blocked`，缺依赖或方法零匹配
     `unresolved`，否则 `ready`；
   - execute 调用 `tools/a64dis.py`，把反汇编文本写 `_tmp/reverse-kit/disasm/<run>.txt`、
     报告写 `_tmp/reverse-kit/reports/disassemble-<run>.json`；校验输出非空、inputs/source 未变。
3. **`tools/a64dis.py`**：
   - 改为惰性导入 capstone/pyelftools；新增 `--plan [--so --script --method] --json`，只检查
     输入/依赖/方法匹配，不读 ELF、不反汇编；缺依赖退出码 3（不再 ImportError traceback）；
   - 旧的位置参数用法 `<so> <script> <kw> [limit] [start-offset]` 与输出格式保持不变，
     `method-evidence.py --disassemble` 继续可用；缺输入返回 2、缺依赖返回 3。
4. **`reverse-kit/commands/scan-strings.py`**（默认 plan）：
   - 默认输入 `unpacked/`：目录走 `tools/scan_text.py`，输出
     `_tmp/reverse-kit/strings/{text-by-file.txt,text-dump.txt}`；单文件走 `tools/strings.py`，
     输出 `_tmp/reverse-kit/strings/strings.txt`（默认 `--utf8`，`--ascii-only` 可关）；
   - 缺输入 `blocked`、缺扫描工具 `unresolved`；两工具只读，wrapper 比较输入前后一致性并写报告。
5. **`pipelines/apk-to-web.json`**：
   - `il2cpp-dump` 阶段命令改为 `python reverse-kit/commands/il2cpp-dump.py --execute --json`，
     `inputs` 加入 wrapper 脚本；`toolPath` 保持 `_tmp/il2cpp-tools/dumper/Il2CppDumper.exe`，
     `run-pipeline.py` 的 `tool_ok` 与 dry-run 语义不变；
   - 新增 `notes` / `nonStages`：`disassemble` 与 `scan-strings` 是查询/取证命令，产物在 `_tmp/`
     且不参与网页生成，故不列为 stage（列进去会污染 `done` 语义）。

### 2. P10：健康巡检、systemd 告警样例与演练 runbook

1. **`tools/hosted_healthcheck.py`**（纯标准库、Python 3.8+，无第三方依赖）：
   - 检查 1：`GET <base>/health` → HTTP 200 + JSON `ok=true` + `backend=hosted-sqlite` +
     `schema=4`，且耗时 ≤ `--max-latency-ms`（默认 2000）；
   - 检查 2（默认开）：匿名 `GET <base>/api/v1/auth/session` → HTTP 401 且
     `error.code == "AUTH_REQUIRED"`；`--no-check-session` 可关；
   - `--base-url` 默认 `http://127.0.0.1:8896`；`--timeout` 默认 5s；`--json` 输出单行 JSON
     （`ok/status/exitCode/checks[]`）；
   - 退出码：`0` healthy、`1` `/health` 失败（连接/超时/非 200/payload 不符/超阈值）、
     `2` 匿名 session 检查失败、`3` 用法/配置错误；显式绕过 `HTTP(S)_PROXY`（探测目标是本机/本域名）。
2. **systemd 模板**（跟随 `isekai-backup.timer` 风格）：
   - `deploy/isekai-health.service`：oneshot，`User=isekai`，运行
     `hosted_healthcheck.py --base-url http://127.0.0.1:8896 --timeout 5 --max-latency-ms 2000 --check-session --json`，
     `NoNewPrivileges/PrivateTmp/ProtectSystem=strict/ProtectHome=true`，`OnFailure=isekai-alert@%n.service`；
   - `deploy/isekai-health.timer`：`OnCalendar=*-*-* *:00/5:00`（每 5 分钟）、`Persistent=true`、
     `AccuracySec=30s`、`RandomizedDelaySec=15`、`Unit=isekai-health.service`；
   - `deploy/isekai-alert@.service`：oneshot 模板，`EnvironmentFile=-/etc/isekai/alert.env`，
     `ExecStart=/bin/sh /opt/isekai/deploy/alert-hook.sh %i`；自身不设 `OnFailure`（避免递归）；
   - `deploy/alert-hook.sh`：POSIX sh，写一行 `isekai alert: unit=<unit> failed at <ts>` 到
     journald；若设了 `ISEKAI_ALERT_WEBHOOK` 则 `curl -m 5` POST `{"text": "..."}`；始终 `exit 0`；
   - `deploy/alert.env.example`：只给空 `ISEKAI_ALERT_WEBHOOK=` 占位，不提交真实 webhook；
   - `isekai-api.service`、`isekai-backup.service` 增加 `OnFailure=isekai-alert@%n.service`。
3. **`deploy/README.md`**：
   - 新增 `§6 演练 runbook（备份 → 恢复 → 验证 → 告警）`：基线记录 → 备份 → 停 API 恢复 →
     验证（healthcheck + 计数 + integrity + 安全副本）→ 告警演练（停 API 触发 health 失败与
     OnFailure、手动 `isekai-alert@manual-test.service`、测试机上备份失败告警）；
   - 新增 `§7` 巡检脚本用法、退出码表与 `/health` 告警阈值（非 200 立即、>2000ms 告警、
     1000–2000ms 观察、payload 不符、匿名 session 非 401 立即）；
   - 新增 `§8` 告警链路、`§9` 监控指标（`/health`、`auth_audit` 事件增长、备份年龄 >26h、
     磁盘、WAL、revision conflict、Caddy 证书/5xx）、`§10` 本地已验证 vs 未在目标机执行、`§11` 限制。
4. **不修改** `server/api_v1.py`、`web/`、`tools/check.mjs` 与中心文档（`HANDOVER-V2.md`、
   `V2-FINAL-DESIGN-STATUS.md`、`TESTING.md`、`INDEX.md`、`AGENTS.md`）。`/health` 与
   `/api/v1/auth/session` 现有响应已满足巡检需求，本轮只读消费。

### 3. 测试

1. `tools/test_reverse_kit.py`：
   - 新增「包装命令测试」在无 source 时也运行（fixture 在 `_tmp/reverse-kit/wrapper-test/`）：
     `--help`；默认 plan/`blocked`；fixture 输入 + fake dumper 的 plan `ready`、`--execute`
     `done` 与报告/输出/输入 hash；缺 dumper `unresolved`；dumper 失败 exit 1；缺输入 `blocked`；
     `disassemble`/`a64dis --plan` 的 blocked/ready/unresolved（含 patch 依赖探针对缺
     capstone/pyelftools 分支的确定性覆盖）；`scan-strings` 目录/单文件 plan+execute+报告；
     输出路径拒写 `source/`/仓库外；
   - source 相关复现门禁在无 `source/*.apk` 时打印 `SKIP` 退出 0，有 source 时原断言保留。
2. `tools/test_pipeline_executor.py`：改用 `_tmp/.../source/fixture.apk`（zip fixture）作为
   pipeline source，不再依赖真实 APK；执行/跳过/拒绝 destructive/失败停止断言保留。
3. `tools/test_reverse_evidence.py`、`tools/test_method_evidence.py`、`tools/test_claims.py`：
   缺 source 或 `reverse/` / `unpacked/` 研究产物时打印明确 `SKIP` 并退出 0；有产物时原断言保留。
4. **新增 `tools/test_deploy_templates.py`**：
   - 静态：Caddyfile（HSTS 与安全头、`/api/*` 与 `/health` 各一条 `reverse_proxy 127.0.0.1:8896`、
     静态 root、花括号平衡、不含 DB 路径）；`isekai-api.service`（`Restart=on-failure`、安全项、
     `--cookie-secure on`、`OnFailure`、`ExecStart` 引用的仓库文件存在）；backup 单元（oneshot、
     `--keep`、`ReadWritePaths`、`OnFailure`）；health 单元（probe 参数、`OnFailure`、5 分钟 timer）；
     alert 模板 + `alert-hook.sh`（journald/webhook、无硬编码 URL、无递归）；env 示例无通配 origin
     与真实 webhook；`deploy/README.md` 覆盖演练/阈值/指标；全部模板无 Windows 路径；
   - 动态：本地 `ThreadingHTTPServer` dummy server 覆盖 healthy、`/health` 500、payload 漂移、
     `--expected-schema`、慢响应超阈值、匿名 session 200、401 错误码、`--no-check-session`、
     连接失败、用法错误（exit 3）与 JSON 单行输出。
5. `tools/test_backup_restore.py` 保持原样并通过（未改 `backup_hosted.py` / `restore_hosted.py`）。

### 4. 文档

- `reverse-kit/README.md`：新增包装命令、退出码表、`nonStages` 说明、`a64dis --plan`、
  测试 SKIP 规则与剩余事项；
- `deploy/README.md`：见上；
- 本 ADR；
- 中心文档（`docs/TESTING.md` 的测试清单、`HANDOVER-V2.md` 的 P9/P10 状态、`docs/INDEX.md`、
  `tools/check.mjs` 注册 `test_deploy_templates` 等）留给 Lead 统一整合。

## 证据

本机环境：Windows、Python 3.8.6；`source/`、`unpacked/`、`reverse/` 不存在；
Il2CppDumper 不存在；capstone 5.0.7 / pyelftools 0.32 在用户 site-packages 可用；
api-v1 的 argon2 依赖在 `D:\dshWork\_tmp\api-v1\pylibs`（仓库外）。

```text
python tools/test_reverse_kit.py                    PASS（包装命令 + SKIP source 门禁）
python tools/test_pipeline_executor.py              PASS（fixture APK）
python tools/test_reverse_evidence.py               SKIP（缺 source/reverse 产物，退出 0）
python tools/test_claims.py                         SKIP（缺 source/reverse 产物，退出 0）
python tools/test_method_evidence.py                SKIP（缺 source/reverse 产物，退出 0）
python tools/test_backup_restore.py                 PASS
python tools/test_deploy_templates.py               PASS（静态模板 + dummy server 10 组分支）
```

本地 `/health` 冒烟（`PYTHONPATH=D:\dshWork\_tmp\api-v1\pylibs`，临时库
`_tmp/health-smoke/api.db`、端口 18896）：

```text
GET /health                -> 200 {"ok": true, "backend": "hosted-sqlite", "schema": "4"}
GET /api/v1/auth/session   -> 401 {"ok": false, ..., "error": {"code": "AUTH_REQUIRED", ...}}
python tools/hosted_healthcheck.py --base-url http://127.0.0.1:18896 --json
  -> exit 0, checks: health pass (200), auth-session pass (401 AUTH_REQUIRED)
停掉 API 后同一命令 -> exit 1（transport/timeout，ok=false）
```

包装命令在无 source 仓库中的默认输出：

```text
python reverse-kit/commands/il2cpp-dump.py --json    -> status=blocked, exit 2
python reverse-kit/commands/disassemble.py --json    -> status=blocked, exit 2
python reverse-kit/commands/scan-strings.py --json   -> status=blocked, exit 2
python tools/a64dis.py --plan --json                 -> status=blocked, exit 2
```

## 未做 / 限制

- **真实 Linux/Caddy/systemd 演练未做**：Windows 开发环境无法运行 systemd/Caddy；本轮只把
  可本地验证部分做实（健康检查脚本 + dummy server 单测、单元/timer/钩子静态测试、备份恢复测试、
  演练 runbook）。真实 TLS/HSTS、timer 触发、`OnFailure` → alert 单元、webhook 投递、备份→恢复
  全流程仍需在目标机按 `deploy/README.md §6` 执行并记录。
- **真实 Il2CppDumper 运行未做**：仓库无 source/unpacked，且环境无 Il2CppDumper；`il2cpp-dump.py`
  的 `--execute` 路径用 `--dumper` 指向 fake `.py` dumper 在 fixture 上验证（输出/报告/hash/失败分支），
  真实反编译仍待研究目录执行。
- **真实反汇编未做**：capstone/pyelftools 已安装，但无真实 `libil2cpp.so`/`script.json`；`disassemble`
  的 `--execute` 成功路径未在真实文件上跑，缺依赖 `unresolved` 分支用 patch 依赖探针确定性覆盖，
  方法零匹配 `unresolved` 用 fixture 覆盖。`a64dis.py` 旧位置参数行为保持不变（由
  `test_method_evidence.py` 在有 source 的研究目录继续守）。
- **告警只到 journald/可选 webhook**：未接真实 on-call、重试/去重/升级；`ISEKAI_ALERT_WEBHOOK`
  未在真实 webhook 上投递验证。
- **监控采集仍以人工/脚本为主**：`hosted_healthcheck.py` 只覆盖 `/health` 与匿名 session；
  备份年龄、磁盘、WAL、`auth_audit` 增长未做成自动采集/告警（`deploy/README.md §9` 给了查询命令
  与阈值，`§10` 明确列为未做）。
- **中心文档与 `tools/check.mjs` 未改**：`test_deploy_templates.py` 尚未注册进 `check.mjs`
  步骤表；`docs/TESTING.md` 的 P9/P10 章节、`HANDOVER-V2.md`、`docs/INDEX.md` 的状态更新由
  Lead 整合。`check.mjs` 现有 reverse 步骤带 `requiresSource`，无 source 时仍会 skip。
- **未改** `server/api_v1.py`、`web/`、`tools/backup_hosted.py`、`tools/restore_hosted.py`；
  `tools/check.mjs` 未改，因此新测试不会自动进入 fast gate，直到 Lead 注册。
- 未从 `D:\dshWork\isekai-rebirth-simulator` 复制/读取任何 APK、解包、逆向或存档产物；临时
  fixture 全部在仓库 `_tmp/` 下生成。

## 后续

- 目标机按 `deploy/README.md §6` 完成一次备份 → 恢复 → 验证 → 告警演练，并把结果补进
  `HANDOVER-V2.md`/ADR 证据；
- Lead 把 `test_deploy_templates.py` 接入 `tools/check.mjs`（建议放 `ops` 分类、fast 步骤）并更新
  `docs/TESTING.md`；
- 研究目录/CI 跑一次真实 `il2cpp-dump.py --execute` 与 `disassemble.py --execute`，保存报告；
- 视需要把备份年龄/磁盘/WAL/审计事件接进 `hosted_healthcheck.py` 或独立巡检脚本，并把 webhook
  端做去重/升级。
