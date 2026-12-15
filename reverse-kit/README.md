# reverse-kit

可重跑、只读输入、可审计输出的逆向/生成流水线工具集。

当前覆盖：**网页生成数据复现门禁**（`web/data/*.js` 和 Spine 贴图）、APK 信息/安全解包、
pipeline 预检与执行、Il2CppDumper 包装、AArch64 反汇编包装、字符串/文本扫描包装、
evidence / claims / method evidence。

APK 解包、Il2CppDumper、AArch64 反汇编、字符串扫描现在都有 `reverse-kit/commands/` 下的
包装命令：**默认 dry-run/plan**，只在 `--execute` 时运行重命令；缺输入（source/unpacked/reverse）
返回 `blocked`、缺工具或依赖（Il2CppDumper、capstone、pyelftools）返回 `unresolved`，
不会崩溃或写 `source/`。`source/*.apk`、Il2CppDumper、capstone/pyelftools 不随仓库分发。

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

# Il2CppDumper 包装（默认 plan；--execute 才调用外部 dumper）
python reverse-kit\commands\il2cpp-dump.py --json
python reverse-kit\commands\il2cpp-dump.py --execute --json

# AArch64 反汇编包装（默认 plan；--execute 需要 --method）
python reverse-kit\commands\disassemble.py --json
python reverse-kit\commands\disassemble.py --method pick_father_event --json
python reverse-kit\commands\disassemble.py --method pick_father_event --execute --json

# 字符串/文本扫描包装（默认 plan；输出到 _tmp/reverse-kit/strings）
python reverse-kit\commands\scan-strings.py --json
python reverse-kit\commands\scan-strings.py --execute --json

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

包装命令统一退出码（`lib/cliutil.py`）：

| 退出码 | 含义 |
|---|---|
| `0` | plan 为 `done`/`ready`，或执行成功 |
| `1` | 执行或校验失败（dumper/a64dis 非零、输出未生成、输入/source 被改） |
| `2` | `blocked`：缺 source/输入产物（unpacked `.so`、`global-metadata.dat`、`reverse/script.json`、输入目录/文件） |
| `3` | `unresolved`：缺外部工具/依赖（Il2CppDumper、capstone、pyelftools）或方法在 `script.json` 里匹配不到 |
| `4` | 用法/配置错误（参数非法、输出路径不在允许根目录/写 `source/`） |

`blocked` 与 `unresolved` 同时成立时 `status=blocked`，缺工具明细仍列在 `dumper.ok=false` /
`missingDeps` 里。plan 模式不写任何产物；`--execute` 才创建输出目录与报告。

## 2. 安全规则

- **不修改 `source/`**：脚本只读 APK，并在运行前后比较 SHA-256；包装命令拒绝把输出写进 `source/`。
- **不手改 `web/data/*.js`**：复现脚本把生成物写到 `_tmp/reverse-kit/<run-id>/`，
  再与已提交文件比较；不一致即失败。
- 包装命令的输出只允许落在 `_tmp / unpacked / data / reverse / assets / docs / web`；报告默认写
  `_tmp/reverse-kit/reports/`，不写入项目根目录。
- 不使用网络，不下载 APK/工具；不随仓库分发 Il2CppDumper、capstone、pyelftools。
- manifest/报告记录输入/输出 hash、命令、返回码、Python/平台版本和证据；缺失 source 时
  `source APK unchanged` 证据标记 `unresolved`，不伪造成 pass。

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

`il2cpp-dump` 阶段现在调用 `reverse-kit/commands/il2cpp-dump.py --execute --json`：外部 dumper
位置仍由该 stage 的 `toolPath` 声明（`_tmp/il2cpp-tools/dumper/Il2CppDumper.exe`），wrapper 读取同一份
pipeline 作为单一来源。`run-pipeline.py` 本身已经做过执行确认，所以 stage 命令带 `--execute`；
直接手工运行时 wrapper 默认只做 plan。

`pipelines/apk-to-web.json` 另有 `notes` 与 `nonStages`，说明 `disassemble` 与 `scan-strings`
**不列为 stage**：它们是按需查询/取证命令，产物在 `_tmp/reverse-kit/` 下、不参与已提交的网页
生成物；列进 pipeline 会让 `done` 变成「查询跑过没有」而不是「生成物是否齐备」。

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

`tools/test_reverse_kit.py` 分两部分：

1. **包装命令测试（始终运行，不需要 source/外部工具）**：在 `_tmp/reverse-kit/wrapper-test/`
   造 fixture，覆盖 `il2cpp-dump` / `disassemble` / `scan-strings` / `a64dis --plan` 的
   `--help`、默认 plan、缺失输入 `blocked`、缺失工具/依赖 `unresolved`、fake dumper 执行与报告、
   输出路径拒绝写 `source/`、只读输入 hash 不变；缺 capstone/pyelftools 的分支通过 patch
   依赖探针在已安装依赖的机器上也覆盖。
2. **source 相关复现门禁**：没有 `source/*.apk` 时打印 `SKIP` 并退出 0；有 source 时连续运行
   两次复现并校验：
   - 两次输出 hash 稳定；
   - manifest `ok=true` 且 `verify-manifest` 通过；
   - APK info 与 pipeline 预检通过；
   - `source/` APK hash 不变；
   - 正式 `saves/isekai.db` hash 不变。

`tools/test_pipeline_executor.py` 用 `_tmp` 下的 fixture APK 当 source，不依赖真实 APK；
覆盖执行/跳过/拒绝 destructive/失败停止。
`tools/test_reverse_evidence.py` 需 source + `reverse/{dump.cs,script.json}`；
`tools/test_method_evidence.py`、`tools/test_claims.py` 需 source + `reverse/script.json` +
`unpacked/lib/arm64-v8a/libil2cpp.so`；缺这些研究目录产物时打印 `SKIP` 退出 0，不崩溃。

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
- 可选 `--disassemble` 调用 `a64dis.py`（依赖 capstone/pyelftools；缺失时 `disassembly` 记录
  `ok=false`，不伪造指令）。

```text
method / address / offset / signature / bytesHex / script+so sha256
```

方法未找到或 offset 不存在时标记 `unresolved`。

`tools/a64dis.py` 保留原位置参数用法，并新增 `--plan [--so --script --method] --json`：
只检查输入、capstone/pyelftools 依赖和方法匹配，不读 ELF、不反汇编；依赖缺失时退出码 3
（`unresolved`）而不是 ImportError 崩溃。`reverse-kit/commands/disassemble.py` 在这之上提供
带报告的输出封装。

## 9. 执行器边界

`run-pipeline.py` 默认 dry-run；`--execute` 才运行。

- `--stage` / `--from` / `--to` 选择阶段；
- 已 done 的阶段默认跳过，`--rerun-done` 才重跑；
- `destructive: true` 阶段必须 `--allow-destructive`；
- stage outputs 只允许 `_tmp / unpacked / data / reverse / assets / docs / web`；
- 每阶段前后校验 source APK 与 `saves/isekai.db` hash；
- 每阶段记录 inputs before/after、outputs after、stdout/stderr tail 和 evidence；
- 任一步失败立即停止，manifest `ok=false`。

`il2cpp-dump` 阶段走 `il2cpp-dump.py --execute --json`：输出存在时阶段视为 done 默认跳过，
`--rerun-done` 会真正再跑一次 dumper；wrapper 返回 2/3/1 时阶段失败并停止。wrapper 自己也会
校验 inputs/source hash 并写 `_tmp/reverse-kit/reports/il2cpp-dump-<run>.json`。

## 10. 包装命令（P9 遗留补齐）

三个包装命令统一遵循「默认 plan、`--execute` 才动手、不写 `source/`、退出码 0/1/2/3/4」。
共同点：输出目录/报告目录必须在允许根内（报告目录只允许 `_tmp`）；报告默认写
`_tmp/reverse-kit/reports/`；缺失 source 时 `source APK unchanged` 证据记为 `unresolved`。

### 10.1 `il2cpp-dump.py`

```powershell
python reverse-kit\commands\il2cpp-dump.py --json
python reverse-kit\commands\il2cpp-dump.py --execute --json
python reverse-kit\commands\il2cpp-dump.py --dumper _tmp\il2cpp-tools\dumper\Il2CppDumper.exe --execute --json
```

- 输入：`unpacked/lib/arm64-v8a/libil2cpp.so`、`unpacked/assets/bin/Data/Managed/Metadata/global-metadata.dat`
  （可用 `--so` / `--metadata` 覆盖）；输出：`reverse/dump.cs`、`reverse/script.json`（`--out` 覆盖）。
- dumper 发现顺序：`--dumper` → pipeline `il2cpp-dump.toolPath`。`--dumper` 以 `.py` 结尾时用当前
  Python 解释器运行（便于本地适配器/测试），真实运行用 Il2CppDumper 可执行文件；非 Windows 平台
  可把 `--dumper` 指向本机 dumper（或 `dotnet` 包装脚本），走 pipeline 时需同步改 `toolPath`。
- plan：缺输入 → `blocked`(2)；输入齐但输出缺且缺 dumper → `unresolved`(3)；输出已存在 → `done`(0)；
  否则 `ready`(0)。
- `--execute`：需要输入与 dumper；以 `<dumper> <so> <metadata> <out>` 运行，校验返回码、输出存在、
  inputs/source hash 未变，写报告；成功 `done`(0)，失败 `fail`(1)。
- 不改 `source/`；脚本不接受把 `--out`/`--report-dir` 指到 `source/` 或仓库外。

### 10.2 `disassemble.py` 与 `a64dis.py --plan`

```powershell
python reverse-kit\commands\disassemble.py --json
python reverse-kit\commands\disassemble.py --method pick_father_event --json
python reverse-kit\commands\disassemble.py --method pick_father_event --execute --json
python tools\a64dis.py --plan --json
```

- 输入：`unpacked/lib/arm64-v8a/libil2cpp.so`、`reverse/script.json`（`--so` / `--script` 覆盖）；
  依赖：`capstone`、`pyelftools`（可选安装；缺失记为 `unresolved`）。
- plan：缺输入 → `blocked`(2)；缺依赖 → `unresolved`(3)；指定 `--method` 但在 `script.json`
  中无匹配 → `unresolved`(3)；否则 `ready`(0)，并给出 `methodCount` 与前 20 个匹配预览。
- `--execute` 必须带 `--method`（否则用法错误 4）；调用 `tools/a64dis.py`，把反汇编文本写到
  `_tmp/reverse-kit/disasm/<run>.txt`，报告写 `_tmp/reverse-kit/reports/disassemble-<run>.json`；
  成功 `done`(0)，失败 `fail`(1)。
- `--limit` 默认 400；`--start-offset A0` 透传为 a64dis 第 6 个参数。
- `tools/a64dis.py` 依赖改为惰性导入：`--plan --json` 或缺失依赖时返回 JSON/退出码 3，
  不再抛 ImportError；旧的位置参数调用（`<so> <script> <kw> [limit] [start-offset]`）不变。

### 10.3 `scan-strings.py`

```powershell
python reverse-kit\commands\scan-strings.py --json
python reverse-kit\commands\scan-strings.py --execute --json
python reverse-kit\commands\scan-strings.py --input unpacked\assets\bin\Data\Managed\Metadata\global-metadata.dat --execute --json
```

- 默认输入 `unpacked/`：目录走 `tools/scan_text.py`，输出 `_tmp/reverse-kit/strings/{text-by-file.txt,text-dump.txt}`；
  单文件走 `tools/strings.py`，输出 `_tmp/reverse-kit/strings/strings.txt`（默认带 `--utf8`，
  `--ascii-only` 可关）。
- 缺输入 → `blocked`(2)；缺扫描工具 → `unresolved`(3)；`--min-length` / `--limit-per-file` 可选透传。
- 两个工具都只读；wrapper 比较输入（目录按文件数+总字节、文件按 sha256）前后一致，执行后写报告。

### 10.4 未列为 stage 的原因

`disassemble` / `scan-strings` 是查询/取证操作：输出在 `_tmp/reverse-kit/`，不参与 `web/` 生成，
也不进入提交内容。把它们列进 `apk-to-web.json` 会污染 pipeline 的 `done` 语义；因此只作为按需命令，
并在 `nonStages` 里留机器可读说明。`il2cpp-dump` 本身产出 `reverse/`（`dump-api`/claims 的输入），
所以保留为 stage 并由 wrapper 执行。

## 11. 后续（P9 遗留已收口，剩余）

- 在真实研究目录/CI 跑一次完整 APK → 网页复现并保存 manifest（当前开源仓库无 `source/*.apk`，
  source 相关断言为 SKIP）；
- 为每个逆向结论生成 `evidence`（文件、偏移、命令、时间、输入 hash）；M3 这一批已由
  `tools/rev_m3_evidence.py` 覆盖（见 §12），其余结论逐步补；
- 在 CI 中固定 Python/工具版本并保存 manifest 产物；
- 在目标机做一次真实 Linux/Caddy/systemd 演练（见 `deploy/README.md §6`、ADR-0065）。

## 12. 反汇编取证辅助工具（`tools/`，ADR-0076 起）

`reverse-kit/commands/` 的包装命令之外，M3 反汇编取证用到的三类能力整理在 `tools/`：

| 工具 | 作用 |
|---|---|
| `tools/il2cpp_slots.py` | metadata usage 槽 → 方法/类型/字符串；`Field$<PrivateImplementationDetails>` 经 `game-types.cs`/`dump.cs` 的 `/*Metadata offset*/` 读 `global-metadata.dat` 的 FieldRVA 字节并解码 float32/int32 |
| `tools/unity_scene.py` | UnityPy 读 `level0`（`.split*` 在 `_tmp/reverse-kit/scene-cache/` 拼接）：层级、页面坐标/CSS%、Image/Text/自定义脚本；`--root` 可指定任意页面 |
| `tools/rev_m3_evidence.py` | 一键重放 M3 证据（18 槽位 + 3 个 FieldRVA 数组 + 21 段 `a64dis` 反汇编 + 场景锚点 + 输入 sha256）→ 归档 `docs/reverse-evidence/m3-strengthen/{raw.md,summary.json}`（默认输出 `_tmp/reverse-kit/m3-evidence/`） |
| `tools/test_rev_m3_tools.py` | 门禁测试（`check.mjs` 的 `reverse-m3-tools`，`requiresSource`；缺输入/依赖时 SKIP） |

`source/`、`unpacked/`、`reverse/`、`assets/` 等原始逆向产物仍不入库；原始反汇编/常量/场景锚点
的审计附录归档在 `docs/reverse-evidence/m3-strengthen/`（见该目录 `README.md`）。结论在
`docs/REVERSE.md §14`，命令见 `docs/PIPELINE.md §4.5`。研究参考目录用 `--research <dir>` /
`--inputs <dir>` 指过去。
依赖：`pyelftools`、`capstone`（`a64dis.py` 已需）、`UnityPy`（场景提取）。
