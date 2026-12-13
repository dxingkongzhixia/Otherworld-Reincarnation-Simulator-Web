# -*- coding: utf-8 -*-
"""把 Unity TextAsset 里导出的 CSV/JSON 转成网页版用的数据文件。

输入：assets/textassets/bond_items.txt（礼物表）、bond_talks.txt（羁绊对话）、gift_codes.txt
输出：web/data/meta-data.js  ->  window.__META_DATA__ = { gifts, talks, codes }

bond_items.txt 列：id,name,price,Monday,Tuesday,Wednesday,Thursday,Friday,Saturday,Sunday
bond_talks.txt 列：id,Monday..Sunday（id 即好感等级，文本里带 <color=#RRGGBB> 标签）

用法： python build_web_meta.py assets/textassets web/data
"""
import json
import os
import sys


def read_rows(path):
    with open(path, encoding='utf-8') as fh:
        lines = [ln.rstrip('\n').rstrip('\r') for ln in fh if ln.strip()]
    header = lines[0].split(',')
    rows = []
    for ln in lines[1:]:
        # 文本里可能有逗号以外的结构；简单按前 N 个逗号切分
        parts = ln.split(',', len(header) - 1)
        rows.append(dict(zip(header, parts)))
    return header, rows


def main():
    src, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

    gifts = []
    p = os.path.join(src, 'bond_items.txt')
    if os.path.exists(p):
        _h, rows = read_rows(p)
        for r in rows:
            gifts.append({
                'id': int(r['id']),
                'name': r['name'],
                'price': int(r['price']),
                'exp': [int(r[d]) for d in days],
            })

    talks = []
    p = os.path.join(src, 'bond_talks.txt')
    if os.path.exists(p):
        _h, rows = read_rows(p)
        for r in rows:
            talks.append({
                'id': int(r['id']),
                'days': [r.get(d, '') for d in days],
            })

    codes = []
    p = os.path.join(src, 'gift_codes.txt')
    if os.path.exists(p):
        try:
            codes = json.load(open(p, encoding='utf-8')).get('codes', [])
        except Exception:
            codes = []

    payload = {'gifts': gifts, 'talks': talks, 'codes': codes}
    out = os.path.join(out_dir, 'meta-data.js')
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write('window.__META_DATA__=%s;\n' % json.dumps(payload, ensure_ascii=False, separators=(',', ':')))
    print('礼物 %d 件 / 对话 %d 条 / 兑换码 %d 个 -> %s (%.1f KB)'
          % (len(gifts), len(talks), len(codes), out, os.path.getsize(out) / 1024))


if __name__ == '__main__':
    main()
