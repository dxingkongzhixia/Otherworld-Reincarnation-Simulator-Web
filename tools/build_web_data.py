# -*- coding: utf-8 -*-
"""把世界内容包（content/worlds/*.json）编译成网页版用的紧凑数据。

内容包支持：
  - 原始事件基线（data/*.json，APK 提取产物，只读）
  - 可版本化 overlay（data/authored/ 或 content/ 下任意路径）：
      {"format":"isekai-events-overlay","version":1,"world":"...",
       "add":[...], "patch":[{"id":"...","set":{...}}], "remove":[...]}
  - 天赋表（原始 TalentData 数组或新世界的小型数组）

输出：
    web/data/worlds.js     注册表 __WORLDS__ + 所有世界 payload 全局 + __TALENTS__
    web/data/<id>.json     单世界 payload（兼容既有页面/测试/调试）
    web/data/<id>.js       单世界 window.__WORLD_<ID>__（兼容既有测试与 reverse-kit）
    web/data/talents.json  {world: [ {...} ]}
    web/data/talents.js    window.__TALENTS__

用法：
    python build_web_data.py <data_dir> <web_data_dir> [--content-dir content/worlds]
"""
from __future__ import print_function

import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CONTENT_DIR = ROOT / 'content' / 'worlds'

# 数组字段顺序（引擎里按此下标读取，不能改顺序）
FIELDS = [
    'pid', 'content', 'weight', 'years', 'jump', 'yes', 'no', 'type', 'ismain',
    'site', 'issite', 'isprofession', 'profession', 'talent_id', 'istalent_id',
    'deltalent', 'branchyears',
    'str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm',
    'lessstr', 'lesswit', 'lessmag', 'lessfam', 'lessphy', 'lesslick', 'lessagi', 'lesscharm',
    'isstr', 'iswit', 'ismag', 'isfam', 'isphy', 'islick', 'isagi', 'ischarm',
    'number',
    # PlayingController.add_author_toggle / create_author_panel（ADR-0072）
    'author', 'like', 'dislike',
]

# 原始记录里存在、但运行时 event_record 不读取的兼容字段（允许出现在 overlay 中，不输出到紧凑表）
LEGACY_FIELDS = ['picture', 'islike', 'isdislike', 'tag', 'create_time', 'update_time']
# ADR-0113 E2：自定义属性/资源的事件字段（紧凑行 45..48 列，仅在事件包含时追加，保持历史字节不变）
EXTRA_EVENT_FIELDS = ['effects', 'resourceEffects', 'gates', 'resourceGates']
EVENT_FIELDS = set(FIELDS) | set(LEGACY_FIELDS) | set(EXTRA_EVENT_FIELDS) | set(['id'])
LEGACY_ATTR_KEYS = ['str', 'wit', 'mag', 'fam', 'phy', 'lick', 'agi', 'charm']
META_ATTR_KEYS = set(['powerAtt', 'wisdomAtt', 'physiqueAtt', 'familyAtt'])
ATTR_KEY_RE = re.compile(r'^[a-z][a-z0-9_]{0,31}$')
INT32_MIN = -2147483648

# 旧版硬编码定义，仅在 content/worlds 目录缺失时兜底（正常构建始终读内容包）
LEGACY_WORLDS = [
    {
        'format': 'isekai-world-pack', 'version': 1, 'id': 'magic', 'name': '魔幻世界', 'order': 20,
        'playable': True, 'randomSelectable': True, 'defaultRootId': '1000001',
        'events': {'base': 'data/fdd8e736__blob0__0.json'},
        'talents': 'data/64ac595f__blob0__0.json', 'cardClass': 'w-magic', 'cardAria': '魔法世界',
        'cardDescription': 'events_magic · 6188 条事件', 'audio': {'bgmKey': 'magic'},
        'theme': {'worldCut': 'magic'},
    },
    {
        'format': 'isekai-world-pack', 'version': 1, 'id': 'xiuxian', 'name': '修仙世界', 'order': 10,
        'playable': True, 'randomSelectable': True, 'defaultRootId': '2000001',
        'events': {'base': 'data/bbdf549f__blob0__0.json'},
        'talents': 'data/862f8ca4__blob0__0.json', 'cardClass': 'w-xiuxian', 'cardAria': '修仙世界',
        'cardDescription': 'events_xiuxian · 4554 条事件', 'audio': {'bgmKey': 'xiuxian'},
        'theme': {'worldCut': 'xiuxian'},
    },
    {
        'format': 'isekai-world-pack', 'version': 1, 'id': 'city', 'name': '都市世界', 'order': 30,
        'playable': False, 'randomSelectable': False, 'defaultRootId': '',
        'talents': 'data/4c4f1b62__blob0__0.json', 'cardClass': 'w-city',
        'cardAria': '都市世界：敬请期待', 'cardDescription': '原版「游玩页面待接入」',
        'audio': {}, 'theme': {'worldCut': 'none'},
    },
]

# 既有产物顺序：保证 magic.js / xiuxian.js / talents.js 与历史构建字节一致
LEGACY_OUTPUT_ORDER = ['magic', 'xiuxian', 'city']
# index.html 仍静态加载这两个历史世界的数据脚本；worlds.js 只内嵌其余世界 payload，
# 避免把 4 MB 事件数据重复提交一份。
PRELOADED_PAYLOAD_WORLDS = {'magic', 'xiuxian'}
WORLD_ID_RE = re.compile(r'^[a-z0-9][a-z0-9_-]*$')
MECHANICS_ID_RE = re.compile(r'^[a-z0-9][a-z0-9_-]{0,63}$')
# ADR-0114 E3：机制脚本只能是 web/mechanics/ 下的经典脚本（相对 web 根）
MECHANICS_SCRIPT_RE = re.compile(r'^mechanics/[a-z0-9][a-z0-9_-]{0,63}\.js$')
POS_INT_RE = re.compile(r'^[1-9][0-9]*$')
INT32_MAX = 2147483647


class ContentError(ValueError):
    pass


def load(path):
    with open(str(path), encoding='utf-8') as fh:
        return json.load(fh)


def load_json(path):
    return load(path)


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
    # 仅当事件含 E2 通用字段时追加 45..48 列；历史事件保持 45 列字节一致
    if any(f in rec for f in EXTRA_EVENT_FIELDS):
        for f in EXTRA_EVENT_FIELDS:
            v = rec.get(f)
            if v is None or v == {}:
                row.append('')
            else:
                row.append(json.dumps(v, ensure_ascii=False, separators=(',', ':')))
    return row


def _parse_int_value(value, where, field):
    if isinstance(value, bool):
        raise ContentError('%s: %s must be an integer' % (where, field))
    if isinstance(value, int):
        n = value
    elif isinstance(value, str) and re.match(r'^[+-]?[0-9]+$', value.strip()):
        n = int(value.strip())
    else:
        raise ContentError('%s: %s must be an integer, got %r' % (where, field, value))
    if n < INT32_MIN or n > INT32_MAX:
        raise ContentError('%s: %s out of int32 range: %d' % (where, field, n))
    return n


def _validate_int_map(value, where, field):
    if not isinstance(value, dict):
        raise ContentError('%s: %s must be an object' % (where, field))
    for key, v in value.items():
        if not isinstance(key, str) or not ATTR_KEY_RE.match(key):
            raise ContentError('%s: %s has invalid key %r' % (where, field, key))
        _parse_int_value(v, where, field + '.' + key)


def _validate_gate_map(value, where, field):
    if not isinstance(value, dict):
        raise ContentError('%s: %s must be an object' % (where, field))
    for key, gate in value.items():
        if not isinstance(key, str) or not ATTR_KEY_RE.match(key):
            raise ContentError('%s: %s has invalid key %r' % (where, field, key))
        if not isinstance(gate, dict):
            raise ContentError('%s: %s.%s must be an object with min/max' % (where, field, key))
        unknown = sorted(set(gate.keys()) - set(['min', 'max']))
        if unknown:
            raise ContentError('%s: %s.%s unknown field(s): %s' % (where, field, key, ', '.join(unknown)))
        if 'min' not in gate and 'max' not in gate:
            raise ContentError('%s: %s.%s needs min or max' % (where, field, key))
        mn = _parse_int_value(gate['min'], where, field + '.' + key + '.min') if gate.get('min') is not None else None
        mx = _parse_int_value(gate['max'], where, field + '.' + key + '.max') if gate.get('max') is not None else None
        if mn is not None and mx is not None and mn > mx:
            raise ContentError('%s: %s.%s min must be <= max' % (where, field, key))


def safe_global(world_id):
    return '__WORLD_%s__' % re.sub(r'[^0-9A-Za-z]+', '_', str(world_id)).upper()


def _is_pos_int(value, limit=INT32_MAX):
    s = str(value if value is not None else '').strip()
    return bool(POS_INT_RE.match(s)) and int(s) <= limit


def _resolve_source(rel, content_file, root, src_dir):
    if not rel:
        raise ContentError('empty source path in %s' % content_file)
    p = Path(str(rel))
    if p.is_absolute():
        raise ContentError('absolute source path is not allowed: %s' % rel)
    candidates = [Path(root) / p, Path(content_file).parent / p, Path(src_dir) / p]
    for c in candidates:
        if c.is_file():
            return c
    raise ContentError('source not found: %s (referenced by %s)' % (rel, Path(content_file).name))


def _normalize_sources(value, key):
    if value is None:
        return []
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        for item in value:
            if not isinstance(item, str) or not item:
                raise ContentError('%s must contain file paths' % key)
        return list(value)
    raise ContentError('%s must be a path string or list of paths' % key)


def _choice_target(raw):
    s = str(raw if raw is not None else '').strip()
    if not s or '-' not in s:
        return ''
    tail = s.rsplit('-', 1)[1].strip()
    if not POS_INT_RE.match(tail) or int(tail) > INT32_MAX:
        return ''
    return tail


def _validate_event_record(rec, where, is_patch=False):
    if not isinstance(rec, dict):
        raise ContentError('%s: event must be an object' % where)
    unknown = sorted(set(rec.keys()) - EVENT_FIELDS)
    if unknown:
        raise ContentError('%s: unknown event field(s): %s' % (where, ', '.join(unknown)))
    for key in ('id', 'pid'):
        if key in rec:
            val = rec.get(key)
            if val is None or str(val).strip() == '':
                if key == 'id' or not is_patch:
                    raise ContentError('%s: %s is required' % (where, key))
            elif not _is_pos_int(val):
                raise ContentError('%s: %s must be a positive int32 string, got %r' % (where, key, val))
    if 'content' in rec and rec.get('content') is not None and not isinstance(rec.get('content'), str):
        raise ContentError('%s: content must be a string' % where)
    if not is_patch:
        if 'id' not in rec or 'pid' not in rec:
            raise ContentError('%s: id and pid are required for added events' % where)
        if not str(rec.get('content') or '').strip():
            raise ContentError('%s: content must not be empty' % where)
    # ADR-0113 E2 可选通用字段的结构校验（键是否已在世界包声明由最终事件表检查）
    for field in ('effects', 'resourceEffects'):
        if field in rec and rec.get(field) is not None:
            _validate_int_map(rec[field], where, field)
    for field in ('gates', 'resourceGates'):
        if field in rec and rec.get(field) is not None:
            _validate_gate_map(rec[field], where, field)


def _apply_overlay(data, events, path, world_id):
    if data.get('format') != 'isekai-events-overlay':
        raise ContentError('%s: unknown event JSON format' % Path(path).name)
    if str(data.get('version', 1)) != '1':
        raise ContentError('%s: unsupported overlay version %r' % (Path(path).name, data.get('version')))
    if data.get('world') and str(data.get('world')) != str(world_id):
        raise ContentError('%s: overlay world %r does not match pack %r' % (Path(path).name, data.get('world'), world_id))
    remove = data.get('remove') or []
    if not isinstance(remove, list):
        raise ContentError('%s: remove must be a list' % Path(path).name)
    for item in remove:
        rid = str(item.get('id') if isinstance(item, dict) else item)
        if rid not in events:
            raise ContentError('%s: remove target not found: %s' % (Path(path).name, rid))
        del events[rid]
    adds = data.get('add') or []
    if not isinstance(adds, list):
        raise ContentError('%s: add must be a list' % Path(path).name)
    for i, rec in enumerate(adds):
        where = '%s add[%d]' % (Path(path).name, i)
        _validate_event_record(rec, where, is_patch=False)
        rid = str(rec['id'])
        if rid in events:
            raise ContentError('%s: duplicate event id: %s' % (where, rid))
        events[rid] = dict(rec)
    patches = data.get('patch') or []
    if not isinstance(patches, list):
        raise ContentError('%s: patch must be a list' % Path(path).name)
    for i, entry in enumerate(patches):
        where = '%s patch[%d]' % (Path(path).name, i)
        if not isinstance(entry, dict) or 'id' not in entry or not isinstance(entry.get('set'), dict):
            raise ContentError('%s: expected {id, set:{...}}' % where)
        rid = str(entry['id'])
        if rid not in events:
            raise ContentError('%s: patch target not found: %s' % (where, rid))
        updates = dict(entry['set'])
        if 'id' in updates and str(updates['id']) != rid:
            raise ContentError('%s: patch cannot change id' % where)
        _validate_event_record(updates, where, is_patch=True)
        if 'pid' in updates and updates.get('pid') is None:
            raise ContentError('%s: pid cannot be empty' % where)
        events[rid].update(updates)


def _apply_source(data, events, path, world_id):
    if isinstance(data, list):
        for i, rec in enumerate(data):
            where = '%s[%d]' % (Path(path).name, i)
            if not isinstance(rec, dict) or rec.get('id') is None:
                raise ContentError('%s: base event must be an object with id' % where)
            rid = str(rec['id'])
            if rid in events:
                raise ContentError('%s: duplicate event id in base sources: %s' % (where, rid))
            events[rid] = dict(rec)
        return
    if isinstance(data, dict):
        _apply_overlay(data, events, path, world_id)
        return
    raise ContentError('%s: event JSON must be an array or an overlay object' % Path(path).name)


def load_events_for_pack(pack, root, src_dir):
    content_file = pack['_source']
    spec = pack.get('events')
    events = {}
    if spec is None:
        return events
    if isinstance(spec, (str, list)):
        base, overlays = _normalize_sources(spec, 'events'), []
    elif isinstance(spec, dict):
        base = _normalize_sources(spec.get('base'), 'events.base')
        overlays = _normalize_sources(spec.get('overlays'), 'events.overlays')
    else:
        raise ContentError('%s: events must be {base, overlays}' % content_file.name)
    for rel in base + overlays:
        path = _resolve_source(rel, content_file, root, src_dir)
        data = load_json(path)
        _apply_source(data, events, path, pack['id'])
    return events


def load_talents_for_pack(pack, root, src_dir):
    rel = pack.get('talents')
    if not rel:
        return []
    if isinstance(rel, dict):
        rel = rel.get('base') or ''
    path = _resolve_source(rel, pack['_source'], root, src_dir)
    rows = load_json(path)
    if isinstance(rows, dict):
        rows = rows.get('items') or rows.get('talents') or []
    if not isinstance(rows, list):
        raise ContentError('%s: talents JSON must be an array' % path.name)
    # E2：世界声明了自定义属性时，保留同名天赋数值字段（历史八维输出保持字节一致）
    custom_attr_keys = []
    if pack.get('attributes') is not None:
        for a in pack['attributes']:
            if a['key'] not in LEGACY_ATTR_KEYS:
                custom_attr_keys.append(a['key'])
    out = []
    for t in rows:
        if not isinstance(t, dict):
            raise ContentError('%s: talent entry must be an object' % path.name)
        item = {
            'id': t.get('id'), 'name': t.get('name'), 'content': t.get('content'),
            'weight': int(t.get('weight') or 0), 'hidden': int(t.get('hiddent') if t.get('hiddent') is not None else (t.get('hidden') or 0)),
            'str': int(t.get('str') or 0), 'wit': int(t.get('wit') or 0),
            'mag': int(t.get('mag') or 0), 'fam': int(t.get('fam') or 0),
            'phy': int(t.get('phy') or 0), 'lick': int(t.get('lick') or 0),
            'agi': int(t.get('agi') or 0), 'charm': int(t.get('charm') or 0),
        }
        for key in custom_attr_keys:
            item[key] = int(t.get(key) or 0)
        out.append(item)
    return out


def _normalize_attributes(value, where):
    if not isinstance(value, list) or not value:
        raise ContentError('%s: attributes must be a non-empty array' % where)
    out = []
    seen = set()
    for i, item in enumerate(value):
        at = '%s: attributes[%d]' % (where, i)
        if not isinstance(item, dict):
            raise ContentError('%s must be an object' % at)
        unknown = sorted(set(item.keys()) - set(['key', 'label', 'initial', 'min', 'max']))
        if unknown:
            raise ContentError('%s unknown field(s): %s' % (at, ', '.join(unknown)))
        key = str(item.get('key') or '')
        if not ATTR_KEY_RE.match(key):
            raise ContentError('%s invalid key %r (lowercase letters/digits/_, starts with a letter, max 32)' % (at, key))
        if key in seen:
            raise ContentError('%s duplicate attribute key %r' % (where, key))
        seen.add(key)
        label = str(item.get('label') or '').strip()
        if not label:
            raise ContentError('%s label is required' % at)
        initial = _parse_int_value(item.get('initial', 0), at, 'initial')
        mn = _parse_int_value(item['min'], at, 'min') if item.get('min') is not None else None
        mx = _parse_int_value(item['max'], at, 'max') if item.get('max') is not None else None
        if mn is not None and mx is not None and mn > mx:
            raise ContentError('%s min must be <= max' % at)
        norm = {'key': key, 'label': label, 'initial': initial}
        if mn is not None:
            norm['min'] = mn
        if mx is not None:
            norm['max'] = mx
        out.append(norm)
    return out


def _normalize_resources(value, where):
    if not isinstance(value, list):
        raise ContentError('%s: resources must be an array' % where)
    out = []
    seen = set()
    for i, item in enumerate(value):
        at = '%s: resources[%d]' % (where, i)
        if not isinstance(item, dict):
            raise ContentError('%s must be an object' % at)
        unknown = sorted(set(item.keys()) - set(['key', 'label', 'initial', 'min', 'max']))
        if unknown:
            raise ContentError('%s unknown field(s): %s' % (at, ', '.join(unknown)))
        key = str(item.get('key') or '')
        if not ATTR_KEY_RE.match(key):
            raise ContentError('%s invalid key %r (lowercase letters/digits/_, starts with a letter, max 32)' % (at, key))
        if key in seen:
            raise ContentError('%s duplicate resource key %r' % (where, key))
        seen.add(key)
        label = str(item.get('label') or '').strip()
        if not label:
            raise ContentError('%s label is required' % at)
        initial = _parse_int_value(item.get('initial', 0), at, 'initial')
        mn = _parse_int_value(item['min'], at, 'min') if item.get('min') is not None else None
        mx = _parse_int_value(item['max'], at, 'max') if item.get('max') is not None else None
        if mn is not None and mx is not None and mn > mx:
            raise ContentError('%s min must be <= max' % at)
        norm = {'key': key, 'label': label, 'initial': initial}
        if mn is not None:
            norm['min'] = mn
        if mx is not None:
            norm['max'] = mx
        out.append(norm)
    return out


def _normalize_hud(value, attr_keys, resource_keys, where):
    if not isinstance(value, dict):
        raise ContentError('%s: hud must be an object' % where)
    unknown = sorted(set(value.keys()) - set(['attrs', 'resources']))
    if unknown:
        raise ContentError('%s: hud unknown field(s): %s' % (where, ', '.join(unknown)))
    def pick(name, keys):
        raw = value.get(name)
        if raw is None:
            return list(keys)
        if not isinstance(raw, list):
            raise ContentError('%s: hud.%s must be an array' % (where, name))
        seen = set()
        out = []
        for item in raw:
            key = str(item)
            if key not in keys:
                raise ContentError('%s: hud.%s references undeclared key %r' % (where, name, key))
            if key in seen:
                raise ContentError('%s: hud.%s duplicate key %r' % (where, name, key))
            seen.add(key)
            out.append(key)
        return out
    return {'attrs': pick('attrs', attr_keys), 'resources': pick('resources', resource_keys)}


def _normalize_property(value, attr_keys, where):
    if not isinstance(value, dict):
        raise ContentError('%s: property must be an object' % where)
    unknown = sorted(set(value.keys()) - set(['points', 'attrs']))
    if unknown:
        raise ContentError('%s: property unknown field(s): %s' % (where, ', '.join(unknown)))
    points = _parse_int_value(value.get('points', 20), where + ': property', 'points')
    if points < 0:
        raise ContentError('%s: property.points must be >= 0' % where)
    raw_attrs = value.get('attrs')
    if not isinstance(raw_attrs, list) or not raw_attrs:
        raise ContentError('%s: property.attrs must be a non-empty array' % where)
    out = []
    seen_slots = set()
    for i, item in enumerate(raw_attrs):
        at = '%s: property.attrs[%d]' % (where, i)
        if not isinstance(item, dict):
            raise ContentError('%s must be an object' % at)
        unknown_row = sorted(set(item.keys()) - set(['attr', 'metaKey']))
        if unknown_row:
            raise ContentError('%s unknown field(s): %s' % (at, ', '.join(unknown_row)))
        attr = str(item.get('attr') or '')
        if attr not in attr_keys:
            raise ContentError('%s references undeclared attribute %r' % (at, attr))
        meta = item.get('metaKey')
        if meta is not None and str(meta) != '':
            meta = str(meta)
            if meta not in META_ATTR_KEYS:
                raise ContentError('%s invalid metaKey %r' % (at, meta))
        else:
            meta = None
        slot = meta or attr
        if slot in seen_slots:
            raise ContentError('%s duplicate slot key %r' % (where, slot))
        seen_slots.add(slot)
        entry = {'attr': attr}
        if meta is not None:
            entry['metaKey'] = meta
        out.append(entry)
    return {'points': points, 'attrs': out}


def _validate_event_attr_refs(pack, events):
    attr_keys = set(a['key'] for a in pack['attributes']) if pack.get('attributes') is not None else set(LEGACY_ATTR_KEYS)
    res_keys = set(r['key'] for r in (pack.get('resources') or []))
    for rid, rec in events.items():
        # 原始数组来源不经过 _validate_event_record（APK 原始数据允许空正文），
        # 所以在这里补做 E2 扩展字段的结构校验；历史事件没有这些字段时零影响。
        for field in ('effects', 'resourceEffects'):
            if field in rec and rec.get(field) is not None:
                _validate_int_map(rec[field], '%s: event %s' % (pack['id'], rid), field)
        for field in ('gates', 'resourceGates'):
            if field in rec and rec.get(field) is not None:
                _validate_gate_map(rec[field], '%s: event %s' % (pack['id'], rid), field)
        for field, allowed in (('effects', attr_keys), ('gates', attr_keys),
                               ('resourceEffects', res_keys), ('resourceGates', res_keys)):
            mapping = rec.get(field)
            if isinstance(mapping, dict):
                for key in mapping:
                    if key not in allowed:
                        raise ContentError('%s: event %s %s references undeclared key %r' % (pack['id'], rid, field, key))


def _normalize_mechanics_spec(value, where):
    """ADR-0112：世界包可选 mechanics 引用（E1 只存 id/config；钩子由 JS 注册）。"""
    if value is None:
        return None
    if isinstance(value, str):
        if not MECHANICS_ID_RE.match(value):
            raise ContentError('%s: invalid mechanics id %r (lowercase letters/digits/_/-)' % (where, value))
        return value
    if isinstance(value, dict):
        unknown = sorted(set(value.keys()) - set(['id', 'config', 'script', 'minVersion']))
        if unknown:
            raise ContentError('%s: unknown mechanics field(s): %s' % (where, ', '.join(unknown)))
        mid = str(value.get('id') or '')
        if not MECHANICS_ID_RE.match(mid):
            raise ContentError('%s: invalid mechanics id %r (lowercase letters/digits/_/-)' % (where, mid))
        cfg = value.get('config')
        if cfg is not None and not isinstance(cfg, dict):
            raise ContentError('%s: mechanics.config must be an object' % where)
        out = {'id': mid}
        if cfg is not None:
            out['config'] = cfg
        script = value.get('script')
        if script is not None:
            if not isinstance(script, str) or not MECHANICS_SCRIPT_RE.match(script):
                raise ContentError('%s: invalid mechanics.script %r (must be mechanics/<name>.js)' % (where, script))
            out['script'] = script
        minv = value.get('minVersion')
        if minv is not None:
            n = _parse_int_value(minv, where, 'mechanics.minVersion')
            if n < 1:
                raise ContentError('%s: mechanics.minVersion must be >= 1' % where)
            out['minVersion'] = n
        return out
    raise ContentError('%s: mechanics must be an id string or {id, config, script?, minVersion?}' % where)


def load_world_packs(content_dir, root):
    content_dir = Path(content_dir)
    if not content_dir.is_dir():
        return [dict(p, _source=content_dir / (p['id'] + '.json')) for p in LEGACY_WORLDS]
    packs = []
    seen = set()
    for path in sorted(content_dir.glob('*.json')):
        if not path.is_file():
            continue
        data = load_json(path)
        if not isinstance(data, dict):
            raise ContentError('%s: world pack must be an object' % path.name)
        if data.get('format') != 'isekai-world-pack':
            raise ContentError('%s: format must be isekai-world-pack' % path.name)
        if str(data.get('version', 1)) != '1':
            raise ContentError('%s: unsupported world pack version %r' % (path.name, data.get('version')))
        wid = str(data.get('id') or '')
        if not WORLD_ID_RE.match(wid):
            raise ContentError('%s: invalid world id %r (lowercase letters/digits/_/-)' % (path.name, wid))
        if wid in seen:
            raise ContentError('%s: duplicate world id %r' % (path.name, wid))
        if not str(data.get('name') or '').strip():
            raise ContentError('%s: name is required' % path.name)
        if 'mechanics' in data:
            mech_spec = _normalize_mechanics_spec(data.get('mechanics'), path.name)
            if mech_spec is None:
                del data['mechanics']
            else:
                data['mechanics'] = mech_spec
        if 'attributes' in data:
            if data.get('attributes') is None:
                del data['attributes']
            else:
                data['attributes'] = _normalize_attributes(data['attributes'], path.name)
        if 'resources' in data:
            if data.get('resources') is None:
                del data['resources']
            else:
                data['resources'] = _normalize_resources(data['resources'], path.name)
        attr_keys = [a['key'] for a in data['attributes']] if data.get('attributes') is not None else LEGACY_ATTR_KEYS
        resource_keys = [r['key'] for r in (data.get('resources') or [])]
        for rk in resource_keys:
            if rk in attr_keys:
                raise ContentError('%s: resource key %r collides with an attribute key' % (path.name, rk))
        if 'hud' in data:
            if data.get('hud') is None:
                del data['hud']
            else:
                data['hud'] = _normalize_hud(data['hud'], attr_keys, resource_keys, path.name)
        if 'property' in data:
            if data.get('property') is None:
                del data['property']
            else:
                data['property'] = _normalize_property(data['property'], attr_keys, path.name)
        seen.add(wid)
        try:
            data['order'] = int(data.get('order', 1000))
        except (TypeError, ValueError):
            raise ContentError('%s: order must be an integer' % path.name)
        data['_source'] = path
        packs.append(data)
    if not packs:
        return [dict(p, _source=content_dir / (p['id'] + '.json')) for p in LEGACY_WORLDS]
    packs.sort(key=lambda p: (p.get('order', 1000), p['id']))
    return packs


def lint_events(events):
    """返回结构警告（不阻止构建：APK 原始数据本身带有孤儿/断链）。"""
    orphan = []
    bad_jump = []
    bad_choice = []
    empty = []
    for rid, rec in events.items():
        pid = str(rec.get('pid') or '').strip()
        if pid and pid != rid and pid not in events:
            orphan.append(rid)
        for part in str(rec.get('jump') or '').split(','):
            part = part.strip()
            if part and part not in events:
                bad_jump.append((rid, part))
        for key in ('yes', 'no'):
            raw = str(rec.get(key) or '').strip()
            if not raw:
                continue
            target = _choice_target(raw)
            if not target:
                bad_choice.append((rid, key, 'missing_suffix'))
            elif target not in events:
                bad_choice.append((rid, key, target))
        if not str(rec.get('content') or '').strip():
            empty.append(rid)
    return {
        'orphanPid': orphan,
        'badJump': bad_jump,
        'badChoice': bad_choice,
        'emptyContent': empty,
    }


def _packs_by_legacy_order(packs):
    by_id = {p['id']: p for p in packs}
    ordered = [by_id[i] for i in LEGACY_OUTPUT_ORDER if i in by_id]
    ordered.extend(p for p in packs if p['id'] not in LEGACY_OUTPUT_ORDER)
    return ordered


def build(src_dir, out_dir, content_dir=None, root=None):
    root = Path(root) if root is not None else ROOT
    src_dir = Path(src_dir)
    out_dir = Path(out_dir)
    content_dir = Path(content_dir) if content_dir is not None else (root / 'content' / 'worlds')
    os.makedirs(str(out_dir), exist_ok=True)

    packs = load_world_packs(content_dir, root)
    by_id = {p['id']: p for p in packs}
    output_packs = _packs_by_legacy_order(packs)

    events_by_world = {}
    payload_rows = {}       # id -> (payload_obj, events compact)
    warnings = {}
    roots_by_world = {}

    for pack in output_packs:
        wid = pack['id']
        events = load_events_for_pack(pack, root, src_dir)
        _validate_event_attr_refs(pack, events)
        warnings[wid] = lint_events(events)
        events_by_world[wid] = events
        roots = []
        for rid, rec in events.items():
            pid = str(rec.get('pid') or '')
            if not pid or pid == rid:
                roots.append(rid)
        roots_by_world[wid] = roots
        playable = bool(pack.get('playable', True))
        if playable:
            if not events:
                raise ContentError('%s: playable world requires events' % wid)
            default_root = str(pack.get('defaultRootId') or (roots[0] if roots else ''))
            if not default_root or default_root not in events:
                raise ContentError('%s: defaultRootId %r not found in events' % (wid, default_root))
            if str(events[default_root].get('pid') or '') not in ('', default_root):
                raise ContentError('%s: defaultRootId %r is not a root event' % (wid, default_root))
        if not events:
            continue
        compact = {}
        for rid, rec in events.items():
            compact[rid] = to_row(rec)
        payload = {'name': pack['name'], 'world': wid, 'roots': roots, 'events': compact}
        for field in ('mechanics', 'attributes', 'resources', 'property', 'hud'):
            if pack.get(field) is not None:
                payload[field] = pack[field]
        payload_rows[wid] = payload
        with open(str(out_dir / (wid + '.json')), 'w', encoding='utf-8', newline='\n') as fh:
            json.dump(payload, fh, ensure_ascii=False, separators=(',', ':'))
        kb = os.path.getsize(str(out_dir / (wid + '.json'))) / 1024
        print('%s: %d 条事件, %d 个根, %.0f KB' % (wid, len(compact), len(roots), kb))

    # talents 输出：保留历史键顺序 magic, xiuxian, city，再追加新世界
    talents_out = {}
    for pack in output_packs:
        talents_out[pack['id']] = load_talents_for_pack(pack, root, src_dir)
    with open(str(out_dir / 'talents.json'), 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(talents_out, fh, ensure_ascii=False, separators=(',', ':'))
    print('talents: ' + ', '.join('%s=%d' % (k, len(v)) for k, v in talents_out.items()))

    # 单世界 js（兼容测试与 reverse-kit 产物）
    wrap = {}
    for wid in payload_rows:
        wrap[wid + '.json'] = safe_global(wid)
    wrap['talents.json'] = '__TALENTS__'
    for fn, var in wrap.items():
        p = out_dir / fn
        if not p.exists():
            continue
        with open(str(p), encoding='utf-8') as fh:
            obj = json.load(fh)
        out = out_dir / fn.replace('.json', '.js')
        with open(str(out), 'w', encoding='utf-8', newline='\n') as fh:
            fh.write('window.%s=%s;\n' % (var, json.dumps(obj, ensure_ascii=False, separators=(',', ':'))))
        print('js: %s (%.0f KB)' % (out.name, os.path.getsize(str(out)) / 1024))

    # 注册表元数据（按 manifest order，内置：修仙、魔幻、都市）
    registry_worlds = {}
    registry_order = []
    for pack in packs:
        wid = pack['id']
        events = events_by_world.get(wid, {})
        roots = roots_by_world.get(wid, [])
        playable = bool(pack.get('playable', True))
        default_root = str(pack.get('defaultRootId') or (roots[0] if roots else ''))
        meta = {
            'id': wid,
            'name': pack['name'],
            'order': pack['order'],
            'playable': playable,
            'randomSelectable': bool(pack.get('randomSelectable', playable)),
            'defaultRootId': default_root,
            'rootIds': roots,
            'eventCount': len(events),
            'payloadGlobal': safe_global(wid) if events else None,
            'cardAria': pack.get('cardAria') or pack['name'],
            'cardDescription': pack.get('cardDescription') or (('%d 条事件' % len(events)) if events else ''),
            'audio': pack.get('audio') or {},
            'theme': pack.get('theme') or {},
        }
        if pack.get('cardClass'):
            meta['cardClass'] = pack['cardClass']
        if pack.get('cardArt'):
            meta['cardArt'] = pack['cardArt']
        for field in ('mechanics', 'attributes', 'resources', 'property', 'hud'):
            if pack.get(field) is not None:
                meta[field] = pack[field]
        registry_worlds[wid] = meta
        registry_order.append(wid)
    registry = {
        'format': 'isekai-world-registry',
        'version': 1,
        'order': registry_order,
        'worlds': registry_worlds,
    }

    # worlds.js：运行时内容注册表；历史世界 magic/xiuxian 仍由 index.html 直接
    # 加载 magic.js/xiuxian.js/talents.js，新世界的 payload 内嵌在这里（无需改 index.html）。
    chunks = []
    for wid in payload_rows:
        if wid in PRELOADED_PAYLOAD_WORLDS:
            continue
        chunks.append('window.%s=%s;\n' % (
            safe_global(wid), json.dumps(payload_rows[wid], ensure_ascii=False, separators=(',', ':'))))
    chunks.append('window.__WORLDS__=%s;\n' % json.dumps(registry, ensure_ascii=False, separators=(',', ':')))
    worlds_js = out_dir / 'worlds.js'
    with open(str(worlds_js), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(''.join(chunks))
    print('js: %s (%.0f KB)' % (worlds_js.name, os.path.getsize(str(worlds_js)) / 1024))
    for wid in packs and [p['id'] for p in packs]:
        w = warnings.get(wid) or {}
        warn_bits = []
        if w.get('orphanPid'):
            warn_bits.append('orphan_pid=%d' % len(w['orphanPid']))
        if w.get('badJump'):
            warn_bits.append('bad_jump=%d' % len(w['badJump']))
        if w.get('badChoice'):
            warn_bits.append('bad_choice=%d' % len(w['badChoice']))
        if w.get('emptyContent'):
            warn_bits.append('empty_content=%d' % len(w['emptyContent']))
        if warn_bits:
            print('warn %s: %s' % (wid, ', '.join(warn_bits)))
    print('registry: %d world(s) -> worlds.js' % len(registry_order))
    return {
        'ok': True,
        'contentDir': str(content_dir),
        'registry': registry,
        'talents': talents_out,
        'warnings': warnings,
        'payloads': payload_rows,
        'outputs': {
            'worlds': str(worlds_js),
            'worldsJs': [str(out_dir / (wid + '.js')) for wid in payload_rows],
            'talentsJs': str(out_dir / 'talents.js'),
        },
    }


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    content_dir = None
    positional = []
    i = 0
    while i < len(args):
        a = args[i]
        if a in ('-h', '--help'):
            print(__doc__)
            return 0
        if a == '--content-dir':
            if i + 1 >= len(args):
                print('--content-dir requires a directory', file=sys.stderr)
                return 4
            content_dir = args[i + 1]
            i += 2
            continue
        positional.append(a)
        i += 1
    if len(positional) < 2:
        print('usage: python tools/build_web_data.py <data_dir> <web_data_dir> [--content-dir <dir>]', file=sys.stderr)
        return 4
    try:
        build(positional[0], positional[1], content_dir=content_dir)
    except ContentError as exc:
        print('content error: %s' % exc, file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
