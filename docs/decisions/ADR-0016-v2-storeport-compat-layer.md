# ADR-0016：StorePort 兼容层

## 状态

Accepted

## 决策

1. 以 `StoreCompatAdapter` 保留旧 `window.Store` 外观，内部只调用异步 StorePort。
2. 读操作可读缓存；写操作必须进入串行队列并返回 thenable，不能伪装同步落盘。
3. adapter 维护 expectedRevision，冲突时停队列并交给 UI 决策。
4. 采用桥接、双写观察、切换、删除四阶段，禁止长期双写两套数据库。

## 原因与影响

渐进拆分不会一次性破坏现有 app/meta 和 file:// 入口，但会要求旧同步调用逐步 await 化并增加兼容测试。详见 `V2-STOREPORT-COMPAT.md`。
