# ADR-0082：资源恢复双通道（开发者长期 relay + APK 解析）与 APK 字体补齐

- 状态：已接受
- 日期：2026-12-16
- 关联：`tools/restore_assets.py`、`tools/extract_font.py`、`resource-manifest.json`、
  `tools/test_resource_guard.py`、`tools/test_m4_ui.py`、`docs/OPEN-SOURCE-ASSETS.md`、ADR-0080/0081

## 背景

ADR-0080/0081 已把 M4 贴图、WorldCutTo 贴图与原版字体上传到 relay 并扩展 manifest 到 160 文件。
维护者（项目开发者 **d星空之下**）明确：

1. **relay 是项目开发者 d星空之下 长期提供的中转服务器**，用于方便玩家部署与干净 checkout 自动恢复，不是临时镜像；
2. **APK 解析路径仍然保留**，离线/自托管用户不依赖 relay 也能恢复全部资源。

在核查 APK 路径时发现：ADR-0081 为字体写的 `apkSource=sharedassets0.assets:Font:pingfang_bold`
不是文件路径；`apk_restore` 复制循环会把它当成文件而报 `missing APK texture`，且 APK 命令链没有运行
`extract_font.py`，导致 `--from-apk` 无法恢复字体。

## 决策 / 修复

1. `tools/restore_assets.py`：
   - `build_manifest` 给 `apk:fonts:*` 条目写 `apkSource = 'assets/fonts/<name>.ttf'`（对应
     `extract_font.py` 的输出路径）；
   - `apk_restore` 命令序列在 `unity_export` 之后增加
     `python tools/extract_font.py --data-dir unpacked/assets/bin/Data --cache-dir _tmp/reverse-kit/font-cache --out-dir assets/fonts`；
   - 复制循环仍按 manifest 的 `apkSource` 复制，覆盖 147 张 PNG 与 `web/assets/fonts/pingfang_bold.ttf`；
   - 报错信息改为通用的 `missing APK resource: ...`。
2. 重新运行 `--write-manifest`（条目数仍 160，仅字体条目 `apkSource` 更新），并同步 relay 的
   `resource-manifest.json`。
3. 门禁补充：
   - `test_resource_guard.py` 的 APK dry-run 断言包含 `tools/extract_font.py`；
   - `test_m4_ui.py` 校验 manifest 字体条目的 `source`/`apkSource`，并断言 `restore_assets.py` 调用
     `extract_font.py`。
4. 文档 `docs/OPEN-SOURCE-ASSETS.md` 明确 relay 的长期定位与双通道恢复：
   - 长期 relay：`https://relay.strongholdprotocolcsym.top:51695`（160 文件）；
   - APK 解析：`python tools/restore_assets.py --from-apk [--apk <APK>]`（完全离线，不依赖 relay）。

## 验证

```text
python tools/restore_assets.py --from-apk --dry-run --json   # 包含 extract_font.py
python tools/restore_assets.py --verify --json               # ok=true（本地 160 文件）
python tools/extract_font.py --check                         # 10923212 bytes OK
python tools/test_resource_guard.py                          # PASS（含 APK dry-run extract_font 断言）
python tools/test_m4_ui.py                                   # PASS（字体 apkSource / 接线）
node tools/check.mjs --json                                  # 33/33 PASS
```

## 后果

- 玩家部署/CI 可继续走长期 relay；离线用户可走 APK 解析路径，两条路径都恢复完整 160 文件；
- 后续新增 `apkSource` 条目时，必须确保该路径是 `apk_restore` 命令链真实产出的文件路径，而不是逻辑标识。
