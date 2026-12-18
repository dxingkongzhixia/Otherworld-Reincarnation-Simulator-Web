# web/mechanics（ADR-0114 E3）

机制型世界的**可信一方机制脚本**目录：`web/mechanics/<name>.js`，对应世界包里的
`"mechanics": { "id": "<mechanics-id>", "script": "mechanics/<name>.js", "minVersion": 1 }`。

- 只接受严格白名单路径 `^mechanics/[a-z0-9][a-z0-9_-]{0,63}\.js$`（无绝对路径、`..`、query/hash、子目录）。
- 脚本必须是经典脚本 + IIFE，通过 `window.IsekaiCore.registerMechanics(id, { version?, description?, config?, attrs?, hooks? })` 注册世界包声明的同一个 `id`。
- 加载器（`web/core/engine/mechanics-loader.js`）在构造 `World` 前按需插入 `<script>`，校验注册 id 与 `minVersion`；未注册/版本不符/加载失败会显式报错。
- **信任边界**：此目录下的脚本拥有页面全局权限，属于随 `web/` 分发的一方可信代码，按源码审查；不是不可信用户插件（插件仍在 sandbox iframe 内，E3 不允许插件注册机制）。
- 详见 `docs/ENGINE-SCRIPTS.md`。

示例：

```js
(function () {
  window.IsekaiCore.registerMechanics('my_rules', {
    version: 1,
    config: { bonus: 2 },
    hooks: {
      canUse: function (ctx, rec, base) { return base(); },
      applyEvent: function (ctx, rec, base) {
        var text = base();
        if (rec.content === '奖励') ctx.session.addResourceByKey('energy', ctx.config.bonus);
        return text;
      }
    }
  });
}());
```
