# reverse-evidence — 反汇编审计附录（生成物）

这里是 `REVERSE.md` 结论的**原始证据归档**：由 `tools/rev_m3_evidence.py` 从研究参考目录
（含 `unpacked/lib/arm64-v8a/libil2cpp.so`、`reverse/script.json`、`unpacked/assets/bin/Data/level0`
等）生成。原始的 `source/`、`unpacked/`、`reverse/`、`assets/` 仍然**不入库**（见仓库
`.gitignore` / `AGENTS.md` / `docs/OPEN-SOURCE-ASSETS.md`）；这里只保留本次分析实际读到的
指令、常量、字符串与场景锚点，用于审计与复现对照，不包含可运行的 APK/二进制。

## 目录

| 路径 | 内容 |
|---|---|
| `m3-strengthen/raw.md` | M3（吸收 / 飞行 / 浮动 / 经验雨球）原始证据：18 个 metadata 槽 + 3 个 FieldRVA 常量数组 + 21 段 `a64dis` 反汇编 + 23 个强化页场景锚点 + 输入 sha256（约 112 KB） |
| `m3-strengthen/summary.json` | 同上的结构化摘要（机器可读；测试与后续工具可直接消费） |

## 重新生成

```powershell
# 研究参考目录（只读；主线无 source/unpacked/reverse 时用 --research 指过去）
python tools\rev_m3_evidence.py --research D:\dshWork\isekai-rebirth-simulator --out-dir docs\reverse-evidence\m3-strengthen
# 或默认写临时目录（不覆盖归档；_tmp 可随时清）
python tools\rev_m3_evidence.py --research D:\dshWork\isekai-rebirth-simulator
```

生成依赖：`pyelftools`、`capstone`（`a64dis.py`）、`UnityPy`（场景提取，Python 3.8 会先补
`functools.cache`）；`FieldRVA` 定位需要 `reverse/game-types.cs` 或 `reverse/dump.cs` 里的
`/*Metadata offset 0x...*/` 注释。原始输入 hash 记录在 `raw.md` 顶部与 `summary.json` 的
`inputs` 里；换一份 APK/dump 会得到不同的 hash，不能混用。

## 边界

- 这些文件是**逆向分析结论**，不是游戏资源，也不是可执行/可分发的游戏内容；
- `source/`、`unpacked/`、`reverse/`、`assets/`、`saves/`、`web/assets/`、`docs/shots/` 继续
  不提交；`repo_guard.py` 仍按原规则守卫；
- 结论与取舍看 `docs/REVERSE.md §14` 与 `docs/decisions/ADR-0076-m3-absorb-fly-float-award-fx.md`；
  工具用法见 `docs/PIPELINE.md §4.5`；测试见 `docs/TESTING.md §7.0.5`。
