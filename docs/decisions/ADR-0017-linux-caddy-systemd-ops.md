# ADR-0017：Linux 单实例 SQLite 运维基线

## 状态
Accepted（P10 模板已落地，见 ADR-0044）

## 决策
采用 `Caddy :443 → 127.0.0.1:8793 Python API → /var/lib/isekai/isekai.db`。systemd 以低权限 `isekai` 用户运行，API 只监听 loopback；SQLite 开 WAL、外键、busy timeout，禁止 NFS 与多实例共享写入。每日使用 SQLite backup API 生成分层备份，备份后 integrity/foreign-key 检查并定期恢复演练。migration 未完成时 API 拒绝启动而不自动猜测修复。

## 影响
部署简单、适合单实例；扩容需另行设计，不能直接复制 API 进程。必须监控 5xx、WAL、磁盘、备份年龄、锁与 revision conflict。

## 依据
`docs/human/V2-MIGRATION-OPS-UX.md §4`、`V2-DEVELOPMENT.md §8`。
