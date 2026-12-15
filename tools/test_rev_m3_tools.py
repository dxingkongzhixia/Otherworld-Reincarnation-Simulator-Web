#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""M3 反汇编取证工具回归（ADR-0076）。

覆盖三个工具：
  - tools/il2cpp_slots.py     metadata usage 槽 → 方法/类型/字符串/FieldRVA 初始化数组
  - tools/unity_scene.py      level0 场景 → 层级 / 页面坐标 / 模板 / 文本 / 贴图
  - tools/rev_m3_evidence.py  一键重放 M3 原始证据（raw.md + summary.json）

输入缺省用本仓库的 `unpacked/` + `reverse/`；研究参考目录用
`--inputs D:\\dshWork\\isekai-rebirth-simulator` 或环境变量 `ISEKAI_REVERSE_INPUTS`。
缺输入/缺依赖时按 reverse 测试惯例打印显式 SKIP 并退出 0（不拖垮无逆向产物的环境）。

用法：
    python tools/test_rev_m3_tools.py
    python tools/test_rev_m3_tools.py --inputs D:\\dshWork\\isekai-rebirth-simulator
"""
from __future__ import print_function

import argparse
import importlib.util
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / 'tools'
TMP_DIR = ROOT / '_tmp' / 'reverse-kit' / 'test-m3-evidence'

EXPECTED_ABSORB = {
    # slot -> (name hint, expected floats)
    '0x15fc7f0': ('E68BC1B9', [8.8307095, 3.7198489, 0.9665705]),   # scale0
    '0x15fc7e8': ('11A4185C', [1.1929193, 0.4666509, 0.314725]),    # scale1
    '0x15fc7f8': ('F354B2CE', [0.1633822, 0.373456, 0.1079035]),    # scale2
}


def has_module(name):
    try:
        return importlib.util.find_spec(name) is not None
    except Exception:
        return False


def parse_args(argv):
    p = argparse.ArgumentParser(prog='test_rev_m3_tools.py')
    p.add_argument('--inputs', help='directory with unpacked/ + reverse/ (default: this repo, else ISEKAI_REVERSE_INPUTS)')
    return p.parse_args(argv)


def run_tool(args, expect_ok=True):
    env = dict(os.environ)
    env['PYTHONIOENCODING'] = 'utf-8'
    proc = subprocess.Popen([sys.executable] + args, cwd=str(ROOT), stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
    out, err = proc.communicate()
    text = out.decode('utf-8', 'replace')
    err_text = err.decode('utf-8', 'replace')
    if expect_ok and proc.returncode != 0:
        raise AssertionError('%s -> exit %d\nstdout: %s\nstderr: %s' % (' '.join(args), proc.returncode, text[-800:], err_text[-800:]))
    return proc.returncode, text, err_text


def find(nodes, name=None, path_end=None):
    for n in nodes:
        if name is not None and n['name'] == name:
            return n
        if path_end is not None and n['path'].endswith(path_end):
            return n
    return None


def approx(actual, expected, eps=1e-3):
    return actual is not None and abs(actual - expected) <= eps


def main(argv=None):
    args = parse_args(argv if argv is not None else sys.argv[1:])
    inputs = args.inputs or os.environ.get('ISEKAI_REVERSE_INPUTS')
    explicit = bool(inputs)
    base = Path(inputs) if inputs else ROOT
    if not base.is_absolute():
        base = (ROOT / base).resolve()

    need = [
        base / 'unpacked' / 'lib' / 'arm64-v8a' / 'libil2cpp.so',
        base / 'reverse' / 'script.json',
        base / 'reverse' / 'stringliteral.json',
        base / 'unpacked' / 'assets' / 'bin' / 'Data' / 'Managed' / 'Metadata' / 'global-metadata.dat',
        base / 'unpacked' / 'assets' / 'bin' / 'Data' / 'level0',
    ]
    if not (base / 'reverse' / 'game-types.cs').is_file() and not (base / 'reverse' / 'dump.cs').is_file():
        need.append(base / 'reverse' / 'game-types.cs')
    missing = [str(p) for p in need if not p.is_file()]
    if missing:
        msg = 'SKIP: reverse inputs not present (%s); pass --inputs <research dir with unpacked/+reverse/> or set ISEKAI_REVERSE_INPUTS' % (', '.join(missing[:3]))
        if explicit:
            print(msg)
            return 1
        print(msg)
        return 0
    deps = [d for d in ('elftools', 'capstone', 'UnityPy') if not has_module(d)]
    if deps:
        print('SKIP: missing reverse tool dependencies: %s (pip install pyelftools capstone UnityPy)' % ', '.join(deps))
        return 0

    research = ['--research', str(base)]
    print('inputs: %s' % base)

    # ---- 1) il2cpp_slots ---------------------------------------------------
    slots = ['0x15fb950', '0x15fc788', '0x15fc798', '0x15fc780', '0x15fbab0',
             '0x15fc7e0', '0x15fc800', '0x15fc808', '0x15fc810'] + list(EXPECTED_ABSORB)
    argv_slots = [str(TOOLS / 'il2cpp_slots.py')] + research
    for s in slots:
        argv_slots += ['--slot', s]
    code, out, err = run_tool(argv_slots + ['--json'])
    data = json.loads(out)
    assert data['ok'] is True
    by_slot = {entry['slot']: entry for entry in data['slots']}
    assert len(by_slot) == len(slots), 'every requested slot resolved'

    def item(slot, kind=None):
        for it in by_slot[slot]['addends']:
            if kind is None or it.get('kind') == kind:
                return it
        return None

    assert 'GetComponent<RectTransform>' in (item('0x15fb950', 'method') or {}).get('name', ''), 'rect component token'
    assert 'GetComponent<ExperienceBezierObj>' in (item('0x15fc788', 'method') or {}).get('name', ''), 'fly component token'
    assert 'GetComponent<AwardExpBezierObj>' in (item('0x15fc798', 'method') or {}).get('name', ''), 'award component token'
    assert 'absorb_anim>d__57' in (item('0x15fc780', 'type') or {}).get('name', ''), 'absorb iterator type'
    assert 'Vector3_TypeInfo' in (item('0x15fbab0', 'type') or {}).get('name', ''), 'Vector3 oneVector type'
    assert 'Transform[]_TypeInfo' in (item('0x15fc7e0', 'type') or {}).get('name', ''), 'Transform[] array type'
    assert (item('0x15fc810', 'string') or {}).get('value') == '1', 'channel string "1"'
    assert (item('0x15fc808', 'string') or {}).get('value') == '2', 'channel string "2"'
    assert (item('0x15fc800', 'string') or {}).get('value') == '3', 'channel string "3"'
    for slot, (hint, expected) in EXPECTED_ABSORB.items():
        it = item(slot, 'field')
        assert it and hint in it.get('name', ''), 'FieldRVA field for %s (%s)' % (slot, hint)
        init = it.get('initializer') or {}
        got = init.get('floats') or []
        assert len(got) == 3, '%s initializer should decode 3 floats: %r' % (slot, got)
        for a, e in zip(got, expected):
            assert approx(a, e, 1e-4), '%s initializer float %r != %r' % (slot, a, e)
    print('PASS il2cpp_slots: 9 slots + 3 FieldRVA arrays (absorb scale0/1/2)')

    # ---- 2) unity_scene ----------------------------------------------------
    code, out, err = run_tool([str(TOOLS / 'unity_scene.py')] + research + ['--root', 'SoulStrengthenPage', '--json'])
    scene = json.loads(out)
    assert scene['inputs']['canvas']['width'] == 1080 and scene['inputs']['canvas']['height'] == 1920, 'CanvasScaler 1080x1920'
    assert scene['inputs']['canvas']['source'] == 'CanvasScaler'
    nodes = scene['nodes']

    def node(name):
        n = find(nodes, name=name)
        assert n is not None, 'scene node not found: %s' % name
        return n

    def comp(n, kind):
        return [c for c in n['components'] if c['type'] == kind]

    fly_start = node('FlyStart')
    assert approx(fly_start['page']['cx'], 0) and approx(fly_start['page']['cy'], 703.5), 'FlyStart page center (0,703.5)'
    assert approx(node('FlyEnd')['page']['cy'], -526.5), 'FlyEnd page center (0,-526.5)'
    assert approx(node('FlyCurve')['page']['cx'], 0) and approx(node('FlyCurve')['page']['cy'], 0), 'FlyCurve at page center'
    absorb_point = node('AbsorbPoint')
    assert approx(absorb_point['page']['cx'], 12) and approx(absorb_point['page']['cy'], -361.5), 'AbsorbPoint (12,-361.5)'
    assert approx(absorb_point['page']['w'], 861) and approx(absorb_point['page']['h'], 337.5), 'AbsorbPoint 861x337.5'

    fly_template = node('FlyTemplate')
    assert fly_template['active'] is False, 'FlyTemplate starts inactive'
    fly_types = [c['type'] for c in fly_template['components']]
    assert 'ExperienceBezierObj' in fly_types and 'ExpBallTrail' in fly_types and 'Image' in fly_types, 'FlyTemplate components: %r' % fly_types
    fly_img = comp(fly_template, 'Image')[0]
    assert fly_img.get('sprite') == 'exp_ball', 'FlyTemplate sprite = exp_ball, got %r' % fly_img.get('sprite')

    absorb_template = node('AbsorbTemplate')
    assert absorb_template['active'] is False, 'AbsorbTemplate starts inactive'
    chan = [node(str(i)) for i in (1, 2, 3)]
    for c in chan:
        imgs = comp(c, 'Image')
        assert imgs and imgs[0].get('sprite') == 'absorb', 'channel %s sprite absorb' % c['name']
        assert imgs[0].get('color') and approx(imgs[0]['color'][3], 0, 1e-6), 'channel %s initial alpha 0' % c['name']

    texts = {t['path'].split('/')[-1] + '|' + str(t.get('text')): t for t in scene['tables']['texts']}
    all_texts = [t.get('text') for t in scene['tables']['texts']]
    for wanted in ('灵元：0', '可用属性点：0', '每天回复一点', '重置次数：1/1', '0/100'):
        assert wanted in all_texts, 'scene text missing: %s' % wanted
    unexp_text = [t for t in scene['tables']['texts'] if t.get('text') == '灵元：0'][0]
    assert unexp_text['fontSize'] == 42, '灵元 text size 42'
    used_text = [t for t in scene['tables']['texts'] if t.get('text') == '可用属性点：0'][0]
    assert used_text['color'] == [0, 0, 0, 1], '可用属性点 black text'
    award_white = node('AwardWhite')
    assert 'AwardExpBezierObj' in [c['type'] for c in award_white['components']], 'AwardWhite has AwardExpBezierObj'
    assert 'Button' in [c['type'] for c in award_white['components']], 'AwardWhite has Button'
    award_img = find(nodes, name='AwardImage')
    assert award_img and 'AwardPulse' in [c['type'] for c in award_img['components']], 'AwardImage has AwardPulse'
    assert comp(award_img, 'Image')[0].get('sprite') in ('Waward', 'Gaward'), 'AwardImage sprite Waward/Gaward'
    power = node('PowerButton')
    assert 'Button' in [c['type'] for c in power['components']] and comp(power, 'Image')[0].get('sprite') == 'Power', 'PowerButton'
    print('PASS unity_scene: 1080x1920 canvas, FlyStart/FlyEnd/FlyCurve/AbsorbPoint, FlyTemplate(exp_ball+trail), Absorb 3 channels, texts, AwardPulse')

    # ---- 3) rev_m3_evidence ------------------------------------------------
    if TMP_DIR.exists():
        shutil.rmtree(str(TMP_DIR), ignore_errors=True)
    code, out, err = run_tool([str(TOOLS / 'rev_m3_evidence.py')] + research + ['--out-dir', str(TMP_DIR)])
    assert 'M3 evidence rebuilt' in out, out[-400:]
    raw_md = TMP_DIR / 'raw.md'
    summary_json = TMP_DIR / 'summary.json'
    assert raw_md.is_file() and summary_json.is_file(), 'evidence outputs written'
    assert raw_md.stat().st_size > 50000, 'raw.md should contain the full disassembly (got %d bytes)' % raw_md.stat().st_size
    summary = json.loads(summary_json.read_text(encoding='utf-8'))
    labels = [s['label'] for s in summary['segments']]
    for needed in ('piecewise', 'play_absorb.entry', 'play_absorb.tail', 'absorb_anim.MoveNext',
                   'play_fly.part1', 'play_fly.part2', 'ExperienceBezierObj', 'ExpBallTrail',
                   'start_float', 'float_loop.MoveNext', 'float_step.MoveNext',
                   'AwardExpBezierObj', 'AwardPulse.Update', 'fix_award_label', 'upgrade_once'):
        assert needed in labels, 'evidence segment missing: %s' % needed
    assert all(s['instructions'] > 0 for s in summary['segments']), 'every segment has instructions'
    arr = summary['absorbArrays']
    assert len(arr) == 3, 'three FieldRVA arrays decoded'
    raw_text = raw_md.read_text(encoding='utf-8')
    for needle in ('SoulStrengthenController$$play_fly', 'absorb_anim>d__57$$MoveNext',
                   'ExperienceBezierObj$$Update', 'ExpBallTrail$$LateUpdate',
                   'AwardExpBezierObj$$random_curve', 'AwardPulse$$Update',
                   'AwardExpBezierObj$$Update'):
        assert needle in raw_text, 'raw.md missing method: %s' % needle
    assert any(k.startswith('FlyStart @') for k in summary['anchors']), 'FlyStart anchor recorded in summary'
    assert any(k.startswith('AbsorbPoint @') for k in summary['anchors']), 'AbsorbPoint anchor recorded in summary'
    assert summary['inputs']['so']['sha256'] and summary['inputs']['scene']['sha256'], 'input hashes recorded'
    print('PASS rev_m3_evidence: %d segments, %d bytes raw.md, hashes + absorb arrays + anchors recorded' % (
        len(summary['segments']), raw_md.stat().st_size))

    shutil.rmtree(str(TMP_DIR), ignore_errors=True)
    print('REV M3 TOOLS TEST PASS')
    return 0


if __name__ == '__main__':
    sys.exit(main())
