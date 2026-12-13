# ADR-0018：导入导出采用预览、备份、显式确认

## 状态
Accepted（设计，未实施）

## 决策
主导出格式为 `isekai-save.sqlite`。导入必须经过文件检查、SQLite integrity_check、schema/format 校验、版本迁移、差异预览和二次确认；服务器解析副本后映射当前用户，绝不挂载上传文件。revision 冲突不自动合并，提供下载双方、覆盖目标、放弃本地三个动作。导出默认脱敏，不含密码、token 或服务器内部 ID。

## 影响
用户能看见灵元、activeRun、人生数和插件状态差异，误覆盖风险降低；需要临时备份、错误码和断网恢复 UI。

## 依据
`docs/human/V2-MIGRATION-OPS-UX.md §5`、`V2-CONTRACTS.md §6/§7`、`V2-API-V1.md`。
