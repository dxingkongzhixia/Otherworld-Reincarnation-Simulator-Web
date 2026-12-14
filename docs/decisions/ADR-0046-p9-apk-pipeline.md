# ADR-0046：P9 APK 流水线预检与安全解包

- 状态：已接受（P9 第二阶段）
- 日期：2026-12-14
- 关联：`reverse-kit/commands/unpack-apk.py`、`reverse-kit/commands/plan.py`、`reverse-kit/pipelines/apk-to-web.json`、`tools/test_reverse_kit.py`、ADR-0045

## 决策

1. 把 APK → 网页的 10 个阶段声明为 `reverse-kit/pipelines/apk-to-web.json`：
   - apk-unpack / manifest-decode / extract-json / il2cpp-dump / dump-api；
   - unity-export / build-web-data / build-web-meta / build-web-spine / build-web-audio。
2. 新增 `unpack-apk.py`：
   - `--info` 只读 APK，输出 SHA-256、entries、uncompressed bytes、Data 文件数、必需条目；
   - `--out` 安全解包，拒绝写 `source/`，非空目录必须 `--force`；
   - 写出 `unpack-manifest.json`，记录 source hash、必需条目和关键文件 hash。
3. 新增 `plan.py`：
   - 按 pipeline 声明检查输入、输出、工具；
   - 状态为 `done` / `ready` / `blocked`；
   - 默认只预检，不执行任何解包/反编译/导出；
   - `--strict` 在存在 blocked 阶段时非零退出。
4. `tools/test_reverse_kit.py` 增加 APK info 和 pipeline preflight：
   - source hash、必需条目、Data 文件数；
   - pipeline 至少 10 阶段，当前工作区全部 `done`；
   - 预检前后 source 与正式存档 hash 不变。

## 证据

```text
python reverse-kit/commands/unpack-apk.py --info --json
  source sha256 3b81fcc6e956f0c09250fb519a880eee4d505798fe409f2bf86f8566367a160d
  bytes 33,972,697
  entries 182
  dataFiles 165
  required libil2cpp.so / global-metadata.dat / Data = true

python reverse-kit/commands/plan.py --json
  stages 10
  done 10
  blocked 0

python tools/test_reverse_kit.py  PASS
```

## 限制

- `plan.py` 只预检，不是执行器；重跑 APK 解包/IL2CPP/Unity 导出仍需人工确认。
- Il2CppDumper 不随项目分发；`plan.py` 会在工具缺失时报告。
- `unity-export` 的 `texture|audio|text` 三种导出仍是三条命令，pipeline 中合并为说明性命令。
- 尚未做“每个逆向结论自动生成 evidence”；当前 evidence 主要覆盖复现与预检。
