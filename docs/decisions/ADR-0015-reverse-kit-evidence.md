# ADR-0015：reverse-kit 只读、可重跑、证据可追溯

## 状态
Accepted（设计，未实施）

## 决策
新增 `reverse-kit/` 作为独立逆向工具集：输入仅来自 APK/解包/dump，输出写入报告目录和既有派生目录；运行清单记录工具版本、输入 SHA-256、命令、时间与输出 hash。交叉引用必须覆盖 `bl` 与尾调用 `b`，不确定结论标记 hypothesis。命令启动前拒绝写入 `source/`，CI 检查源文件未改变且重复运行稳定。

## 影响
逆向结论可复核、可审计，临时探针不再污染 `tools/`；需维护 Python 3.8 兼容和报告 schema。

## 依据
`docs/human/V2-MIGRATION-OPS-UX.md §3`、`docs/PIPELINE.md`、`docs/REVERSE.md`。
