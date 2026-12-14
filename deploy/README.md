# deploy

Linux 单实例部署模板：**Caddy :443 → 127.0.0.1:8896 Python API → SQLite**。
这些文件是模板，不包含真实域名/证书/密码。

## 1. 目录约定

```text
/opt/isekai/                代码根目录（本仓库）
/opt/isekai/.venv/          Python venv（argon2-cffi）
/opt/isekai/web/            静态页面
/var/lib/isekai/hosted.db   v4 SQLite 存档库
/var/backups/isekai/        每日备份
/etc/isekai/api.env         ISEKAI_ORIGIN
/etc/caddy/Caddyfile        Caddy 配置
```

## 2. 安装

```bash
sudo useradd --system --home /var/lib/isekai --shell /usr/sbin/nologin isekai
sudo mkdir -p /opt/isekai /var/lib/isekai /var/backups/isekai /etc/isekai
# 复制仓库到 /opt/isekai，然后：
python3 -m venv /opt/isekai/.venv
/opt/isekai/.venv/bin/pip install -r /opt/isekai/server/requirements.txt argon2-cffi
sudo chown -R isekai:isekai /var/lib/isekai /var/backups/isekai
```

`server/api_v1.py` 首次启动会创建 v4 schema 和 auth 表；不会读取或写入
`tools/serve.py` 的 v1 数据库。

## 3. systemd

```bash
sudo cp deploy/isekai-api.service /etc/systemd/system/
sudo cp deploy/isekai-backup.service deploy/isekai-backup.timer /etc/systemd/system/
sudo cp deploy/api.env.example /etc/isekai/api.env
sudo editor /etc/isekai/api.env          # 设置 ISEKAI_ORIGIN=https://你的域名
sudo systemctl daemon-reload
sudo systemctl enable --now isekai-api.service
sudo systemctl enable --now isekai-backup.timer
```

检查：

```bash
systemctl status isekai-api
curl -s https://你的域名/health
journalctl -u isekai-api -n 100
```

## 4. Caddy

```bash
sudo cp deploy/Caddyfile.example /etc/caddy/Caddyfile
sudo editor /etc/caddy/Caddyfile         # 替换 example.com
sudo systemctl reload caddy
```

Caddy 只反代 `/api/*` 和 `/health`，不会暴露 SQLite 文件目录。
页面与 API 同源时，`?store=remote` 会自动使用 `location.origin + '/api/v1'`。

## 5. 备份

在线备份使用 SQLite backup API，不会直接复制正在写入的 `-wal` 组合：

```bash
sudo -u isekai /opt/isekai/.venv/bin/python /opt/isekai/tools/backup_hosted.py \
  --db /var/lib/isekai/hosted.db \
  --out-dir /var/backups/isekai \
  --keep 14
```

产物：

```text
hosted-YYYYmmdd-HHMMSS.db
hosted-YYYYmmdd-HHMMSS.db.sha256
```

脚本会执行 `integrity_check`、`foreign_key_check` 和 `schema_version=4` 校验，
然后校验 SHA-256 并轮换旧备份。

## 6. 恢复演练

**先停 API**，避免恢复时仍有写入：

```bash
sudo systemctl stop isekai-api
sudo -u isekai /opt/isekai/.venv/bin/python /opt/isekai/tools/restore_hosted.py \
  --backup /var/backups/isekai/hosted-YYYYmmdd-HHMMSS.db \
  --db /var/lib/isekai/hosted.db \
  --force
sudo systemctl start isekai-api
```

恢复脚本会：

1. 校验 `.sha256`；
2. 打开备份并执行 `integrity_check`、`foreign_key_check`、`schema_version=4`；
3. 给当前库生成 `hosted.db.pre-restore-<时间>` 安全副本；
4. 原子替换目标库，并清理旧 `-wal` / `-shm`。

每月至少做一次恢复演练，并用 `/health` + `/api/v1/auth/session` 验证。

## 7. 监控与告警

至少监控：

- `/health` 5xx / 超时；
- `auth_audit` 中 `auth_failed` / `rate_limit` / `login_locked` 增长；
- 备份年龄（超过 26 小时告警）；
- 磁盘剩余、SQLite WAL 大小、revision conflict 比例；
- Caddy 证书续期。

## 8. 限制

- 单实例 SQLite，不支持多 API 进程共享写入；
- 会话凭证已是 `HttpOnly` cookie + 会话绑定 CSRF（ADR-0058），页面侧读不到 token；
  `--allow-origin` 留成默认 `*` 时，`file://` / `null` 的回显**只在 `Host` 是回环地址时**才成立
  （ADR-0059），所以公网实例忘配白名单也不会把 `/auth/session` 的账号身份 + CSRF token 交给本机任意
  HTML。这只是漏配时的兜底，**生产仍然必须写死 `ISEKAI_ORIGIN`**；
- 登录失败按 `(账号, IP)` 指数退避锁定（ADR-0059：`--login-lock-threshold` / `--login-lock-base` /
  `--login-lock-max`），但它是**进程内存态**：重启即清、多实例互不可见。要跨实例生效需要共享状态，
  见下一条；
- `--cookie-secure` 留 `auto` 时依赖反代正确传 `X-Forwarded-Proto`；`isekai-api.service`
  已显式传 `--cookie-secure on`，避免反代配置漏项时静默降级成非 Secure；
- 限速/锁定/审计是内存 + 单库，不跨实例；
- 不要直接暴露 `127.0.0.1:8896` 到公网。
