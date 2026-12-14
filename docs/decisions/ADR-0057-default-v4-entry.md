# ADR-0057：v4 成为双击入口的默认存储

- 状态：已接受（P5 正式默认切换第一步）
- 日期：2026-12-14
- 取代：ADR-0052 §1 与 §9、ADR-0039 §5
- 关联：`web/runtime/store-default.js`、`web/index.html`、`web/runtime/runtime-boot.js`、`web/store-mode.js`、`tools/test_store_default.mjs`、`tools/test_store_mode.mjs`、`tools/test_dual_write_entry.mjs`、ADR-0038、ADR-0039、ADR-0052

## 背景

ADR-0052 把默认入口留在 v1，只做"用户确认后记住 v4"。ADR-0038 给正式默认切换留了两个前置条件：v1 的 `rootId` / `save.eventId` 是 number、v4 schema 是 TEXT，"正式切换前需统一或迁移归一化"。本次切换前先核实了这两条。

## 前置核查：ADR-0038 的两项类型风险已在实现中消除

不是新决定，是对既有实现的验证结论：

1. **root/event id 不影响续玩。** `World.events` 本来就以字符串为键（`engine-core.js:133` 取 `Object.entries()` 的 key），`World.get()` 用 `String(id)` 归一（`:144`），`consumed` 两侧也统一字符串（`:312` 写入 `rec.id`、`:475` restore 时 `map(String)`）。number 只出现在 `toSaveData():442` 这个刻意模仿原版 `save_data` 的输出形状上，进 `restore()` 后又被 `world.get()` 转回字符串。`sqlite-core.js` 写入 `String(rootId)` / `String(eventId)`（`:284,:286`）、读回 `String(...)`（`:175,:179`），`schema-v4.sql` 是 `root_id TEXT` / `event_id TEXT`（`:95,:97,:143`）。因此双写把差异记为 `coercion` 而非 `valueDiffs` 是正确的分类，不是待修 bug。
2. **经验雨 ballId 不失配。** v4 是 `ball_id INTEGER`（`schema-v4.sql:167`），写入 `toInt(ball.id)`（`sqlite-core.js:311`）、读回 `toInt(b.ball_id)`（`:207`）、入账 `toInt(input.ballId)`（`:369`）三处一致，逐球幂等路径闭合。

结论：不存在需要在切换前额外修补的 id 类型缺陷。

## 决策

1. **单一解析入口。** 新增 `web/runtime/store-default.js`，暴露 `window.IsekaiStoreMode.resolve()`。`web/index.html`（决定要不要 `document.write` sql.js）与 `web/runtime/runtime-boot.js`（决定哪个 StorePort 是 primary）都调用同一个函数，消除原先两处各自读 `localStorage` / 各自判 `?store=` 的漂移风险。

2. **优先级：显式 `?store=` > `?dualwrite=1` > 记忆选择 > 协议默认。**

3. **默认按协议区分，而不是全局 v4。**
   - `file://`（双击入口）→ **v4**，即 `BrowserSqliteStore`（sql.js + IndexedDB）。这正是 v2 冻结设计里 standalone 模式的目标存储。
   - `http(s)://`（`tools/serve.py`）→ **仍为 v1**，即服务端原生 SQLite。

   这条是本 ADR 与"一刀切全局默认"的关键差别，理由必须写下来：v2 的三种运行模式里，`local` 模式的目标存储是**服务端原生 SQLite**，它的晋升对应 `?store=local`（`tools/store_server.py`）那条独立决定，不是 standalone 的 WASM 适配器。若把 http 默认也改成 `BrowserSqliteStore`，存档会写进浏览器 IndexedDB，`saves/isekai.db` 静默不再更新，直接推翻 `README.md`「想要 SQLite 存档：`python tools/serve.py`」和 `AGENTS.md` §1「两条路都必须能跑」的承诺。`local` 默认切换需要单独决定并单独验证，不在本 ADR 范围内。

4. **自动导入，但备份必须在写回之前取。** `store-mode.js` 在脚本头部同步判断：v4 默认、`isekai.store.autoimport.v1` 未写、且存在 `isekai.meta.v1` / `isekai.run.v1` 时，立刻 `buildBackup()` 落 `isekai.store.backup.v1`。放在头部而不是 boot 回调里，是因为 `DualWriteStorePort` 的 v4→legacy 镜像会在 boot 完成后覆盖 localStorage，等异步回调再取就已经不是迁移前的形状了。报告用 `isekai.store.autoimport.v1` 保证只弹一次。

5. **默认状态不落 marker。** 走默认 v4 时不写 `isekai.store.mode`——"没做过选择"和"选择了 v4"必须可区分，否则将来调整默认值会把老用户永久钉死。只有显式启用 / 回滚才写值。

6. **回滚路径完整保留。** `?store=v1` 显式钉住旧路径**且完全不下载 sql.js/WASM**；主页按钮 `回到 v1 存档` 写 `isekai.store.mode=v1` 并被解析器长期尊重；v4 打不开时沿用 ADR-0052 §8 的自动回退。

7. **本轮不做 M6。** 旧写路径、`store.js`、localStorage 镜像全部保留，v1 仍可读写；删除旧写路径需要另开 ADR。

## 测试改动

- 六套 v1 浏览器 E2E（`e2e` / `e2e_meta` / `e2e_gift` / `e2e_media` / `e2e_run` / `e2e_award`）的导航 URL 显式加 `?store=v1`。它们守的是 v1 localStorage 与 serve.py SQLite 后端（断言 `__storageBackend === 'sqlite'` 指 serve.py），若不钉住，默认切换会让这六套基线悄悄改变被测对象。
- `test_v4_entry` / `test_local_entry` / `test_remote_entry` 里"先播种 v1 数据"的那次导航改为 `?store=v1`：默认已是 v4 时，播种会被镜像覆盖。`DEFAULT_PAGE` 本身保持不变，仍用于拼装其它 query。
- `test_dual_write_entry.mjs` 原先断言"默认入口不加载 sql.js、后端仍是 local"，该契约已被本 ADR 取代，拆成两段：`?store=v1` 必须仍然零 WASM 下载且后端 local；无参数必须 `mode=v4` + 适配器已加载 + `Store.backend === 'sqlite'`。
- `test_store_mode.mjs` 按新语义重写，覆盖：file:// 裸加载即 v4 且空档不虚报迁移、解析器优先级表、存量 v1 自动导入（含备份与一次性报告、`ok:true`）、二次加载不重复导入、回滚、记忆 v1 战胜默认、显式 `?store=v4` 战胜记忆 v1、无 JS 错误。
- 新增 `tools/test_store_default.mjs`，不进浏览器：用桩 `window` / `localStorage` / `location` 直接跑真实脚本文件，锁住协议默认、记忆优先级、未知 `?store=` 回退、`?dualwrite=1` 观察态、localStorage 抛异常时的降级。注册为 `check.mjs` fast gate 的 `store-default` 步骤——默认值这类逻辑一旦被改回 v1，其余 fast 步骤全都还是绿的。

## 证据

```text
node tools/test_store_default.mjs      STORE DEFAULT TEST PASS（6 组断言）
node tools/test_store_mode.mjs         STORE MODE TEST PASS
node tools/test_dual_write_entry.mjs   DUAL WRITE ENTRY PASS + V1 PINNED ENTRY PASS + DEFAULT ENTRY V4 PASS
node tools/check.mjs --all --json      ok=true / exit 0（42 步：37 pass、5 skip）
```

全量门禁里 `e2e` / `e2e-meta` / `e2e-gift` / `e2e-media` / `e2e-run` / `e2e-award` 六套 v1 基线、
`e2e-v4` / `e2e-local`、`v4-entry` / `local-entry` / `remote-entry` / `hosted-browser`、
`api-v1` / `remote-store` / `export-import`、插件与资源链步骤全部通过；
5 个 skip 都是 `reverse-*` / `claims` / `method-evidence` / `pipeline-executor`，
原因是开源主线按 `.gitignore` 不含 `source/*.apk`，与本 ADR 无关。

附带修掉一处预存环境缺陷（与本决策无关，另见提交历史）：
`tools/test_resource_cache_protocols.mjs` 的 `ensureCert` 在未改动主线上即失败——这台机器的
`cryptography` 把 `generate_private_key` / `CertificateBuilder.sign` 的 `backend` 声明为必填位置参数
（`inspect.signature` 显示 `(public_exponent, key_size, backend)` 与 `(self, private_key, algorithm, backend)`）。
改为 try/except TypeError 后按需传 `default_backend()`，新老签名都能跑；不硬传参数，以免未来版本彻底移除该参数。
失败点在生成证书处、页面尚未加载，可确认与存储默认值无关。

## 后果

- 双击 `web/index.html` 的新用户直接进入 v4，首访需下载 sql.js（内嵌 base64，无额外网络请求，ADR-0022 W1 已验证 file:// 下只能这么加载）。
- 存量本地 v1 存档会被静默导入。本次以"研发阶段、无真实用户数据"为前提接受；备份捕获 + 一次性报告 + 一键回滚是该静默性的补偿措施，不是替代品。
- `serve.py` 的原生 SQLite 行为完全不变。
- M6（删除旧写路径）仍未做，v4 与 legacy 双份持久化继续存在，属观察期状态。
- `?store=local` / `?store=remote` 仍是显式入口，未获得默认地位。
