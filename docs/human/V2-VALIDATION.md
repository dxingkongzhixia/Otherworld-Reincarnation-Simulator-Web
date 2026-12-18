# v2 契约校验和测试门禁设计

> **历史文档提示（ADR-0109）**：本文记录的是当时的多模式/浏览器离线设计（browser/IndexedDB、v1/v4 或三模式等），相关内容已被 ADR-0106 / ADR-0107 / ADR-0108 / ADR-0109 取代。当前只保留本地一键启动（`start-local.bat/.sh` → `serve.py`，无系统 Python 时自动使用内置 Windows/Linux x64 运行库）与服务器模式（`?store=remote` + hosted API）；当前口径以 `docs/HANDOVER.md` 顶部与 `docs/decisions/ADR-0109-two-modes-and-embedded-python.md` 为准。

> 状态：设计完成，P0-0 契约定版已完成，P0-1 `contract-check` 已实现。

## 1. 校验分层

契约校验分四层，不能混在一个函数里：

```text
Layer 1：JSON 语法
Layer 2：JSON Schema 结构
Layer 3：业务范围和权限
Layer 4：revision、事务和数据库约束
```

### Layer 1：JSON 语法

输入必须是合法 UTF-8 JSON。失败返回 `VALIDATION_FAILED`。

### Layer 2：JSON Schema

使用 `contracts/*.schema.json` 和 Draft-07 引用解析。检查：

- 必填字段；
- 字段类型；
- 枚举；
- 数组长度；
- 数值下限；
- 插件权限依赖；
- 不允许的额外字段。

### Layer 3：业务校验

检查：

- world 是否在当前版本允许范围；
- eventId、rootId、pluginId 是否可识别；
- profile 数值是否满足业务上限；
- usedCodes 是否重复；
- 插件 network 权限是否声明域名；
- 导入文件是否包含不允许的账号安全字段；
- activeRun 与 lives 是否存在非法同时状态。

### Layer 4：存储校验

检查：

- expectedRevision 是否匹配；
- 当前用户是否有权限；
- SQLite integrity_check；
- foreign_key_check；
- 事务能否完整提交；
- requestId 是否已处理；
- 是否超出插件 quota 或上传大小限制。

## 2. Validator API 设计

```text
parseJson(input) -> ParsedJson
validateSchema(name, value) -> SchemaResult
validateBusiness(kind, value, context) -> BusinessResult
validateRevision(expected, actual) -> RevisionResult
validateImport(file, context) -> ImportPreview
```

统一结果：

```json
{
  "ok": false,
  "errors": [
    {
      "path": "/profile/level",
      "code": "minimum",
      "message": "must be >= 0"
    }
  ]
}
```

Validator 只返回结果，不修改数据库，不修改游戏状态。

## 3. 样例目录

```text
contracts/examples/
├─ runtime-context.valid.json
├─ save-snapshot.valid.json
├─ save-bundle.valid.json
├─ store-error.valid.json
├─ plugin-manifest-network.valid.json
├─ api-life-complete.valid.json
├─ save-snapshot.invalid-negative.json
├─ save-snapshot.invalid-secret.json
├─ plugin-manifest.invalid-network.json
└─ plugin-manifest.invalid-entry.json
```

合法样例必须通过 schema 和业务校验；非法样例必须在预期层失败。样例文件名以 schema 基名开头（允许 `<schema-base>.<variant>.valid.json`，如 `plugin-manifest-network.valid.json`），检查器按最长 schema 文件名前缀匹配；找不到对应 schema 视为契约失败。

## 4. 契约门禁

最低门禁：

```text
1. contracts/*.json 全部 JSON 可解析
2. 所有 valid 样例通过对应 schema
3. 所有 invalid 样例在预期路径失败
4. $ref 跨文件引用可解析
5. 禁止密码、Token、AI Key 进入 SaveSnapshot / Bundle
6. revision 冲突样例必须返回 REVISION_CONFLICT
7. plugin network 权限缺失必须拒绝
8. API 成功/失败封套和错误码必须符合 api-v1 / store-error
9. awardRain 的 totalExp/collectedExp/ball 唯一性必须自洽
10. plugin entry 不得目录穿越，network.methods 只能 GET/POST
11. 未知字段必须按 schema 拒绝，不能静默忽略
```

## 5. 校验器实现位置

建议：

```text
tools/contract-check.mjs       # 已实现：本地/CI 门禁入口
server/validation/             # 在线服务业务校验（待实现）
web/adapters/validation.js     # 浏览器导入和插件校验（待实现）
```

第一版可以使用同一份 JSON Schema 文件，浏览器和服务器分别选择适合自身环境的校验库。

具体命令、退出码和样例文件约定见 [V2-CONTRACT-CHECK.md](V2-CONTRACT-CHECK.md)。

## 6. 不属于 Schema 的规则

以下规则不能只依赖 JSON Schema：

- unExperience 是否允许增加；
- 礼包码是否已兑换；
- revision 是否冲突；
- 当前用户是否有权限；
- 一世是否确实处于结束状态；
- life_events 是否按 seq 连续；
- life_events.profile_id 是否与所属 life 一致；
- award ball 是否重复收集；
- collectAwardBall 是否在同一事务中完成入账和 revision 递增；
- API requestId 是否已处理、revision 是否匹配。

这些必须由业务校验和数据库事务负责。
