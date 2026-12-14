# ADR-0050：method address / offset evidence

- 状态：已接受（P9 第六阶段）
- 日期：2026-12-14
- 关联：`reverse-kit/commands/method-evidence.py`、`tools/test_method_evidence.py`、ADR-0049

## 决策

1. 新增 `method-evidence.py`：
   - 从 `reverse/script.json` 的 `ScriptMethod` 按名称子串查找方法；
   - 记录 `Name / Address / Signature`；
   - 用纯标准库解析 ELF64 `PT_LOAD`，把虚拟地址映射到文件 offset；
   - 读取 `.so` 指定 offset 的字节切片；
   - 记录 `script.json` 与 `libil2cpp.so` SHA-256。
2. `--disassemble` 可选：
   - 调用 `tools/a64dis.py`；
   - 如果 capstone/pyelftools 缺失，记录 `unresolved` 和错误，不伪造指令。
3. 输出 JSON + Markdown 到 `_tmp/reverse-kit/reports/method-<run>.json/.md`。
4. 未找到方法时 result=`unresolved`，退出码非零。
5. `tools/test_method_evidence.py` 覆盖真实方法、offset/bytes 和未知方法。

## 证据

```text
python reverse-kit/commands/method-evidence.py --method pick_father_event --json

event_database$$pick_father_event
  VA      0xa7847c
  offset  0xa7447c
  bytes   ff8302d1fd7b04a9fc6f05a9fa6706a9...
```

该字节序列是典型 AArch64 函数序言（stp/sub 等），说明 VA→offset 映射有效。

```text
python tools/test_method_evidence.py  PASS
```

## 限制

- 当前环境未安装 capstone/pyelftools，`--disassemble` 会返回 unresolved；
- 字节切片只证明“该地址存在代码”，不证明语义；
- 尚未把 method evidence 自动挂到 claim registry；
- 偏移级规则仍需人工阅读反汇编。

## 下一步

- 在 claim registry 增加 `method` / `address` / `offset` 字段；
- 安装 capstone/pyelftools 后补反汇编窗口；
- 或转向 Cookie/CSRF、P11 AI。
