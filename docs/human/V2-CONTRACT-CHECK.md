# v2 contract-check 门禁设计

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：设计完成，P0-0 契约定版已完成，P0-1 `contract-check` 已实现。
>
> `contract-check` 是 v2 契约层的本地和 CI 统一入口。它只校验契约、样例和规则，不启动浏览器、不连接在线服务、不修改数据库。

## 1. 命令行

目标入口：

```powershell
node tools/contract-check.mjs
```

子命令：

```text
--schemas       只检查 schema JSON 和跨文件 $ref
--examples      只检查 contracts/examples
--business      运行业务边界检查
--all           执行全部门禁（默认）
--json          输出机器可读 JSON
--strict        将 warning 视为失败
--help
```

示例：

```powershell
node tools/contract-check.mjs --all
node tools/contract-check.mjs --examples --json
node tools/contract-check.mjs --schemas --strict
```

## 2. 校验阶段

```text
Phase 1：文件发现
Phase 2：JSON 语法
Phase 3：schema 元校验
Phase 4：$ref 解析
Phase 5：合法/非法样例校验
Phase 6：业务规则校验
Phase 7：报告和退出码
```

### Phase 1：文件发现

固定扫描：

```text
contracts/*.schema.json
contracts/examples/*.json
```

不扫描用户上传目录、临时目录或在线数据库。

### Phase 2：JSON 语法

所有 schema 和样例必须是合法 UTF-8 JSON。

### Phase 3：schema 元校验

检查：

- `$schema` 必须为 Draft-07；
- `$id` 唯一且存在；
- title 存在；
- definitions 和 properties 结构合法；
- schema 文件名与 `$id` 末段一致。

### Phase 4：$ref 解析

检查跨文件引用：

```text
runtime-context → common
save-snapshot → common
save-bundle → common / save-snapshot
api-v1 → store-error
```

不能访问网络 URL，不允许远程 schema 依赖。

### Phase 5：样例校验

文件名约定：

```text
<schema-base>.valid.json           必须通过对应 schema
<schema-base>.<variant>.valid.json 必须通过对应 schema
<schema-base>.invalid-*.json       必须失败，且失败点符合预期
```

默认 `<base>` 对应 `contracts/<base>.schema.json`；若不存在，按最长 schema 文件名前缀匹配（例如 `plugin-manifest-network` → `plugin-manifest.schema.json`）。仍找不到对应 schema 视为契约失败，不允许静默跳过。跨文件请求样例（如 `api-life-complete.valid.json`）对应 `api-life-complete.schema.json`。

非法样例必须在预期层失败。例如：

```text
save-snapshot.invalid-negative.json
  → JSON Schema minimum 失败

plugin-manifest.invalid-network.json
  → if/then network permission 依赖失败

plugin-manifest.invalid-entry.json
  → entry 路径模式失败

save-snapshot.invalid-secret.json
  → profile additionalProperties / 敏感字段扫描失败
```

### Phase 6：业务规则校验

JSON Schema 通过后继续检查：

- SaveSnapshot 不得出现 password、passwordHash、sessionToken、accessToken、refreshToken、aiKey；
- `unExperience`、level、attribute 等不可为负数；
- activeRun 的 world 必须是允许值；`consumed` 必须是字符串 ID 数组；
- `awardRain` 的 `totalExp`、`collectedExp` 不得为负，`collectedExp <= totalExp`；
- award ball id 在同一 rain 内不能重复；已收集球必须有 `collectedAt`，未收集球必须为 `null`；
- plugin `network` 权限与 `network` 对象、`storage` 权限与 `storage` 对象必须双向存在；
- plugin network 权限必须声明 domains；domains 必须是精确 HTTPS origin，禁止通配符、IP 字面量、路径、查询串、fragment 和 userinfo；
- `network.methods` 只能是 `GET` / `POST`；省略时按 `GET` 处理；
- plugin `entry` 只能是包根目录单文件 `.js`，禁止 `..` 和绝对路径；
- plugin storage quota 不得超过 10 MiB；
- API 修改请求必须包含 requestId 和 clientVersion；
- 游戏数据写入请求需要 expectedRevision；`auth/bind`、`auth/login`、`auth/refresh` 除外；
- API 成功/失败封套必须符合 `api-v1.schema.json` / `store-error.schema.json`，错误码必须在枚举内；
- life events 的 seq 必须从 0 开始并连续；
- `/lives/complete` 的 `life.rootId`、`events[].eventId` 必须是字符串 ID；`awardRain` 必须符合 save-snapshot 的 awardRain 定义；
- `save-bundle.sections` 必须覆盖 profile、active_run、lives、life_events、award_rains、award_balls、plugin_state 中实际存在的区段。

## 3. 输出格式

### 默认人类输出

```text
[PASS] schema JSON syntax       8 files
[PASS] schema $ref              28 references
[PASS] valid examples            6 files
[PASS] invalid examples          4 files
[PASS] sensitive field scan
[PASS] plugin permission rules
[PASS] API metadata rules
[PASS] award rain rules

CONTRACT CHECK PASS
```

失败示例：

```text
[FAIL] save-snapshot.invalid-negative.json
       path=/profile/level
       rule=minimum
       expected=0
       actual=-1

CONTRACT CHECK FAIL (1)
```

### JSON 输出

```json
{
  "ok": false,
  "tool": "contract-check",
  "version": 1,
  "phases": [
    { "name": "schema-syntax", "ok": true, "checked": 7 },
    { "name": "examples", "ok": false, "errors": [] }
  ],
  "errors": [],
  "warnings": []
}
```

## 4. 退出码

```text
0  全部通过
1  schema、样例或业务规则失败
2  工具参数错误
3  校验器依赖或环境错误
4  契约目录缺失
```

CI 只把退出码 0 视为通过。

## 5. 依赖策略

校验器不得依赖在线网络。实现可以使用项目外的工具依赖，但必须：

- 在 `docs/TESTING.md` 中记录安装方式；
- 版本固定；
- 没有依赖时返回退出码 3，而不是静默跳过；
- 不在项目根目录生成 node_modules；
- 不修改 contracts 文件。

推荐实现优先使用 Node.js + Ajv Draft-07；依赖放在 `D:\dshWork\_tmp\contract-check`，与现有 E2E 依赖隔离。

## 6. 业务规则实现边界

`contract-check` 可以检查静态业务约束，但不执行：

- 账号登录；
- 服务器权限；
- revision 与真实数据库的比较；
- 一世结算事务；
- 经验雨入账事务。

这些属于 Store/API 集成测试，不属于静态契约门禁。

## 7. 测试门禁接入

`tools/contract-check.mjs` 已实现，总门禁接入方式：

```text
node tools/contract-check.mjs --all
```

未来 `tools/check.mjs` 顺序：

```text
contract-check
→ JS syntax
→ generated data check
→ engine smoke
→ StorePort contract tests
→ browser E2E
```

契约门禁失败时，不允许进入浏览器 E2E，以减少无效测试。

## 8. 不做的事

- 不自动修改 schema；
- 不自动修复样例；
- 不自动迁移数据库；
- 不上传文件；
- 不连接 AI；
- 不执行插件代码。
