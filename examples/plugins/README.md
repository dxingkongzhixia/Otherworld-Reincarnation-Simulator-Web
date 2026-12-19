# 插件世界示例（ADR-0125 M3/M4）

这里放的是**可直接打包导入**的 v2 插件包源码（纯文本，受 `tools/repo_guard.py` 守卫；不含任何游戏素材）：

| 目录 | 插件 / 世界 | 形态 | 说明 |
|---|---|---|---|
| `clockwork-standard/` | `example.clockwork` / `clockwork`（钟楼纪事） | `flow:"standard"` + `uiMode:"host"` | 自带一个小状态机，返回 `StateView`；游玩、选项、结算全部复用宿主标准页面。演示 `read:session` 桥接（`ctx.context.host.metaSummary`）、`write:ui` 通知与 `storage`。 |
| `lantern-inn-custom/` | `example.lantern` / `lantern`（纸灯客栈） | `flow:"custom"` + `uiMode:"custom"` | 运行时在 `#screen-plugin-world` 的沙箱 iframe 里自绘 DOM 界面，用 `ctx.run.update/checkpoint/finish/exit` 主动推进；演示 `write:ui` 通知与 `storage`，并带两个“权限自检”按钮验证未声明的 `network` / `read:session` 能力会被宿主拒绝。 |
| `tidal-harbor-declarative/` | `example.tidal-harbor` / `harbor`（潮汐港） | Declarative World：`data:"worlds/harbor.json"` + `flow:"standard"` + `uiMode:"host"` | **M4 纯 JSON包，没有 runtime JS**。宿主导入时校验世界语义，启动时只加载官方 SDK；SDK在沙箱 iframe内把对象事件表转成同源内核紧凑行并运行 World/Session，标准天赋、属性、游玩、选项、结算与刷新续玩全部复用宿主页面。 |

## 打包

把目录里的 `manifest.json` 及 `runtime/*.js` 或 `worlds/*.json`放到 ZIP根目录（不要多包一层目录），扩展名用 `.isekai-plugin`或 `.zip`：

```powershell
# 例：Windows PowerShell 5+ 用 Compress-Archive 时请进入目录，确保 manifest.json 在 ZIP 根
Compress-Archive -Path manifest.json,runtime -DestinationPath ..\clockwork.isekai-plugin
```

或直接用测试夹具/脚本生成（推荐，确定性且会跑解析校验）：

```powershell
node tools/test_plugin_world_runtime.mjs   # fast：SDK + WRP主机 + scripted examples行为
node tools/test_plugin_world_browser.mjs   # full：真实 Chrome导入/游玩/续玩/结算/禁用/卸载
node tools/test_declarative_world.mjs      # M4 fast：声明式包语义校验 + SDK event flow loopback
node tools/test_declarative_world_browser.mjs # M4 full：无 JS“潮汐港”Chrome E2E
```

然后在页面右上角「扩展」面板导入 ZIP，确认权限后点击「启用」，进入世界选择页即可看到带「插件」徽标的世界卡。

## SDK alpha 速览

引导页先加载官方同源内核 `web/extensions/sdk/isekai-engine-v1.js`（`window.IsekaiSDKKernel`），再加载 `web/extensions/sdk/isekai-world-sdk.js`（`window.IsekaiWorldSDK`）；scripted包最后加载包内 `runtime/*.js`，declarative包不加载任何作者 JS，而由宿主把校验后的 `worlds/*.json`交给 SDK。Scripted World调用：

```js
IsekaiWorldSDK.defineWorld('localWorldId', {
  flow: 'standard', uiMode: 'host', runtimeVersion: 'my-world-1.0.0', saveSchemaVersion: 1,
  onCommand(command, ctx) { /* start/restore/proceed/choose/giveUp/custom -> { view, snapshot?, terminal? } */ },
});
```

custom 形态实现 `mount(root, ctx)` / `restore(snapshot, ctx)` / `dispose(ctx)`，通过 `ctx.run.checkpoint(snapshot, summary)`、`ctx.run.finish(summary)`、`ctx.run.exit(reason, message)` 与 `ctx.run.update(payload)`和宿主交互；宿主服务在 `ctx.host.*`（`storageGet/storageSet/request/notify/metaSummary/talentPool/bondTalentIds`），只有 manifest声明且用户已授权的权限才会放行。M4 Declarative World无需写上述 JS：包只声明 `data:"worlds/<id>.json"`，宿主调用 SDK的 `createEventFlow({localId, worldId, mode:'declarative', worldData})`，世界数据格式见 `contracts/declarative-world.schema.json`。完整的 WRP、限制与权限口径见 `docs/PLUGIN-WORLDS.md`。
