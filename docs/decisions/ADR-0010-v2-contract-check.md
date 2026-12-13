# ADR-0010：contract-check 契约门禁

## 状态

Accepted

## 决策

建立 `node tools/contract-check.mjs` 作为 v2 契约和样例的统一门禁。工具按以下顺序执行：

```text
文件发现
→ JSON 语法
→ Draft-07 schema 元校验
→ 跨文件 $ref
→ valid/invalid 样例
→ 静态业务规则
→ 报告和退出码
```

工具不连接网络、不启动浏览器、不执行插件、不修改 schema、不修改数据库。

推荐使用 Node.js + Ajv Draft-07，依赖放在 `_tmp/contract-check`，不在项目根目录安装 node_modules。

## 原因

契约文件需要成为本地开发和未来 CI 的硬门禁。把 schema 校验、样例约定和敏感字段检查统一到一个入口，能够避免各模块自行解释契约。

## 退出码

```text
0  通过
1  契约或样例失败
2  参数错误
3  依赖/环境错误
4  契约目录缺失
```

## 影响

- 需要固定 Ajv 版本和离线安装方式；
- 需要在总测试入口中先运行 contract-check；
- revision、数据库事务和权限仍需由 Store/API 集成测试覆盖。
