# ADR-0047：reverse-kit stage executor

- 状态：已接受（P9 第三阶段）
- 日期：2026-12-14
- 关联：`reverse-kit/commands/run-pipeline.py`、`reverse-kit/pipelines/apk-to-web.json`、`tools/test_pipeline_executor.py`、ADR-0046

## 决策

1. 新增 `run-pipeline.py`：
   - 默认 **dry-run**，只有 `--execute` 才真正运行；
   - 默认跳过已完成阶段；`--rerun-done` 才重跑；
   - `--stage` / `--from` / `--to` 选择阶段；
   - `--skip-blocked` 可跳过缺输入/工具的阶段；
   - `destructive: true` 阶段必须显式 `--allow-destructive`。
2. 安全边界：
   - stage outputs 只允许落在 `_tmp / unpacked / data / reverse / assets / docs / web`；
   - 命令用 `shlex.split` + `subprocess.run` 执行，不使用 shell；
   - `python` 解析为当前解释器，`toolPath` 解析为项目内绝对路径；
   - 每个阶段前后校验 source APK 与 `saves/isekai.db` hash，变化即失败；
   - 每个阶段记录输入/输出 tree hash。
3. 把 `unity-export` 拆成 texture/audio/text 三段，命令不再含 `|` 占位。
4. 运行报告写到 `_tmp/reverse-kit/reports/pipeline-<run>.json`，包含：
   - command / argv / returnCode / duration；
   - stdout/stderr tail；
   - inputs before/after、outputs after；
   - source/save/evidence。

## 证据

```text
python tools/test_pipeline_executor.py  PASS
python reverse-kit/commands/run-pipeline.py --json  dry-run 12 stages
python tools/test_reverse_kit.py        PASS
```

执行器测试覆盖：

- 两个临时阶段实际执行并生成 outputs；
- 第二次运行自动 `skipped-done`；
- destructive 阶段无 flag 被拒绝；
- 失败阶段 returnCode 非零、manifest `ok=false`；
- 运行前后 source APK 和正式存档 hash 不变。

## 限制

- 执行前不会自动做数据库备份；destructive 阶段只要求显式 flag。
- stage 命令仍是声明式字符串，不是容器化沙箱；只适合本机/可信仓库。
- 逆向结论级 evidence 仍需后续补。
- Il2CppDumper 工具不随项目分发，缺失时阶段 blocked。
