#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""M4 UI spec + original texture integration regression (Python 3.8 compatible)."""
from __future__ import print_function

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / 'tools'
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

import ui_textures as UT  # noqa: E402
import ui_spec as US  # noqa: E402

failures = []


def check(name, condition, detail=''):
    if condition:
        print('PASS %s' % name)
    else:
        print('FAIL %s %s' % (name, detail))
        failures.append(name)


def read(rel):
    return (ROOT / rel).read_text(encoding='utf-8')


def main():
    # 1. UI spec extraction artifact
    spec = read('docs/UI-SPEC.md')
    for needle in [
        '原版 UI 规格提取', '1080×1920', '主菜单 StartPage', '世界选择 WorldSelectPanel',
        '属性分配 PropertyPage', '天赋选择 TalentPage', '游玩 PlayingPage',
        '灵魂强化 SoulStrengthenPage', '灵魂羁绊 SoulBondPage', '礼包码 GiftPage',
        'LoadingPage', 'AdvicePage', 'allName', 'SoulBondController.gift_sprite',
        '%d 张分组贴图' % len(UT.all_names()), 'M4 网页实现映射',
    ]:
        if needle == 'allName':
            continue
        check('UI-SPEC contains %s' % needle, needle in spec)
    gift_lines = [line for line in spec.splitlines() if line.startswith('| ') and '`' in line and any(
        ('| %d |' % i) in line for i, _n, _t in US.GIFT_ICONS)]
    check('UI-SPEC lists 14 gift icons', len(gift_lines) >= 14, str(len(gift_lines)))

    # 2. Texture mapping completeness (static, no resources required)
    names = UT.all_names()
    resolved = set(UT.resolve_name(n) for n in names)
    check('157 unique mapped textures', len(resolved) == 157, str(len(resolved)))
    for _id, _gift, tex in UT.GIFT_ICONS:
        check('gift sprite mapped: ' + tex, tex in resolved)
    manifest = json.loads(read('resource-manifest.json'))
    manifest_paths = set(item.get('path') for item in manifest.get('files') or [])
    missing_manifest = sorted(
        'web/assets/' + name + '.png' for name in resolved
        if ('web/assets/' + name + '.png') not in manifest_paths
    )
    check('all mapped textures listed in resource-manifest.json', not missing_manifest, str(missing_manifest[:10]))
    check('manifest includes spine/data/audio assets',
          'web/data/spine.js' in manifest_paths and
          'web/assets/audio/MianAuido.wav' in manifest_paths and
          'web/assets/spine/bailuozhu.json' in manifest_paths)
    font_rel = 'web/assets/fonts/pingfang_bold.ttf'
    check('manifest includes original font pingfang_bold', font_rel in manifest_paths)
    font_item = next((item for item in manifest.get('files') or [] if item.get('path') == font_rel), {})
    check('manifest font apkSource points to extract_font output',
          font_item.get('source') == 'apk:fonts:pingfang_bold.ttf' and
          font_item.get('apkSource') == 'assets/fonts/pingfang_bold.ttf', str(font_item))
    aihq_items = [item for item in (manifest.get('files') or [])
                  if str(item.get('path') or '').startswith('web/assets/ai-hq/')]
    check('manifest lists relay-only AI-HQ variants without apkSource',
          len(aihq_items) >= 34 and
          all(item.get('source') == 'generated:ai-hq-upscale' and 'apkSource' not in item for item in aihq_items),
          'count=%d' % len(aihq_items))
    check('restore_assets APK path runs extract_font.py',
          'extract_font.py' in read('tools/restore_assets.py'))
    check('xiu HUD duplicate texture extractor present',
          (ROOT / 'tools' / 'extract_ui_variants.py').is_file() and
          'xiu_quality' in read('tools/extract_ui_variants.py'))
    css = read('web/style.css')
    loader = read('web/resource-loader.js')
    check('CSS declares original Isekai PingFang font',
          '@font-face' in css and 'Isekai PingFang' in css and 'assets/fonts/pingfang_bold.ttf' in css)
    check('resource-loader probes font before ui-art-ready',
          'probeUiFont' in loader and 'document.fonts.load' in loader and "16px \"Isekai PingFang\"" in loader)
    css = read('web/style.css')
    js = '\n'.join([
        read('web/resource-loader.js'),
        read('web/app/ui.js'),
        read('web/app/play.js'),
        read('web/app/meta-ui.js'),
        read('web/app/strengthen-fx.js'),
        read('web/index.html'),
    ])
    all_web = css + '\n' + js
    for tex in [
        'UpdateBg', 'Game_logo', 'InterGame', 'Experience', 'FriendShip', 'GiftBtn', '12+',
        'ChoseWorldBg', 'choseWorld_Mohuan', 'choseWorld_Xiuxian', 'choseWorld_Random',
        'Attribute_title', 'AttributeBg', 'RandomAttributeBtn', 'btn_add_gold', 'btn_min_gold',
        'Talent_title', 'Talent_btn', 'HaveAllTalent_is', 'Border_1', 'Border_2', 'Border_3', 'Border_4',
        'Border_selsected', 'isAttribute', 'unAttribute', 'ReturnUpBtn', 'Shua', 'Xin', 'Tian', 'Fu',
        'fantasy_bg', 'XiuxianBg', 'fantasy_content', 'xiuxian_content', 'conmitbg', 'click_btn',
        'UpdateBg', 'TitleBgNoLine', 'usedAttBg', 'ResetAttTxtBg', 'ProgressBarBg', 'ProgressBar',
        'BodyIm', 'BodyUnder', 'Garde', 'Power', 'Wisdom', 'Physique', 'Family',
        'UndateExpUi_1', 'UndateExpUi_2', 'absorb', 'exp_ball', 'JiyuanTextW', 'JiyuanTextG',
        'Waward', 'Gaward', 'FriendsShipGold', 'TalkBtn', 'ProgressHeart', 'LockRole',
        'BaiName', 'RoleShadow', 'ProgressLineBg_Hor', 'ProgressLine_Hor',
        'GivrGiftTips', 'Level5', 'Level15', 'Level20',
        'ActivationBg', 'InputTextBg', 'GiftYesBtn', 'XXX', 'sharelife', 'returnlife',
        'Lose_death', 'Win_death', 'Stele', 'YanZhi', 'YuHu', 'item_14',
        'mofazhen', 'xuixian1', 'xuixian2',
        'xiu_str', 'xiu_wit', 'xiu_mag', 'xiu_fam', 'xiu_quality', 'xiu_lick', 'xiu_agi', 'xiu_charm',
    ]:
        ok = (tex + '.png') in all_web or tex in all_web
        check('web references texture: ' + tex, ok)

    # 3. Graceful fallback gate: art-only hidden text is gated by html.ui-art-ready
    check('style gates art mode', 'html.ui-art-ready' in css)
    check('resource-loader probes UI art flag', 'installUiArtFlag' in read('web/resource-loader.js'))
    check('resource-loader sets ui-art-ready', "classList.add('ui-art-ready')" in read('web/resource-loader.js'))
    art_rules = [
        ('#screen-attrs #btn-roll', 'html.ui-art-ready #screen-attrs #btn-roll {'),
        ('#screen-attrs #btn-attrs-back', 'html.ui-art-ready #screen-attrs .play-footer :is(#btn-attrs-ok, #btn-attrs-back) {'),
        ('#btn-upgrade', 'html.ui-art-ready #btn-upgrade {'),
        ('#btn-st-reset', 'html.ui-art-ready #btn-st-reset {'),
        ('.death-actions #btn-share', 'html.ui-art-ready .death-actions #btn-share {'),
        ('.death-actions #btn-again', 'html.ui-art-ready .death-actions #btn-again {'),
        ('#btn-gift-send', 'html.ui-art-ready #screen-giftcode #btn-gift-send {'),
    ]
    for sel, rule in art_rules:
        check('art rule scoped: ' + sel, rule in css)

    play_js = read('web/app/play.js')
    app_readme = read('web/app/README.md')
    app_index = read('web/index.html')
    documented_app_modules = re.findall(r"\| `([^/|]+\.js)` \|", app_readme)
    loaded_app_modules = set(re.findall(r"<script src=\"app/([^\"]+\.js)", app_index))
    check('App module inventory matches scripts loaded by the app entry',
          bool(documented_app_modules) and all(module in loaded_app_modules for module in documented_app_modules))
    play_setup_js = read('web/app/play-setup.js')
    check('WorldCutTo transition wired in PlaySetup (rAF exact geometry / smoothstep)',
          'playWorldCutTo' in play_js and 'playWorldCutTo' in play_setup_js and
          'WORLD_CUT_HOLD_MS' in play_setup_js and 'WORLD_CUT_GEOM' in play_setup_js and
          'diskH: 1021.5' in play_setup_js and 'cloudLeftDelta: -1938' in play_setup_js and
          'cloudRightDelta: 2187' in play_setup_js and 'requestAnimationFrame' in play_setup_js and
          'world-cut-to' in css and 'world-cut-disk-spin' not in css and 'world-cut-left-out' not in css)
    check('original uGUI Text Outline components mapped to 4-way CSS text-shadow',
          'ADR-0100' in css and 'rgba(64, 62, 62, 1)' in css and
          '.057em' in css and '.037em .039em' in css and 'rgba(0, 0, 0, .9)' in css and
          '.bond-heart-tip' in css and 'transition: color .2s ease' not in css)
    check('award_exp_flow segmented credit wired (wait 1s / 5 steps / remainder)',
          'tickAwardFlow' in read('web/core/meta/meta-core.js') and
          'awardFlowState' in read('web/core/meta/meta-core.js') and
          'enqueueAwardFlow' in read('web/core/meta/meta-core.js') and
          'syncAwardFlowTick' in read('web/app/meta-ui.js') and
          'ensureAwardFlowTick' in read('web/app/meta-ui.js'))
    check('engine RNG uses Unity Mono System.Random(seed) sequence',
          'systemRandom' in read('web/core/engine/engine-core.js') and
          'InternalSample' in read('web/core/engine/engine-core.js') and
          '161803398' in read('web/core/engine/engine-core.js'))
    # Preact 10.29.8 + htm 3.1.1 incremental adoption (ADR-0090/0091): classic UMD vendors,
    # loaded before app modules; TalentScreen component renders the talent page with DOM fallback.
    preact_js = read('web/vendor/preact/preact.min.umd.js')
    hooks_js = read('web/vendor/preact/hooks.umd.js')
    htm_js = read('web/vendor/htm/htm.umd.js')
    ui_html_js = read('web/app/ui/html.js')
    talent_ui_js = read('web/app/ui/talent-screen.js')
    attrs_ui_js = read('web/app/ui/attrs-screen.js')
    strengthen_ui_js = read('web/app/ui/strengthen-screen.js')
    bond_ui_js = read('web/app/ui/bond-screen.js')
    play_ui_js = read('web/app/ui/play-screen.js')
    log_ui_js = read('web/app/ui/log-view.js')
    shell_ui_js = read('web/app/ui/app-shell.js')
    app_js = read('web/app.js')
    meta_ui_js = read('web/app/meta-ui.js')
    notice_txt = read('web/vendor/NOTICE.txt')
    index_html = read('web/index.html')
    check('Preact 10.29 vendored as MIT classic UMD scripts (no build / no network)',
          'self.preact' in preact_js and 'preactHooks' in hooks_js and len(preact_js) < 20000 and
          'Preact 10.29.8' in notice_txt)
    check('htm 3.1.1 vendored as Apache-2.0 classic UMD script',
          'n.htm=e()' in htm_js and len(htm_js) < 4000 and 'htm 3.1.1 (Apache-2.0)' in notice_txt and
          (ROOT / 'web' / 'vendor' / 'htm' / 'LICENSE').is_file())
    check('Preact + htm + UI components loaded before app modules',
          index_html.find('vendor/preact/preact.min.umd.js') != -1 and
          index_html.find('vendor/htm/htm.umd.js') != -1 and
          index_html.find('app/ui/talent-screen.js') != -1 and
          index_html.find('app/ui/attrs-screen.js') != -1 and
          index_html.find('app/ui/strengthen-screen.js') != -1 and
          index_html.find('app/ui/bond-screen.js') != -1 and
          index_html.find('app/ui/play-screen.js') != -1 and
          index_html.find('app/ui/log-view.js') != -1 and
          index_html.find('app/ui/app-shell.js') != -1 and
          index_html.find('vendor/preact/preact.min.umd.js') < index_html.find('app/ui/talent-screen.js') <
          index_html.find('app/ui/attrs-screen.js') < index_html.find('app/ui/strengthen-screen.js') <
          index_html.find('app/ui/bond-screen.js') < index_html.find('app/ui/play-screen.js') <
          index_html.find('app/ui/log-view.js') < index_html.find('app/ui/app-shell.js') <
          index_html.find('app/ui.js') < index_html.find('app/play.js'))
    check('TalentScreen component uses Preact.render/htm with play.js DOM fallback',
          'Preact.render(' in talent_ui_js and 'createTalentScreen' in talent_ui_js and
          'htm.bind(h)' in ui_html_js and 'talentView' in play_js and
          "box.innerHTML = ''" in play_js and '--shine-offset' in play_js)
    check('AttrsScreen component uses Preact hooks/htm with play.js DOM fallback',
          'Preact.render(' in attrs_ui_js and 'createAttrsScreen' in attrs_ui_js and
          'useRef' in attrs_ui_js and 'attrsView' in play_js and 'propertyRows' in play_js and
          'attachLongPress' in play_js)
    check('StrengthenScreen component uses Preact hooks/htm with meta-ui.js DOM fallback',
          'Preact.render(' in strengthen_ui_js and 'createStrengthenScreen' in strengthen_ui_js and
          'useRef' in strengthen_ui_js and 'strengthenView' in meta_ui_js and
          'awardSnapshot' in meta_ui_js and 'bindUpgradeLongPress' in meta_ui_js and
          'st-fly-layer' in strengthen_ui_js and 'award-stage' in strengthen_ui_js)
    check('BondScreen component uses Preact/htm with meta-ui.js fallback and Spine bridge',
          'Preact.render(' in bond_ui_js and 'createBondScreen' in bond_ui_js and
          'bondView' in meta_ui_js and 'mountBondView' in meta_ui_js and
          'giftPanelOpen' in meta_ui_js and 'bondSpineOn' in meta_ui_js and
          'spine-on' in bond_ui_js and 'bd-gifts' in bond_ui_js and 'bd-heart-tips' in bond_ui_js)
    play_death_js = read('web/app/play-death.js')
    check('PlayScreen and extracted PlayDeath use Preact with command-DOM log fallback',
          'Preact.render(' in play_ui_js and 'createPlayScreen' in play_ui_js and
          'createDeathScreen' in play_ui_js and 'playView' in play_js and 'playDeath.render' in play_js and
          'handleProceedClick' in play_js and 'setProceedDisabled' in play_js and
          'data-scrollbar-enhance="life-log"' in play_ui_js and 'id="log"' in play_ui_js and
          'death-summary' in play_death_js and 'deathView' not in play_js)
    play_log_js = read('web/app/play-log.js')
    check('LogView component uses Preact hooks/htm with extracted PlayLog in SimpleBar content',
          'Preact.render(' in log_ui_js and 'createLogView' in log_ui_js and 'useState' in log_ui_js and
          'AppPlayLog' in play_log_js and 'ensureView' in play_log_js and 'makeRow' in play_log_js and
          'playLog' in play_js and 'handleLogChoice' in play_js and 'row-choice-slot' in log_ui_js and 'choices in-row' in log_ui_js)
    plugin_play_js = read('web/app/plugin-play.js')
    check('PluginPlay owns plugin checkpoint and callback adaptation',
          'window.PluginPlay' in plugin_play_js and 'handleCheckpoint' in plugin_play_js and
          'clearRunForGiveUp' in plugin_play_js and 'pluginPlay.callbacks' in play_js and
          'pluginPlay.handleCheckpoint' in play_js and 'persistPluginRun' not in play_js)
    play_setup_js = read('web/app/play-setup.js')
    check('PlayDeath owns death UI, animation and share status',
          'window.AppPlayDeath' in play_death_js and 'renderDeathScreen' in play_death_js and
          'playDeath.render' in play_js and 'playDeath.setRewardStatus' in play_js and
          'recordLife' not in play_death_js and 'checkpoint' not in play_death_js)
    check('PlaySetup owns talent and property transitions',
          'window.PlaySetup' in play_setup_js and 'rollShownTalents' in play_setup_js and
          'randomPropertyPoints' in play_setup_js and 'attrBonuses' in play_setup_js and
          'playSetup.enterProperty' in play_js and 'playSetup.changeProperty' in play_js and
          'playSetup.rollShownTalents' in play_js)
    check('AppShell components cover home/world/advice/loading/modals and mount before app init',
          'mountInto(' in shell_ui_js and 'HomeScreen' in shell_ui_js and 'WorldScreen' in shell_ui_js and
          'AdviceScreen' in shell_ui_js and 'LoadingScreen' in shell_ui_js and
          'SaveTransferModal' in shell_ui_js and
          'StoreConflictModal' in shell_ui_js and 'RemoteAuthModal' in shell_ui_js and
          'mountAppShell()' in app_js and app_js.find('mountAppShell()') < app_js.find('play.init()'))

    # 4. Gift sprite mapping in meta-ui.js matches REVERSE §13.2
    meta_ui = read('web/app/meta-ui.js')
    for _id, _gift, tex in UT.GIFT_ICONS:
        check('meta-ui gift sprite ' + tex, ("'" + tex + "'") in meta_ui)

    # 5. Optional local scene/tool checks (skipped in clean CI checkouts without _tmp/unpacked)
    scene = ROOT / '_tmp' / 'scene-full.json'
    if scene.is_file():
        proc = subprocess.run(
            [sys.executable, str(TOOLS / 'ui_spec.py'), '--scene-json', str(scene),
             '--out', str(ROOT / 'docs' / 'UI-SPEC.md'), '--check'],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8', errors='replace')
        check('UI-SPEC generated doc up to date', proc.returncode == 0, proc.stdout + proc.stderr)
        # scene sprites should all be mapped
        d = json.loads(scene.read_text(encoding='utf-8'))
        sprites = set()
        for n in d.get('nodes', []):
            for c in n.get('components', []):
                if c.get('type') == 'Image' and c.get('sprite'):
                    sprites.add(UT.resolve_name(c['sprite']))
        missing = sorted(sprites - resolved)
        check('all level0 sprites mapped', not missing, str(missing[:10]))
    else:
        print('SKIP scene-full.json not present (clean checkout)')

    src = ROOT / 'assets' / 'textures'
    if src.is_dir():
        missing_src = [n for n in UT.all_names() if not UT.source_path(n).is_file()]
        check('all mapped textures exist in assets/textures', not missing_src, str(missing_src[:10]))
    else:
        print('SKIP assets/textures not present (clean checkout / open-source guard)')

    dst = ROOT / 'web' / 'assets'
    if src.is_dir() and dst.is_dir():
        missing_dst = [n for n in UT.all_names() if not UT.target_path(n).is_file()]
        check('all mapped textures synced to local web/assets', not missing_dst, str(missing_dst[:10]))
        check('original font extracted to local web/assets/fonts', (ROOT / font_rel).is_file(), font_rel)
    else:
        print('SKIP local web/assets sync check (resource files are untracked)')

    if failures:
        print('\nM4 UI TEST FAIL (%d)' % len(failures))
        return 1
    print('\nM4 UI TEST PASS')
    return 0


if __name__ == '__main__':
    sys.exit(main())
