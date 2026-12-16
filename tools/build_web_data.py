# -*- coding: utf-8 -*-
"""把从 APK 提取的原始事件表压缩成网页版用的紧凑数据。

原始表每条 51 个字段、大量冗余（时间戳/图片ID 等）。这里保留引擎真正用到的字段，
以及游玩行卡作者面板用到的 author/like/dislike（ADR-0072），并转成定长数组，
体积约降到原来的 1/4。原始 JSON 的 picture/tag/islike/isdislike 在运行时 event_record
中没有对应字段（ADR-0079 审计），因此继续不输出。

输出：
    web/data/<world>.json    {"name":..., "roots":[...], "events": {id: [...]}}
    web/data/talents.json    {world: [ {...} ]}

用法：
    python build_web_data.py <data_dir> <web_data_dir>
"""
import json
import os
import sys

# 数组字段顺序（引擎里按此下标读取）
FIELDS = [
    'pid', 'content', 'weight', 'years', 'jump', 'yes', 'no', 'type', 'ismain',
    'site', 'issite', 'isprofession', 'profession', 'talent_id', 'istalent_id',
    'deltalent', 'branchyears',
    'str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm',
    'lessstr', 'lesswit', 'lessmag', 'lessfam', 'lessphy', 'lesslick', 'lessagi', 'lesscharm',
    'isstr', 'iswit', 'ismag', 'isfam', 'isphy', 'islick', 'isagi', 'ischarm',
    'number',
    # PlayingController.add_author_toggle / create_author_panel（ADR-0072）
    # 需要的展示字段。原始表这些字段是独立列，以前被生成器丢弃。
    'author', 'like', 'dislike',
]

WORLDS = {
    'magic': {'events': 'fdd8e736__blob0__0.json', 'talents': '64ac595f__blob0__0.json', 'name': '魔幻世界'},
    'xiuxian': {'events': 'bbdf549f__blob0__0.json', 'talents': '862f8ca4__blob0__0.json', 'name': '修仙世界'},
    'city': {'events': None, 'talents': '4c4f1b62__blob0__0.json', 'name': '都市世界'},
}

INT_DEFAULT = '0'


def load(path):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def to_row(rec):
    row = []
    for f in FIELDS:
        v = rec.get(f)
        if f == 'content':
            row.append(v or '')
        elif f in ('lessstr', 'lesswit', 'lessmag', 'lessfam', 'lessphy', 'lesslick', 'lessagi', 'lesscharm'):
            row.append(rec.get(f) or '100000')
        elif f in ('isstr', 'iswit', 'ismag', 'isfam', 'isphy', 'islick', 'isagi', 'ischarm'):
            row.append(None if not v else v)
        else:
            row.append('' if v is None else str(v))
    return row


def main():
    src = sys.argv[1]
    out_dir = sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)

    talents_out = {}
    for key, cfg in WORLDS.items():
        # 天赋
        tpath = os.path.join(src, cfg['talents'])
        if os.path.exists(tpath):
            talents_out[key] = [
                {
                    'id': t.get('id'), 'name': t.get('name'), 'content': t.get('content'),
                    'weight': int(t.get('weight') or 0), 'hidden': int(t.get('hiddent') or 0),
                    'str': int(t.get('str') or 0), 'wit': int(t.get('wit') or 0),
                    'mag': int(t.get('mag') or 0), 'fam': int(t.get('fam') or 0),
                    'phy': int(t.get('phy') or 0), 'lick': int(t.get('lick') or 0),
                    'agi': int(t.get('agi') or 0), 'charm': int(t.get('charm') or 0),
                }
                for t in load(tpath)
            ]
        else:
            talents_out[key] = []

        if not cfg['events']:
            continue
        epath = os.path.join(src, cfg['events'])
        rows = load(epath)
        events = {}
        roots = []
        for rec in rows:
            rid = str(rec.get('id'))
            if not rid:
                continue
            events[rid] = to_row(rec)
            pid = str(rec.get('pid') or '')
            if not pid or pid == rid:
                roots.append(rid)
        payload = {'name': cfg['name'], 'world': key, 'roots': roots, 'events': events}
        with open(os.path.join(out_dir, key + '.json'), 'w', encoding='utf-8') as fh:
            json.dump(payload, fh, ensure_ascii=False, separators=(',', ':'))
        kb = os.path.getsize(os.path.join(out_dir, key + '.json')) / 1024
        print('%s: %d 条事件, %d 个根, %.0f KB' % (key, len(events), len(roots), kb))

    with open(os.path.join(out_dir, 'talents.json'), 'w', encoding='utf-8') as fh:
        json.dump(talents_out, fh, ensure_ascii=False, separators=(',', ':'))
    print('talents: ' + ', '.join('%s=%d' % (k, len(v)) for k, v in talents_out.items()))

    # 再包一层成 JS 全局变量，双击 index.html（file://）也能直接跑，不用起服务器
    wrap = {'magic.json': '__WORLD_MAGIC__', 'xiuxian.json': '__WORLD_XIUXIAN__', 'talents.json': '__TALENTS__'}
    for fn, var in wrap.items():
        p = os.path.join(out_dir, fn)
        if not os.path.exists(p):
            continue
        with open(p, encoding='utf-8') as fh:
            obj = json.load(fh)
        out = os.path.join(out_dir, fn.replace('.json', '.js'))
        with open(out, 'w', encoding='utf-8') as fh:
            fh.write('window.%s=%s;\n' % (var, json.dumps(obj, ensure_ascii=False, separators=(',', ':'))))
        print('js: %s (%.0f KB)' % (os.path.basename(out), os.path.getsize(out) / 1024))


if __name__ == '__main__':
    main()
