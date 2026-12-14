# ADR-0044：P10 运维模板与 SQLite 备份恢复

- 状态：已接受（P10 单实例运维基线）
- 日期：2026-12-14
- 关联：`deploy/`、`tools/backup_hosted.py`、`tools/restore_hosted.py`、`tools/test_backup_restore.py`、ADR-0017

## 决策

1. 提供 Linux 单实例部署模板：
   - `deploy/Caddyfile.example`：TLS、静态页面、`/api/*` 反代 loopback；
   - `deploy/isekai-api.service`：低权限 `isekai` 用户、只监听 8896、`NoNewPrivileges`、`ProtectSystem`；
   - `deploy/isekai-backup.service/.timer`：每日 03:20 备份；
   - `deploy/api.env.example`：`ISEKAI_ORIGIN`。
2. 新增 `tools/backup_hosted.py`：
   - 使用 SQLite backup API，不直接复制 live `-wal`；
   - 备份后 `integrity_check`、`foreign_key_check`、`schema_version=4`；
   - 生成 `.sha256` sidecar，并按 `--keep` 轮换。
3. 新增 `tools/restore_hosted.py`：
   - 校验 sidecar、integrity、foreign key、schema；
   - 目标存在时必须 `--force`，先写 `hosted.db.pre-restore-<时间>` 安全副本；
   - 原子替换并清理旧 `-wal/-shm`。
4. 同源部署时 `?store=remote` 默认使用 `location.origin + '/api/v1'`；
   file:// 调试仍默认 `http://127.0.0.1:8896/api/v1`。
5. 明确单实例边界：SQLite 只允许一个 API 写入者，不支持多实例共享。

## 证据

```text
python tools/test_backup_restore.py
  PASS online backup + sha256 + integrity/foreign key/schema
  PASS restore + safety copy
  PASS existing target without --force refused
  PASS tampered backup rejected
```

部署模板在 `deploy/README.md` 给出安装、Caddy、systemd、备份、恢复演练步骤。

## 限制

- 模板未在真实 Linux/Caddy 上执行；仍需在目标机做一次完整演练。
- 监控/告警、TLS 证书续期、WAL 阈值、磁盘告警未自动化。
- 限速/审计仍是单实例内存/单库。
- HttpOnly Cookie + CSRF、正式默认入口切换仍未做。
