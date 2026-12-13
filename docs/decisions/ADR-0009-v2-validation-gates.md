# ADR-0009：v2 契约校验与门禁分层

## 状态

Accepted

## 决策

契约校验分四层：

```text
JSON 语法
→ JSON Schema
→ 业务范围/权限
→ revision/数据库事务
```

Validator 只返回结构化结果，不直接改存档或游戏状态。合法/非法样例进入 `contracts/examples/`，统一门禁检查跨文件 `$ref`、敏感字段、revision 冲突和插件权限依赖。

## 原因

JSON Schema 无法表达礼包码消费、用户权限、revision、人生结算原子性和经验雨幂等。把所有规则塞进一个 schema 或一个大函数会造成无法定位的失败和重复实现。

## 影响

- 需要一个本地/CI 契约门禁入口；
- 浏览器导入、插件导入和服务器 API 共享结构 schema，但各自执行业务校验；
- 业务校验失败必须带路径、错误码和用户可理解的动作建议。

## 验证

- valid 样例全部通过；
- invalid 样例在预期层失败；
- `$ref` 可解析；
- 敏感字段被拒绝；
- revision 冲突不进入数据库写入；
- recordLife 和 award ball 收集的事务约束由数据库测试覆盖。
