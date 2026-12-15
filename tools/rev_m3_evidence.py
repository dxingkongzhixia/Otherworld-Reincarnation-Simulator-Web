#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""一键重放 M3「吸收/飞行/浮动/经验雨球」反汇编证据（ADR-0076）。

把 `docs/REVERSE.md §14` 的结论背后那批原始证据重新生成到 `_tmp/`：

  1. metadata usage 槽解析（tools/il2cpp_slots.py）：组件类型、字符串 "1/2/3"、
     FieldRVA 初始化数组（absorb scale0/1/2 = 8.83../1.19../0.163..）；
  2. 场景事实（tools/unity_scene.py）：level0 里 SoulStrengthenPage 的锚点/模板/文案/贴图；
  3. `tools/a64dis.py` 的分段反汇编：play_absorb / absorb_anim / piecewise / play_fly /
     ExperienceBezierObj / ExpBallTrail / start_float / float_loop / float_step /
     AwardExpBezierObj / AwardPulse / fix_award_* / upgrade_once / OnEnable。

产出（默认 `_tmp/reverse-kit/m3-evidence/`）：
  - raw.md        人读报告：输入 hash、槽位/常量表、场景锚点表、逐方法原始反汇编
  - summary.json  机器可读：同样的结构化摘要

注意：`unpacked/`、`reverse/` 是 .gitignore 里的逆向产物，不随仓库分发；研究参考目录用
`--research <dir>` 指过去。结论在 REVERSE.md §14 / ADR-0076；仓库归档的审计附录副本在
`docs/reverse-evidence/m3-strengthen/`（用 `--out-dir docs/reverse-evidence/m3-strengthen` 重建），
默认输出仍写 `_tmp/reverse-kit/m3-evidence/`（临时、可随时清）。

用法：
    python tools/rev_m3_evidence.py --research D:\\dshWork\\isekai-rebirth-simulator
    python tools/rev_m3_evidence.py --research <dir> --out-dir _tmp\\m3-evidence

退出码：0 成功；2 缺输入；3 缺依赖；4 用法错误。
"""
from __future__ import print_function

import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / 'tools'
EXIT_OK = 0
EXIT_FAIL = 1
EXIT_BLOCKED = 2
EXIT_UNRESOLVED = 3
EXIT_USAGE = 4

if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

import il2cpp_slots  # noqa: E402
import unity_scene  # noqa: E402

# (label, a64dis method substring, limit, start-offset hex, note)
DISASM_SEGMENTS = [
    ('piecewise', 'piecewise', 24, 0, '0xA96D00..0xA96D5C；两段夹紧线性，无 BL 调用点'),
    ('play_absorb.entry', 'SoulStrengthenController$$play_absorb', 45, 0, '0xA96AE0..0xA96B80；AbsorbPoint/AbsorbTemplate 空值返回'),
    ('play_absorb.tail', 'SoulStrengthenController$$play_absorb', 51, 0xa4, '0xA96B84..0xA96C4C；Destroy 旧 fx、Instantiate 到 AbsorbPoint、StartCoroutine(absorb_anim)'),
    ('absorb_anim.MoveNext', 'absorb_anim>d__57$$MoveNext', 420, 0, '0xA9815C..0xA987A8；channels/scale*/alpha0/4.0s/销毁'),
    ('play_fly.part1', 'SoulStrengthenController$$play_fly', 65, 0, '0xA96D60..0xA96E60；FlyTemplate/FlyStart/FlyEnd 空值检查'),
    ('play_fly.part2', 'SoulStrengthenController$$play_fly', 147, 0x104, '0xA96E64..0xA970AC；坐标/Instantiate/ExperienceBezierObj/Destroy 1.2s'),
    ('play_fly.error', 'SoulStrengthenController$$play_fly', 2, 0x350, '0xA970B0；NRE 抛出桩'),
    ('ExperienceBezierObj', 'ExperienceBezierObj', 200, 0, 'Start/random_curve/Update/bezier/.ctor'),
    ('ExperienceBezierObj.Update.tail', 'ExperienceBezierObj$$Update', 12, 0xa8, 't>=1 → SetActive(false)'),
    ('ExpBallTrail', 'ExpBallTrail$$', 340, 0, 'Start/LateUpdate/OnDestroy/ctor/cctor；3 层拖尾 90/72/54、history[2+5i]'),
    ('start_float', 'SoulStrengthenController$$start_float', 140, 0, '0xA95F50..0xA9615C；四属性按钮 end/duration'),
    ('float_loop.MoveNext', 'float_loop>d__54$$MoveNext', 80, 0, '0xA98A48..0xA98B24；start→end→start 无限 ping-pong'),
    ('float_step.MoveNext', 'float_step>d__55$$MoveNext', 80, 0, '0xA98B70..0xA98C6C；线性 from+(to-from)*clamp01(elapsed/duration)'),
    ('AwardExpBezierObj', 'AwardExpBezierObj', 200, 0, 'Start/random_curve/Update/bezier/.ctor'),
    ('AwardExpBezierObj.Update.tail', 'AwardExpBezierObj$$Update', 20, 0xc8, 't>=1 → Destroy(gameObject)'),
    ('AwardPulse.Awake', 'AwardPulse$$Awake', 12, 0, '记录 base_scale'),
    ('AwardPulse.Update', 'AwardPulse$$Update', 36, 0, 'scale = base * (1 + 0.08*(0.5*sin(2πt/0.7)+0.5))'),
    ('fix_award_visuals', 'SoulStrengthenController$$fix_award_visuals', 62, 0, '隐藏 FlyTemplate/Text（本场景 no-op）；AwardWhite/Gold 标签修正'),
    ('fix_award_label', 'SoulStrengthenController$$fix_award_label', 125, 0, 'Text fontSize=42/黑/180x60/(0,15)'),
    ('upgrade_once', 'SoulStrengthenController$$upgrade_once', 100, 0, 'onPress==0 才 play_absorb；play_fly 每次'),
    ('OnEnable', 'SoulStrengthenController$$OnEnable', 58, 0, 'fix_award_visuals → start_float → render'),
]

SLOT_LIST = [
    '0x15fb950',  # GetComponent<RectTransform>()
    '0x15fc788',  # GetComponent<ExperienceBezierObj>()
    '0x15fc798',  # GetComponent<AwardExpBezierObj>()
    '0x15fc780',  # <absorb_anim>d__57 TypeInfo
    '0x15fc790',  # <>c__DisplayClass62_0 TypeInfo
    '0x15fbab0',  # Vector3_TypeInfo (oneVector at static+0xC)
    '0x15fc0e8',  # float[] TypeInfo
    '0x15fc7e0',  # Transform[] TypeInfo
    '0x15fc7e8',  # Field$11A4... (= scale1)
    '0x15fc7f0',  # Field$E68B... (= scale0)
    '0x15fc7f8',  # Field$F354... (= scale2)
    '0x15fc800',  # "3"
    '0x15fc808',  # "2"
    '0x15fc810',  # "1"
    '0x15fc7a0',  # <spawn_award>b__0 method
    '0x15fc7a8',  # Queue<int>.Enqueue
    '0x15fc7b0',  # "left="
    '0x15fc7b8',  # "SOUL_AWARD_COLLECT exp="
]

ANCHOR_NAMES = [
    'FlyStart', 'FlyEnd', 'FlyCurve', 'AbsorbPoint', 'AbsorbTemplate',
    '1', '2', '3', 'FlyTemplate', 'Award', 'CurvePosition', 'StartPositionLift',
    'StartPositionRight', 'EndPositionLift', 'EndPositionRight', 'AwardWhite',
    'AwardGold', 'UpgradeExpBtn', 'ResetExperience', 'PowerButton', 'WisdomButton',
    'PhysiqueButton', 'FamilyButton',
]


def sha256_file(path):
    h = hashlib.sha256()
    with open(str(path), 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def parse_args(argv):
    parser = argparse.ArgumentParser(
        prog='rev_m3_evidence.py',
        description='Rebuild the raw M3 (absorb/fly/float/award) reverse-engineering evidence into _tmp.',
        epilog='exit codes: 0 ok, 2 blocked (missing inputs), 3 unresolved (missing deps), 4 usage',
    )
    parser.add_argument('--research', help='research reference root (unpacked/ + reverse/); default: this repo')
    parser.add_argument('--so', help='libil2cpp.so override')
    parser.add_argument('--script', help='script.json override')
    parser.add_argument('--stringliteral', help='stringliteral.json override')
    parser.add_argument('--metadata', help='global-metadata.dat override')
    parser.add_argument('--fields-doc', dest='fields_doc', help='game-types.cs override')
    parser.add_argument('--data-dir', dest='data_dir', help='Unity Data dir override')
    parser.add_argument('--out-dir', dest='out_dir', default=str(ROOT / '_tmp' / 'reverse-kit' / 'm3-evidence'),
                        help='output dir (default _tmp/reverse-kit/m3-evidence; must not be under source/)')
    return parser.parse_args(argv)


def run_a64dis(so, script, method, limit, offset):
    exe = sys.executable
    cmd = [exe, str(TOOLS / 'a64dis.py'), str(so), str(script), method, str(limit), format(int(offset), 'x')]
    env = dict(os.environ)
    env['PYTHONIOENCODING'] = 'utf-8'
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
    out, err = proc.communicate()
    text = out.decode('utf-8', 'replace')
    err_text = err.decode('utf-8', 'replace')
    if proc.returncode != 0:
        raise RuntimeError('a64dis failed (%d) for %s: %s' % (proc.returncode, method, err_text.strip()))
    if not text.strip() or '没有匹配的方法' in text:
        raise LookupError('a64dis matched no method for %r' % method)
    if '  00' not in text:
        raise LookupError('a64dis produced no instructions for %r' % method)
    return text.rstrip() + '\n'


def build(argv=None):
    args = parse_args(argv if argv is not None else sys.argv[1:])
    research = Path(args.research) if args.research else ROOT
    base = il2cpp_slots._research_paths(str(research))
    overrides = {
        'so': args.so, 'script': args.script, 'stringliteral': args.stringliteral,
        'metadata': args.metadata, 'fields_doc': args.fields_doc,
    }
    for k, v in overrides.items():
        if v:
            base[k] = Path(v)
    data_dir = Path(args.data_dir) if args.data_dir else (research / 'unpacked' / 'assets' / 'bin' / 'Data')

    missing = [str(base[k]) for k in ('so', 'script') if not Path(str(base[k])).is_file()]
    if not data_dir.is_dir():
        missing.append(str(data_dir))
    if missing:
        return EXIT_BLOCKED, {'ok': False, 'status': 'blocked', 'missingInputs': missing,
                              'hint': 'pass --research <dir with unpacked/ and reverse/> or explicit --so/--script/--data-dir'}

    out_dir = Path(args.out_dir)
    try:
        rel = out_dir.resolve().relative_to(ROOT.resolve())
        if rel.parts and rel.parts[0] == 'source':
            return EXIT_USAGE, {'ok': False, 'status': 'usage', 'error': 'refusing to write under source/: %s' % out_dir}
    except ValueError:
        pass  # outside repo is allowed for ad-hoc output; caller owns the path

    # 1) slots + FieldRVA arrays
    try:
        relocs, _ = il2cpp_slots.load_elf_relocations(base['so'])
    except RuntimeError as exc:
        return EXIT_UNRESOLVED, {'ok': False, 'status': 'unresolved', 'error': str(exc)}
    meta, metam = il2cpp_slots.load_metadata_tables(base['script'])
    strings = il2cpp_slots.load_strings(base['stringliteral'])
    field_offsets = il2cpp_slots.load_field_offsets(base['fields_doc'])
    metadata_bytes = il2cpp_slots.load_metadata_bytes(base['metadata'])
    slots = il2cpp_slots.resolve_slots(SLOT_LIST, relocs, meta, metam, strings, field_offsets, metadata_bytes)
    arrays = {}
    for entry in slots:
        for item in entry['addends']:
            if item.get('kind') == 'field' and item.get('initializer'):
                arrays[item['name'].rsplit('.', 1)[-1]] = item['initializer']

    # 2) scene facts
    try:
        scene = unity_scene.extract(data_dir, scene_name='level0', root='SoulStrengthenPage', max_depth=8)
    except RuntimeError as exc:
        return EXIT_UNRESOLVED, {'ok': False, 'status': 'unresolved', 'error': str(exc)}
    except (FileNotFoundError, LookupError) as exc:
        return EXIT_BLOCKED, {'ok': False, 'status': 'blocked', 'error': str(exc)}
    anchors = {}
    for node in scene['nodes']:
        if node['name'] in ANCHOR_NAMES:
            key = node['path'].split('/', 2)[-1] if node['path'].startswith('SoulStrengthenPage/') else node['path']
            anchors[node['name'] + ' @ ' + node['path']] = {
                'go': node['go'], 'active': node['active'], 'page': node.get('page'),
                'css': node.get('css'), 'components': node['components'],
            }

    # 3) raw disassembly
    raw_sections = []
    try:
        for label, method, limit, offset, note in DISASM_SEGMENTS:
            text = run_a64dis(base['so'], base['script'], method, limit, offset)
            raw_sections.append({'label': label, 'method': method, 'limit': limit,
                                 'offset': hex(offset), 'note': note, 'text': text})
    except RuntimeError as exc:
        return EXIT_UNRESOLVED, {'ok': False, 'status': 'unresolved', 'error': str(exc)}
    except LookupError as exc:
        return EXIT_FAIL, {'ok': False, 'status': 'fail', 'error': str(exc)}

    inputs = {
        'research': str(research),
        'so': {'path': str(base['so']), 'sha256': sha256_file(base['so'])},
        'script': {'path': str(base['script']), 'sha256': sha256_file(base['script'])},
        'stringliteral': ({'path': str(base['stringliteral']), 'sha256': sha256_file(base['stringliteral'])}
                          if Path(str(base['stringliteral'])).is_file() else None),
        'metadata': ({'path': str(base['metadata']), 'sha256': sha256_file(base['metadata'])}
                     if Path(str(base['metadata'])).is_file() else None),
        'fieldsDoc': ({'path': str(base['fields_doc']), 'sha256': sha256_file(base['fields_doc'])}
                      if base['fields_doc'] and Path(str(base['fields_doc'])).is_file() else None),
        'dataDir': str(data_dir),
        'scene': {'path': str(data_dir / 'level0'), 'sha256': scene['inputs']['sceneSha256']},
    }
    summary = {
        'format': 'isekai-m3-evidence',
        'version': 1,
        'ok': True,
        'inputs': inputs,
        'canvas': scene['inputs']['canvas'],
        'slots': slots,
        'absorbArrays': arrays,
        'anchors': anchors,
        'sceneNodes': len(scene['nodes']),
        'sceneTexts': scene['tables']['texts'],
        'segments': [{'label': s['label'], 'method': s['method'], 'limit': s['limit'],
                      'offset': s['offset'], 'note': s['note'],
                      'instructions': sum(1 for line in s['text'].splitlines() if line.startswith('  00'))}
                     for s in raw_sections],
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    md = []
    md.append('# M3 raw evidence (absorb / fly / float / award) — generated')
    md.append('')
    md.append('> 由 `tools/rev_m3_evidence.py` 从研究参考目录生成（输入路径与 sha256 见下），可随时重放。')
    md.append('> 本文件是 M3 结论的审计附录：`source/`、`unpacked/`、`reverse/`、`assets/` 等原始逆向产物')
    md.append('> 不入库（见 `AGENTS.md` / `.gitignore`），这里只保留本次分析读到的指令/常量/场景锚点。')
    md.append('> 结论与取舍见 `docs/REVERSE.md §14`、`docs/decisions/ADR-0076-m3-absorb-fly-float-award-fx.md`（ADR-0076）。')
    md.append('')
    md.append('## Inputs')
    md.append('')
    for k in ('so', 'script', 'stringliteral', 'metadata', 'fieldsDoc', 'scene'):
        item = inputs.get(k)
        if item:
            md.append('- %s: `%s` sha256 `%s`' % (k, item['path'], item['sha256']))
    md.append('- dataDir: `%s`' % inputs['dataDir'])
    md.append('')
    md.append('## 1. Metadata usage slots / FieldRVA arrays')
    md.append('')
    md.append('| slot | kind | target | initializer |')
    md.append('|---|---|---|---|')
    for entry in slots:
        for item in entry['addends']:
            target = item.get('name') or item.get('value') or '?'
            init = item.get('initializer')
            init_s = ''
            if init:
                init_s = 'floats=%s' % (init['floats'],)
            md.append('| %s | %s | `%s` | %s |' % (entry['slot'], item.get('kind'), str(target).replace('|', '\\|'), init_s))
    md.append('')
    md.append('## 2. Scene anchors (`level0`, root `SoulStrengthenPage`)')
    md.append('')
    md.append('- canvas: %g×%g (%s)' % (scene['inputs']['canvas']['width'], scene['inputs']['canvas']['height'], scene['inputs']['canvas']['source']))
    md.append('')
    md.append('| object | path | active | center (page) | size | css (left%, top%) | components |')
    md.append('|---|---|---|---|---|---|---|')
    for key, a in anchors.items():
        name = key.split(' @ ')[0]
        page = a.get('page') or {}
        css = a.get('css') or {}
        comps = []
        for c in a.get('components', []):
            t = c['type']
            if t == 'Image':
                comps.append('Image(%s, alpha=%s)' % (c.get('sprite') or 'none',
                                                       (c.get('color') or [None, None, None, None])[3]))
            elif t == 'Text':
                comps.append('Text(%r)' % c.get('text'))
            elif t != 'RectTransform':
                comps.append(t)
        md.append('| %s | `%s` | %s | (%g, %g) | %g×%g | (%.2f%%, %.2f%%) | %s |' % (
            name, key.split(' @ ')[-1], 'yes' if a.get('active') else 'no',
            page.get('cx', 0), page.get('cy', 0), page.get('w', 0), page.get('h', 0),
            css.get('leftPct', 0), css.get('topPct', 0), ', '.join(comps)))
    md.append('')
    md.append('## 3. Raw disassembly (a64dis)')
    md.append('')
    for seg in raw_sections:
        md.append('### %s — `%s` (limit=%d, offset=%s)' % (seg['label'], seg['method'], seg['limit'], seg['offset']))
        md.append('')
        md.append('> %s' % seg['note'])
        md.append('')
        md.append('```text')
        md.append(seg['text'].rstrip())
        md.append('```')
        md.append('')

    (out_dir / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding='utf-8')
    (out_dir / 'raw.md').write_text('\n'.join(md) + '\n', encoding='utf-8')
    return EXIT_OK, {'ok': True, 'status': 'ok',
                     'outDir': str(out_dir),
                     'rawMd': str(out_dir / 'raw.md'),
                     'summaryJson': str(out_dir / 'summary.json'),
                     'segments': len(raw_sections),
                     'slots': len(slots),
                     'rawBytes': (out_dir / 'raw.md').stat().st_size,
                     'absorbArrays': arrays,
                     'anchors': list(anchors.keys())}


def main(argv=None):
    code, payload = build(argv)
    if code == EXIT_OK:
        print('M3 evidence rebuilt: %s' % payload['outDir'])
        print('  raw.md: %d bytes, %d disassembly segments, %d slots' % (
            payload['rawBytes'], payload['segments'], payload['slots']))
        for name, init in payload.get('absorbArrays', {}).items():
            print('  %s = %s' % (name[:12] + '…', init['floats']))
        print('  anchors: %s' % ', '.join(payload.get('anchors', [])[:8]) + (' …' if len(payload.get('anchors', [])) > 8 else ''))
        return EXIT_OK
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return code


if __name__ == '__main__':
    sys.exit(main())
