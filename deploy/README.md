# deploy

Linux 单实例部署模板：**Caddy :443 → 127.0.0.1:8896 Python API → SQLite**。
这些文件是模板，不包含真实域名/证书/密码。

## 1. 目录约定

```text
/opt/isekai/                代码根目录（本仓库，含 vendor/python/ 内置运行库）
/opt/isekai/.venv/          可选：已有系统 Python venv（存在时优先，普通新部署不需要）
/opt/isekai/vendor/python/  内置 Windows/Linux Python 运行库压缩包 + manifest
/opt/isekai/web/            静态页面
/opt/isekai/deploy/         本目录模板、run-hosted.sh、run-tool.sh 与 alert-hook.sh
/var/lib/isekai/hosted.db   v6 SQLite 存档库（v5 库启动时自动迁移）
/var/lib/isekai/runtime/    首启解压出的内置 Python（ISEKAI_RUNTIME_ROOT）
/var/backups/isekai/        每日备份
/etc/isekai/api.env         ISEKAI_ORIGIN
/etc/isekai/alert.env       可选：ISEKAI_ALERT_WEBHOOK（不设则只写 journal）
/etc/caddy/Caddyfile        Caddy 配置
```

## 2. 安装

```bash
sudo useradd --system --home /var/lib/isekai --shell /usr/sbin/nologin isekai
sudo mkdir -p /opt/isekai /var/lib/isekai /var/backups/isekai /etc/isekai
# 复制仓库到 /opt/isekai（包含 vendor/python/ 内置运行库），然后：
sudo apt-get install -y sqlite3 curl tar   # sqlite3 演练查询用；curl 给可选 webhook；tar 用于首启解压
sudo chown -R isekai:isekai /var/lib/isekai /var/backups/isekai
```

目标主机**不需要预装 Python 或创建 venv**：`deploy/isekai-api.service` 调用 `deploy/run-hosted.sh`，
它优先使用 `/opt/isekai/.venv/bin/python`（兼容已有部署），否则自动调用
`tools/embedded-python.sh linux-x64` 校验并解压 `vendor/python/linux-x64/python-runtime.tar.gz`
（内含 sqlite3 + argon2-cffi）到 `/var/lib/isekai/runtime/python/linux-x64`，再运行 `server/api_v1.py`。
首次启动会多花几秒解压，后续直接复用。

`server/api_v1.py` 首次启动会创建 v6 schema（含 `event_votes` / `event_stats`）和 auth 表；
已有 v5 库首次启动自动迁移到 v6（`profile.eventVotes` 搬入关系表并汇总 `event_stats`），
v4 及更早库拒绝启动（`MIGRATION_REQUIRED`）；不会读取或写入 `tools/serve.py` 的本地数据库。

## 3. systemd

```bash
sudo cp deploy/isekai-api.service /etc/systemd/system/
sudo cp deploy/isekai-backup.service deploy/isekai-backup.timer /etc/systemd/system/
sudo cp deploy/isekai-health.service deploy/isekai-health.timer /etc/systemd/system/
sudo cp deploy/isekai-alert@.service /etc/systemd/system/
sudo cp deploy/api.env.example /etc/isekai/api.env
sudo editor /etc/isekai/api.env          # 设置 ISEKAI_ORIGIN=https://你的域名
# 可选告警 webhook；不建这个文件就只写 journald：
sudo cp deploy/alert.env.example /etc/isekai/alert.env
sudo editor /etc/isekai/alert.env        # 需要时填 ISEKAI_ALERT_WEBHOOK=...
sudo systemctl daemon-reload
sudo systemctl enable --now isekai-api.service
sudo systemctl enable --now isekai-backup.timer
sudo systemctl enable --now isekai-health.timer
```

`isekai-alert@.service` 是模板单元，**不单独 enable**：`isekai-api`、`isekai-backup`、
`isekai-health` 的 `[Unit] OnFailure=isekai-alert@%n.service` 会在对应单元进入 failed
状态时拉起它，`%i` 是失败的单元名（如 `isekai-health.service`）。

检查：

```bash
systemctl status isekai-api isekai-backup.timer isekai-health.timer
systemctl list-timers --all 'isekai-*'
curl -s https://你的域名/health
journalctl -u isekai-api -n 100
journalctl -u isekai-health -n 50
journalctl -u 'isekai-alert@isekai-health.service' -n 50
```

手动跑一次健康巡检（等价于 timer 触发）：

```bash
sudo -u isekai env ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime \
  /bin/sh /opt/isekai/deploy/run-tool.sh tools/hosted_healthcheck.py \
  --base-url http://127.0.0.1:8896 --timeout 5 --max-latency-ms 2000 --check-session --json
```

## 4. Caddy

```bash
sudo cp deploy/Caddyfile.example /etc/caddy/Caddyfile
sudo editor /etc/caddy/Caddyfile         # 替换 example.com
sudo systemctl reload caddy
```

Caddy 只反代 `/api/*` 和 `/health`，不会暴露 SQLite 文件目录。
服务器模式入口：Caddyfile 把 `/` 重定向到 `/index.html?store=remote`，页面据此选择 `RemoteSqliteStore`
（未登录显示登录/绑定浮层）；`/index.html` 直接访问时请保留 `?store=remote` 参数。
Caddyfile 已带 HSTS（`max-age=31536000; includeSubDomains`）、`X-Content-Type-Options`、
`Referrer-Policy`、`X-Frame-Options`，并去掉 `Server` 头。

## 5. 备份

在线备份使用 SQLite backup API，不会直接复制正在写入的 `-wal` 组合：

```bash
sudo -u isekai env ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime \
  /bin/sh /opt/isekai/deploy/run-tool.sh tools/backup_hosted.py \
  --db /var/lib/isekai/hosted.db \
  --out-dir /var/backups/isekai \
  --keep 14
```

产物：

```text
hosted-YYYYmmdd-HHMMSS.db
hosted-YYYYmmdd-HHMMSS.db.sha256
```

脚本会执行 `integrity_check`、`foreign_key_check` 和 `schema_version=6` 校验，
然后校验 SHA-256 并轮换旧备份。`isekai-backup.timer` 每天 03:20 触发一次。

## 6. 演练 runbook（备份 → 恢复 → 验证 → 告警）

> 真实 Linux/Caddy/systemd 演练必须在目标机执行。本仓库在 Windows 开发环境只能完成
> 本地可验证部分（模板静态测试 + dummy server 单测 + 备份恢复测试），见 §10。
> 建议每次演练在低峰期进行，并在变更记录里写下开始/结束时间与恢复点。

### 6.1 准备：记录基线

```bash
date -u
sudo systemctl is-active isekai-api isekai-backup.timer isekai-health.timer
curl -sS https://你的域名/health
sudo -u isekai env ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime \
  /bin/sh /opt/isekai/deploy/run-tool.sh tools/hosted_healthcheck.py \
  --base-url http://127.0.0.1:8896 --json
sudo -u isekai sqlite3 /var/lib/isekai/hosted.db \
  "SELECT (SELECT COUNT(*) FROM profiles) AS profiles,
          (SELECT COUNT(*) FROM lives) AS lives,
          (SELECT COUNT(*) FROM event_votes) AS event_votes,
          (SELECT value FROM schema_meta WHERE key='schema_version') AS schema;"
ls -lt /var/backups/isekai | head
```

记下 `profiles / lives / event_votes / schema` 四个值，后面对照。
`/health` 应返回 `200 {"ok": true, "backend": "hosted-sqlite", "schema": "6"}`；
匿名访问 `/api/v1/auth/session` 应返回 `401 AUTH_REQUIRED`。

### 6.2 备份

```bash
sudo systemctl start isekai-backup.service
sudo journalctl -u isekai-backup -n 20 --no-pager
ls -lt /var/backups/isekai | head
# 校验 sidecar
cd /var/backups/isekai && sudo sha256sum -c "$(ls -t hosted-*.db.sha256 | head -1)"
```

期望：`isekai-backup.service` 退出码 0，新备份与 `.sha256` 成对出现，校验 OK。
备份年龄超过 26 小时应视为异常（见 §9）。

### 6.3 恢复（先停 API）

```bash
sudo systemctl stop isekai-api
sudo -u isekai env ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime \
  /bin/sh /opt/isekai/deploy/run-tool.sh tools/restore_hosted.py \
  --backup /var/backups/isekai/hosted-YYYYmmdd-HHMMSS.db \
  --db /var/lib/isekai/hosted.db \
  --force
sudo systemctl start isekai-api
```

恢复脚本会：

1. 校验 `.sha256`；
2. 打开备份并执行 `integrity_check`、`foreign_key_check`、`schema_version=6`；
3. 给当前库生成 `hosted.db.pre-restore-<时间>` 安全副本；
4. 原子替换目标库，并清理旧 `-wal` / `-shm`。

`--force` 是覆盖现有库的必要开关；目标存在且没带 `--force` 时脚本以退出码 3 拒绝。
**恢复前必须停 API**，避免恢复过程中仍有写入。

### 6.4 验证

```bash
sudo systemctl is-active isekai-api
curl -sS https://你的域名/health
sudo -u isekai env ISEKAI_RUNTIME_ROOT=/var/lib/isekai/runtime \
  /bin/sh /opt/isekai/deploy/run-tool.sh tools/hosted_healthcheck.py \
  --base-url http://127.0.0.1:8896 --timeout 5 --max-latency-ms 2000 --json
sudo -u isekai sqlite3 /var/lib/isekai/hosted.db \
  "SELECT (SELECT COUNT(*) FROM profiles) AS profiles,
          (SELECT COUNT(*) FROM lives) AS lives,
          (SELECT COUNT(*) FROM event_votes) AS event_votes,
          (SELECT value FROM schema_meta WHERE key='schema_version') AS schema;"
sudo -u isekai sqlite3 /var/lib/isekai/hosted.db 'PRAGMA integrity_check;'
ls -l /var/lib/isekai/hosted.db.pre-restore-*
```

期望：

- 健康检查退出码 0（`ok: true`、`health` 200、`auth-session` 401 `AUTH_REQUIRED`）；
- 四个计数与 §6.1 基线一致（若备份时间点之后有新写入，允许恢复点之前的差异，
  但必须在记录里说明）；
- `integrity_check` 返回 `ok`；
- 安全副本存在；`journalctl -u isekai-api -n 50` 无启动错误。

页面侧再走一次登录 → 继续存档 → 写一条数据，确认 `?store=remote` 读写正常。

### 6.5 告警演练

1. **/health 告警（安全、可回滚）**：

   ```bash
   sudo systemctl stop isekai-api
   sudo systemctl start isekai-health.service || true   # 期望失败：退出码 1
   sudo journalctl -u isekai-health -n 20 --no-pager
   sudo journalctl -u 'isekai-alert@isekai-health.service' -n 20 --no-pager
   sudo systemctl start isekai-api
   sudo systemctl start isekai-health.service           # 期望退出码 0
   ```

   期望：`isekai-health.service` 失败 → `OnFailure` 拉起
   `isekai-alert@isekai-health.service` → journal 里出现
   `isekai alert: unit=isekai-health.service failed at ...`；
   配了 `ISEKAI_ALERT_WEBHOOK` 时 webhook 收到 `{"text": "isekai alert: ..."}`。
   恢复 API 后重新巡检应恢复 PASS。**注意这会造成短暂停机，生产演练需预约。**

2. **手动验证告警链路**（不停服务）：

   ```bash
   sudo systemctl start isekai-alert@manual-test.service
   sudo journalctl -u 'isekai-alert@manual-test.service' -n 20 --no-pager
   ```

   期望：journal 出现 `isekai alert: unit=manual-test failed at ...`；
   该单元始终 exit 0（告警钩子不递归触发告警）。

3. **备份失败告警（建议在测试机做）**：让备份单元失败（例如临时把
   `/var/lib/isekai/hosted.db` 移走或改权限），`systemctl start isekai-backup.service`
   退出非 0 → `OnFailure` 拉起 `isekai-alert@isekai-backup.service`。演练后立即恢复
   数据库并再做一次正常备份与 §6.4 验证。**生产主库上不要做这个演练。**

4. **/api/v1/auth/session 巡检失败（exit 2）**：只有反向代理把匿名请求错误地
   变成已认证响应（或代理直接返回 200）才会触发；本地 dummy server 单测已覆盖该
   分支；目标机可用 `--no-check-session` 前的正常巡检确认 401 行为。

演练结束后：确认 `/health`、`/api/v1/auth/session`、备份、timer 全部回到正常状态，
并把演练时间、恢复点、计数前后差异、告警截图/日志存档。

## 7. 健康巡检脚本与告警阈值

`tools/hosted_healthcheck.py` 只依赖标准库，检查两件事：

1. `GET <base>/health`：HTTP 200 + JSON `ok=true` + `backend=hosted-sqlite` + `schema=6`，
   且耗时不超过 `--max-latency-ms`；
2.（默认开启）匿名 `GET <base>/api/v1/auth/session`：必须返回 `401` 且
   `error.code == "AUTH_REQUIRED"`——确保可带凭证面没有对匿名调用者放行。

```bash
python tools/hosted_healthcheck.py --base-url http://127.0.0.1:8896 --json
python tools/hosted_healthcheck.py --base-url http://127.0.0.1:8896 \
  --timeout 5 --max-latency-ms 2000 --check-session --json
python tools/hosted_healthcheck.py --base-url https://你的域名 --json
```

退出码（稳定，供 systemd/告警脚本依赖）：

| 退出码 | 含义 |
|---|---|
| `0` | 全部启用的检查通过（healthy） |
| `1` | `/health` 失败：连接失败/超时、HTTP 非 200、JSON 不符合预期（`ok`/`backend`/`schema`）或耗时超过 `--max-latency-ms` |
| `2` | 匿名 `/api/v1/auth/session` 不是 `401 AUTH_REQUIRED`（可带凭证面异常） |
| `3` | 用法/配置错误（参数非法、`--base-url` 不是 http(s) URL 等） |

`--json` 输出单行 JSON：`ok / status / exitCode / checks[]`，每个 check 带
`name / status / httpStatus / durationMs / problems`。`--no-check-session` 可跳过
第 2 项（例如前面有认证代理时）。

`/health` 告警阈值：

| 指标 | 建议阈值 | 说明 |
|---|---|---|
| HTTP 状态 | 非 `200` 立即告警 | 5xx / 反代 502/504 / 超时均算失败 |
| 单次响应耗时 | > `2000ms` 告警；`1000–2000ms` 观察 | timer 使用 `--max-latency-ms 2000`；连续 3 次超过 1000ms（约 15 分钟）应人工排查 |
| 连续失败次数 | 1 次失败即触发 `OnFailure` 告警 | 每次巡检 5 分钟；一次失败后下一轮 PASS 可视为抖动，但需查 journal |
| payload | `ok` 非 `true`、`backend != hosted-sqlite`、`schema != 6` 立即告警 | 防止反代指错实例或连到旧库 |
| 匿名 session | 非 `401 AUTH_REQUIRED` 立即告警 | exit 2 |

阈值是模板默认值，可按机型与网络调整；调整后同步改 `deploy/isekai-health.service`
的 `--max-latency-ms` 与本表。

## 8. 告警链路

```text
isekai-health.timer (每 5 分钟)
  └─ isekai-health.service (oneshot, hosted_healthcheck.py)
       └─ 失败 → OnFailure=isekai-alert@%n.service
isekai-backup.timer (每天 03:20)
  └─ isekai-backup.service (oneshot, backup_hosted.py)
       └─ 失败 → OnFailure=isekai-alert@%n.service
isekai-api.service (常驻)
  └─ 反复崩溃进入 failed → OnFailure=isekai-alert@%n.service

isekai-alert@<failed-unit>.service
  └─ /bin/sh /opt/isekai/deploy/alert-hook.sh %i
       ├─ 写 journald（默认，无需外部依赖）
       └─ 若 /etc/isekai/alert.env 设了 ISEKAI_ALERT_WEBHOOK：curl POST {"text": "..."}（5s 超时）
```

- 默认只需 journald：`journalctl -u 'isekai-alert@isekai-health.service'`、
  `journalctl -u 'isekai-alert@isekai-backup.service'`；要主动推送就在
  `/etc/isekai/alert.env` 填 `ISEKAI_ALERT_WEBHOOK`（Slack 兼容的 `{"text": ...}`）。
- `alert-hook.sh` 始终 `exit 0`，避免告警单元失败再触发告警；webhook 失败只写 journal。
- `deploy/isekai-alert@.service` 不单独 enable；`systemctl start isekai-alert@manual-test.service`
  可手动验证链路。
- 告警收到后的第一步：看对应单元 journal（`-u isekai-health -u 'isekai-alert@...'`），
  再看 `journalctl -u isekai-api -n 100` 与 §9 的指标。

## 9. 监控指标

至少监控：

- `/health` 状态、耗时与连续失败次数（`hosted_healthcheck.py` + `isekai-health.timer`）；
- `auth_audit` 中 `auth_failed` / `rate_limit` / `login_locked` / `csrf_failed` / `origin_denied`
  的增长（短时间突增可能是在线爆破或配置错误）；
- 备份年龄（超过 26 小时告警，见 §8 的备份失败告警）与备份失败次数；
- 磁盘剩余（`/var/lib/isekai`、`/var/backups/isekai` 建议低于 15% 告警）、
  SQLite WAL 大小（`hosted.db-wal` 持续增长/超过 512 MB 排查长事务）、
  revision conflict 比例；
- Caddy 证书续期与 5xx 比例（`journalctl -u caddy`；如需访问日志可在 Caddyfile
  站点块加 `log` 指令，模板默认不写文件）；
- `systemctl is-active isekai-api isekai-backup.timer isekai-health.timer` 与
  `systemctl --failed`。

常用只读查询：

```bash
# 备份年龄（秒）
now=$(date +%s); last=$(sudo stat -c %Y "$(ls -t /var/backups/isekai/hosted-*.db | head -1)"); echo $((now-last))
# 审计事件计数（最近 24h）
sudo -u isekai sqlite3 /var/lib/isekai/hosted.db \
  "SELECT event, COUNT(*) FROM auth_audit WHERE at >= datetime('now','-1 day') GROUP BY event;"
# WAL / 库大小
ls -lh /var/lib/isekai/hosted.db*
df -h /var/lib/isekai /var/backups/isekai
```

## 10. 本地已验证与未在目标机执行

本仓库在 Windows 开发环境可本地验证的部分（推荐每次改动部署模板后跑）：

```powershell
python tools\test_deploy_templates.py   # 模板静态检查 + hosted_healthcheck dummy server 单测
python tools\test_backup_restore.py     # 备份/恢复/拒绝篡改/安全副本
```

`test_deploy_templates.py` 检查 Caddyfile（HSTS/安全头/`/api/*` 与 `/health` 反代）、
systemd 单元（安全项、`Restart`、`OnFailure`、`ExecStart` 引用的仓库文件存在）、
timer 的 `OnCalendar`/`Persistent`/`WantedBy` 可解析、alert 模板与钩子一致；
并用本地临时 dummy HTTP server 覆盖 `hosted_healthcheck.py` 的健康/500/慢响应/
payload 不符/session 200/session 错误码/连接失败/参数错误分支。

**未在真实 Linux/Caddy/systemd 上执行**（需在目标机按 §6 完成一次）：

- 真实 Caddy TLS/HSTS 与 ACME 证书；
- 真实 `systemd` 单元启动、timer 触发与 `OnFailure` → alert 单元；
- 真实 webhook 投递（`ISEKAI_ALERT_WEBHOOK`）；
- 真实备份/恢复演练（§6.1–§6.5）；
- 磁盘、WAL、备份年龄、`auth_audit` 的自动化采集与外部告警接入（目前为人工/脚本建议）。

## 11. 限制

- 单实例 SQLite（WAL）；限速与登录失败锁定已持久化到同库（`auth_rate` / `auth_login_fails`，ADR-0064），
  同一主机上指向同一 DB 的多个 API 进程共享，但**不是多节点分布式限速**，也仍受单 SQLite 写者限制；
- 会话凭证已是 `HttpOnly` cookie + 会话绑定 CSRF（ADR-0058），页面侧读不到 token；
  `--allow-origin` 留成默认 `*` 时，`file://` / `null` 的回显**只在 `Host` 是回环地址时**才成立
  （ADR-0059），所以公网实例忘配白名单也不会把 `/auth/session` 的账号身份 + CSRF token 交给本机任意
  HTML。这只是漏配时的兜底，**生产仍然必须写死 `ISEKAI_ORIGIN`**；
- 登录失败按 `(账号, IP)` 指数退避锁定（ADR-0059：`--login-lock-threshold` / `--login-lock-base` /
  `--login-lock-max`），状态已由 ADR-0064 落 SQLite（重启保持、同库进程共享）；跨主机/多节点仍需外部共享状态；
  可选用 `--ip-allowlist IP/CIDR` 在最外层挡来源，并可用 `--bind` 改监听地址（默认 `127.0.0.1`）。
  白名单只看 TCP 对端，不信任 `X-Forwarded-For`；反代后应把反代地址放进白名单或在反代层封禁；
- 事件投票（ADR-0108）：hosted 按 `ip:<sha256>` 每设备每事件一票，`event_stats` 跨账号聚合。
  `isekai-api.service` 通过 `--trusted-proxy 127.0.0.1/32,::1/128` 允许本机 Caddy 的
  `X-Forwarded-For` 仅用于投票 voter key（从右向左解析、跳过受信代理）；Caddy 默认会写真实客户端 IP。
  若改反代拓扑/上游地址，必须同步改 `--trusted-proxy` 或投票会全部落成代理 IP（所有用户共享一票）。
  同 IP 的多个账号共享一票，不同 IP 各一票；该信任不改变 allowlist/auth/限流的 TCP 对端口径；
- `--cookie-secure` 留 `auto` 时依赖反代正确传 `X-Forwarded-Proto`；`isekai-api.service`
  已显式传 `--cookie-secure on`，避免反代配置漏项时静默降级成非 Secure；
- 限速/锁定/审计是单库 + 单主机，不跨节点；`/auth/refresh` 无 CSRF 只换 access（自举路径），带错 CSRF 仍 403；
- 健康巡检只覆盖 HTTP 层（`/health` 与匿名 session）；备份年龄、磁盘、WAL、审计事件
  仍需人工或外部监控采集，未做成自动告警（见 §10）；
- 告警默认只写 journald；webhook 是可选、尽力而为（无重试/去重），生产需要接真实
  on-call 时应在 webhook 端做去重/升级；
- 不要直接暴露 `127.0.0.1:8896` 到公网。
