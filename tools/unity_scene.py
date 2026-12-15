#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""从 Unity 序列化场景（level0）提取 UI 层级 / RectTransform / 模板 / 文案 / 贴图（ADR-0076）。

背景：`tools/unity_export.py` 只导出 Texture2D / AudioClip / TextAsset；M4 需要的
「某个页面里有哪些对象、各自在哪个位置、挂了什么脚本/图片/文字」此前只能靠猜。
本工具读取 `unpacked/assets/bin/Data/level0`（以及 globalgamemanagers.assets、
sharedassets0.assets），输出：

  - CanvasScaler 参考分辨率（默认 1080×1920；读不到时用 --canvas 覆盖）；
  - 以 Canvas 中心为原点的页面坐标（x∈[-W/2,W/2]，y∈[-H/2,H/2]，y 向上）与 CSS
    `left% / top%`（top% 从屏幕顶向下）；
  - 每个 GameObject 的 RectTransform anchors/anchoredPosition/sizeDelta/pivot/scale；
  - 组件：`Mono:Image(sprite=..., color=[r,g,b,a])`、`Mono:Text("...", size=.., color=..)`、
    自定义脚本名（ExperienceBezierObj / ExpBallTrail / SoulStrengthenController / ...）；
  - 子树文本、图片、脚本汇总表。

实现要点（可复用）：
  - 研究目录里的 `sharedassets0.assets` / `globalgamemanagers.assets` 是 `.split*` 分片；
    本工具在 `_tmp/reverse-kit/scene-cache/` 重新拼接后再交给 UnityPy（不写 source/reverse）。
  - IL2CPP 场景没有 typetree，UnityPy 无法直接 read MonoBehaviour；这里按原始序列化字节
    读 `m_GameObject`(offset 4) / `m_Script`(offset 20) 并映射 MonoScript 类名；
    Image/Text 字段偏移按本作 Unity 2022.3 的布局（见下方常量）。
  - 依赖系统 Python 的 UnityPy；Python 3.8 下先给 functools 补 cache 再 import。

用法：
    python tools/unity_scene.py --research <研究目录> --root SoulStrengthenPage
    python tools/unity_scene.py --research <研究目录> --root 67 --json
    python tools/unity_scene.py --data-dir <Data 目录> --root Title --out _tmp/scene.md

退出码：0 成功；2 缺输入；3 缺依赖（UnityPy）；4 用法错误。
"""
from __future__ import print_function

import argparse
import functools
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXIT_OK = 0
EXIT_FAIL = 1
EXIT_BLOCKED = 2
EXIT_UNRESOLVED = 3
EXIT_USAGE = 4

# Unity 2022.3 MonoBehaviour 序列化偏移（本作 level0 实测；换版本要重新核对）：
#   header: m_GameObject.fileID(0) / pathID(4), m_Enabled(12), m_Script.fileID(16)/pathID(20), m_Name(28)
#   Image: m_Color(44, 4f), m_Sprite(88: fileID int32, pathID int64 at 92)
#   Text:  m_Color(44, 4f), m_FontSize(100 int32), m_Text(144 length int32, 148 UTF-8)
MB_GAME_OBJECT_PATH = 4
MB_SCRIPT_PATH = 20
IMAGE_COLOR = 44
IMAGE_SPRITE = 88
TEXT_COLOR = 44
TEXT_FONT_SIZE = 100
TEXT_STRING = 144


def _patch_cache():
    if not hasattr(functools, 'cache'):
        functools.cache = functools.lru_cache(maxsize=None)


def _import_unitypy():
    _patch_cache()
    try:
        import UnityPy
    except Exception as exc:
        raise RuntimeError('UnityPy is required: %s (pip install UnityPy; use Python 3.8 with the functools.cache shim)' % exc)
    return UnityPy


def sha256_file(path):
    import hashlib
    h = hashlib.sha256()
    with open(str(path), 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def parse_args(argv):
    parser = argparse.ArgumentParser(
        prog='unity_scene.py',
        description='Extract Unity scene hierarchy/RectTransform/text/sprite facts from level0.',
        epilog='exit codes: 0 ok, 2 blocked (missing inputs), 3 unresolved (missing UnityPy), 4 usage',
    )
    parser.add_argument('--research', help='research reference root (contains unpacked/assets/bin/Data); default: this repo')
    parser.add_argument('--data-dir', dest='data_dir',
                        help='Unity Data dir (default: <research>/unpacked/assets/bin/Data)')
    parser.add_argument('--scene', default='level0', help='scene file name in Data dir (default level0)')
    parser.add_argument('--root', help='GameObject name or numeric path id to start from; '
                                      'default: all children of Canvas')
    parser.add_argument('--max-depth', dest='max_depth', type=int, default=8, help='tree depth below root (default 8)')
    parser.add_argument('--canvas', default=None, help='canvas size WxH override, e.g. 1080x1920')
    parser.add_argument('--cache-dir', dest='cache_dir', default=str(ROOT / '_tmp' / 'reverse-kit' / 'scene-cache'),
                        help='where .split* chunks are reassembled (default _tmp/reverse-kit/scene-cache)')
    parser.add_argument('--json', action='store_true', help='JSON output (default markdown)')
    parser.add_argument('--out', help='write output to this file instead of stdout (must not be under source/)')
    return parser.parse_args(argv)


def _safe_name(name):
    return re.sub(r'[^0-9A-Za-z._-]', '_', str(name or 'unnamed'))


def materialize(base_path, cache_dir):
    """If <base> is split into <base>.splitN chunks, reassemble into cache_dir; else return base."""
    base = Path(str(base_path))
    if base.is_file():
        return base
    chunks = sorted(base.parent.glob(base.name + '.split*'),
                    key=lambda p: int(re.search(r'split(\d+)$', p.name).group(1)) if re.search(r'split(\d+)$', p.name) else 0)
    if not chunks:
        return None
    cache = Path(str(cache_dir))
    cache.mkdir(parents=True, exist_ok=True)
    target = cache / base.name
    if not target.is_file() or target.stat().st_size != sum(c.stat().st_size for c in chunks):
        with open(str(target), 'wb') as out:
            for chunk in chunks:
                with open(str(chunk), 'rb') as fh:
                    while True:
                        buf = fh.read(1 << 20)
                        if not buf:
                            break
                        out.write(buf)
    return target


def load_scripts(assets_path):
    UnityPy = _import_unitypy()
    env = UnityPy.load(str(assets_path))
    out = {}
    for obj in env.objects:
        if obj.type.name == 'MonoScript':
            try:
                data = obj.read()
                out[int(obj.path_id)] = getattr(data, 'm_ClassName', '') or ('?%d' % obj.path_id)
            except Exception:
                out[int(obj.path_id)] = '?%d' % obj.path_id
    return out


def load_sprites(assets_path):
    UnityPy = _import_unitypy()
    env = UnityPy.load(str(assets_path))
    out = {}
    for obj in env.objects:
        if obj.type.name in ('Sprite', 'Font'):
            try:
                data = obj.read()
                out[int(obj.path_id)] = {'type': obj.type.name, 'name': getattr(data, 'm_Name', '') or ('?%d' % obj.path_id)}
            except Exception:
                out[int(obj.path_id)] = {'type': obj.type.name, 'name': '?%d' % obj.path_id}
    return out


def read_canvas_scaler(env, scripts, objects):
    """CanvasScaler.m_ReferenceResolution at raw offsets 44/48 (float) for this Unity version."""
    for obj in env.objects:
        if obj.type.name != 'MonoBehaviour':
            continue
        raw = obj.get_raw_data()
        if len(raw) < 28:
            continue
        sid = _read_i64(raw, MB_SCRIPT_PATH)
        if scripts.get(sid) != 'CanvasScaler':
            continue
        if len(raw) >= 52:
            rx = _read_f32(raw, 44)
            ry = _read_f32(raw, 48)
            if 320 <= rx <= 10000 and 320 <= ry <= 10000:
                return (round(rx, 2), round(ry, 2), 'CanvasScaler')
    return None


def _read_i64(raw, off):
    if len(raw) < off + 8:
        return 0
    return int.from_bytes(raw[off:off + 8], 'little', signed=True)


def _read_i32(raw, off):
    if len(raw) < off + 4:
        return 0
    return int.from_bytes(raw[off:off + 4], 'little', signed=True)


def _read_f32(raw, off):
    import struct
    if len(raw) < off + 4:
        return 0.0
    return struct.unpack_from('<f', raw, off)[0]


def _read_color(raw, off):
    import struct
    if len(raw) < off + 16:
        return None
    return [round(x, 4) for x in struct.unpack_from('<4f', raw, off)]


def _read_text(raw):
    if len(raw) < TEXT_STRING + 4:
        return None
    n = _read_i32(raw, TEXT_STRING)
    if n < 0 or n > 4096 or len(raw) < TEXT_STRING + 4 + n:
        return None
    try:
        return raw[TEXT_STRING + 4:TEXT_STRING + 4 + n].decode('utf-8')
    except Exception:
        return None


def load_scene(scene_path, scripts_assets, sprites_assets):
    UnityPy = _import_unitypy()
    env = UnityPy.load(str(scene_path))
    scripts = load_scripts(scripts_assets) if scripts_assets else {}
    sprites = load_sprites(sprites_assets) if sprites_assets else {}

    go = {}
    tr = {}
    tr_to_go = {}
    go_to_tr = {}
    comps = {}
    obj_type = {}
    for obj in env.objects:
        obj_type[int(obj.path_id)] = obj.type.name

    for obj in env.objects:
        pid = int(obj.path_id)
        raw = obj.get_raw_data()
        if obj.type.name == 'GameObject':
            try:
                data = obj.read()
                go[pid] = {'name': getattr(data, 'm_Name', '') or ('go%d' % pid),
                           'active': bool(getattr(data, 'm_IsActive', True)),
                           'componentPids': [int(c.component.path_id) for c in getattr(data, 'm_Component', [])]}
            except Exception:
                continue
        elif obj.type.name in ('RectTransform', 'Transform'):
            try:
                data = obj.read()
            except Exception:
                continue
            gid = _read_i64(raw, MB_GAME_OBJECT_PATH)
            tr[pid] = data
            tr_to_go[pid] = gid
            go_to_tr[gid] = pid
        elif obj.type.name == 'MonoBehaviour':
            gid = _read_i64(raw, MB_GAME_OBJECT_PATH)
            sid = _read_i64(raw, MB_SCRIPT_PATH)
            comps.setdefault(gid, {})[pid] = {'kind': 'Mono', 'script': scripts.get(sid, '?script%d' % sid), 'raw': raw, 'sid': sid}
        elif obj.type.name in ('CanvasRenderer', 'Canvas'):
            gid = _read_i64(raw, MB_GAME_OBJECT_PATH)
            comps.setdefault(gid, {})[pid] = {'kind': obj.type.name, 'raw': raw}

    # RectTransform metadata + components
    for pid, data in tr.items():
        gid = tr_to_go[pid]
        comps.setdefault(gid, {})[pid] = {'kind': 'RectTransform' if data.__class__.__name__ == 'RectTransform' else 'Transform',
                                           'data': data}

    # parent / child map (by game object id)
    parent = {}
    children = {}
    for gid, tid in go_to_tr.items():
        data = tr[tid]
        father = getattr(data, 'm_Father', None)
        fid = int(father.path_id) if father is not None else 0
        pg = tr_to_go.get(fid)
        if pg is not None and pg in go:
            parent[gid] = pg
    for gid, tid in go_to_tr.items():
        data = tr[tid]
        ordered = []
        for c in getattr(data, 'm_Children', []):
            cg = tr_to_go.get(int(c.path_id))
            if cg is not None and cg in go and cg not in ordered:
                ordered.append(cg)
        if ordered:
            children[gid] = ordered
    # fallback: a child whose parent points here but is missing from m_Children
    for gid, pg in parent.items():
        if gid not in children.get(pg, []):
            children.setdefault(pg, []).append(gid)

    canvas_gid = None
    for gid, info in go.items():
        if info['name'] == 'Canvas':
            canvas_gid = gid
            break
    if canvas_gid is None:
        for gid in go:
            tid = go_to_tr.get(gid)
            if tid is not None and int(getattr(tr[tid], 'm_Father', None).path_id if getattr(tr[tid], 'm_Father', None) is not None else 0) == 0:
                canvas_gid = gid
                break
    return {
        'env': env, 'go': go, 'tr': tr, 'tr_to_go': tr_to_go, 'go_to_tr': go_to_tr,
        'comps': comps, 'parent': parent, 'children': children, 'obj_type': obj_type,
        'scripts': scripts, 'sprites': sprites, 'canvas_gid': canvas_gid,
    }


def component_infos(scene, gid):
    out = []
    info = scene['go'].get(gid, {})
    pids = info.get('componentPids') or []
    comps = scene['comps'].get(gid, {})
    ordered = [p for p in pids if p in comps] + [p for p in comps if p not in pids]
    for pid in ordered:
        c = comps[pid]
        if c['kind'] == 'Mono':
            script = c['script']
            raw = c['raw']
            if script == 'Image':
                fid = _read_i32(raw, IMAGE_SPRITE)
                sp = int.from_bytes(raw[IMAGE_SPRITE + 4:IMAGE_SPRITE + 12], 'little', signed=True) if len(raw) >= IMAGE_SPRITE + 12 else 0
                sname = scene['sprites'].get(sp, {}).get('name') if (fid and sp) else None
                out.append({'type': 'Image', 'sprite': sname or (('#%d' % sp) if sp else None),
                            'spriteId': sp or None, 'color': _read_color(raw, IMAGE_COLOR)})
            elif script == 'Text':
                out.append({'type': 'Text', 'text': _read_text(raw),
                            'fontSize': _read_i32(raw, TEXT_FONT_SIZE) if len(raw) >= TEXT_FONT_SIZE + 4 else None,
                            'color': _read_color(raw, TEXT_COLOR)})
            else:
                out.append({'type': script})
        elif c['kind'] == 'RectTransform':
            out.append({'type': 'RectTransform'})
        elif c['kind'] in ('CanvasRenderer', 'Canvas', 'Transform'):
            continue
        else:
            out.append({'type': c['kind']})
    return out


def compute_rects(scene, canvas_w, canvas_h):
    """Page-local rects (origin page center, y up) for every GameObject reachable from Canvas."""
    rects = {}
    tr = scene['tr']
    go_to_tr = scene['go_to_tr']
    children = scene['children']

    def apply_node(gid, xmin, ymin, xmax, ymax):
        tid = go_to_tr.get(gid)
        if tid is None:
            return (xmin, ymin, xmax, ymax)
        d = tr[tid]
        amin = getattr(d, 'm_AnchorMin', None)
        amax = getattr(d, 'm_AnchorMax', None)
        piv = getattr(d, 'm_Pivot', None)
        pos = getattr(d, 'm_AnchoredPosition', None)
        sd = getattr(d, 'm_SizeDelta', None)
        if amin is None or amax is None or piv is None or pos is None or sd is None:
            return (xmin, ymin, xmax, ymax)
        pw = xmax - xmin
        ph = ymax - ymin
        w = (amax.x - amin.x) * pw + sd.x
        h = (amax.y - amin.y) * ph + sd.y
        px = xmin + amin.x * pw + (amax.x - amin.x) * pw * piv.x + pos.x
        py = ymin + amin.y * ph + (amax.y - amin.y) * ph * piv.y + pos.y
        return (px - piv.x * w, py - piv.y * h, px - piv.x * w + w, py - piv.y * h + h)

    def walk(gid, parent_rect, depth):
        if depth > 40:
            return
        r = apply_node(gid, *parent_rect)
        rects[gid] = r
        for c in children.get(gid, []):
            walk(c, r, depth + 1)

    canvas_gid = scene['canvas_gid']
    if canvas_gid is None:
        return rects
    canvas_rect = (-canvas_w / 2.0, -canvas_h / 2.0, canvas_w / 2.0, canvas_h / 2.0)
    rects[canvas_gid] = canvas_rect
    for c in children.get(canvas_gid, []):
        walk(c, canvas_rect, 1)
    return rects


def find_root(scene, root):
    if root is None:
        return None
    s = str(root)
    try:
        gid = int(s)
        if gid in scene['go']:
            return gid
    except ValueError:
        pass
    for gid, info in scene['go'].items():
        if info['name'] == s:
            return gid
    return None


def node_path(scene, gid):
    parts = []
    cur = gid
    guard = 0
    while cur is not None and cur in scene['go'] and guard < 64:
        parts.append(scene['go'][cur]['name'])
        cur = scene['parent'].get(cur)
        guard += 1
    return '/'.join(reversed(parts))


def extract(data_dir, scene_name='level0', root=None, max_depth=8, canvas=None, cache_dir=None):
    data_dir = Path(str(data_dir))
    if not data_dir.is_dir():
        raise FileNotFoundError('data dir not found: %s' % data_dir)
    cache_dir = cache_dir or str(ROOT / '_tmp' / 'reverse-kit' / 'scene-cache')
    scene_file = materialize(data_dir / scene_name, cache_dir)
    if scene_file is None:
        raise FileNotFoundError('scene not found: %s' % (data_dir / scene_name))
    ggm = materialize(data_dir / 'globalgamemanagers.assets', cache_dir)
    shared = materialize(data_dir / 'sharedassets0.assets', cache_dir)
    scene = load_scene(scene_file, ggm, shared)
    UnityPy = _import_unitypy()

    canvas_info = canvas
    source = 'argument'
    if canvas_info is None:
        cs = read_canvas_scaler(scene['env'], scene['scripts'], {})
        if cs:
            canvas_info = (cs[0], cs[1])
            source = cs[2]
        else:
            canvas_info = (1080, 1700)
            source = 'default'
    canvas_w, canvas_h = float(canvas_info[0]), float(canvas_info[1])
    rects = compute_rects(scene, canvas_w, canvas_h)

    if root is None:
        start = scene['canvas_gid']
        root_gid = None
    else:
        root_gid = find_root(scene, root)
        if root_gid is None:
            raise LookupError('root not found: %r' % (root,))
        # if root is Canvas itself, keep root_gid as canvas
        start = root_gid

    nodes = []

    def emit(gid, depth):
        r = rects.get(gid)
        info = scene['go'].get(gid, {'name': '?', 'active': True})
        item = {
            'path': node_path(scene, gid),
            'name': info['name'],
            'go': gid,
            'active': info.get('active', True),
            'depth': depth,
            'components': component_infos(scene, gid),
            'children': [],
        }
        if r:
            xmin, ymin, xmax, ymax = r
            cx = (xmin + xmax) / 2.0
            cy = (ymin + ymax) / 2.0
            item['page'] = {
                'xmin': round(xmin, 2), 'ymin': round(ymin, 2),
                'xmax': round(xmax, 2), 'ymax': round(ymax, 2),
                'w': round(xmax - xmin, 2), 'h': round(ymax - ymin, 2),
                'cx': round(cx, 2), 'cy': round(cy, 2),
            }
            item['css'] = {
                'leftPct': round((cx + canvas_w / 2.0) / canvas_w * 100.0, 2),
                'topPct': round((canvas_h / 2.0 - cy) / canvas_h * 100.0, 2),
            }
        tid = scene['go_to_tr'].get(gid)
        if tid is not None:
            d = scene['tr'][tid]
            amin = getattr(d, 'm_AnchorMin', None)
            amax = getattr(d, 'm_AnchorMax', None)
            piv = getattr(d, 'm_Pivot', None)
            pos = getattr(d, 'm_AnchoredPosition', None)
            sd = getattr(d, 'm_SizeDelta', None)
            ls = getattr(d, 'm_LocalScale', None)
            if amin is not None and amax is not None and piv is not None and pos is not None and sd is not None:
                item['rect'] = {
                    'anchorMin': [round(amin.x, 4), round(amin.y, 4)],
                    'anchorMax': [round(amax.x, 4), round(amax.y, 4)],
                    'pivot': [round(piv.x, 4), round(piv.y, 4)],
                    'anchoredPosition': [round(pos.x, 2), round(pos.y, 2)],
                    'sizeDelta': [round(sd.x, 2), round(sd.y, 2)],
                    'localScale': [round(ls.x, 4), round(ls.y, 4), round(ls.z, 4)] if ls is not None else None,
                }
        nodes.append(item)
        if depth < max_depth:
            for c in scene['children'].get(gid, []):
                emit(c, depth + 1)

    if start is not None:
        emit(start, 0)
        # For root=None (all Canvas children), skip the Canvas node itself
        if root is None and nodes and nodes[0]['name'] == 'Canvas':
            nodes = nodes[1:]
            # re-parent depth so Canvas children are depth 0
            for n in nodes:
                n['depth'] = max(0, n['depth'] - 1)

    scripts_used = []
    images = []
    texts = []
    for n in nodes:
        for c in n['components']:
            if c['type'] == 'Image':
                images.append({'path': n['path'], 'sprite': c.get('sprite'), 'color': c.get('color')})
            elif c['type'] == 'Text':
                texts.append({'path': n['path'], 'text': c.get('text'), 'fontSize': c.get('fontSize'), 'color': c.get('color')})
            elif c['type'] not in ('RectTransform',):
                scripts_used.append({'path': n['path'], 'type': c['type']})

    return {
        'format': 'isekai-unity-scene',
        'version': 1,
        'ok': True,
        'inputs': {
            'dataDir': str(data_dir),
            'scene': scene_name,
            'sceneSha256': sha256_file(scene_file),
            'root': root,
            'canvas': {'width': canvas_w, 'height': canvas_h, 'source': source},
        },
        'root': {'go': root_gid, 'name': scene['go'].get(root_gid, {}).get('name') if root_gid is not None else 'Canvas'},
        'nodes': nodes,
        'tables': {'texts': texts, 'images': images, 'scripts': scripts_used},
    }


def _fmt_color(c):
    if not c:
        return '?'
    return '[' + ','.join(('%g' % x) for x in c) + ']'


def render_markdown(result):
    lines = []
    inp = result['inputs']
    lines.append('# Unity scene extraction: %s' % inp['scene'])
    lines.append('')
    lines.append('- data dir: `%s`' % inp['dataDir'])
    lines.append('- root: `%s`%s' % (result['root']['name'], (' (go=%s)' % result['root']['go']) if result['root']['go'] is not None else ''))
    lines.append('- canvas: **%g×%g** (%s); page coords: origin = page center, x→right, y→up; css left%%/top%% from top-left' % (
        inp['canvas']['width'], inp['canvas']['height'], inp['canvas']['source']))
    lines.append('')
    lines.append('## Hierarchy')
    lines.append('')
    lines.append('```text')
    for n in result['nodes']:
        indent = '  ' * n['depth']
        page = n.get('page')
        pos = ''
        if page:
            pos = '  center=(%g,%g) size=%gx%g css=(%.2f%%,%.2f%%)' % (
                page['cx'], page['cy'], page['w'], page['h'], n['css']['leftPct'], n['css']['topPct'])
        comps = []
        for c in n['components']:
            t = c['type']
            if t == 'Image':
                comps.append('Image(%s, %s)' % (c.get('sprite') or 'none', _fmt_color(c.get('color'))))
            elif t == 'Text':
                comps.append('Text(%r, size=%s, %s)' % (c.get('text'), c.get('fontSize'), _fmt_color(c.get('color'))))
            elif t != 'RectTransform':
                comps.append(t)
        extra = (' | ' + ', '.join(comps)) if comps else ''
        active = '' if n['active'] else ' [inactive]'
        lines.append('%s%s (go=%d)%s%s%s' % (indent, n['name'], n['go'], active, pos, extra))
    lines.append('```')
    lines.append('')
    lines.append('## Text components')
    lines.append('')
    lines.append('| path | text | size | color |')
    lines.append('|---|---|---|---|')
    for t in result['tables']['texts']:
        lines.append('| %s | %s | %s | %s |' % (t['path'], (t['text'] or '').replace('|', '\\|'), t.get('fontSize'), _fmt_color(t.get('color'))))
    lines.append('')
    lines.append('## Image sprites')
    lines.append('')
    lines.append('| path | sprite | color |')
    lines.append('|---|---|---|')
    for im in result['tables']['images']:
        lines.append('| %s | %s | %s |' % (im['path'], im.get('sprite') or 'none', _fmt_color(im.get('color'))))
    lines.append('')
    return '\n'.join(lines) + '\n'


def main(argv=None):
    args = parse_args(argv if argv is not None else sys.argv[1:])
    research = Path(args.research) if args.research else ROOT
    data_dir = Path(args.data_dir) if args.data_dir else (research / 'unpacked' / 'assets' / 'bin' / 'Data')
    if not data_dir.is_dir():
        print(json.dumps({'ok': False, 'status': 'blocked', 'missingInputs': [str(data_dir)],
                          'hint': 'pass --research <dir with unpacked/> or --data-dir <Unity Data dir>'}, ensure_ascii=False, indent=2))
        return EXIT_BLOCKED
    canvas = None
    if args.canvas:
        m = re.match(r'^\s*(\d+(?:\.\d+)?)\s*[xX*]\s*(\d+(?:\.\d+)?)\s*$', args.canvas)
        if not m:
            print('bad --canvas (want WxH): %r' % args.canvas, file=sys.stderr)
            return EXIT_USAGE
        canvas = (float(m.group(1)), float(m.group(2)))
    try:
        result = extract(data_dir, scene_name=args.scene, root=args.root, max_depth=args.max_depth,
                         canvas=canvas, cache_dir=args.cache_dir)
    except RuntimeError as exc:
        print(json.dumps({'ok': False, 'status': 'unresolved', 'error': str(exc)}, ensure_ascii=False))
        return EXIT_UNRESOLVED
    except (FileNotFoundError, LookupError) as exc:
        print(json.dumps({'ok': False, 'status': 'blocked', 'error': str(exc)}, ensure_ascii=False))
        return EXIT_BLOCKED
    text = json.dumps(result, ensure_ascii=False, indent=1) if args.json else render_markdown(result)
    if args.out:
        out = Path(args.out)
        try:
            rel = out.resolve().relative_to(ROOT.resolve())
            if rel.parts and rel.parts[0] == 'source':
                print('refusing to write under source/: %s' % args.out, file=sys.stderr)
                return EXIT_USAGE
        except ValueError:
            pass  # outside repo is allowed for ad-hoc reports; caller owns the path
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text, encoding='utf-8')
        print('wrote %s (%d nodes)' % (out, len(result['nodes'])))
    else:
        if hasattr(sys.stdout, 'reconfigure'):
            try:
                sys.stdout.reconfigure(encoding='utf-8')
            except Exception:
                pass
        print(text)
    return EXIT_OK


if __name__ == '__main__':
    sys.exit(main())
