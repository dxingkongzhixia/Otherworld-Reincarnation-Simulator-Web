# 异世界转生模拟器 APK 技术分析

> 分析对象：`source\异世界转生模拟器.apk`（33,972,697 B）
> 分析日期：2026-12-13　　工具：纯 Python 标准库（`tools\*.py`），未安装 apktool / UnityPy
> 说明：本文只记录**能在二进制里直接验证**的结论；推断项已标注「推断」。

---

## 1. 应用基本信息

| 项 | 值 | 来源 |
|---|---|---|
| 包名 | `com.aogenai.isekaisim` | AndroidManifest |
| 版本 | versionCode **1**，versionName **0.1.0** | AndroidManifest |
| 应用名 | 异世界转生模拟器 | `resources.arsc` 引用（`@ref/0x7f040005`） |
| minSdk / targetSdk | 22 / 34（Android 5.1 ~ 14） | AndroidManifest |
| 编译 SDK | 34（Android 14） | `compileSdkVersion` |
| 屏幕 | 竖屏（`screenOrientation=1`） | AndroidManifest |
| 权限 | **无任何 `<uses-permission>`** | AndroidManifest 全文 |
| 组件 | 仅 `com.unity3d.player.UnityPlayerActivity` 一个 Activity | AndroidManifest |
| 签名 | `META-INF/CERT.RSA`，v1 签名 | APK 结构 |

**零权限 = 纯单机**。没有 `INTERNET`、没有存储、没有广告/统计 SDK。事件表里那些 `author` / `like` / `dislike` 字段是**打包前就烘进 JSON 的社区数据**，不是运行时联网拉取。

---

## 2. 技术栈判定

### 2.1 引擎与构建

`META-INF/com.android.games.engine.build_fingerprint` 直接给了构建参数：

```
2022.3.62f1;IL2CPP;Release;StripEngineCode:1;OptimizedFramePacing:1;
```

| 证据 | 结论 |
|---|---|
| `lib/arm64-v8a/libil2cpp.so`（22.78 MB） | IL2CPP 后端，C# 逻辑编译进 native |
| `lib/arm64-v8a/libunity.so`（14.09 MB） | Unity 运行时 |
| `lib/arm64-v8a/libmain.so`（8 KB） | JNI 入口 |
| `assets/bin/Data/Managed/Metadata/global-metadata.dat`（3.45 MB） | IL2CPP 元数据（类/方法/字段名表） |
| `ScriptingAssemblies.json` | 只有 `Assembly-CSharp.dll`、`spine-unity.dll`、`UnityEngine.UI.dll` |
| `assets/bin/Data/ScriptingAssemblies.json` + `boot.config` + `unity_app_guid` | 标准 Unity 数据目录 |

`ScriptingAssemblies.json` 只列了 3 个程序集（其余全是 UnityEngine 模块），说明**业务代码全部在 Assembly-CSharp** 里，没有引入热更框架（无 xLua / HybridCLR / ILRuntime 迹象）。`spine-unity.dll` 表明 2D 角色用 **Spine** 骨骼动画。

### 2.2 安装包构成

| 部分 | 条目 | 解压后 |
|---|---|---|
| `assets/bin/Data` | 165 | 90.1 MB |
| `lib/arm64-v8a` | 3 | 36.9 MB |
| `classes.dex` | 1 | 0.13 MB |
| `res/` | 6（图标） | 0.13 MB |
| `META-INF/` | 5 | 0.04 MB |
| 合计 | **182** | **127.3 MB** |

- **只有 arm64-v8a**：32 位设备装不上。
- `classes.dex` 只有 133 KB，是 Unity 的标准启动壳，没有额外 Java 业务代码。
- `META-INF/com.android.games.engine.build_fingerprint` 这个文件名不是 Unity 官方产物，说明**打包/加固环节被某个「com.android.games.engine」工具处理过**（推断：第三方 Unity 打包/加固流水线）。不影响内容可读性——明文 JSON 未被加密。

### 2.3 数据文件形态

`assets/bin/Data` 下 165 个文件的命名很反常：

- `sharedassets0.assets.split0` … `.split50`（51 个 1 MB 分片），**没有主文件 `sharedassets0.assets`**；
- 4 个大文件以 32 位十六进制哈希命名（11.84 / 6.67 / 4.08 / 3.53 MB）；
- 其余同样按哈希命名，`.resource` 后缀的是音频资源。

这是 Unity「**Split Application Binary / 资源分卷**」+ 哈希命名的产物。也就是说：**能读，但没法按标准 Unity 工程目录一键重打包**，要改内容得自己拼回分片。

`res/` 下 6 个 png 是图标（`oj.png`、`Iw.png`、`l4.png`、`YA.png`、`W5.png`、`Ut.png`），命名被混淆成两字母。

---

## 3. 游戏内容层（明文可读）

### 3.1 数据表清单

`globalgamemanagers` 里能看到 TextAsset 名字，据此把哈希文件对上了号：

| TextAsset | 哈希文件 | 条目 | 内容 |
|---|---|---|---|
| `events_magic` | `fdd8e736…`（6.67 MB） | **6188** | 魔幻世界事件树 |
| `events_xiuxian` | `bbdf549f…`（4.08 MB） | **4554** | 修仙世界事件树 |
| `talents_mohuan` | `64ac595f…` | 25 | 魔幻天赋 |
| `talents_xiuxian` | `862f8ca4…` | 49 | 修仙天赋 |
| `talents_city` | `4c4f1b62…` | 13 | 都市天赋（**推断**，表小、无 hints） |
| `contenttalent` | — | — | 天赋内容表（未定位到独立文件） |

IL2CPP 元数据里还能读到对应的 **ScriptableObject / 数据结构名**：

```
event_database   event_record   event_table
player_data      talent_data    talent_selection
friendship_data  world_selection
```

→ 游戏核心是「**事件数据库 + 玩家数据 + 天赋选择 + 世界选择 + 羁绊数据**」五块。

### 3.2 世界划分

元数据中出现的世界关键字：`都市世界`、`魔法世界`、`修仙世界`（`XiuXian`、`mohuan`、`city`）。

但**只有 `events_magic` 和 `events_xiuxian` 两套事件表**；元数据里还有一句 UI 文案 **「游玩页面待接入」**。→ 都市世界只做了天赋表，玩法页尚未接入，是**未完成的第三个世界**。

魔幻世界根事件第一条文案就是：`你出生在一个魔法世界。`

### 3.3 玩法还原

从事件字段与 UI 字符串能拼出完整循环：

1. **选择世界** → 随机出生（`world_selection`）；
2. **初始属性**：8 维 —— 力量 `str`、悟性/智力 `wit`、魔法 `mag`、家世 `fam`、体质 `phy`、幸运 `lick`、敏捷 `agi`、魅力 `charm`；
3. **选天赋**：天赋带属性加成与触发条件（`talent_selection`），分普通/隐藏（`hiddent`）；
4. **推进事件树**：每条事件给文案，可带属性增减、选项分支（`yes`/`no`）、跳转（`jump`）、职业判定（`isprofession`）、天赋授予（`deltalent`）；
5. **死亡结算** → **转生**重开（这就是标题「转生模拟器」）；
6. **一世结束后**进入角色互动：与角色（如「白洛竹」）**聊天 / 送礼 / 提升好感度与羁绊**，消耗货币 **「灵元」**；角色有 **SR / SSR** 稀有度，羁绊到 Lv.5 解锁 SR。

存量表现：
- 12 个事件文件产物里，**有内容的中文事件约 1.05 万条**；
- 属性门槛用 `less<attr>` 字段，`100000` 表示「无门槛」，真实门槛如 `lessstr=250000`、`lessphy=60`、`lesslick=1`；
- 事件有 `years`（跨年数），部分条目按年份推进。

### 3.4 角色与表现层

- **Spine 骨骼动画**：`9a7da89b…` / `f8cd5ca3…` 两个大文件里抽出 700 多个 JSON 片段，字段是 `bone` / `attachment` / `angle` / `curve` / `c2` / `c3` / `time` —— 典型 **Spine 骨骼 + 关键帧**结构，说明至少有 2 个可动的 2D 角色（立绘/半身像），配合 `RoleSpine`、`ProgressHeart`、`SR/SSR` 等 UI 元素名。
- **音频**：`.resource` 文件里能找到 `FSB5` 魔数 → **FMOD 音频库**（标准 Unity 音频后端），即 BGM / 音效用 FMOD 封装。
- **存档**：元数据字符串 `PlayerData.dat`、`PLAYER_DATA_SAVE_FAILED`、`SAVE_FAILED` → 本地 JSON/二进制存档，文件名 `PlayerData.dat`。

### 3.5 遗留的调试入口

`global-metadata.dat` 里残留了开发者测试菜单的文案，**未从正式包中移除**：

```
测试/增加5个礼物次数
测试/增加10000灵元
测试/清空羁绊存档
测试经验雨
```

这说明发行包用的是带调试菜单的构建，且有直接改货币/好感度的入口（触发条件未知，需逆向判断是否隐藏）。

---

## 4. 可解析程度

| 目标 | 状态 | 说明 |
|---|---|---|
| 应用元信息 | ✅ 完整 | 清单、签名、SDK、权限 |
| 游戏文案 / 事件树 | ✅ 完整 | 明文 JSON，已全部导出到 `data\` |
| 天赋 / 属性 / 条件 | ✅ 完整 | 字段语义已还原 |
| 音频 / 图片 / Spine | ⚠️ 部分 | 音频是 FSB5，需 FMOD 工具解；Spine 骨骼 JSON 可读，贴图是压缩纹理 |
| **程序逻辑（C#）** | ❌ 未反编译 | IL2CPP，逻辑在 `libil2cpp.so`，需 Il2CppDumper + IDA/Ghidra 才能还原方法体 |
| UI 布局与流程 | ❌ 未还原 | 场景数据在 `level0` / 分片里，需 AssetStudio 类工具 |

**结论：文案与数值 100% 可读，代码逻辑需要额外逆向工具链。**

---

## 5. 局限与风险

1. **本机没有网络**（pypi 5 秒超时），无法安装 UnityPy / Androguard / apktool，所以资源纹理与场景未展开；`tools\` 里的脚本全部是零依赖标准库实现。
2. 明文 JSON 是从 SerializedFile 里**按文本特征抠出来的**，不是标准解析器解出的。极端情况下如果对象跨块存储可能有遗漏（已核对：两张主表条目数与文件内条目计数一致，可信）。
3. IL2CPP 未脱壳/未反编译，**方法级逻辑（伤害/概率/存档规则）无法从当前材料确认**。
4. 素材版权归原作者，本目录仅本地研究用途，**不对外分发、不提交任何仓库**。

---

## 6. 复现

```powershell
cd D:\dshWork\isekai-rebirth-simulator
python tools\axml.py unpacked\AndroidManifest.xml docs\AndroidManifest.txt   # 清单
python tools\extract_json.py unpacked\assets\bin\Data data                   # 抠 JSON
python tools\summarize_events.py data                                        # 表结构统计
python tools\strings.py unpacked\assets\bin\Data\Managed\Metadata\global-metadata.dat docs\_scan\metadata-strings.txt --utf8
python tools\scan_text.py unpacked docs\_scan                                # 全量文本扫描
```
