#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""M4 UI 原版贴图映射 / 本地同步工具（Python 3.8 兼容）。

`assets/textures/*.png` 是从 APK 导出的原始贴图（本地研究产物，不入库）；
`web/assets/` 在 `.gitignore` 中，只用于本机 `file://` / `http://` 运行。
本工具按屏幕分组维护「原版 UI 使用哪些贴图」的显式映射，并提供：

  python tools/ui_textures.py --list            # 打印分组/缺失情况
  python tools/ui_textures.py --sync            # 把分组内贴图复制到 web/assets/
  python tools/ui_textures.py --sync --only home,bond
  python tools/ui_textures.py --check           # 分组内贴图是否都已在 web/assets/
  python tools/ui_textures.py --json

注意：`resource-manifest.json` 目前仍只列 relay 已镜像的 27 个文件；这里的
新增贴图不写进 manifest，避免 CI 的 `restore_assets.py --verify` 在 relay 未
更新前失败。网页 CSS 全部使用 `background-image` + 渐变/文字兜底，因此贴图
缺失时仍可正常游玩（见 docs/UI-SPEC.md）。
"""
from __future__ import print_function

import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / 'assets' / 'textures'
TARGET_DIR = ROOT / 'web' / 'assets'
MANIFEST_TSV = SOURCE_DIR / 'manifest.tsv'

# SoulBondController.gift_sprite (VA 0xA927B4) / REVERSE.md §13.2
GIFT_ICONS = [
    (1, '胭脂', 'YanZhi'),
    (2, '玉壶', 'YuHu'),
    (3, '天池雨露', 'TianChiYuLu'),
    (4, '助灵丹', 'ZhuLingDan'),
    (5, '修仙异闻录', 'XiuXianYiWenLu'),
    (6, '固元丹', 'GuYuanDan'),
    (7, '益气草', 'YiQiCao'),
    (8, '聚灵散', 'JuLingSan'),
    (9, '鹅梨帐中香', 'item_9'),
    (10, '比武函', 'BiWuHan'),
    (11, '芃羽花', 'item_11'),
    (12, '神兽元丹', 'item_12'),
    (13, '星茸花瓣', 'item_13'),
    (14, '捆仙绳', 'item_14'),
]

# 以 level0 场景 Image.sprite 引用为准（tools/unity_scene.py）加上代码动态贴图。
TEXTURE_GROUPS = {
    'common': [
        'UpdateBg', 'TitleBgNoLine', 'ReturnUpBtn', 'UnderLine', 'Tip_1',
        'PleaseWait_1', 'Game_logo', '12+',
    ],
    'home': [
        'Game_logo', 'InterGame', 'Experience', 'FriendShip', 'GiftBtn', '12+',
        'd3133177-6c40-4294-8b19-866f163cce4f', 'Tip_1', 'UpdateBg',
    ],
    'world': [
        'ChoseWorldBg', 'choseWorld_Mohuan', 'choseWorld_Xiuxian',
        'choseWorld_Random', 'PleaseWait_1', 'ReturnUpBtn', 'MohuBg',
        'XiuxianBg', 'city_bg', 'city_box', 'UpdateBg', 'boxbgnobtn',
        'boxxiuxian', 'c_box', 'city_button', 'xiuxian_button',
    ],
    'attrs': [
        'UpdateBg', 'Attribute_title', 'ReturnUpBtn', 'AttributeBg',
        'RandomAttributeBtn', 'isAttribute', 'unAttribute', 'btn_add_gold',
        'btn_min_gold', 'IntoLife',
        'iocn_str', 'Att_power', 'icon_wit', 'Att_wit', 'icon_phy',
        'Att_magic', 'icon_fam', 'Att_fam', 'Border_1', 'Border_3',
        'Border_selsected', 'ContentTalent',
    ],
    'talents': [
        'UpdateBg', 'Talent_title', 'ReturnUpBtn', 'Talent_btn', 'Shua',
        'Xin', 'Tian', 'Fu', 'HaveAllTalent_is', 'isAttribute',
        'ContentTalent', 'Border_1', 'Border_2', 'Border_3', 'Border_4', 'Border_selsected',
    ],
    'play': [
        'fantasy_bg', 'XiuxianBg', 'city_bg', 'fantBg', 'cloud', 'titlebg',
        'fantasy_content', 'xiuxian_content', 'city_box', 'conmitbg',
        'click_btn', 'end_btn', 'sharelife', 'returnlife',
        'Lose_death', 'Win_death', 'Stele', 'lizi1', 'lizi3', 'lizi4', 'quality',
        'str', 'wit', 'mag', 'fam', 'magicpower', 'lick', 'agi', 'charm',
        'stre', 'phyi', 'fami', 'noleizhi', 'luck', 'agim', 'chare',
    ],
    'strengthen': [
        'UpdateBg', 'TitleBgNoLine', 'ReturnUpBtn', 'usedAttBg', 'UnderLine',
        'ResetAttTxtBg', 'ProgressBarBg', 'ProgressBar', 'BodyIm', 'Garde',
        'BodyUnder', 'Power', 'Wisdom', 'Physique', 'Family',
        'UndateExpUi_1', 'UndateExpUi_2', 'absorb', 'exp_ball',
        'JiyuanTextW', 'JiyuanTextG', 'Waward', 'Gaward',
    ],
    'bond': [
        'UpdateBg', 'TalkBtn', 'GiftBtn', 'ProgressHeart', 'LockRole',
        'Level5', 'Level15', 'Level20', 'GivrGiftTips', 'BaiName',
        'FriendsShipGold', 'FriendsShipGoldText', 'ProgressLineBg_Hor',
        'ProgressLine_Hor', 'ProgressPoint_Hor', 'RoleContentBg',
        'RoleShadow', 'BaiLuozhu_SRP', 'BaiLuozhuSR', 'BaiLuozhuSSR',
    ] + [t[2] for t in GIFT_ICONS],
    'giftcode': [
        'dcd1b1fe-25a7-4547-a5a9-dc16e27e40d1', 'ActivationBg',
        'InputTextBg', 'GiftYesBtn', 'XXX', 'Tip_1', 'WarningSign',
    ],
    'loading': [
        'UpdateBg', 'Game_logo', 'ProgressBarBg', 'PleaseWait_1',
        '健康游戏文案',
    ],
    # WorldCutTo（PropertyController.enter_life -> WorldCutTo.play）动态 Resources.Load<Sprite>：
    # 魔幻旋转盘 mofazhen；修仙左右云层 xuixian1 / xuixian2。
    'worldcut': [
        'mofazhen', 'xuixian1', 'xuixian2',
    ],
    # XiuxianPage/Title 用的 150×58 蓝边米色 HUD 贴图（与 FantasyWorld 的绿色 155×66 同名重复，
    # 由 tools/extract_ui_variants.py 按 Texture2D path_id 提取）。
    'xiu_hud': [
        'xiu_str', 'xiu_wit', 'xiu_mag', 'xiu_fam',
        'xiu_quality', 'xiu_lick', 'xiu_agi', 'xiu_charm',
    ],
}

# 场景里的健康游戏文案贴图实际文件名；别名修正见 resolve_name。
ALIASES = {
    'health': '健康游戏文案',
}
# 场景贴图名小写差异（level0 引用 stele，导出文件是 Stele.png）。
CASE_FIX = {
    'stele': 'Stele',
}


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def sha256_file(path):
    return sha256_bytes(Path(path).read_bytes())


def all_names(only=None):
    names = []
    seen = set()
    # 兼容 only 为单个分组名、分组名列表（--only a,b）或 None。
    if only is None:
        groups = list(TEXTURE_GROUPS.keys())
    elif isinstance(only, (list, tuple, set)):
        groups = [g for g in only if g in TEXTURE_GROUPS]
    else:
        groups = [only] if only in TEXTURE_GROUPS else []
    # bond 组总是附加 gift 图标（它们也在 TEXTURE_GROUPS['bond'] 中）
    for g in groups:
        for name in TEXTURE_GROUPS[g]:
            if name not in seen:
                seen.add(name)
                names.append(name)
    return names


def resolve_name(name):
    name = ALIASES.get(name, name)
    name = CASE_FIX.get(name, name)
    return name


def source_path(name):
    return SOURCE_DIR / (resolve_name(name) + '.png')


def target_path(name):
    return TARGET_DIR / (resolve_name(name) + '.png')


def texture_dimensions():
    dims = {}
    if not MANIFEST_TSV.is_file():
        return dims
    lines = MANIFEST_TSV.read_text(encoding='utf-8').splitlines()
    for line in lines[1:]:
        parts = line.split('\t')
        if len(parts) >= 5:
            try:
                dims[parts[0]] = (int(parts[2]), int(parts[3]), int(parts[4]))
            except ValueError:
                continue
    return dims


def status(only=None):
    dims = texture_dimensions()
    out = []
    for name in all_names(only):
        real = resolve_name(name)
        src = source_path(name)
        dst = target_path(name)
        out.append({
            'name': name,
            'file': real + '.png',
            'source': src.is_file(),
            'synced': dst.is_file(),
            'bytes': src.stat().st_size if src.is_file() else 0,
            'dimensions': dims.get(real),
        })
    return out


def sync(only=None, force=False):
    copied = []
    skipped = []
    missing = []
    for item in status(only):
        src = source_path(item['name'])
        dst = target_path(item['name'])
        if not src.is_file():
            missing.append(item['file'])
            continue
        if dst.is_file() and not force:
            if sha256_file(src) == sha256_file(dst):
                skipped.append(item['file'])
                continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(str(src), str(dst))
        copied.append(item['file'])
    return {'ok': not missing, 'copied': copied, 'skipped': skipped, 'missing': missing}


def check(only=None):
    items = status(only)
    missing_source = [i['file'] for i in items if not i['source']]
    missing_target = [i['file'] for i in items if not i['synced']]
    return {
        'ok': not missing_source and not missing_target,
        'files': len(items),
        'missing_source': missing_source,
        'missing_target': missing_target,
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description='Sync M4 original UI textures into local web/assets.')
    parser.add_argument('--sync', action='store_true', help='copy mapped textures from assets/textures to web/assets')
    parser.add_argument('--check', action='store_true', help='verify mapped textures are present in web/assets')
    parser.add_argument('--list', action='store_true', help='list mapped texture groups')
    parser.add_argument('--only', help='comma separated groups, e.g. home,bond,strengthen')
    parser.add_argument('--force', action='store_true', help='overwrite existing target files on --sync')
    parser.add_argument('--json', action='store_true', help='JSON output')
    args = parser.parse_args(argv)
    only = [x.strip() for x in args.only.split(',') if x.strip()] if args.only else None
    if only:
        unknown = [g for g in only if g not in TEXTURE_GROUPS]
        if unknown:
            print('unknown groups: ' + ', '.join(unknown), file=sys.stderr)
            return 4
    if args.sync:
        result = sync(only, force=args.force)
        result['mode'] = 'sync'
    elif args.check:
        result = check(only)
        result['mode'] = 'check'
    else:
        items = status(only)
        result = {
            'mode': 'list',
            'ok': True,
            'files': len(items),
            'missing_source': [i['file'] for i in items if not i['source']],
            'missing_target': [i['file'] for i in items if not i['synced']],
            'items': items,
            'groups': TEXTURE_GROUPS,
            'giftIcons': [{'id': i, 'name': n, 'texture': t} for i, n, t in GIFT_ICONS],
        }
    if args.json:
        text = json.dumps(result, ensure_ascii=False, indent=2)
        if hasattr(sys.stdout, 'reconfigure'):
            try: sys.stdout.reconfigure(encoding='utf-8')
            except Exception: pass
        print(text)
    else:
        if result['mode'] == 'sync':
            print('copied %d, skipped %d, missing %d' % (
                len(result['copied']), len(result['skipped']), len(result['missing'])))
            if result['missing']:
                print('missing source: ' + ', '.join(result['missing']))
        elif result['mode'] == 'check':
            print('mapped %d textures; missing source=%d, missing target=%d' % (
                result['files'], len(result['missing_source']), len(result['missing_target'])))
            if result['missing_source']:
                print('missing source: ' + ', '.join(result['missing_source']))
            if result['missing_target']:
                print('missing target: ' + ', '.join(result['missing_target']))
        else:
            print('groups: ' + ', '.join('%s(%d)' % (k, len(v)) for k, v in TEXTURE_GROUPS.items()))
            print('unique textures: %d' % result['files'])
            print('missing source: ' + (', '.join(result['missing_source']) or 'none'))
            print('missing target: ' + (', '.join(result['missing_target']) or 'none'))
    return 0 if result.get('ok', False) or result.get('mode') in ('sync', 'list') else 1


if __name__ == '__main__':
    sys.exit(main())
