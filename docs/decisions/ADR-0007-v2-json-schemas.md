# ADR-0007：v2 JSON Schema 契约文件

## 状态

Accepted

## 决策

v2 契约使用 JSON Schema Draft-07，文件位于 `contracts/`：

```text
common.schema.json
runtime-context.schema.json
save-snapshot.schema.json
save-bundle.schema.json
store-error.schema.json
plugin-manifest.schema.json
api-v1.schema.json
```

这些文件只描述结构边界，不执行游戏业务规则。业务校验在 schema 校验之后执行，revision 校验在写入之前执行。

## 原因

Draft-07 在浏览器、Python 和常见校验工具中兼容性较好；将契约文件独立出来后，本地 Store、在线 API、导入导出和插件系统可以共享同一份结构定义。

## 规则

- schema 改动必须增加版本或同步 ADR；
- 新增必填字段属于兼容性变更，必须提供 migration；
- 未知字段默认拒绝（schema 使用 `additionalProperties: false`）；确需扩展时显式增加字段并升版本，不做静默忽略；
- 密码、Token、AI Key 不得出现在 SaveSnapshot 和 SaveBundle；
- JSON Schema 通过不等于业务数据一定合法，还必须执行范围、权限和 revision 校验。

## 验证

当前所有 `contracts/*.json` 已通过 JSON 语法校验。后续需要增加实际校验器，验证合法样例、非法样例、旧版本迁移样例和跨引用解析。
