# 资源清单

> 全部由 `tools/unity_export.py` 从 APK 的 Unity 序列化文件里导出。
> 完整清单（含来源文件）：`assets/textures/manifest.tsv`。

## 1. 纹理（218 张，7.5 MB）

| 名称 | 尺寸 | 体积 | 用途 |
|---|---|---|---|
| `bailuozhu_dian` | 1762×1762 | 1538 KB | Spine 立绘用大图 |
| `bailuozu` | 1190×777 | 532 KB | **Spine atlas 贴图**（`atlas.txt` 指向它） |
| `fantasy_content` | 663×813 | 455 KB | 魔幻世界内容插图 |
| `RoleShadow` | 512×1024 | 319 KB | 角色投影 |
| `MohuBg` | 720×1280 | 279 KB | 魔幻世界背景（已用于世界卡片） |
| `xiuxian_content` | 640×932 | 265 KB | 修仙世界内容插图 |
| `fantasy_bg` | 576×1024 | 247 KB | 通用幻想背景（已用于游玩页） |
| `UpdateBg` | 576×1024 | 234 KB | 更新公告背景 |
| `XiuxianBg` | 576×1024 | 196 KB | 修仙世界背景（已用） |
| `Game_logo` | 720×549 | 191 KB | 游戏 Logo（已用于主菜单） |
| `city_bg` | 576×1024 | 134 KB | 都市世界背景（已用） |
| `IntoLife` / `InterGame` / `Experience` / `FriendShip` | 405–431×81 | ~21 KB | 主菜单按钮图（已用） |
| `GiftBtn` | 128×128 | 15 KB | 礼包图标（已用） |
| `Attribute_title` | 426×121 | 16 KB | 「属性分配」标题栏 |
| `BaiLuozhu_SRP` / `_SSRP` | 128×128 | ~18 KB | 白洛竹头像（SR/SSR） |
| `BaiLuozhuSR` / `BaiLuozhuSSR` | 256×128 | ~19 KB | SR/SSR 徽章（已用） |

另有 **117 张小图标**（≤160px）：属性图标（`mag`/`lick`/`wit`/`fam`…）、`exp_ball`、`LockRole`、`Level5`、`Soft` 等，适合做 UI 装饰。

## 2. 音频（8 段，30.4 MB 原始 / 16.2 MB 网页版）

| 文件 | 体积 | 推测用途 |
|---|---|---|
| `XiuXianAudio.wav` | 12.0 MB | 修仙世界 BGM |
| `MofaAudio.wav` | 10.3 MB | 魔幻世界 BGM |
| `MianAuido.wav` | 7.6 MB | 主菜单 BGM（原名就拼错成 `MianAuido`） |
| `UpAudio.wav` | 0.4 MB | 升级音效 |
| `LaadingAuido.wav` | 0.10 MB | 加载音效 |
| `MianBtnAudio.wav` | 0.10 MB | 主菜单按钮点击 |
| `BackOrTanle.wav` | 0.04 MB | 返回/切换 |
| `UpProperty.wav` | 0.03 MB | 加点音效 |

> 原始格式是 FMOD 的 FSB5，UnityPy 直接解成了 WAV，不需要额外工具。
>
> **网页版**：`tools/build_web_audio.py` 把三条 BGM 降采样到 22050Hz（本机没有 ffmpeg，
> 用标准库 `wave` + `audioop.ratecv`），音效保持 44100Hz。30.4 MB → 16.2 MB，输出到
> `web/assets/audio/`。运行时由 `web/audio.js` 管：主菜单一首、每个世界一首，
> 音效按「按钮 / 返回 / 升级 / 加点 / 加载」五类，右上角有静音开关（存在 localStorage）。

## 3. 文本资源（10 个）

| 文件 | 体积 | 内容 |
|---|---|---|
| `events_magic.txt` | 7.0 MB | 魔幻世界事件表原文（与 `data/fdd8e736…json` 同一份） |
| `events_xiuxian.txt` | 4.1 MB | 修仙世界事件表原文 |
| `skeleton.txt` | 199 KB | Spine 骨骼数据（JSON） |
| `atlas.txt` | 2.7 KB | Spine atlas，引用 `bailuozu.png` |
| `bond_items.txt` | 0.8 KB | **礼物表**：14 件，`id,name,price,Mon..Sun`（每天不同经验） |
| `bond_talks.txt` | 6.1 KB | **羁绊对话**：10 个等级 × 7 天，带 `<color=#FF0000>` 富文本 |
| `talents_*.txt` | 4–15 KB | 三套天赋表 |
| `gift_codes.txt` | 0.3 KB | **礼包码**（3 个） |

`bond_items` / `bond_talks` / `gift_codes` → 已由 `tools/build_web_meta.py` 转成 `web/data/meta-data.js`。

## 4. 重新导出

```powershell
python tools\unity_export.py unpacked\assets\bin\Data assets\textures "." texture
python tools\unity_export.py unpacked\assets\bin\Data assets\audio    "." audio
python tools\unity_export.py unpacked\assets\bin\Data assets\textassets "." text
```

同名资源会出现多次（多分片副本），脚本**保留像素最大的那份**，并按名字去重。

## 5. 已用进网页版的

原版 UI 贴图主题已接入 **155 张**（`tools/ui_textures.py` 分组映射并 `--sync` 到 `web/assets/`），另有 34 个 `web/assets/ai-hq/` 超分变体（仅 relay 恢复）、1 个原版字体、8 段音频与 3 个 Spine 文件；`resource-manifest.json` 共 **202** 条（见 `OPEN-SOURCE-ASSETS.md`、`docs/UI-SPEC.md`）。程序化兜底主题在缺资源时接管。

## 6. Spine 立绘（已接进网页）

`skeleton.txt` + `atlas.txt` + `bailuozu.png` 是一套完整的 **Spine 3.8.99** 资源：

| 项 | 值 |
|---|---|
| 骨架 | 78 骨 / 21 槽 / 26 图集区域 |
| 动画 | `animation_1` … `animation_5`，各 5.333 秒 |
| 动画内容 | 每段 77 条 rotate + 14 条 translate + 1 scale + **2 条 attachment**（换眼睛贴图＝眨眼） |
| 图集贴图 | `bailuozu.png` 1190×777，单页 |

导出与运行：

```powershell
python tools\build_web_spine.py assets\textassets assets\textures web
```

输出三份，各有用处：

| 输出 | 用途 |
|---|---|
| `web/data/spine.js` | `window.__SPINE__ = {version, image, animations, atlas, skeleton}`，**运行时 `web/spine.js` 直接加载这份**（入库恢复前不入库） |
| `web/assets/spine/bailuozu.png` | 图集贴图 |
| `web/assets/spine/bailuozhu.json` / `.atlas` | 标准三件套，给别的 Spine 工具或调试用 |

运行时是 `pixi 7.4.2` + `pixi-spine 4.0.6`（内置 3.7/3.8/4.0/4.1 加载器），
放在 `web/vendor/`，**都是 MIT 许可**，和游戏素材不同，可以随项目走。

> 为什么绕一圈：该写法最初为 `file://` 双击产生（fetch 被拦），现在 `file://` 仅测试钩子
> （`?localBase=`）还会走到，所以 `web/spine.js` 继续自己接管三样东西（骨架走内存 + fetch
> 适配器伪装、图集手工建 TextureAtlas、贴图用 `<img>` 标签），运行时不发 `assets/spine/*.json` 请求。
> 详细取舍见 `docs/ARCHITECTURE.md §10`。

