# content/worlds

每个 `*.json` 是一个世界包（`isekai-world-pack` v1）。

- 新增/修改内容型世界：见 `docs/CONTENT-WORLDS.md`（含 manifest 字段、overlay 格式、步骤）。
- 修改后运行：

```powershell
python tools/build_web_data.py data web/data
node tools/check.mjs --json
```

- 本目录只放世界包 manifest；事件 overlay / 新世界事件放 `content/events/`，天赋放 `content/talents/`。
- 内置三世界 `magic` / `xiuxian` / `city` 的事件基线指向只读 `data/*.json`；不要修改 `data/*.json` 原文件，修订请写 overlay。
