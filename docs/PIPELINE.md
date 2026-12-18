# 完整流水线：从 APK 到网页

> 按顺序执行即可从零重建整个项目（除 `source/` 与人工维护的 `web/*.js`、`tools/*`、`docs/*`）。

## 0. 前置条件

| 依赖 | 版本/位置 | 用途 |
|---|---|---|
| Python | 3.8.6（本机） | 全部解析脚本 |
| Pillow | **10.4**，装在 `vendor/pylibs`（系统 7.2 太旧） | UnityPy 解码纹理 |
| UnityPy | 1.25.3（已装到用户 site） | 读 Unity 序列化文件 |
| capstone / pyelftools | 已装 | 反汇编 |
| Il2CppDumper | net6-win v6.7.46，放在 `D:\dshWork\_tmp\il2cpp-tools\dumper` | 生成 dump.cs / script.json |
| Node.js | 24.x | 模拟 + E2E |
| puppeteer-core | 装在 `D:\dshWork\_tmp\e2e` | 浏览器 E2E |
| Chrome | `C:\Program Files\Google\Chrome\Application\chrome.exe` | E2E 与截图 |

> **Python 3.8 的坑**：UnityPy 1.25 用了 `functools.cache`（3.9+）和 `PIL.Image.Transform`（Pillow 9.1+）。
> `tools/unity_*.py` 文件头已内置兼容块：polyfill `functools.cache` + 把 `vendor/pylibs` 插到 `sys.path` 最前。
> **新写脚本请照抄这段。**

## 1. 解包

```powershell
cd D:\dshWork\isekai-rebirth-simulator
# APK 是 zip，直接解压（PowerShell 需指定 -Force 覆盖）
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::ExtractToDirectory('source\异世界转生模拟器.apk', 'unpacked', $true)
```

产物：`AndroidManifest.xml`（二进制）、`classes.dex`、`lib/arm64-v8a/*.so`、`assets/bin/Data/*`、`res/`、`META-INF/`

## 2. 解清单

```powershell
python tools\axml.py unpacked\AndroidManifest.xml docs\AndroidManifest.txt
```

## 3. 抠事件数据（纯文本，不需要 UnityPy）

```powershell
python tools\extract_json.py unpacked\assets\bin\Data data
python tools\summarize_events.py data      # 表结构统计
python tools\attr_map.py data              # 验证属性字段 ↔ 中文名
```

产物：`data/*.json`（~797 个），关键两张：
`fdd8e736__blob0__0.json`（events_magic 6188 条）、`bbdf549f__blob0__0.json`（events_xiuxian 4554 条）

## 4. 反编译（拿程序逻辑）

```powershell
# 4.1 获取 Il2CppDumper（GitHub release 约 0.8 MB；大文件会被限速，用 curl 重试）
curl.exe -L --retry 3 -o D:\dshWork\_tmp\il2cpp-tools\Il2CppDumper.zip `
  https://github.com/Perfare/Il2CppDumper/releases/download/v6.7.46/Il2CppDumper-net6-win-v6.7.46.zip
Expand-Archive D:\dshWork\_tmp\il2cpp-tools\Il2CppDumper.zip -DestinationPath D:\dshWork\_tmp\il2cpp-tools\dumper -Force

# 4.2 跑 dumper
D:\dshWork\_tmp\il2cpp-tools\dumper\Il2CppDumper.exe `
  unpacked\lib\arm64-v8a\libil2cpp.so `
  unpacked\assets\bin\Data\Managed\Metadata\global-metadata.dat `
  reverse
```

产物：`reverse/dump.cs`（8.16 MB / 24.6 万行）、`reverse/script.json`（55832 个方法地址）、`reverse/DummyDll/`、`reverse/il2cpp.h`

```powershell
# 4.3 生成业务类 API 地图
python tools\dump_to_api.py reverse\dump.cs docs\API-MAP.md 3694

# 4.4 按需反汇编任意方法（capstone，无需 Ghidra）
python tools\a64dis.py unpacked\lib\arm64-v8a\libil2cpp.so reverse\script.json pick_father_event 220
# 第 5 个参数是起始偏移（十六进制），可以接着看分支后面的代码
python tools\a64dis.py ... proceed 130 A0
```

### 4.5 反汇编取证辅助工具（ADR-0076 起）

`a64dis.py` 只打印槽位地址与指令；把「槽位 → 类型/方法/字符串/常量数组」和
「level0 → 页面坐标/模板/文案/贴图」读懂需要下面三个只读工具。它们不写 `source/`，
输出默认落 `_tmp/reverse-kit/`；研究参考目录用 `--research <dir>` 直接指过去
（`unpacked/`、`reverse/` 是 `.gitignore` 里的逆向产物，主线没有时或缺 `source/*.apk` 时，
测试按 reverse 惯例 SKIP）。

```powershell
# 4.5.1 metadata usage 槽解析：.rela.dyn addend → ScriptMetadata/ScriptMetadataMethod/
#       stringliteral / FieldRVA 初始化数组（absorb_anim 的 scale0/1/2 就是 FieldRVA 解出来的）
python tools\il2cpp_slots.py --research D:\dshWork\isekai-rebirth-simulator --slot 0x15fb950 --slot 0x15fc7f0
python tools\il2cpp_slots.py --research D:\dshWork\isekai-rebirth-simulator --slot 0x15fc7f0 --json
# FieldRVA 数据定位需要 reverse/game-types.cs 或 reverse/dump.cs 里的 /*Metadata offset 0x...*/ 注释

# 4.5.2 场景提取：level0 层级 / RectTransform / 锚点 / 模板 / 文本 / 贴图 / 脚本
python tools\unity_scene.py --research D:\dshWork\isekai-rebirth-simulator --root SoulStrengthenPage
python tools\unity_scene.py --research D:\dshWork\isekai-rebirth-simulator --root SoulStrengthenPage --json --out _tmp\scene.md
# 依赖系统 Python 的 UnityPy；.split* 分片会在 _tmp/reverse-kit/scene-cache/ 重新拼接

# 4.5.3 一键重放 M3 原始证据（槽位 + absorb 常量数组 + 场景锚点 + 21 段反汇编）
python tools\rev_m3_evidence.py --research D:\dshWork\isekai-rebirth-simulator
# → _tmp\reverse-kit\m3-evidence\raw.md（~110 KB）、summary.json（含输入 sha256）
# 重建仓库归档的审计附录（docs/reverse-evidence/m3-strengthen/）：
python tools\rev_m3_evidence.py --research D:\dshWork\isekai-rebirth-simulator --out-dir docs\reverse-evidence\m3-strengthen

# 4.5.4 回归（check.mjs 的 reverse-m3-tools 步骤；需要 source/unpacked/reverse）
python tools\test_rev_m3_tools.py
python tools\test_rev_m3_tools.py --inputs D:\dshWork\isekai-rebirth-simulator
```

证据留存口径：**结论/VA/常量/取舍写进 `docs/REVERSE.md §14` 与 ADR-0076；原始反汇编/常量/
场景锚点的审计附录归档在 `docs/reverse-evidence/m3-strengthen/`**（`raw.md` + `summary.json`，
约 112 KB，见该目录 `README.md`，由 `rev_m3_evidence.py --out-dir` 重建）。`source/`、`unpacked/`、
`reverse/`、`assets/` 等原始逆向产物仍不入库（.gitignore）。`tools/unity_scene.py` 的
Image/Text 字段偏移与 `MB_*` 解析按本作 Unity 2022.3 场景实测，换版本要重新核对。

## 5. 导出美术 / 音频 / 文本资源

```powershell
# 先确认私有 Pillow 可用
python -c "import sys;sys.path.insert(0,'vendor/pylibs');import PIL;print(PIL.__version__)"   # 应为 10.4.0

python tools\unity_inventory.py unpacked\assets\bin\Data         # 对象类型统计
python tools\unity_names.py     unpacked\assets\bin\Data         # 资源名列表
python tools\unity_export.py    unpacked\assets\bin\Data assets\textures "." texture
python tools\unity_export.py    unpacked\assets\bin\Data assets\audio    "." audio
python tools\unity_export.py    unpacked\assets\bin\Data assets\textassets "." text
```

产物：`assets/textures/*.png`（218 张 + manifest.tsv）、`assets/audio/*.wav`（8 段，30 MB）、
`assets/textassets/*.txt`（10 个，含 `bond_items` / `bond_talks` / `gift_codes` / `atlas` / `skeleton`）

## 6. 生成网页数据

```powershell
python tools\build_web_data.py data web\data                # magic/xiuxian/talents（1.9 MB + 1.7 MB）
python tools\build_web_meta.py assets\textassets web\data   # meta-data.js（礼物/对话/兑换码）
python tools\build_web_spine.py assets\textassets assets\textures web   # spine.js + 立绘贴图
```

## 6.5 生成网页音频

```powershell
python tools\build_web_audio.py assets\audio web\assets\audio
```

三条 BGM 降到 22050Hz、音效保持 44100Hz，30.4 MB → 16.2 MB。
用的是标准库 `wave` + `audioop.ratecv`（本机没有 ffmpeg；若将来装了 ffmpeg 想转 OGG/MP3，
改这一个脚本即可，`audio.js` 只认 URL）。

## 7. 跑起来

当前只有两种模式（ADR-0109）：local 一键启动与 remote 服务器；直接双击 `web/index.html` 只显示 `#file-blocked` 静态指引。

```powershell
# A. local 一键启动（Windows 双击 start-local.bat；Linux/macOS ./start-local.sh）
#    优先系统 Python 3.8+，否则自动解压 vendor/python 内置运行库 → tools/serve.py
python tools\serve.py                 # 直接启动：http://127.0.0.1:8787 ，自动开浏览器
python tools\serve.py --port 9000 --no-open --db saves/test.db

# B. remote 服务器模式：server/api_v1.py + Caddy，页面访问 ?store=remote（见 deploy/README.md）
python server\api_v1.py --db _tmp\api.db --port 8896
```

## 8. 验证

```powershell
node tools\check.mjs --json          # fast 门禁（37 步）
node tools\check.mjs --all --json    # 全量门禁（63 步，含 Chrome/hosted）
node tools\simulate.mjs 60           # 引擎无头跑 120 世
node tools\e2e.mjs xiuxian           # 主流程（真实 Chrome）
node tools\e2e_meta.mjs              # 灵魂强化 / 羁绊
node tools\e2e_gift.mjs              # 礼包码
node tools\e2e_local.mjs             # serve.py + local v6 走完一生
```

完整步骤与依赖见 `docs/TESTING.md`。

## 9. 已知的坑

| 现象 | 原因 / 处理 |
|---|---|
| `pip install` 超时、ProxyError | 换清华源 `-i https://pypi.tuna.tsinghua.edu.cn/simple` |
| GitHub release 下载 3 KB/s | 大文件（如 Ghidra 543 MB）基本下不动；本项目改用 capstone，不需要 Ghidra |
| `ImportError: cannot import name 'cache'` | Python 3.8，加 `functools.cache = lru_cache(None)` |
| `ImportError: cannot import name 'Transform' from PIL.Image` | Pillow 太旧，用 `vendor/pylibs` 里的 10.4 |
| 网页白屏、控制台 `Identifier 'ATTRS' has already been declared` | 脚本没包 IIFE，顶层 `const` 冲突 |
| 直接打开 `web/index.html` 只看到静态指引 | 预期行为（ADR-0109）：请用 `start-local.bat` / `start-local.sh` 或测试钩子 `?localBase=` |
| 页面白屏/跳转异常、`Cross origin requests are only supported for http` | 不要用 `type="module"`/ESM；项目脚本必须是经典脚本 |
| `pixi.Assets.load` 在 `file://` 报 `Failed to fetch` | `file://` 测试钩子下 fetch 被 CORS 拦；`web/spine.js` 用内存喂骨架 + 手工 TextureAtlas + `<img>` 贴图，不要再改回 URL 加载 |
| Spine 报 `Animation not found: 0` | spine 3.8 的 `skeletonData.animations` 是**数组**不是对象，要用 `a.name` |
| 本地存档无法持久化 / 显示 `#boot-error` | 没启动 `tools/serve.py`（请用 `start-local`）；local 模式不静默回退 |
| 旧存档库报 `MIGRATION_REQUIRED` / `schema_version` 不匹配 | v4 及更早库已按 ADR-0107/0109 放弃，需重建库；v5 库会自动迁 v6（默认库文件名仍为 `saves/isekai-v5.db`） |
| `saves/isekai.db` 报 `no such column: currency` | v1 旧库已废弃（v2 起取消 currency，灵元就是 `unExperience`）；当前默认库是 `saves/isekai-v5.db` |
| `audioop` 在 Python 3.13 被移除 | 只有 `build_web_audio.py` 用，届时改用 ffmpeg 或保留旧产物 |
