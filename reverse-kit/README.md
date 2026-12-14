# reverse-kit

可重跑、只读输入、可审计输出的逆向/生成流水线工具集。

当前覆盖：**网页生成数据复现门禁**（`web/data/*.js` 和 Spine 贴图）。
APK 解包、Il2CppDumper、AArch64 反汇编命令仍由 `tools/` 与现有手动流程执行，
后续可以按同一 manifest/evidence 协议逐步迁入。

## 1. 命令

```powershell
# APK 只读信息（hash、条目、必需文件）
python reverse-kit\commands\unpack-apk.py --info --json

# 安全解包到临时目录（非空需 --force，拒绝写 source/）
python reverse-kit\commands\unpack-apk.py --out _tmp\reverse-kit\unpacked --force

# APK → 网页阶段预检（不执行解包/反编译/导出）
python reverse-kit\commands\plan.py --json

# 执行器：默认 dry-run；--execute 才真正运行
python reverse-kit\commands\run-pipeline.py --json
python reverse-kit\commands\run-pipeline.py --execute --json
python reverse-kit\commands\run-pipeline.py --execute --stage build-web-data --rerun-done --json

# 在临时目录重跑 build_web_*，与已提交产物逐字节比较，并写 manifest
python reverse-kit\commands\reproduce.py --json

# 生成基础 evidence / 查询证据
python reverse-kit\commands\evidence.py --json
python reverse-kit\commands\evidence.py --grep PlayerSaveData --json

# 方法地址/offset evidence
python reverse-kit\commands\method-evidence.py --method pick_father_event --json
python reverse-kit\commands\method-evidence.py --method pick_father_event --disassemble --json

# 评估 claim registry
python reverse-kit\commands\claims.py --json

# 校验某个 manifest 与当前工作区
python reverse-kit\commands\verify-manifest.py _tmp\reverse-kit\reports\run-....json

# 回归
python tools\test_reverse_kit.py
python tools\test_pipeline_executor.py
python tools\test_reverse_evidence.py
python tools\test_method_evidence.py
python tools\test_claims.py
```

## 2. 安全规则

- **不修改 `source/`**：脚本只读 APK，并在运行前后比较 SHA-256。
- **不手改 `web/data/*.js`**：复现脚本把生成物写到 `_tmp/reverse-kit/<run-id>/`，
  再与已提交文件比较；不一致即失败。
- 输出默认写 `_tmp/reverse-kit/`，不写入项目根目录。
- 不使用网络，不下载 APK/工具。
- manifest 记录输入/输出 hash、命令、Python/平台版本和证据。

## 3. 当前复现链

APK → 网页阶段声明见 `pipelines/apk-to-web.json`：

```text
apk-unpack        source/*.apk → unpacked/
manifest-decode   unpacked/AndroidManifest.xml → docs/AndroidManifest.txt
extract-json      unpacked/assets/bin/Data → data/*.json
il2cpp-dump       libil2cpp.so + global-metadata.dat → reverse/dump.cs/script.json
dump-api          reverse/dump.cs → docs/API-MAP.md
unity-export      unpacked/assets/bin/Data → assets/{textures,audio,textassets}
build-web-data    data/*.json → web/data/{magic,xiuxian,talents}.js
build-web-meta    assets/textassets → web/data/meta-data.js
build-web-spine   assets/textassets/textures → web/data/spine.js + 贴图
build-web-audio   assets/audio → web/assets/audio
```

`plan.py` 只检查输入/输出/工具，状态为 `done` / `ready` / `blocked`；
它不会执行任何会写盘的重命令。

网页生成数据复现：

```text
data/*.json + tools/build_web_data.py
  → _tmp/reverse-kit/<run>/web-data/{magic,xiuxian,talents}.js

assets/textassets + tools/build_web_meta.py
  → _tmp/reverse-kit/<run>/web-meta/meta-data.js

assets/textassets + assets/textures + tools/build_web_spine.py
  → _tmp/reverse-kit/<run>/web-spine/data/spine.js
  → _tmp/reverse-kit/<run>/web-spine/assets/spine/bailuozu.png
```

每个产物都与 `web/data/...` 或 `web/assets/...` 的已提交版本逐字节比较。

## 4. manifest

```json
{
  "format": "isekai-reverse-kit-manifest",
  "version": 1,
  "runId": "run-...",
  "ok": true,
  "source": {"path": "source/*.apk", "sha256": "...", "bytes": 0},
  "inputs": [{"path": "...", "sha256": "...", "bytes": 0}],
  "outputs": [{"path": "...", "sha256": "...", "committedPath": "web/data/magic.js", "matches": true}],
  "commands": [{"name": "build-web-data", "argv": [], "returnCode": 0}],
  "evidence": [{"claim": "...", "method": "...", "result": "pass"}]
}
```

Schema：

- `schemas/run-manifest.schema.json`
- `schemas/evidence.schema.json`

## 5. 测试门禁

`tools/test_reverse_kit.py` 连续运行两次复现并校验：

- 两次输出 hash 稳定；
- manifest `ok=true` 且 `verify-manifest` 通过；
- APK info 与 pipeline 预检通过；
- `source/` APK hash 不变；
- 正式 `saves/isekai.db` hash 不变。

`tools/test_pipeline_executor.py` 覆盖执行/跳过/拒绝 destructive/失败停止。
`tools/test_reverse_evidence.py` 覆盖基础 evidence 和 grep line evidence。
`tools/test_method_evidence.py` 覆盖方法 VA/offset/bytes 与未知方法。
`tools/test_claims.py` 覆盖 claim registry、pass/hypothesis/unresolved。

## 6. evidence

`evidence.py` 输出 JSON + Markdown：

```text
_tmp/reverse-kit/reports/evidence-<run>.json
_tmp/reverse-kit/reports/evidence-<run>.md
```

- 默认记录 APK/IL2CPP/API/生成物/contract gate；
- `--grep` 在 reverse/API/save 文档中做行扫描；
- 无匹配标记 `unresolved`，不写成结论；
- 每条 evidence 带 file/line/hash/method/result。

## 7. claim registry

`claims/core.json` 把结论、查询、期望文件、结果策略和方法证据绑定：

```text
pass        期望文件存在 + 至少一条匹配 + 方法/offset（如声明）
file        只要求文件存在
hypothesis  明确标记为假设
unresolved  证据不足
```

带 `method` 的 claim 会自动解析 script.json + ELF offset，并在报告里显示
method / VA / offset / bytes。`methodRequired=true` 时，方法缺失直接 unresolved。

当前 10 条：pass 9 / hypothesis 1 / unresolved 0。

## 8. method evidence

`method-evidence.py`：

- 从 `script.json` 查方法；
- 纯标准库解析 ELF64 `PT_LOAD`，计算文件 offset；
- 读取 `.so` 字节切片；
- 可选 `--disassemble` 调用 `a64dis.py`（依赖 capstone/pyelftools）。

```text
method / address / offset / signature / bytesHex / script+so sha256
```

方法未找到或 offset 不存在时标记 `unresolved`。

## 9. 执行器边界

`run-pipeline.py` 默认 dry-run；`--execute` 才运行。

- `--stage` / `--from` / `--to` 选择阶段；
- 已 done 的阶段默认跳过，`--rerun-done` 才重跑；
- `destructive: true` 阶段必须 `--allow-destructive`；
- stage outputs 只允许 `_tmp / unpacked / data / reverse / assets / docs / web`；
- 每阶段前后校验 source APK 与 `saves/isekai.db` hash；
- 每阶段记录 inputs before/after、outputs after、stdout/stderr tail 和 evidence；
- 任一步失败立即停止，manifest `ok=false`。

## 10. 后续

- 把 `plan.py` 扩展为带确认的 stage executor；
- 把解包/IL2CPP/反汇编/字符串扫描命令进一步脚本化；
- 为每个逆向结论生成 `evidence`（文件、偏移、命令、时间、输入 hash）；
- 在 CI 中固定 Python/工具版本并保存 manifest 产物。
