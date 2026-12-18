#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""M4 界面规格提取：从 level0 场景生成 docs/UI-SPEC.md（Python 3.8 兼容）。

输入优先级：
  1. `--scene-json` 指定的 `tools/unity_scene.py --json` 输出（本地缓存）；
  2. 否则用 `tools/unity_scene.py` 的 extract() 读取 `--data-dir`（需要 UnityPy）。

输出内容：
  - Canvas 1080×1920 参考分辨率与 CSS 坐标换算；
  - 页面/子面板对象表（CSS 中心、尺寸、Image.sprite、Text 文案/字号）；
  - 全部非空文案清单；
  - 场景贴图清单（页面引用、原始尺寸、`assets/textures` 对应文件）；
  - M4 网页实现映射（CSS 覆盖章节 / 贴图分组）。

用法：
  python tools/ui_spec.py --scene-json _tmp/scene-full.json --out docs/UI-SPEC.md
  python tools/ui_spec.py --check --scene-json _tmp/scene-full.json
  python tools/ui_spec.py --data-dir unpacked/assets/bin/Data --out docs/UI-SPEC.md
"""
from __future__ import print_function

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
import ui_textures as UT  # noqa: E402
DEFAULT_JSON = ROOT / '_tmp' / 'scene-full.json'
DEFAULT_DATA = ROOT / 'unpacked' / 'assets' / 'bin' / 'Data'
DEFAULT_OUT = ROOT / 'docs' / 'UI-SPEC.md'
MANIFEST_TSV = ROOT / 'assets' / 'textures' / 'manifest.tsv'

SCREEN_PAGES = [
    ('Canvas/BackGround', '全局背景（UpdateBg）', 0),
    ('Canvas/SafeArea/Pages/LoadingPage', '加载页 LoadingPage', 3),
    ('Canvas/SafeArea/Pages/AdvicePage', '健康游戏提示 AdvicePage', 2),
    ('Canvas/SafeArea/Pages/StartPage', '主菜单 StartPage', 1),
    ('Canvas/SafeArea/Pages/StartPage/WorldSelectPanel', '世界选择 WorldSelectPanel', 3),
    ('Canvas/SafeArea/Pages/StartPage/SoulStrengthenPage', '灵魂强化 SoulStrengthenPage', 3),
    ('Canvas/SafeArea/Pages/StartPage/SoulBondPage', '灵魂羁绊 SoulBondPage（场景为占位，运行期动态构建）', 2),
    ('Canvas/SafeArea/Pages/StartPage/GiftPage', '礼包码 GiftPage', 3),
    ('Canvas/SafeArea/Pages/StartPage/AgeTipsPanel', '适龄提示 AgeTipsPanel', 2),
    ('Canvas/SafeArea/Pages/TalentPage', '天赋选择 TalentPage', 3),
    ('Canvas/SafeArea/Pages/PropertyPage', '属性分配 PropertyPage', 4),
    ('Canvas/SafeArea/Pages/PlayingPage', '游玩 PlayingPage（世界根 + 内容容器）', 2),
]

PLAY_TEMPLATE_PREFIXES = [
    ('Canvas/SafeArea/Pages/PlayingPage/FantasyWorld/Content/ScrollView', 4),
    ('Canvas/SafeArea/Pages/PlayingPage/FantasyWorld/Content/ScrollView/Viewport/Content/MsgRow', 4),
    ('Canvas/SafeArea/Pages/PlayingPage/FantasyWorld/Content/ScrollView/Viewport/Content/MsgChoice', 5),
    ('Canvas/SafeArea/Pages/PlayingPage/FantasyWorld/Content/EndView', 2),
]

DYNAMIC_BOND_TEXTURES = [
    'TalkBtn', 'GiftBtn', 'ProgressHeart', 'LockRole', 'Level5', 'Level15', 'Level20',
    'GivrGiftTips', 'BaiName', 'FriendsShipGold', 'FriendsShipGoldText',
    'ProgressLineBg_Hor', 'ProgressLine_Hor', 'ProgressPoint_Hor', 'RoleContentBg',
]

GIFT_ICONS = [
    (1, '胭脂', 'YanZhi'), (2, '玉壶', 'YuHu'), (3, '天池雨露', 'TianChiYuLu'),
    (4, '助灵丹', 'ZhuLingDan'), (5, '修仙异闻录', 'XiuXianYiWenLu'),
    (6, '固元丹', 'GuYuanDan'), (7, '益气草', 'YiQiCao'), (8, '聚灵散', 'JuLingSan'),
    (9, '鹅梨帐中香', 'item_9'), (10, '比武函', 'BiWuHan'), (11, '芃羽花', 'item_11'),
    (12, '神兽元丹', 'item_12'), (13, '星茸花瓣', 'item_13'), (14, '捆仙绳', 'item_14'),
]

# 生成文档时的实现映射（与 web/style.css、web/app/{play,meta-ui,strengthen-fx}.js 保持一致）。
IMPLEMENTATION_MAP = [
    ('主菜单', '#screen-home', 'UpdateBg 背景 + Game_logo/InterGame/Experience/FriendShip/GiftBtn 菜单贴图 + 12+ 角标 + Sound 图标'),
    ('世界选择', '#screen-world', 'ChoseWorldBg 面板 + choseWorld_Mohuan/Xiuxian/Random + PleaseWait_1(都市) + ReturnUpBtn'),
    ('属性分配', '#screen-attrs', 'UpdateBg + Attribute_title/ReturnUpBtn/AttributeBg/RandomAttributeBtn + Att_*/icon_* 行图标 + isAttribute/unAttribute 加减按钮 + IntoLife'),
    ('天赋选择', '#screen-talents', 'UpdateBg + Talent_title/ReturnUpBtn + Border_1..4 按 weight 稀有度单行卡 / Border_selsected 选中 + Talent_btn/HaveAllTalent_is/isAttribute/unAttribute 按钮 + 重抽四字图标（Shua/Xin/Tian/Fu）'),
    ('游玩', '#screen-play', 'fantasy_bg/XiuxianBg/city_bg 世界背景 + 属性 HUD 图标(str/wit/mag/fam/magicpower/lick/agi/charm) + fantasy_content/xiuxian_content/city_box 日志底图 + conmitbg 行卡 + click_btn 选项 + end_btn/sharelife/returnlife 结束按钮'),
    ('死亡/结算', '#screen-death + #death-anim', 'Lose_death/Win_death/Stele 覆盖层 + sharelife/returnlife/end_btn 按钮贴图'),
    ('灵魂强化', '#screen-strengthen', 'UpdateBg + TitleBgNoLine/ReturnUpBtn + usedAttBg/UnderLine + ProgressBarBg/ProgressBar + BodyIm/Garde/BodyUnder + Power/Wisdom/Physique/Family + UndateExpUi_1/2 + absorb/exp_ball/JiyuanTextW/G/Waward/Gaward'),
    ('灵魂羁绊', '#screen-bond', 'UpdateBg + TalkBtn/GiftBtn + ProgressHeart 心形 + LockRole/Level5/15/20 + GivrGiftTips + BaiName/FriendsShipGold/FriendsShipGoldText + ProgressLine*/ProgressPoint_Hor + 14 个 gift_sprite 图标（缺图回退首字徽章）'),
    ('礼包码', '#screen-giftcode', 'dcd1b1fe… 背景 + ActivationBg 卡片 + InputTextBg 输入框 + GiftYesBtn/XXX 按钮 + WarningSign/Tip_1 提示'),
    ('加载/健康提示/适龄', '#screen-advice / #screen-loading / #age-tips-panel', '原版启动流程 Advice 3.0s → Loading 0.4s+2.0s+0.3s（LaadingAuido）→ Start；12+ 打开 AgeTipsPanel（适龄提示/功能待补占位）；UpdateBg/Game_logo/ProgressBarBg/ProgressBar/健康游戏文案/12+'),
]


def load_scene_json(path):
    data = json.loads(Path(path).read_text(encoding='utf-8'))
    if data.get('format') != 'isekai-unity-scene':
        raise RuntimeError('not an isekai-unity-scene JSON: %s' % path)
    return data


def extract_scene(data_dir, cache_dir=None):
    tools_dir = str(Path(__file__).resolve().parent)
    if tools_dir not in sys.path:
        sys.path.insert(0, tools_dir)
    import unity_scene
    return unity_scene.extract(Path(data_dir), max_depth=30, cache_dir=cache_dir)


def texture_dims():
    dims = {}
    if not MANIFEST_TSV.is_file():
        return dims
    for line in MANIFEST_TSV.read_text(encoding='utf-8').splitlines()[1:]:
        parts = line.split('\t')
        if len(parts) >= 5:
            try:
                dims[parts[0]] = (int(parts[2]), int(parts[3]))
            except ValueError:
                continue
    return dims


def short_page(path):
    p = path.split('Pages/')[-1] if 'Pages/' in path else path
    for key, label, _ in SCREEN_PAGES:
        if p == key or p.startswith(key + '/'):
            return label.split('（')[0]
    return p.split('/')[0]


def components_text(node):
    bits = []
    for c in node.get('components', []):
        t = c.get('type')
        if t == 'Image':
            sprite = c.get('sprite')
            color = c.get('color')
            if color and color != [1.0, 1.0, 1.0, 1.0]:
                bits.append('Image:%s rgba(%s)' % (sprite or '-', ','.join('%g' % x for x in color)))
            else:
                bits.append('Image:%s' % (sprite or '-'))
        elif t == 'Text':
            txt = (c.get('text') or '').replace('|', '\\|').replace('\n', '\\n')
            bits.append('Text:"%s" %spx rgba(%s)' % (txt, c.get('fontSize'), ','.join('%g' % x for x in (c.get('color') or []))))
        elif t not in ('RectTransform',):
            bits.append(t)
    return '<br>'.join(bits)


def node_rows(nodes_by_path, prefix, max_rel, include_inactive=True):
    base = prefix.count('/')
    out = []
    for n in nodes_by_path:
        p = n['path']
        if p == prefix or p.startswith(prefix + '/'):
            rel = p.count('/') - base
            if rel > max_rel:
                continue
            if not include_inactive and not n.get('active', True):
                continue
            out.append((rel, n))
    return out


def page_table(nodes, nodes_by_path, prefix, title, max_rel):
    rows = node_rows(nodes, prefix, max_rel)
    if not rows:
        return []
    lines = ['### %s' % title, '', '`%s`' % prefix, '',
             '| 对象 | CSS 中心 (left/top) | 尺寸 | 组件（Image.sprite / Text） | 状态 |',
             '|---|---|---|---|---|']
    base_depth = prefix.count('/')
    for rel, n in rows:
        pg = n.get('page') or {}
        css = n.get('css') or {}
        comp = components_text(n)
        state = '' if n.get('active', True) else 'inactive'
        if n.get('active', True) and len(n.get('components', [])) <= 1:
            state = 'container'
        indent = '└ ' * max(0, rel - 1) if rel else ''
        name = indent + n['name']
        pos = '%.2f%% / %.2f%%' % (css.get('leftPct', 0), css.get('topPct', 0)) if pg else '-'
        size = '%g×%g' % (pg.get('w', 0), pg.get('h', 0)) if pg else '-'
        lines.append('| `%s` | %s | %s | %s | %s |' % (name, pos, size, comp or '-', state))
    lines.append('')
    return lines


def render_spec(scene):
    nodes = scene.get('nodes') or []
    inp = scene.get('inputs') or {}
    canvas = inp.get('canvas') or {'width': 1080, 'height': 1920, 'source': 'unknown'}
    nodes_by_path = {n['path']: n for n in nodes}
    dims = texture_dims()
    lines = []
    lines += [
        '# 原版 UI 规格提取（level0 → 网页 M4）',
        '',
        '> 本文件由 `tools/ui_spec.py` 从 `tools/unity_scene.py` 的场景 JSON 自动生成，勿手改表格式内容。',
        '> 生成命令：`python tools/ui_spec.py --scene-json _tmp/scene-full.json --out docs/UI-SPEC.md`',
        '',
        '## 1. 参考分辨率与坐标换算',
        '',
        '- CanvasScaler：**%g×%g**（来源：%s），页面坐标原点 = 屏幕中心，x→右、y→上；' % (
            canvas.get('width', 0), canvas.get('height', 0), canvas.get('source', 'unknown')),
        '  CSS 换算：`left% = (x + W/2) / W`、`top% = (H/2 - y) / H`。',
        '- 场景节点 %d 个；下表 CSS 中心/尺寸按 1080×1920 参考分辨率换算，网页在 `#app` 竖屏容器内按相对比例实现。' % len(nodes),
        '- 坐标来自原版 `level0` 场景；网页保留相同对象语义（按钮/标题/卡片/图标），布局用响应式百分比 + 贴图背景近似。',
        '',
        '## 2. 页面规格表',
        '',
    ]
    for prefix, title, max_rel in SCREEN_PAGES:
        lines += page_table(nodes, nodes_by_path, prefix, title, max_rel)

    # PlayingPage 内部模板与 EndView
    lines += ['### 游玩模板（MsgRow / MsgChoice / EndView）', '',
              '`PlayingPage` 下三个世界页共用以下模板；网页实现为 `#log .event-row`、`.choices.in-row`、`#screen-death`。', '']
    seen_tpl = set()
    for prefix, max_rel in PLAY_TEMPLATE_PREFIXES:
        rows = node_rows(nodes, prefix, max_rel)
        if not rows:
            continue
        rel_base = prefix.count('/')
        lines += ['#### `%s`' % prefix.replace('Canvas/SafeArea/Pages/PlayingPage/', ''), '',
                  '| 对象 | CSS 中心 (left/top) | 尺寸 | 组件 | 状态 |', '|---|---|---|---|---|']
        for rel, n in rows:
            key = n['path']
            if key in seen_tpl:
                continue
            seen_tpl.add(key)
            pg = n.get('page') or {}
            css = n.get('css') or {}
            comp = components_text(n)
            lines.append('| `%s` | %.2f%% / %.2f%% | %g×%g | %s | %s |' % (
                '· ' * rel + n['name'], css.get('leftPct', 0), css.get('topPct', 0),
                pg.get('w', 0), pg.get('h', 0), comp or '-', '' if n.get('active', True) else 'inactive'))
        lines.append('')

    # 文案清单
    lines += ['## 3. 非空文案清单', '',
              '| 页面 | 对象路径 | 文案 | 字号 | 颜色 rgba |', '|---|---|---|---|---|']
    for t in (scene.get('tables') or {}).get('texts', []):
        text = t.get('text') or ''
        if not text:
            continue
        path = t['path']
        rel = path.split('Pages/')[-1] if 'Pages/' in path else path
        color = ','.join('%g' % x for x in (t.get('color') or []))
        lines.append('| %s | `%s` | %s | %s | %s |' % (
            short_page(path), rel.replace('|', '\\|'),
            text.replace('|', '\\|').replace('\n', '<br>'), t.get('fontSize'), color))
    lines.append('')

    # 场景贴图清单
    sprite_pages = {}
    for im in (scene.get('tables') or {}).get('images', []):
        sp = im.get('sprite')
        if not sp:
            continue
        sprite_pages.setdefault(sp, set()).add(short_page(im['path']))
    lines += ['## 4. 场景贴图清单（Image.sprite）', '',
              '共 %d 个唯一贴图；原版文件位于 `assets/textures/<name>.png`（本地研究资源，不入库）。' % len(sprite_pages),
              '',
              '| 贴图 | 尺寸 | 引用页面 |', '|---|---|---|']
    for sp in sorted(sprite_pages):
        d = dims.get(sp)
        size = '%d×%d' % d if d else '?'
        lines.append('| `%s` | %s | %s |' % (sp, size, '、'.join(sorted(sprite_pages[sp]))))
    lines += [
        '',
        '### 4.1 动态贴图（代码/面板使用，不在 level0 Image 静态引用里）',
        '',
        '- 羁绊：' + '、'.join('`%s`' % x for x in DYNAMIC_BOND_TEXTURES),
        '- 礼包图标（`SoulBondController.gift_sprite`，VA 0xA927B4）：',
        '',
        '| id | 礼物 | 贴图 | 尺寸 |',
        '|---|---|---|---|',
    ]
    for gid, name, tex in GIFT_ICONS:
        d = dims.get(tex)
        lines.append('| %d | %s | `%s` | %s |' % (gid, name, tex, ('%d×%d' % d) if d else '?'))
    lines += [
        '',
        '## 5. M4 网页实现映射',
        '',
        '| 屏幕 | 选择器 | 原版贴图接入方式 |',
        '|---|---|---|',
    ]
    for name, sel, impl in IMPLEMENTATION_MAP:
        lines.append('| %s | `%s` | %s |' % (name, sel, impl))
    lines += [
        '',
        '贴图同步：`python tools/ui_textures.py --sync` 会把 %d 张分组贴图从 `assets/textures/` 复制到本地 `web/assets/`；' % len(UT.all_names()),
        '`python tools/ui_textures.py --check` 校验。CSS 全部带渐变/原有 SVG 兜底，缺图时不影响可玩性；',
        '`resource-manifest.json` 与 relay 已同步（含字体/音频/Spine/全部贴图），可由 `tools/restore_assets.py` 恢复。',
        '',
    ]
    # trailing newline normalized
    text = '\n'.join(lines)
    return text.rstrip() + '\n'


def main(argv=None):
    parser = argparse.ArgumentParser(description='Extract M4 UI spec markdown from level0 scene.')
    parser.add_argument('--scene-json', default=str(DEFAULT_JSON), help='JSON from unity_scene.py --json')
    parser.add_argument('--data-dir', default=str(DEFAULT_DATA), help='Unity Data dir (fallback when scene JSON missing)')
    parser.add_argument('--out', default=str(DEFAULT_OUT), help='output markdown path')
    parser.add_argument('--check', action='store_true', help='compare generated markdown with --out')
    parser.add_argument('--json', action='store_true', help='print scene summary JSON instead of markdown')
    args = parser.parse_args(argv)

    scene = None
    scene_path = Path(args.scene_json) if args.scene_json else None
    if scene_path and scene_path.is_file():
        scene = load_scene_json(scene_path)
    else:
        data_dir = Path(args.data_dir)
        if not data_dir.is_dir():
            print(json.dumps({'ok': False, 'status': 'blocked', 'missingInputs': [str(data_dir)]}, ensure_ascii=False))
            return 2
        try:
            scene = extract_scene(data_dir)
        except Exception as exc:
            print(json.dumps({'ok': False, 'status': 'unresolved', 'error': str(exc)}, ensure_ascii=False))
            return 3

    if args.json:
        summary = {
            'ok': True,
            'nodes': len(scene.get('nodes') or []),
            'texts': len((scene.get('tables') or {}).get('texts') or []),
            'images': len((scene.get('tables') or {}).get('images') or []),
            'canvas': (scene.get('inputs') or {}).get('canvas'),
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    text = render_spec(scene)
    out = Path(args.out)
    if not out.is_absolute():
        out = ROOT / out
    if args.check:
        if not out.is_file():
            print('FAIL missing %s' % out, file=sys.stderr)
            return 1
        old = out.read_text(encoding='utf-8')
        if old.replace('\r\n', '\n') != text:
            print('FAIL %s is out of date; run tools/ui_spec.py --out docs/UI-SPEC.md' % out, file=sys.stderr)
            return 1
        print('PASS UI-SPEC up to date (%d lines)' % len(text.splitlines()))
        return 0
    try:
        rel = out.resolve().relative_to(ROOT.resolve())
        if rel.parts and rel.parts[0] == 'source':
            print('refusing to write under source/: %s' % out, file=sys.stderr)
            return 4
    except ValueError:
        pass
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text, encoding='utf-8')
    print('wrote %s (%d lines)' % (out, len(text.splitlines())))
    return 0


if __name__ == '__main__':
    sys.exit(main())
