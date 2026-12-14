# ADR-0045：P9 reverse-kit 复现门禁

- 状态：已接受（P9 第一阶段）
- 日期：2026-12-14
- 关联：`reverse-kit/`、`tools/test_reverse_kit.py`、`docs/human/V2-MIGRATION-OPS-UX.md §3`

## 决策

1. 建立 `reverse-kit/` 目录与 manifest/evidence 协议：
   - `schemas/run-manifest.schema.json`
   - `schemas/evidence.schema.json`
   - `lib/hashutil.py`：SHA-256、文件记录、目录树 hash、路径约束。
2. 新增 `commands/reproduce.py`：
   - 在 `_tmp/reverse-kit/<run-id>/` 重跑 `build_web_data.py`、
     `build_web_meta.py`、`build_web_spine.py`；
   - 与已提交的 `web/data/*.js`、`web/assets/spine/bailuozu.png` 逐字节比较；
   - 记录输入/输出/source hash、命令、Python/平台版本和 evidence；
   - 运行前后校验 `source/*.apk` 未变。
3. 新增 `commands/verify-manifest.py`：
   - 校验 manifest 中的 source/inputs/committed outputs hash；
   - 任何 evidence 非 pass 即失败。
4. 新增 `tools/test_reverse_kit.py`：
   - 连续两次复现，输出 hash 必须稳定；
   - 两个 manifest 都必须 verify 通过；
   - `source/` APK 和正式 `saves/isekai.db` hash 不变。
5. 输出默认写 `_tmp/reverse-kit/`，不污染项目根目录。

## 范围

当前只覆盖**网页生成数据复现**，不是完整 APK 逆向流水线：

```text
data/*.json + tools/build_web_data.py → web/data/*.js
assets/textassets + build_web_meta  → web/data/meta-data.js
assets/textassets/textures + build_web_spine → web/data/spine.js + 贴图
```

APK 解包、Il2CppDumper、AArch64 反汇编、字符串扫描仍由现有 `tools/` 与手动流程执行；
后续可按同一 manifest/evidence 协议迁入 `reverse-kit/commands/`。

## 证据

```text
python tools/test_reverse_kit.py  PASS
reverse-kit/commands/reproduce.py  PASS
reverse-kit/commands/verify-manifest.py  PASS
```

复现产物 hash（本次）：

```text
web/data/magic.js       9b9734a59b367caad95fc19476d62320c651233cabc19dac958c820dd3c6163f
web/data/xiuxian.js     a5d0b350e988f3011bc51eae347fb9b8c087a24e2aee6f760ce8dbf2ea30414c
web/data/talents.js     cec133a01e610ef78d30ce7f76ffb0b73227958a0c1c1d87705dee1ff85a556b
web/data/meta-data.js   195223f62bd21a46e1fec20819527f8bdb1321bfdef4a8b446f0153d6618501c
web/data/spine.js       7d61e38eb05d2575ce6f3b7c5f2cc159f9f1802aa3d8eb622fa4a117871ce6b8
```

## 后果

- 生成数据现在有可重跑、可校验、带证据的复现门禁。
- 仍不能从 APK 一键重建全部 `data/`/`reverse/`；这些命令需要后续迁移。
- 不替代现有 `tools/` 脚本；reverse-kit 只做编排、校验和证据。
