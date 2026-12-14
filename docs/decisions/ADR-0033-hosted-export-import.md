# ADR-0033：Hosted 按用户导出/导入

- 状态：已接受（P7 数据可携带性）
- 日期：2026-12-14
- 关联：`server/api_v1.py`、`web/adapters/store/remote-sqlite-store.js`、`tools/test_export_import.mjs`、ADR-0031

## 决策

1. `GET /api/v1/save/export` 生成**只含当前 profile** 的 SQLite v4 bundle；不导出 accounts、password hash、token 或其他 profile。
2. 导出使用临时 SQLite：schema v4 + schema_meta + 当前 profile 数据；profiles 使用 `exported-profile`/`exported-guest` 占位，account_id NULL。
3. `POST /api/v1/save/import/preview` 接收原始 SQLite bytes（≤16 MiB），校验 integrity/schema v4/无 password hash，返回 `importToken`、`sourceRevision`、counts。
4. `POST /api/v1/save/import/commit` 按 `expectedRevision` 事务替换当前 profile 的数据；lives 和 award rain 的 ID 重新映射，避免跨用户主键冲突。
5. import token 10 分钟过期，单次使用；commit 成功删除 token 和临时文件。
6. RemoteSqliteStore 增加 `exportBundle`、`previewImport`、`commitImport`、`importBundle`。

## 证据

```text
node tools/test_export_import.mjs
EXPORT IMPORT TEST PASS
```

覆盖：

- export bytes 不含 `$argon2` / `accessToken`；
- preview summary：lives=1、life_events=2、award_balls=2；
- 修改当前 profile 后 commit import 恢复导出状态；
- 第二个账号导入同一 bundle，数据映射到第二个 profile，第一账号不受影响；
- import 后 active_run 清空、award/plugin/lives 保留。

## 后果

- Hosted 数据可以导出到本地 SQLite，再导入另一个账号；不会直接挂载上传文件。
- 仍是 Bearer-only 原型；Cookie/CSRF、限速、审计、后台清理未实现。
- 正式 v1 游戏入口仍未接入 RemoteStore/import UI。
