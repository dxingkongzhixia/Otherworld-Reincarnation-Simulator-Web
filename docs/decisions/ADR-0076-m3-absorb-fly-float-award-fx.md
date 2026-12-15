# ADR-0076：M3 吸收 / 飞行 / 浮动 / 经验雨球原版动效

- 状态：已接受
- 日期：2026-12-15
- 关联：`web/app/strengthen-fx.js`（新）、`web/app/meta-ui.js`、`web/index.html`、
  `web/style.css`、`tools/test_restoration_m3.mjs`、`tools/test_restoration_strengthen.mjs`、
  `tools/e2e_award.mjs`、`tools/il2cpp_slots.py`（新）、`tools/unity_scene.py`（新）、
  `tools/rev_m3_evidence.py`（新）、`tools/test_rev_m3_tools.py`（新，`reverse-m3-tools` 门禁）、
  `tools/check.mjs`、`docs/REVERSE.md §14`、`docs/PIPELINE.md §4.5`、
  `docs/RESTORATION-MATRIX.md`

## 背景

`docs/HANDOVER-V2.md` 上一轮交接（`docs/REVERSE.md §13.1`）要求继续反汇编
`SoulStrengthenController` 的 `play_absorb` / `play_fly` / `absorb_anim` / `piecewise` /
`float_step` / `float_loop`，再在网页实现原版吸收/飞行视觉并补测试断言。
本轮还顺带确认了经验雨球链路（`AwardExpBezierObj` / `AwardPulse` / 场景 `Award` 锚点），
并从研究目录 `level0` 提取了强化页的真实场景坐标、模板组成与文案。

## 反汇编结论（详见 `REVERSE.md §14`）

| 方法 | VA | 结论 |
|---|---|---|
| `play_absorb` | 0xA96AE0 | `Instantiate(AbsorbTemplate, AbsorbPoint, false)`；旧的 `absorb_fx` 先 Destroy；`SetActive(true)` + `StartCoroutine(absorb_anim)`；单点（`onPress==0`）才触发 |
| `absorb_anim` MoveNext | 0xA9815C | 4.0s；`Find("1"/"2"/"3")` 三通道；`scale = piecewise(t, scale0, scale1, scale2)`、`alpha = piecewise(t, alpha0, 1, 0)`；常数 `scale0={8.830709,3.719849,0.96657}`、`scale1={1.192919,0.466651,0.314725}`、`scale2={0.163382,0.373456,0.107903}`、`alpha0={0,48/255,13/255}`；结束时 `Destroy(fx)` |
| `piecewise` | 0xA96D00 | `t<0.5 ? a+(b-a)*clamp01(2t) : b+(c-b)*clamp01(2t-1)`；无 BL 调用点，被内联进 `absorb_anim` |
| `play_fly` | 0xA96D60 | `Instantiate(FlyTemplate, this.transform, false)`；`localPosition=start`、`localScale=one`；`ExperienceBezierObj.{starPos,curvPos,enPos,time=1.0}`；`SetActive(true)`；`Destroy(clone, 1.2f)`；`FlyCurve` 可空 → 中点回退；无文字/颜色/缩放/旋转 |
| `ExperienceBezierObj` | 0xA82278 / 0xA82324 / 0xA823FC | Start 随机化控制点：`x=curv.x ± 0.75*Screen.width`、`y=curv.y + [0, 0.25*Screen.height]`；Update `t=clamp01(elapsed/1.0)`、二次贝塞尔、`t>=1` → `SetActive(false)` |
| `ExpBallTrail` | 0xA819A4 / 0xA81ED8 | 3 个兄弟节点 `Trail1/2/3`（`exp_ball`，90/72/54）；颜色 `lerp(start,end,(i+1)/3)` + alpha `0.55/0.39/0.23`；采样 `history[2/7/12]`；球隐藏后拖尾冻结，1.2s 一起销毁 |
| `start_float` / `float_loop` / `float_step` | 0xA95F50 / 0xA98A48 / 0xA98B70 | 四个属性按钮线性 ping-pong：幅度 +45/+60/+30/+45，单程 1.4/1.6/1.2/1.3s；只影响属性按钮 |
| `AwardExpBezierObj` | 0xA7DD64 | 经验雨球 1.0s 二次贝塞尔；控制点 `x ± 0.75*Screen.width`、`y + [0, 0.125*Screen.height]`；`t>=1` → Destroy |
| `AwardPulse` | 0xA7DF98 | `1 + 0.08*(0.5*sin(2π t/0.7)+0.5)` → 1.00–1.08，周期 0.7s |
| `fix_award_label` | 0xA96744 | Award 的 `Text`：字号 42、黑色、180×60、(0,15)；`FlyTemplate.Find("Text")` 在本场景为 no-op |

场景取证（`level0`，1080×1920）：FlyStart=(0,703.5)、FlyEnd=(0,-526.5)、FlyCurve=(0,0)、
AbsorbPoint=(12,-361.5) 861×337.5；`FlyTemplate` = `exp_ball` + `ExpBallTrail` +
`ExperienceBezierObj`（**不是数字文本**）；`AwardWhite/Gold` = `AwardExpBezierObj` +
`Button` + 透明 Image + 子 `JiyuanTextIm`/`AwardImage`/`Text`。

## 决定

1. **新增 `web/app/strengthen-fx.js`**（classic script/IIFE，先于 `app/meta-ui.js` 加载）：
   - 反汇编常量与纯数学函数（`piecewise`、`bezier2`、`bezierPoint`、`absorbFrame`、
     `randomCurve`、`flyControl`、`awardControl`、`awardPulse`、`floatPhase`、`floatOffset`、
     `awardFlightPath`）不碰 DOM，供 `test_restoration_m3.mjs` 在 Node vm 直接校验；
   - DOM 编排：`playAbsorb`（4.0s 三通道 rAF）、`playFly`（1.0s 贝塞尔 + 3 层拖尾，1.0s 隐藏球、
     1.2s 移除）、`startAwardFlight`（经验雨球贝塞尔）、`reset`、`debugState`（测试/调试）。
2. **触发语义与原版一致**：`upgrade_once` 成功消耗经验时，单点 → `play_absorb` + `play_fly`；
   长按连发（`onPress=true`）→ 只 `play_fly`（每 0.04s 一颗）。`unExperience < 1` 不触发。
3. **贴图缺失走 CSS 兜底**：`absorb` / `exp_ball` / `Waward` / `Gaward` 等只在研究目录，
   relay 只镜像 `resource-manifest.json` 的 27 个既有文件（新增贴图 HEAD 404）；按
   `docs/OPEN-SOURCE-ASSETS.md` 不自动复制，用径向光晕/圆锥光线/紫白星芒球等程序化近似。
   本轮不新增 `resource-manifest.json` 条目，不新增资源依赖。
4. **经验雨球落地策略（有意偏差）**：原版起点/终点在页面屏外、球 1.0s 后销毁、未点到的球消失
   且 `localAwardNumber` 不递减；网页沿用 ADR-0073「预生成 N 颗、全部收集」模型，所以
   起点在舞台外、落点铺在舞台内（10 列 × 3 行 + 确定性抖动），1.0s 后停在落点保持可点。
   控制点仍按 ±0.75W / 0.125H 随机，时长 1.0s、AwardPulse 0.08/0.7s 与反汇编一致。
5. **`renderAwardRain` 改 keyed diff**：按 `ballId` 保留已存在球，只增删变化项；修复原先
   每 100ms 整块重建 DOM 导致 CSS/飞行动画被重置的问题，也让新球的飞行只注册一次。
6. **`#btn-strengthen` 先 `show('strengthen')` 再 `renderStrengthen()`**：否则隐藏屏幕
   `getBoundingClientRect()` 为 0，经验雨球飞行会落到 320×190 兜底尺寸。
7. **`float` 适配**：网页属性按钮是 32px「＋」而非原版 252px 图标按钮，故浮动只作用于
   按钮内 `.attr-plus` 字形（`pointer-events:none`），幅度按 32/252 缩到 5.7/7.6/3.8/5.7px，
   周期保持 2×duration（2.8/3.2/2.4/2.6s）；每次 `renderStrengthen` 重建即从静止位重播，
   规避原版关闭页面时协程残留导致的漂移。按钮本体不动，保证点击命中。
8. **`absorb` 适配**：`#st-absorb` 覆盖属性区（宽 = 屏宽 80%、861:337.5 比例、按属性区
   中心定位），三通道写 `translate(dx,dy) scale(s)` 与 `opacity`（通道偏移 16.5/13.5/(15,49.5)
   按 861×337.5 缩放）；4.0s 后移除；离开/重进强化页 `reset()`。
9. **`fly` 适配**：起点=「灵元」行中心、终点=进度条中心（对应 FlyStart/FlyEnd 语义）、
   控制点基准=页面中心；`random_curve` 的 `Screen.width/height` 按页面尺寸比例映射为
   ±0.75W / 0.25H（原版设备像素与 canvas 单位混用，不做逐像素复刻）；1.0s 隐藏球、拖尾冻结、
   1.2s 移除；拖尾 3 层、lag 2/7/12 帧、尺寸 90/72/54（相对 56px 球缩放）、颜色/alpha 按
   §14.2 表。
10. **`test_restoration_m3.mjs` / `test_restoration_strengthen.mjs` / `e2e_award.mjs` 追加断言**
    （见 §验证）；`e2e_meta.mjs` 回归验证属性按钮点击命中不受浮动影响。

## 工具与证据留存

本轮最初写在 `_tmp` 里的一次性脚本（槽位解析、场景提取、证据汇总）没有直接提交，而是整理成
三个可复用工具 + 一个门禁测试；`source/`、`unpacked/`、`reverse/`、`assets/` 等原始逆向产物
仍不入库，但**原始反汇编/常量/场景锚点的审计附录已归档**在
`docs/reverse-evidence/m3-strengthen/`（`raw.md` 111,905 bytes + `summary.json`，见该目录
`README.md`），结论保留在 `REVERSE.md §14`，可用工具一键重建：

| 文件 | 作用 |
|---|---|
| `tools/il2cpp_slots.py` | metadata usage 槽 → 方法/类型/字符串；`Field$<PrivateImplementationDetails>` 经 `game-types.cs`/`dump.cs` 的 `/*Metadata offset*/` 读 `global-metadata.dat`，解码 FieldRVA float32/int32 数组（absorb scale0/1/2） |
| `tools/unity_scene.py` | UnityPy 读 `level0`（`.split*` 在 `_tmp/reverse-kit/scene-cache/` 拼接）：层级、页面坐标/CSS%、Image(sprite,color)、Text(文案/字号/颜色)、脚本名；`--root` 取任意页面（M4 可复用） |
| `tools/rev_m3_evidence.py` | 一键重放 M3 证据：18 槽位 + 3 FieldRVA 数组 + 21 段 `a64dis` 原始反汇编 + 场景锚点 + 输入 sha256 → 归档 `docs/reverse-evidence/m3-strengthen/{raw.md,summary.json}`（约 112 KB；默认输出仍为 `_tmp/reverse-kit/m3-evidence/`） |
| `tools/test_rev_m3_tools.py` | 门禁测试：槽位/数组/场景/证据生成器；研究目录用 `--inputs <dir>` 或 `ISEKAI_REVERSE_INPUTS`；缺输入/缺 `pyelftools`/`capstone`/`UnityPy` 时按 reverse 惯例 SKIP |

`check.mjs` 新增 fast/reverse 步骤 `reverse-m3-tools`（`requiresSource`，无 `source/*.apk` 时 skip）。
本工作区用 `--inputs D:\dshWork\isekai-rebirth-simulator` 实跑通过；`docs/PIPELINE.md §4.5` 有
命令清单，`docs/REVERSE.md §14.9` 有分段 VA 列表与证据留存口径。

## 验证（本工作区）

```text
node tools/test_restoration_m3.mjs          RESTORATION M3 TEST PASS
node tools/test_restoration_strengthen.mjs  RESTORATION STRENGTHEN TEST PASS
node tools/e2e_award.mjs                    AWARD E2E PASS（local + sqlite 各 16 项）
node tools/e2e_meta.mjs                     META E2E PASS
node tools/check.mjs --json                 ok=true（32 步：27 pass / 5 skip，skip 为缺 source/*.apk）
node tools/check.mjs --all --json           ok=true（58 步：53 pass / 5 skip，skip 为缺 source/*.apk）
python tools/test_rev_m3_tools.py --inputs D:\dshWork\isekai-rebirth-simulator   REV M3 TOOLS TEST PASS
python tools/repo_guard.py                  PASS
```

full gate 途中顺手修了两处**既有测试问题**（与 ADR-0076 功能无关，在基线 HEAD 同样可复现）：
`test_restoration_play_ui.mjs` 的 `seedRun()` 先 `await window.__isekai.flushCheckpoint()`，
避免 pagehide 的 checkpoint flush 把刚 seed 的 run 覆盖回旧 run；`test_restoration_bond.mjs`
的 `mondayExp` 改用固定时钟的星期 `new Date(FIXED_NOW).getDay()`，旧测试用宿主真实
`new Date().getDay()`，与 vm 里固定为周一的 `sendGift` 在周三（bonus 日）不一致、逢周三必红。
详见 `docs/TESTING.md`。

- `test_restoration_m3.mjs`（fast）：校验 absorb 常量/时间线（5 时刻 × 3 通道）、`piecewise`
  边界、贝塞尔、`randomCurve` 先 x 后 y、AwardPulse 4 相位、float ping-pong、1..29 颗雨球
  落点/控制点范围。
- `test_restoration_strengthen.mjs`（浏览器，`file://` + `?store=v1&fast=1`）：
  - 四属性 `.attr-plus` 的 `st-attr-float` 动画时长/幅度；
  - 单点 → `#st-absorb` 三通道 opacity/scale 与 `absorbFrame` 对齐；1 orb + 3 拖尾；
    起点=灵元行、终点=进度条；orb 落在二次贝塞尔上（≤10px）；1.2s 后 fly 移除、4.0s 后
    absorb 移除；
  - 长按 800ms → 无 `#st-absorb`、≥1 orb、`trails == orbs*3`；
  - 经验雨球 `_fxFlight` 参数、起点在舞台外/落点在舞台内、`award-pulse 0.7s`、
    `done` 后落点误差 ≤2px。
- `e2e_award.mjs`：每个后端断言雨球 `AwardExpBezierObj` 路径（参数、贝塞尔位置误差 ≤12px、
  飞行中位移）、`AwardPulse`、守恒/幂等、升级触发 absorb/fly、fly 贝塞尔位置、1.2s 销毁、
  4.0s 吸收消失；`e2e_meta` 回归通过。
- `check.mjs` fast gate **32 步**（新增 `reverse-m3-tools`，缺 `source/*.apk` 时 skip；其余 27 pass /
  5 skip）；`restoration-m3` 覆盖新纯函数，`restoration-strengthen` / `e2e-award` 为 full-gate
  浏览器步骤；`test_rev_m3_tools.py` 覆盖反汇编取证工具（研究目录实跑 PASS）。

## 未解决 / 后续

- 吸收三通道 scale 绝对值为什么是 8.83/3.72/0.97（全屏白闪→收缩）属于设计意图推断；
- `random_curve` 的 Screen 像素 / canvas 单位混用未逐像素复刻；
- `SafeArea` 运行时是否缩小 pageH、`piecewise` 是否存在未内联调用者未确认；
- 原版经验雨球的「漏点即销毁 + 持续刷球」行为未复刻（网页保留全收集模型）；
- 原版贴图（gift 图标、absorb、exp_ball、Waward/Gaward、ProgressHeart、TalkBtn 等）
  仍缺；若后续要接，需先更新 relay/manifest（见 `docs/OPEN-SOURCE-ASSETS.md` §6.1），
  再按 `restore_assets.py --from-apk --apk <研究目录APK>` 或上传 relay 恢复；
- M4 的整页 UI 重构仍待做；本轮场景取证（§14.5）可作为强化页 M4 的坐标/文案依据。
