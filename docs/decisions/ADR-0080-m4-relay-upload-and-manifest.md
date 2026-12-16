# ADR-0080：M4 贴图上传 relay 与 resource-manifest 扩展（156 文件）

- 状态：已接受
- 日期：2026-12-16
- 关联：`resource-manifest.json`、`tools/restore_assets.py`、`tools/test_resource_guard.py`、
  `tools/test_m4_ui.py`、`docs/OPEN-SOURCE-ASSETS.md`、`tools/ui_textures.py`

## 背景

ADR-0077 接入 144 张 M4 UI 贴图时，relay（`https://relay.strongholdprotocolcsym.top:51695`）
只镜像 `resource-manifest.json` 的 27 个旧文件，新贴图均 404，因此清单保持 27 条；网页在
本地 `web/assets` 有图时显示原版贴图，干净 checkout / CI 只能走兜底。2026-12-16 维护者提供
了 relay 服务器访问方式，本轮将新贴图补齐并扩展清单。

## 实施

1. **relay 文件补齐**：把 `tools/ui_textures.py` 映射的全部 144 张 `web/assets/*.png`
   （含原 15 张与 M4 新 129 张，约 5 MB）上传到 relay 根目录下的 `web/assets/`；
   保留既有 `web/data/spine.js`、8 段 `web/assets/audio/*.wav`、3 个 `web/assets/spine/*`
   与 `README.txt`。不修改 nginx 配置，只更新 `/srv/sp/public/isekai` 静态文件。
   上传后逐文件核对远端 SHA-256 与本地一致（144/144）。
2. **resource-manifest.json 重建**：本地运行
   `python tools/restore_assets.py --write-manifest`，清单从 27 条扩展到 **156 条**：
   - `web/data/spine.js` ×1
   - `web/assets/*.png` ×144（`source=apk:textures:<name>`，带 `apkSource`）
   - `web/assets/audio/*.wav` ×8
   - `web/assets/spine/*` ×3
   既有 27 条的大小/SHA 保持不变；只新增 129 条贴图条目。
   新清单上传到 relay `resource-manifest.json`（SHA-256 与本地一致）。
3. **非 ASCII 路径下载修复**：新清单第一次包含中文文件名 `web/assets/健康游戏文案.png`。
   `restore_assets.py` 的 `relay_restore` 原来直接拼接 `base + '/' + path`，触发
   `'ascii' codec can't encode characters ...`。改为
   `urllib.parse.quote(item['path'], safe='/')`，浏览器 `fetch` 同理由 URL 标准自动编码。
   `tools/test_resource_guard.py` 在临时 relay 镜像中加入 `健康游戏文案.png` 并断言下载/校验成功。
4. **门禁扩展**：`tools/test_m4_ui.py`（fast gate `m4-ui`）增加校验：144 个映射贴图路径全部
   出现在 `resource-manifest.json`，且清单包含 `web/data/spine.js`、代表性音频与 Spine 文件。

## 验证

- relay 外部地址：`YanZhi.png`、`absorb.png`、`ProgressHeart.png`、`健康游戏文案.png` 等返回 200，
  `resource-manifest.json` 返回 156 条（41120 字节）。
- 从外部 relay 恢复到临时目录并逐项校验：
  `python tools/restore_assets.py --root D:\dshWork\_tmp\relay-restore-m4 --manifest resource-manifest.json --relay-base https://relay.strongholdprotocolcsym.top:51695 --json`
  → `ok=true`, `downloaded=156`（含非 ASCII 文件名）；随后 `--verify` 通过。
- `python tools/restore_assets.py --verify --json` → `ok=true`。
- `python tools/test_resource_guard.py` → PASS（含 Unicode 路径用例）。
- `python tools/test_m4_ui.py` → PASS。
- `node tools/check.mjs --json` → 33/33 PASS。

## 后果

- 干净 checkout / CI 配置 `ISEKAI_ASSET_RELAY` 后，`restore_assets.py --auto --relay-base ...`
  可恢复全部 156 个运行时文件并启用 `html.ui-art-ready` 原版贴图模式；本地缺图仍保留兜底。
- 资源字节仍不入库：`resource-manifest.json` 只保存路径/大小/SHA-256/source，新贴图仅存在于
  relay 与本机忽略目录 `web/assets/`。
- 后续新增贴图必须“先上传 relay，再 `--write-manifest` / `--verify`”，避免 CI full-gate 资源校验失败。

> 后续更新（2026-12-16，ADR-0081）：原版字体 `pingfang_bold.ttf` 与 WorldCutTo 3 张贴图
> （`mofazhen`/`xuixian1`/`xuixian2`）也已上传 relay，`resource-manifest.json` 扩展为 **160 文件**
> （`spine.js`×1 + PNG×147 + 字体×1 + audio×8 + spine×3）；`ui_textures.py` 映射总数 147。
> 本文的“156 文件/144 贴图”为 ADR-0080 当时状态。
