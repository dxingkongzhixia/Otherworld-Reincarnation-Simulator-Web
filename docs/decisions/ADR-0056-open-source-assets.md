# ADR-0056：开源仓库资源合规守卫与恢复

- 状态：已接受（开源仓库合规）
- 日期：2026-12-14
- 关联：`.gitignore`、`tools/repo_guard.py`、`tools/untrack_resources.py`、`tools/restore_assets.py`、`resource-manifest.json`、`docs/OPEN-SOURCE-ASSETS.md`

## 决策

1. 明确开源仓库不提交游戏素材/逆向产物：
   - `source/`、`unpacked/`、`reverse/`；
   - `assets/`；
   - `saves/`、`_tmp/`；
   - `web/assets/`；
   - `web/data/spine.js`；
   - `docs/shots/`。
2. 事件/天赋/礼物/对话等文字数据允许提交：
   - `data/`；
   - `web/data/*.js`（`spine.js` 除外）。
3. `.gitignore` 覆盖上述禁止路径。
3. 新增 `tools/repo_guard.py`：
   - CI 检查 `git ls-files`；
   - pre-commit 检查 `git diff --cached`；
   - 未命中时返回非零并打印 `git rm --cached` 修复命令；
   - 支持 `--paths-file` 测试模式。
4. 新增 `.githooks/pre-commit`，安装：

```bash
git config core.hooksPath .githooks
```

5. 新增 `tools/untrack_resources.py`：
   - 默认 dry-run；
   - `--apply` 只做 `git rm -r --cached`，不删除本地文件。
6. 新增 `resource-manifest.json`：
   - 记录运行时资源的 path/bytes/sha256/source；
   - 不含素材字节；
   - 当前 27 个文件：`web/data/spine.js`、`web/assets/**`。
7. 新增 `tools/restore_assets.py`：
   - `--verify`：校验 manifest 中文件 hash；
   - `--from-apk`：解包/提取/导出/生成/复制静态 PNG；
   - `--relay-base`：按相同相对路径从镜像下载并校验 hash；
   - `--write-manifest`：资源变化后重新生成清单。
8. CI fast/full gate：
   - checkout 后先 `repo_guard`；
   - 若配置 `ISEKAI_ASSET_RELAY` secret，则恢复资源；
   - 未恢复 `web/data/spine.js` 或 `web/assets` 时仍可运行简易模式，但 CI 可要求资源完整。
9. 新增 `web/fallback.js`：
   - 文字数据缺失时生成 8 条极简事件、占位天赋/礼物/对话/兑换码；
   - 图片缺失时替换为程序化 SVG 占位图；
   - 音频缺失时静音继续；
   - Spine 缺失时回退静态图；
   - 页面底部显示“简易模式”提示，不白屏。
10. `tools/test_fallback_mode.mjs` 拦截 `web/data`/`web/assets` 请求，验证游戏仍能走完一世。
11. `web/resource-loader.js` 实现浏览器资源链：
    - `local → IndexedDB cache → relay → server → placeholder`；
    - 图片错误、音频错误、CSS 背景、`spine.js` 都走同一候选链；
    - `relay`/`server` 通过 meta、URL 参数或 `window.__ISEKAI_ASSET_SOURCES__` 配置；
    - `http(s)` 页面 server 默认同源；服务器版不依赖 relay；
    - 本地失败后下载的资源写入 IndexedDB `isekai-resource-cache`，支持 http/https/file；
    - 缓存 key 带 `assetVersion`，可版本化/清空；
    - 两者都失败才用程序化 SVG 占位图/静音/静态头像，并显示简易模式 banner。
12. `tools/test_resource_chain.mjs` 与 `test_resource_cache_protocols.mjs` 覆盖：
    - relay/server 回退；
    - http 与 https 下刷新后缓存命中、relay 请求为 0。
12. `restore_assets.py --auto`：
    - 本地完整 → `mode=local`，不访问 relay；
    - 本地缺失 → relay；
    - relay 失败 → APK；
    - 都不可用 → `mode=fallback`；
    - `--server` 只检查同源资源，缺失直接 fallback，不请求 relay。

## 证据

```text
python tools/test_resource_guard.py  PASS
python tools/restore_assets.py --verify  PASS（27 files）
node tools/test_fallback_mode.mjs  PASS
node tools/test_resource_chain.mjs PASS
node tools/check.mjs --json  PASS（21/21）
```

覆盖：

- allowed/forbidden path 判断；
- `.gitignore` 必需条目；
- manifest verify；
- 本地 HTTP relay 恢复 + hash 校验；
- APK dry-run。

## 限制

- 尚未对远端 GitHub 仓库执行 `untrack_resources.py`（当前工作区不是 git repo）。
- `ISEKAI_ASSET_RELAY` 只是接口约定，真实中转服务 URL/鉴权未配置。
- APK 恢复依赖本机 UnityPy/Pillow 等工具；CI 未跑 APK 路径。
- `docs/shots` 仅通过 `.gitignore` 排除，没有截图清理脚本。
- 开源仓库的 LICENSE/版权声明仍需仓库 owner 最终确认。
