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
docs/shots/
```

允许提交：

- 源代码、测试、文档、schema、部署模板；
- **事件/天赋/礼物/对话等文字数据**：`data/`、`web/data/*.js`（`spine.js` 除外）；
- `web/vendor/`（pixi/sql.js，MIT）；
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

当前 27 个文件：

- `web/data/spine.js`
- `web/assets/*.png`
- `web/assets/audio/*.wav`
- `web/assets/spine/*`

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
build_web_data / meta / spine / audio
copy web/assets/*.png from assets/textures
```

可用 `--dry-run` 只打印命令。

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

未配置时 CI 会在 `Require restored resources` 步骤失败，并提示配置。

### 6.1 当前 relay 状态与新增贴图（2026-12-15 核对）

- 当前 relay（`https://relay.strongholdprotocolcsym.top:51695`）只镜像
  `resource-manifest.json` 的 27 个既有文件，且响应头只有 `GET/HEAD/OPTIONS`，没有上传接口；
  `web/assets/YanZhi.png`、`web/assets/absorb.png`、`web/assets/exp_ball.png`、
  `web/assets/item_9.png`、`web/assets/ProgressHeart.png`、`web/assets/Level5.png` 等
  **不在清单里的新贴图均返回 404**。`web/data/magic.js` 也不在 relay（文字数据直接提交）。
- 因此当前不能把新贴图（14 个礼物图标、强化页 `absorb`/`exp_ball`/`Waward`/`Gaward` 等）
  直接加进 `resource-manifest.json`：relay 没有对应文件时 `--verify` 会失败，full-gate 的
  `Require full browser resources` 会变红；fast-gate 的 `test_resource_guard.py` 容忍缺失，
  `repo_guard` 不受影响。网页在贴图缺失时保持 CSS/首字徽章兜底（见 ADR-0076）。
- 若后续要接入新贴图，按以下顺序之一：
  1. 由维护者把新贴图上传/镜像到 relay，并同步更新 `resource-manifest.json`
     （`python tools/restore_assets.py --write-manifest`），再 `--verify`；
  2. 或提供 APK 路径：`restore_assets.py --from-apk --apk <APK 路径>` 支持外部 APK，
     不要求把 APK 复制进 `source/`；但它会跑完整生成链并重建已提交的 `web/data/*.js`，
     需要单独评估 diff 后再提交；`--server` 模式不请求 relay，缺资源直接走简易模式。
- 不要把研究参考目录（`D:\dshWork\isekai-rebirth-simulator`）里的贴图直接复制进主线
  `web/assets/`；`web/assets/` 在 `.gitignore` 中，只用于本机运行/测试。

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

`http(s)` 页面本地缺失时先请求 relay，relay 失败再请求 server，
最后才用占位图；`file://` 离线页面没有默认 server，relay/APK 通过恢复工具处理。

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
node tools\test_fallback_mode.mjs
node tools\test_resource_chain.mjs
node tools\test_resource_cache_protocols.mjs
```
