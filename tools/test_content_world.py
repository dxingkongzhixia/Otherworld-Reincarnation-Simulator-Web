#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""内容型世界（World Pack + Overlay + worlds.js 注册表）门禁测试。

覆盖：
  - content/worlds/*.json 可复现生成 committed web/data/{magic,xiuxian,talents,worlds}.js
  - overlay add/patch/remove 合并、默认字段、天赋、默认根、注册表元数据
  - 新世界无需修改引擎/页面代码即可进入 worlds.js（浏览器端由 test_content_world_browser.mjs 验证）
  - 校验错误：重复 id、未知字段、缺失 patch/remove 目标、world 不匹配、非法世界 id
"""
from __future__ import print_function

import io
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / 'tools'
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

import build_web_data as B  # noqa: E402

failures = []


def check(name, cond, detail=''):
    if cond:
        print('PASS %s' % name)
    else:
        print('FAIL %s %s' % (name, detail))
        failures.append(name)


def read_text(path):
    return Path(path).read_text(encoding='utf-8')


def js_json(path, var):
    marker = 'window.%s=' % var
    for line in read_text(path).splitlines():
        if line.startswith(marker):
            tail = line[len(marker):].rstrip()
            if not tail.endswith(';'):
                raise AssertionError('global %s missing semicolon' % var)
            return json.loads(tail[:-1])
    raise AssertionError('global not found: %s in %s' % (var, path))


def main():
    # 1. Built-in registry + generated artifacts are in sync with world packs
    worlds_js = ROOT / 'web' / 'data' / 'worlds.js'
    check('web/data/worlds.js exists', worlds_js.is_file())
    reg = js_json(worlds_js, '__WORLDS__')
    check('registry format/version', reg.get('format') == 'isekai-world-registry' and reg.get('version') == 1)
    check('registry built-in order xiuxian/magic/city',
          reg.get('order') == ['xiuxian', 'magic', 'city'], str(reg.get('order')))
    wmeta = reg.get('worlds') or {}
    check('xiuxian metadata', wmeta.get('xiuxian', {}).get('defaultRootId') == '2000001' and
          wmeta['xiuxian'].get('payloadGlobal') == '__WORLD_XIUXIAN__' and
          wmeta['xiuxian'].get('playable') is True and wmeta['xiuxian'].get('audio', {}).get('bgmKey') == 'xiuxian')
    check('magic metadata', wmeta.get('magic', {}).get('defaultRootId') == '1000001' and
          wmeta['magic'].get('payloadGlobal') == '__WORLD_MAGIC__' and
          wmeta['magic'].get('cardClass') == 'w-magic' and wmeta['magic'].get('audio', {}).get('bgmKey') == 'magic')
    check('city placeholder metadata', wmeta.get('city', {}).get('playable') is False and
          wmeta['city'].get('randomSelectable') is False and wmeta['city'].get('payloadGlobal') is None)
    check('built-in data scripts carry payloads/talents + worlds.js carries registry',
          '__WORLD_MAGIC__=' in read_text(ROOT / 'web' / 'data' / 'magic.js') and
          '__WORLD_XIUXIAN__=' in read_text(ROOT / 'web' / 'data' / 'xiuxian.js') and
          'window.__TALENTS__=' in read_text(ROOT / 'web' / 'data' / 'talents.js') and
          'window.__WORLDS__=' in read_text(worlds_js))
    check('built-in world packs present',
          all((ROOT / 'content' / 'worlds' / (wid + '.json')).is_file() for wid in ('magic', 'xiuxian', 'city')))

    tmp_root = ROOT / '_tmp' / 'content-world-test'
    if tmp_root.is_dir():
        shutil.rmtree(str(tmp_root))
    tmp_root.mkdir(parents=True)

    # 2. Rebuild built-in worlds into temp dir: all committed outputs must be byte-identical
    out_a = tmp_root / 'builtin'
    res_a = B.build(ROOT / 'data', out_a, content_dir=ROOT / 'content' / 'worlds', root=ROOT)
    # JS 产物是提交入库的构建产物；web/data/*.json 是 gitignore 的本地调试导出，干净 checkout 不存在。
    for name in ('magic.js', 'xiuxian.js', 'talents.js', 'worlds.js'):
        a = (out_a / name).read_bytes()
        b = (ROOT / 'web' / 'data' / name).read_bytes()
        check('rebuild byte-identical: ' + name, a == b, '%d vs %d' % (len(a), len(b)))
    for name in ('magic.json', 'xiuxian.json', 'talents.json'):
        local = ROOT / 'web' / 'data' / name
        if not local.is_file():
            continue
        a = (out_a / name).read_bytes()
        b = local.read_bytes()
        check('rebuild byte-identical (local json): ' + name, a == b, '%d vs %d' % (len(a), len(b)))
    check('built-in lint warnings preserved',
          len(res_a['warnings']['xiuxian']['orphanPid']) == 101 and
          len(res_a['warnings']['xiuxian']['badJump']) == 2 and
          len(res_a['warnings']['xiuxian']['badChoice']) == 4 and
          len(res_a['warnings']['magic']['emptyContent']) == 10)

    # 3. Synthetic content world: overlay add + patch + remove + talents
    content = tmp_root / 'content'
    content.mkdir()
    for pack_name in ('magic.json', 'xiuxian.json', 'city.json'):
        shutil.copy2(str(ROOT / 'content' / 'worlds' / pack_name), str(content / pack_name))
    overlay1 = {
        'format': 'isekai-events-overlay', 'version': 1, 'world': 'demo',
        'add': [
            {'id': '9000001', 'pid': '9000001', 'content': '演示世界根事件', 'weight': '100', 'years': '0'},
            {'id': '9000002', 'pid': '9000001', 'content': '演示第一年', 'weight': '100', 'years': '1', 'type': '1', 'author': 'tester',
             'effects': {'hp': 3}, 'resourceEffects': {'energy': 1},
             'gates': {'hp': {'min': 1, 'max': 50}}, 'resourceGates': {'energy': {'min': 0}}},
            {'id': '9000003', 'pid': '9000002', 'content': '待修订正文', 'weight': '100', 'years': '2'},
            {'id': '9000004', 'pid': '9000001', 'content': '待删除事件', 'weight': '0', 'years': '0'},
        ],
        'patch': [{'id': '9000003', 'set': {'content': '修订后的正文', 'str': '2'}}],
    }
    overlay2 = {
        'format': 'isekai-events-overlay', 'version': 1, 'world': 'demo',
        'patch': [{'id': '9000001', 'set': {'weight': '200'}}],
        'remove': ['9000004'],
    }
    (content / 'events').mkdir()
    (content / 'events' / 'demo.events.json').write_text(json.dumps(overlay1, ensure_ascii=False), encoding='utf-8')
    (content / 'events' / 'demo.overlay2.json').write_text(json.dumps(overlay2, ensure_ascii=False), encoding='utf-8')
    talents = [
        {'id': 901, 'name': '演示天赋', 'content': '内容世界的天赋', 'weight': 1, 'hiddent': 0,
         'str': 0, 'wit': 1, 'mag': 0, 'fam': 0, 'phy': 0, 'lick': 0, 'agi': 0, 'charm': 0, 'hp': 2},
        {'id': 902, 'name': '隐藏天赋', 'content': 'weight=0', 'weight': 0, 'hiddent': 0},
    ]
    (content / 'events' / 'demo.talents.json').write_text(json.dumps(talents, ensure_ascii=False), encoding='utf-8')
    demo_pack = {
        'format': 'isekai-world-pack', 'version': 1, 'id': 'demo', 'name': '演示世界',
        'order': 40, 'playable': True, 'randomSelectable': True, 'defaultRootId': '9000001',
        'events': {'overlays': ['events/demo.events.json', 'events/demo.overlay2.json']},
        'talents': 'events/demo.talents.json',
        'audio': {'bgm': 'MianAuido.wav'},
        'theme': {'worldCut': 'none', 'playBg': 'fantasy_bg'},
        'mechanics': {'id': 'demo_mech', 'config': {'bonus': 7},
                      'script': 'mechanics/demo_mech.js', 'minVersion': 2},
        'attributes': [
            {'key': 'hp', 'label': '生命', 'initial': 10, 'min': 0, 'max': 50},
            {'key': 'str', 'label': '武力', 'initial': 0},
        ],
        'resources': [
            {'key': 'energy', 'label': '能量', 'initial': 2, 'min': 0, 'max': 20},
        ],
        'property': {'points': 12, 'attrs': [{'attr': 'str'}, {'attr': 'hp'}]},
        'hud': {'attrs': ['str', 'hp'], 'resources': ['energy']},
    }
    (content / 'demo.json').write_text(json.dumps(demo_pack, ensure_ascii=False), encoding='utf-8')

    out_b = tmp_root / 'demo_out'
    res_b = B.build(ROOT / 'data', out_b, content_dir=content, root=ROOT)
    reg_b = res_b['registry']
    check('new world appended to registry order', reg_b['order'] == ['xiuxian', 'magic', 'city', 'demo'], str(reg_b['order']))
    meta = reg_b['worlds']['demo']
    check('new world metadata defaults',
          meta['playable'] is True and meta['randomSelectable'] is True and
          meta['defaultRootId'] == '9000001' and meta['eventCount'] == 3 and meta['payloadGlobal'] == '__WORLD_DEMO__' and
          meta['cardAria'] == '演示世界' and meta['cardDescription'] == '3 条事件' and
          meta['audio'].get('bgm') == 'MianAuido.wav' and meta['theme'].get('playBg') == 'fantasy_bg')
    payload = js_json(out_b / 'worlds.js', '__WORLD_DEMO__')
    events = payload['events']
    check('overlay add/patch/remove applied',
          sorted(events.keys()) == ['9000001', '9000002', '9000003'] and
          events['9000003'][1] == '修订后的正文' and events['9000003'][17] == '2' and
          events['9000001'][2] == '200' and events['9000002'][42] == 'tester' and
          payload['roots'] == ['9000001'])
    check('new world payload embedded in worlds.js', '__WORLD_DEMO__=' in read_text(out_b / 'worlds.js'))
    expected_mech = {'id': 'demo_mech', 'config': {'bonus': 7},
                     'script': 'mechanics/demo_mech.js', 'minVersion': 2}
    check('mechanics spec carried into payload + registry (ADR-0112/0114)',
          payload.get('mechanics') == expected_mech and meta.get('mechanics') == expected_mech)
    # E2：属性/资源/HUD/属性页声明透传与事件通用列
    check('E2 attributes/resources/property/hud carried into payload + registry',
          payload.get('attributes') == [
              {'key': 'hp', 'label': '生命', 'initial': 10, 'min': 0, 'max': 50},
              {'key': 'str', 'label': '武力', 'initial': 0}] and
          payload.get('resources') == [{'key': 'energy', 'label': '能量', 'initial': 2, 'min': 0, 'max': 20}] and
          payload.get('property') == {'points': 12, 'attrs': [{'attr': 'str'}, {'attr': 'hp'}]} and
          payload.get('hud') == {'attrs': ['str', 'hp'], 'resources': ['energy']} and
          meta.get('attributes') == payload['attributes'] and
          meta.get('resources') == payload['resources'] and
          meta.get('property') == payload['property'] and
          meta.get('hud') == payload['hud'])
    extra_row = events['9000002']
    check('E2 event extra columns appended only when present',
          len(extra_row) == 49 and
          json.loads(extra_row[45]) == {'hp': 3} and
          json.loads(extra_row[46]) == {'energy': 1} and
          json.loads(extra_row[47]) == {'hp': {'min': 1, 'max': 50}} and
          json.loads(extra_row[48]) == {'energy': {'min': 0}} and
          len(events['9000001']) == 45,
          'len=%s' % [len(events[k]) for k in sorted(events)])
    check('mechanics spec normalizer accepts string/object/null',
          B._normalize_mechanics_spec('demo_mech', 'x') == 'demo_mech' and
          B._normalize_mechanics_spec(None, 'x') is None and
          B._normalize_mechanics_spec({'id': 'demo_mech', 'config': {'a': 1},
                                       'script': 'mechanics/demo_mech.js', 'minVersion': 3}, 'x') ==
          {'id': 'demo_mech', 'config': {'a': 1},
           'script': 'mechanics/demo_mech.js', 'minVersion': 3})
    talents_b = js_json(out_b / 'talents.js', '__TALENTS__')
    check('new world talents compiled', [t['name'] for t in talents_b['demo']] == ['演示天赋', '隐藏天赋'] and
          talents_b['demo'][0]['wit'] == 1 and talents_b['demo'][1]['weight'] == 0)
    check('E2 custom talent attr field retained for declared attributes',
          talents_b['demo'][0].get('hp') == 2 and 'hp' in talents_b['demo'][1] and
          'hp' not in talents_b['magic'][0])
    check('existing world outputs unchanged with extra pack',
          (out_b / 'magic.js').read_bytes() == (ROOT / 'web' / 'data' / 'magic.js').read_bytes() and
          (out_b / 'xiuxian.js').read_bytes() == (ROOT / 'web' / 'data' / 'xiuxian.js').read_bytes())
    reg_b_js = js_json(out_b / 'worlds.js', '__WORLDS__')
    check('written registry JSON matches returned registry', reg_b_js == reg_b)
    check('demo warnings empty', not any(res_b['warnings']['demo'].values()), str(res_b['warnings']['demo']))

    # 4. Invalid overlays fail with ContentError
    bad_cases = [
        ('duplicate add id', {'format': 'isekai-events-overlay', 'version': 1, 'add': [
            {'id': '9000001', 'pid': '9000001', 'content': 'dup'},
            {'id': '9000001', 'pid': '9000001', 'content': 'dup2'}]}),
        ('unknown field', {'format': 'isekai-events-overlay', 'version': 1, 'add': [
            {'id': '9000010', 'pid': '9000001', 'content': 'x', 'typo_field': '1'}]}),
        ('missing patch target', {'format': 'isekai-events-overlay', 'version': 1,
                                  'patch': [{'id': '9999999', 'set': {'content': 'x'}}]}),
        ('missing remove target', {'format': 'isekai-events-overlay', 'version': 1, 'remove': ['9999999']}),
        ('world mismatch', {'format': 'isekai-events-overlay', 'version': 1, 'world': 'magic', 'add': []}),
        ('non-numeric id', {'format': 'isekai-events-overlay', 'version': 1, 'add': [
            {'id': 'abc', 'pid': '9000001', 'content': 'x'}]}),
    ]
    for i, (label, overlay) in enumerate(bad_cases):
        bad_content = tmp_root / ('bad_content_%d' % i)
        bad_content.mkdir()
        (bad_content / 'events').mkdir()
        (bad_content / 'events' / 'bad.events.json').write_text(json.dumps(overlay, ensure_ascii=False), encoding='utf-8')
        pack = dict(demo_pack)
        pack.update({'id': 'bad', 'name': '坏世界', 'events': {'overlays': ['events/bad.events.json']}})
        pack.pop('talents', None)
        (bad_content / 'bad.json').write_text(json.dumps(pack, ensure_ascii=False), encoding='utf-8')
        raised = False
        try:
            B.build(ROOT / 'data', tmp_root / ('bad_out_%d' % i), content_dir=bad_content, root=ROOT)
        except B.ContentError:
            raised = True
        check('rejects invalid overlay: ' + label, raised)

    # 5. Invalid world id fails
    bad_world = tmp_root / 'bad_world'
    bad_world.mkdir()
    (bad_world / 'bad.json').write_text(json.dumps(dict(demo_pack, id='Bad World!'), ensure_ascii=False), encoding='utf-8')
    raised = False
    try:
        B.build(ROOT / 'data', tmp_root / 'bad_world_out', content_dir=bad_world, root=ROOT)
    except B.ContentError:
        raised = True
    check('rejects invalid world id', raised)

    # 6. Invalid mechanics spec fails
    bad_mech_cases = [
        ('bad mechanics id', {'id': 'Bad Mech!'}),
        ('unknown mechanics field', {'id': 'demo_mech', 'hooks': {}}),
        ('config not object', {'id': 'demo_mech', 'config': []}),
        ('mechanics not string/object', 42),
        ('empty mechanics id string', ''),
        ('mechanics script traversal', {'id': 'demo_mech', 'script': 'mechanics/../evil.js'}),
        ('mechanics script absolute', {'id': 'demo_mech', 'script': '/mechanics/demo.js'}),
        ('mechanics script bad dir', {'id': 'demo_mech', 'script': 'other/demo.js'}),
        ('mechanics script bad name', {'id': 'demo_mech', 'script': 'mechanics/Bad Name.js'}),
        ('mechanics script query', {'id': 'demo_mech', 'script': 'mechanics/demo.js?x=1'}),
        ('mechanics minVersion zero', {'id': 'demo_mech', 'minVersion': 0}),
        ('mechanics minVersion text', {'id': 'demo_mech', 'minVersion': 'v2'}),
    ]
    for i, (label, spec) in enumerate(bad_mech_cases):
        d = tmp_root / ('bad_mech_%d' % i)
        d.mkdir()
        pack = {'format': 'isekai-world-pack', 'version': 1, 'id': 'bad', 'name': 'Bad', 'mechanics': spec}
        (d / 'bad.json').write_text(json.dumps(pack, ensure_ascii=False), encoding='utf-8')
        raised = False
        try:
            B.load_world_packs(d, ROOT)
        except B.ContentError:
            raised = True
        check('rejects invalid mechanics spec: ' + label, raised)

    # 7. E2 world schema + event references validation
    bad_e2 = [
        ('empty attributes', {'attributes': []}),
        ('invalid attr key', {'attributes': [{'key': 'Bad Key', 'label': 'x'}]}),
        ('duplicate attr key', {'attributes': [{'key': 'hp', 'label': 'a'}, {'key': 'hp', 'label': 'b'}]}),
        ('attr missing label', {'attributes': [{'key': 'hp'}]}),
        ('attr min > max', {'attributes': [{'key': 'hp', 'label': 'a', 'min': 5, 'max': 1}]}),
        ('attr unknown field', {'attributes': [{'key': 'hp', 'label': 'a', 'icon': 'x'}]}),
        ('resource collides with attr', {'attributes': [{'key': 'hp', 'label': 'a'}],
                                         'resources': [{'key': 'hp', 'label': 'b'}]}),
        ('hud unknown attr', {'hud': {'attrs': ['missing']}}),
        ('hud unknown field', {'hud': {'cells': ['hp']}}),
        ('property unknown attr', {'property': {'attrs': [{'attr': 'missing'}]}}),
        ('property negative points', {'property': {'points': -1, 'attrs': [{'attr': 'str'}]}}),
        ('property duplicate slot', {'property': {'attrs': [{'attr': 'str'}, {'attr': 'str'}]}}),
        ('property bad metaKey', {'property': {'attrs': [{'attr': 'str', 'metaKey': 'bad'}]}}),
    ]
    for i, (label, extra) in enumerate(bad_e2):
        d = tmp_root / ('bad_e2_%d' % i)
        d.mkdir()
        pack = {'format': 'isekai-world-pack', 'version': 1, 'id': 'bad', 'name': 'Bad'}
        pack.update(extra)
        (d / 'bad.json').write_text(json.dumps(pack, ensure_ascii=False), encoding='utf-8')
        raised = False
        try:
            B.load_world_packs(d, ROOT)
        except B.ContentError:
            raised = True
        check('rejects invalid E2 pack: ' + label, raised)

    bad_event_cases = [
        ('effects undeclared attr', {'effects': {'missing': 1}}),
        ('gates undeclared attr', {'gates': {'missing': {'min': 1}}}),
        ('resourceEffects undeclared', {'resourceEffects': {'missing': 1}}),
        ('resourceGates undeclared', {'resourceGates': {'missing': {'max': 1}}}),
        ('effects non-int', {'effects': {'hp': 'abc'}}),
        ('gate unknown field', {'gates': {'hp': {'gte': 1}}}),
        ('gate min > max', {'gates': {'hp': {'min': 5, 'max': 1}}}),
    ]
    for i, (label, extra_fields) in enumerate(bad_event_cases):
        d = tmp_root / ('bad_ev_%d' % i)
        (d / 'events').mkdir(parents=True)
        (d / 'events' / 'bad.events.json').write_text(json.dumps([
            {'id': '9000001', 'pid': '9000001', 'content': 'root', 'weight': '100', 'years': '0'},
        ], ensure_ascii=False), encoding='utf-8')
        (d / 'events' / 'bad.bad.events.json').write_text(json.dumps([
            dict({'id': '9000002', 'pid': '9000001', 'content': 'x', 'weight': '100', 'years': '1'}, **extra_fields),
        ], ensure_ascii=False), encoding='utf-8')
        pack = {'format': 'isekai-world-pack', 'version': 1, 'id': 'bad', 'name': 'Bad',
                'defaultRootId': '9000001',
                'events': {'overlays': ['events/bad.events.json', 'events/bad.bad.events.json']}}
        if label.startswith('resource'):
            pack['resources'] = [{'key': 'energy', 'label': '能量'}]
        if not label.startswith('resource'):
            pack['attributes'] = [{'key': 'hp', 'label': '生命'}]
        (d / 'bad.json').write_text(json.dumps(pack, ensure_ascii=False), encoding='utf-8')
        raised = False
        try:
            B.build(ROOT / 'data', tmp_root / ('bad_ev_out_%d' % i), content_dir=d, root=ROOT)
        except B.ContentError:
            raised = True
        check('rejects invalid E2 event: ' + label, raised)

    if failures:
        print('\nCONTENT WORLD TEST FAIL (%d): %s' % (len(failures), ', '.join(failures)))
        return 1
    print('\nCONTENT WORLD TEST PASS')
    return 0


if __name__ == '__main__':
    sys.exit(main())
