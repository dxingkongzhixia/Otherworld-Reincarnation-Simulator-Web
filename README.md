# 异世界转生模拟器 · APK 逆向 + 网页复刻

对 `source/异世界转生模拟器.apk`（33.97 MB）的完整逆向工程，以及在 `web/` 下复刻的可玩网页版。

> 本仓库是安全公开发布：不提交 APK、解包产物、素材、Spine、存档和截图。克隆后双击可进入程序化简易模式；完整资源用 `python tools/restore_assets.py --auto --relay-base <url>`（relay → APK → fallback）或 `--from-apk` 恢复，详见 [docs/OPEN-SOURCE-ASSETS.md](docs/OPEN-SOURCE-ASSETS.md)。

**直接开始玩**：双击 `web/index.html`（无构建、无服务器、无网络依赖）。

**想要 SQLite 存档**：`python tools/serve.py`，自动开浏览器，存档进库、还能回看每一世的流水。
两种打开方式功能一致，只差存档后端 —— 页面会自动探测并在页脚显示当前用的是哪个。

## 这个项目做到了什么

| 层 | 状态 |
|---|---|
| APK 解包 / 清单 / 数据提取 | ✅ |
| IL2CPP 反汇编（无需 Ghidra） | ✅ 55832 个方法的地址表 |
| 玩法规则还原 | ✅ 全部来自机器码，见 [docs/REVERSE.md](docs/REVERSE.md) |
| 网页版主线（转生） | ✅ 双世界、事件树、分支、结算 |
| 网页版元进度（强化 / 羁绊 / 礼包） | ✅ 公式与数据均来自 APK |
| 羁绊天赋 89–93 | ✅ `apply_talents` 阈值已还原：SR 5/15/20、SSR 5/15 |
| 属性变化文案 | ✅ `describe_delta` 结构还原（前缀/分隔符两个字面量待确认） |
| 中途续玩 | ✅ 「继续上一世」；原版这套存档其实**从没被写过**，网页版按 `restore` 语义接上 |
| 美术 | ✅ 218 张纹理已导出；15 张已接入界面 |
| 音频 | ✅ 8 段已导出并接入：3 首 BGM + 5 类音效 + 静音开关 |
| Spine 立绘 | ✅ 3.8.99 骨架（78 骨 / 5 段动画）用 pixi-spine 跑起来 |
| 存档 | ✅ SQLite（本地服务）+ localStorage 双后端，原版三份存档格式已还原 |
| 真实浏览器 E2E | ✅ 五套，全绿 |

## 目录

```
isekai-rebirth-simulator\
├─ source\       原始 APK（唯一不可再生）
├─ unpacked\     解包结果
├─ reverse\      Il2CppDumper 产物（dump.cs / script.json / DummyDll）
├─ data\         从 Unity 抠出的原始 JSON
├─ assets\       导出的纹理 / 音频 / TextAsset
├─ vendor\       项目私有 Pillow 10.4
├─ db\           SQLite 建表脚本（schema.sql）
├─ saves\        运行期存档库（isekai.db，可删）
├─ tools\        全部脚本
├─ web\          ★ 网页复刻版（含 vendor\ 里的 pixi 运行时）
└─ docs\         文档系统
```

## 文档怎么读

**先看 [docs/INDEX.md](docs/INDEX.md)**，按目的分流：

| 目的 | 文档 |
|---|---|
| 改网页版 | [ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| 重跑逆向 | [PIPELINE.md](docs/PIPELINE.md) |
| 查游戏规则出处 | [REVERSE.md](docs/REVERSE.md) |
| 搞懂存档格式 / 接 SQLite | [SAVE-FORMAT.md](docs/SAVE-FORMAT.md) |
| 找素材 | [ASSETS.md](docs/ASSETS.md) |
| 跑测试 | [TESTING.md](docs/TESTING.md) |
| 接手规则 | [AGENTS.md](AGENTS.md) |

## 快速命令

```powershell
node tools/simulate.mjs 60      # 引擎无头模拟
node tools/e2e.mjs xiuxian      # 主流程 E2E
node tools/e2e_meta.mjs         # 灵魂强化 / 羁绊
node tools/e2e_gift.mjs         # 礼包码
node tools/e2e_media.mjs        # 音频 + Spine + SQLite（自带服务器）
node tools/e2e_run.mjs          # 继续上一世 + 羁绊天赋 + 属性变化文案（自带服务器）
```

## 本地服务

```powershell
python tools/serve.py                 # http://127.0.0.1:8787
python tools/serve.py --port 9000 --no-open --db saves/test.db
```

接口：`/api/health`、`/api/save`（GET/PUT/DELETE）、`/api/lives`、`/api/life`、
`/api/run`（进行中的一世，GET/PUT/DELETE）。
详见 [docs/SAVE-FORMAT.md §8](docs/SAVE-FORMAT.md)。

## 玩法规则速查（全部反汇编所得）

- 事件池 = `pid` 等于「人生根 id」的记录；每年只抽 `years == 当前年龄` 的
- `branchyears="a-b"` 用区间 + `number%` 概率兜底
- 属性门槛：`isX` 是下限（`>=`）、`lessX` 是上限（`<`）
- `type ∈ {1,2}` 结束一世；`ismain == 2` 自动连播；`ismain == 1` 只出现一次
- `talent_id` 前置要求 / `istalent_id` 获得 / `deltalent` 移除
- 天赋 89–93 由羁绊等级解锁（SR 5/15/20、SSR 5/15），只进 id 列表，天赋表里没有这几条
- `exp_for_level(L) = 5L² + 3L + 100`
- 羁绊升级：SR `13x³+9x²+100`、SSR `18x³+10x²+800`（`x = level+1`）
- 属性变化文案：`属性 力量+3，魅力-2`（`game_session.describe_delta`）

## 已知未做

- **「经验雨」小游戏**：已完成反汇编与网页复刻，详见 [docs/REVERSE.md §6.1.1](docs/REVERSE.md)
- `describe_delta` 的前缀 / 分隔符两个字面量
- `TalentData` 八维数值字段：当前 native 开局调用链没有读取证据，网页按天赋 id 处理；仍可用真机动态验证
- 都市世界：原版自身「游玩页面待接入」

完整清单见 [docs/REVERSE.md §6](docs/REVERSE.md)。

## 版权

素材版权归原作者。本仓库仅本地研究，不对外分发。

## Public release scope

This repository is the safe source release of the browser architecture and tooling. It intentionally excludes the original APK, APK unpacked files, reverse-engineering dumps, extracted event data, proprietary/exported artwork and audio, runtime saves, and local test databases. Those materials remain local research inputs and are not redistributed here.

The full playable local build requires separately obtained data/assets that are not part of this public release.
