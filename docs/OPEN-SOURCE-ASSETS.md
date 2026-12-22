# 开源仓库资源边界

本仓库是开源代码仓库，**不提交游戏素材、APK、逆向产物、生成数据或存档**。
运行时资源在本地由 APK 工具链或中转服务恢复。

## 1. 禁止 tracked 的路径

```text
source/
unpacked/
reverse/
assets/
saves/
_tmp/
web/assets/
web/data/spine.js
web/data/*.json
docs/shots/
vendor/pylibs/
.runtime/
```

允许提交：

- 源代码、测试、文档、schema、部署模板；
- `content/`（世界包 manifest / overlay / 天赋）与 `web/data/worlds.js`（内容注册表；文本数据，ADR-0111）；
- **事件/天赋/礼物/对话等文字数据**：`data/`、`web/data/*.js`（`spine.js` 除外）；
- `web/vendor/`（pixi 7.4.2 / pixi-spine 4.0.6、SimpleBar 6.3.3、Preact 10.29.8 及 hooks 为 MIT；htm 3.1.1 为 Apache-2.0，含 `web/vendor/htm/LICENSE` 与 `web/vendor/NOTICE.txt` 声明；Preact/htm 以经典 UMD 脚本引入，无构建/无网络依赖，见 ADR-0090/0091；`web/vendor/sql.js/` 已随 browser 模式删除，ADR-0109）；
- `vendor/python/`（Windows x64 / Linux x64 内置 Python 运行库压缩包 + `argon2-cffi` 离线包 + `runtime-manifest.json` + `LICENSE-PYTHON.txt`，约 42 MB，ADR-0109）；
- `resource-manifest.json`（只有路径/hash，无素材字节）；
- `tools/`、`reverse-kit/`。

## 2. 提交守卫

```powershell
python tools/repo_guard.py          # CI：检查 git ls-files
python tools/repo_guard.py --staged # pre-commit：检查暂存区
```

安装 pre-commit：

```bash
git config core.hooksPath .githooks
```

CI 在 fast/full gate 前都会运行 `repo_guard.py`。

## 3. 一次性清理已 tracked 资源

```powershell
python tools/untrack_resources.py --dry-run
python tools/untrack_resources.py --apply
```

它只执行：

```text
git rm -r --cached --ignore-unmatch source unpacked reverse assets saves _tmp web/assets docs/shots web/data/spine.js
```

**不会删除本地文件**。之后：

```powershell
git add .gitignore resource-manifest.json tools/repo_guard.py tools/restore_assets.py
python tools/repo_guard.py
```

## 4. 资源清单

`resource-manifest.json` 记录运行时资源的：

```text
path / bytes / sha256 / source
```

实际恢复范围以 [`resource-manifest.json`](../resource-manifest.json) 为准。2026-12-22 补传 `web/assets/l159/` 的 350 张 1.5.9 强化、羁绊贴图，清单由 204 项增至 554 项。标准 `--from-apk` 不生成这套独立贴图；需要从 relay 恢复。清单校验通过后仍需在浏览器确认[原版美术验收条件](TESTING.md#程序化界面与原版美术分别验收)。

- `web/data/spine.js`（1）
- `web/assets/*.png`（157：原 15 张 + M4 场景/礼物/动态新贴图 129 张 + WorldCutTo 3 张 + 原版
  Xiuxian HUD 同名重复变体 8 张 `xiu_*` + 天赋稀有度边框 `Border_2/Border_4` 2 张；由 `tools/extract_ui_variants.py` 提取）
- `web/assets/ai-hq/`（34：33 张 4× AI 超分 PNG + `xiuxian_paper.webp`；`source=generated:ai-hq-upscale`，
  **无 `apkSource`、仅从 relay 恢复**；CSS 双层背景在原图兜底，缺失时自动回退原始贴图）
- `web/assets/fonts/pingfang_bold.ttf`（1，原版 Font 137，Family `PingFang SC`）
- `web/assets/audio/*.wav`（8）
- `web/assets/spine/*`（3）

`web/data/magic.js`、`xiuxian.js`、`talents.js`、`meta-data.js` 等文字数据可以直接提交。

资源变化后重新生成：

```powershell
python tools/restore_assets.py --write-manifest
```

## 5. 从 APK 恢复

需要本地有 `source/*.apk`，并安装 UnityPy/Pillow 等依赖。

```powershell
python tools/restore_assets.py --from-apk
```

它会依次执行：

```text
unpack-apk
extract_json
unity_export texture/audio/text
extract_font（Font m_FontData → assets/fonts/pingfang_bold.ttf）
build_web_data / meta / spine / audio
copy web/assets/*.png from assets/textures
copy web/assets/fonts/*.ttf from assets/fonts
```

`--from-apk` 是完全自包含的离线恢复路径，不依赖 relay；`--dry-run` 只打印命令。
APK 路径恢复 manifest 中有 `apkSource` 的 170 个文件（`spine.js` + 157 张贴图 + 字体 + 8 音频 + 3 Spine）；34 个 `ai-hq` 超分变体只有 relay 来源，离线恢复时缺失，页面按 CSS 回退原图。

## 5.1 自动加载链

推荐用 `--auto`：

```powershell
python tools/restore_assets.py --auto --relay-base $env:ISEKAI_ASSET_RELAY
```

顺序：

```text
已有本地资源
  → relay
  → 本地 APK 解析
  → 程序化简易模式
```

服务器版使用：

```powershell
python tools/restore_assets.py --auto --server
```

服务器模式**不会请求 relay**，只检查同源 `web/data` / `web/assets`；
缺失时直接走程序化简易模式，避免占用中转带宽。

`--auto` 在两处都失败时返回 `mode=fallback` 且退出码为 0；
如果要强制要求完整资源，随后执行：

```powershell
python tools/restore_assets.py --verify
```

## 6. 从中转服务恢复

中转服务只需按相对路径镜像**未提交资源**，并保证 SHA-256 与
`resource-manifest.json` 一致：

```text
GET <relay-base>/web/data/spine.js
GET <relay-base>/web/assets/Game_logo.png
GET <relay-base>/web/assets/audio/MianAuido.wav
...
```

事件/天赋/礼物/对话文字（`web/data/magic.js` 等）可以直接提交，不需要 relay。

命令：

```powershell
$env:ISEKAI_ASSET_RELAY = "https://relay.example/isekai"
python tools/restore_assets.py --relay-base $env:ISEKAI_ASSET_RELAY
python tools/restore_assets.py --verify
```

CI 使用仓库 secret：

```text
ISEKAI_ASSET_RELAY
```

未配置时手动触发的 `full-gate` 会在 `Require full browser resources` 步骤失败，并提示配置；默认的 `fast-gate` 不恢复资源、也不跑浏览器步骤。

### 6.1 relay 状态与资源恢复双通道（2026-12-16 更新）

- 当前 relay（`https://relay.strongholdprotocolcsym.top:51695`，对外映射到服务器 nginx
  `/srv/sp/public/isekai`）由**项目开发者 d星空之下**长期提供，用于方便玩家部署与干净 checkout 自动恢复；
  已镜像**全部 204 个资源文件**：157 张 UI/WorldCutTo/xiu_hud 贴图（含 `Border_2/Border_4`）、34 个 `web/assets/ai-hq/` 游玩/结算
  AI 超分变体、8 段音频、3 个 Spine 文件、`web/data/spine.js` 与 `web/assets/fonts/pingfang_bold.ttf`；
  `resource-manifest.json` 与 relay 内容同步。`ai-hq` 条目标记为 `generated:ai-hq-upscale` 且不带
  `apkSource`：它只能由 relay 恢复，离线 `--from-apk` 只恢复原 170 文件，缺失 ai-hq 时页面按 CSS 回退原图。
- 项目同时保留完整的 **APK 解析恢复路径**（`python tools/restore_assets.py --from-apk --apk <APK>`）：
  本地已有 `source/*.apk` 或外部 APK 时无需 relay，`apk_restore` 会执行 `extract_font.py` 提取
  `pingfang_bold.ttf`，并按 manifest 的 `apkSource` 复制 157 张 PNG 与字体，产物与 relay 路径一致。
- 2026-12-16 已将 M4/WorldCutTo/字体/xiu_hud 资源上传到 relay 并重新运行
  `python tools/restore_assets.py --write-manifest`（27 → 156 → 160 → 168 条）；2026-12-17 再把
  34 个 `ai-hq` 超分变体上传 relay，manifest 扩至 **202 条**（ADR-0103）；2026-12-18 天赋页还原补传
  `Border_2.png` / `Border_4.png` 与更新后的 `resource-manifest.json`，manifest 扩至 **204 条**。`web/assets/YanZhi.png`、
  `absorb.png`、`exp_ball.png`、`ProgressHeart.png`、`Level5.png`、`健康游戏文案.png`、
  `mofazhen.png`、`xuixian1.png`、`xuixian2.png`、`xiu_str.png`、`web/assets/fonts/pingfang_bold.ttf`
  等均已同步。
- `tools/restore_assets.py` 的 relay 下载会对 manifest 路径做 URL 百分号编码（`urllib.parse.quote`），
  以支持非 ASCII 文件名（如 `健康游戏文案.png`）；`tools/test_resource_guard.py` 已补该路径回归。
- 验证：`python tools/restore_assets.py --root <临时目录> --manifest resource-manifest.json
  --relay-base https://relay.strongholdprotocolcsym.top:51695 --json` 下载 204 文件并逐项 SHA-256 通过（含字体/xiu_hud/ai-hq/Border_2/Border_4）。
- `web/data/magic.js` 等文字数据仍直接提交，不放 relay。后续新增贴图的顺序：先上传/镜像到 relay，
  再 `python tools/restore_assets.py --write-manifest` + `--verify`；不要清单先于镜像导致 full-gate 失败。
- `--from-apk --apk <APK>` 仍支持外部 APK（会重跑生成链并重建 `web/data/*.js`，需单独评估 diff），
  且已接入 `tools/extract_font.py` 提取原版字体；APK 路径恢复 170 个有 `apkSource` 的文件，34 个 `ai-hq`
  超分变体只能由 relay 恢复。`--server` 模式不请求 relay，缺资源直接走简易模式。
- 不要把研究参考目录（`D:\dshWork\isekai-rebirth-simulator`）里的贴图直接复制进主线
  `web/assets/`；`web/assets/` 在 `.gitignore` 中，只用于本机运行/测试。

### 6.2 M4 本地 UI 贴图同步（2026-12-16）

- `tools/ui_textures.py` 维护按屏幕分组的 157 个唯一 UI/WorldCutTo/xiu_hud 贴图映射（105 个 `level0`
  场景 sprite + 14 个 `gift_sprite` 礼物图标 + 强化/羁绊/礼包/加载动态贴图 + `worldcut` 3 张 +
  `xiu_hud` 8 张同名重复变体 + 天赋稀有度边框 `Border_2/Border_4` 2 张）：
  - `python tools/ui_textures.py --sync`：从本工程 `assets/textures/*.png` 复制映射贴图到本地
    `web/assets/`（只在本机；`web/assets` 继续由 `.gitignore` 排除，不入公开仓库）；
  - `python tools/ui_textures.py --check` / `--list --json`：校验/输出映射；
  - `python tools/ui_spec.py --scene-json _tmp/scene-full.json --out docs/UI-SPEC.md`：生成 `docs/UI-SPEC.md`。
- CSS 中的全部新贴图都叠在渐变/深色底上，且隐藏文字/图片文字规则只在 `html.ui-art-ready`
  （`resource-loader.js` 探测 21 张关键贴图成功）时启用；资源缺失/简易模式下按钮文字仍可读可点。
- `resource-manifest.json` 现列 **204 个文件**（1 个 `spine.js` + 157 PNG + 34 个 `ai-hq` 超分变体 + 1 字体 + 8 audio + 3 spine），
  relay 已全量镜像 204 个文件（含 2026-12-18 补传的 `Border_2.png` / `Border_4.png`）；本地 `web/assets/` 仍只是本机副本，继续由 `.gitignore` 排除、不入库。
  `tools/test_m4_ui.py` 校验 157 个映射贴图全部在 manifest 中、字体 CSS/WorldCutTo/xiu_hud 接线并通过 `--verify`；
  `tools/extract_ui_variants.py` 从 `sharedassets0.assets` 按 path_id 提取 8 张 150×58 修仙 HUD 同名重复贴图
  （ADR-0083）；relay 恢复回归见 §6.1。
- 原版字体 `pingfang_bold`（10,923,212 字节，`assets/fonts/pingfang_bold.ttf` / `web/assets/fonts/`）
  由 `tools/extract_font.py --sync-web` 从 `sharedassets0.assets` Font 137 提取；字体加载成功才启用
  `html.ui-art-ready` 的原版 `Isekai PingFang` 字体（ADR-0081）。

## 7. 校验

```powershell
python tools/restore_assets.py --verify
python tools/test_resource_guard.py
```

`--verify` 会检查每个文件的 SHA-256；缺失/不匹配返回非零。

## 8. 浏览器资源加载链

`web/resource-loader.js` 处理图片、CSS 背景、音频和 `spine.js`：

```text
本地相对路径
  → IndexedDB 持久缓存
  → relay
  → server（同源或 serverAssets 配置）
  → 程序化占位图 / 静音 / 静态头像 / 简易模式
```

IndexedDB 缓存：

- DB `isekai-resource-cache`，store `assets`；
- key 前缀 `assetVersion`，默认 `v1`；
- 缓存内容为 Blob，适用于 http、https、file://；
- 只在本地资源失败后缓存 relay/server 下载的文件；
- 可通过 `?assetVersion=...` 或 meta `isekai-asset-version` 版本化；
- 控制台可调用 `IsekaiResources.cache.clear()` 清空。

Service Worker 持久缓存（ADR-0129，正常同源加载也会缓存）：

- `web/sw.js` 由 `resource-loader.js` 在 http/https 下注册（默认 `assetVersion=v1`），只接管同源、GET、无 `Range` 的 `<scope>assets/**` 与 `<scope>data/spine.js`，HTML/应用 JS/CSS/API 不接管；
- Cache Storage 名 `isekai-assets-<assetVersion>`，cache-first；首次访问在 SW 接管前加载的素材由 `warmLoadedAssets()` 补暖写入；
- 修改素材内容后必须 bump `assetVersion`（`?assetVersion=`、meta `isekai-asset-version` 或 `window.__ISEKAI_ASSET_SOURCES__.version`），新版本 activate 时自动删除旧 `isekai-assets-*` cache；
- 音频（wav 等 Range 请求）不进入此缓存；不是完整 PWA 离线启动（HTML/脚本仍需网络或普通 HTTP 缓存）；
- 注册后尽力调用 `navigator.storage.persist()`；用户清理站点数据或浏览器驱逐存储时仍会清除。

配置方式（任选其一）：

```html
<meta name="isekai-asset-relay" content="https://relay.example">
<meta name="isekai-asset-server" content="https://game.example">
```

或 URL 参数：

```text
index.html?relayBase=https://relay.example&serverAssets=https://game.example
```

或：

```js
window.__ISEKAI_ASSET_SOURCES__ = { relay: '...', server: '...' };
```

服务器版默认：

```text
server = location.origin（同源）
relay 通过部署配置
```

local（`http(s)://127.0.0.1:8787`）与 remote 页面本地缺失时先请求 relay，relay 失败再请求 server，
最后才用占位图；`file://` 直接打开只显示静态指引，仅测试钩子（`?localBase=` 等）会加载页面，此时没有默认 server，relay/APK 通过恢复工具处理。

## 8.1 极简运行模式

即使 `web/assets/`（图片、音频、Spine）完全缺失，页面也**不会白屏**：

- `web/fallback.js` 会生成程序化 SVG 占位图；
- 图片加载失败时自动替换为“简易模式”占位图；
- 音频缺失时静音继续运行；
- Spine 缺失时回退静态头像/占位图；
- 事件文字数据仍可直接提交，因此游戏能正常推进。

如果 `web/data` 的文字数据也缺失，`fallback.js` 会生成一个极简世界（8 条事件）、
占位天赋、礼物、对话和兑换码，保证能走完一世。

页面底部会显示：

```text
简易模式：正式游戏资源未恢复，事件/图片/音频为程序化占位。
```

测试：

```powershell
node tools\test_resource_chain.mjs
node tools\test_resource_cache_protocols.mjs
python tools\test_m4_ui.py
```
