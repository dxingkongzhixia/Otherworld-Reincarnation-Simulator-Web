# -*- coding: utf-8 -*-
"""把 Unity TextAsset 里的 Spine 骨架 + 图集转成网页版可用的资源。

输入：
  assets/textassets/skeleton.txt   Spine 3.8.99 JSON 骨架（78 骨 / 21 槽 / 5 动画）
  assets/textassets/atlas.txt      Spine 图集描述（只引用 bailuozu.png 一张图）
  assets/textures/bailuozu.png     图集贴图 1190x777
输出：
  web/data/spine.js                -> window.__SPINE__ = { skeleton, atlas, image, version }
  web/assets/spine/bailuozu.png

为什么打成 JS 而不是留 .json：网页版要能 file:// 双击打开，而 file:// 下
fetch/XHR 读本地 json 会被 Chrome 拦（CORS: opaque origin）。挂成全局变量就能直接读。

用法： python build_web_spine.py assets/textassets assets/textures/data 2>/dev/null
       python build_web_spine.py <textassets目录> <textures目录> <web根目录>
"""
import io
import json
import os
import shutil
import sys


def read_text(path):
    with io.open(path, encoding='utf-8') as fh:
        return fh.read()


def main():
    text_dir = sys.argv[1] if len(sys.argv) > 1 else 'assets/textassets'
    tex_dir = sys.argv[2] if len(sys.argv) > 2 else 'assets/textures'
    web_dir = sys.argv[3] if len(sys.argv) > 3 else 'web'

    skel_path = os.path.join(text_dir, 'skeleton.txt')
    atlas_path = os.path.join(text_dir, 'atlas.txt')
    png_name = 'bailuozu.png'
    png_path = os.path.join(tex_dir, png_name)

    skeleton = json.loads(read_text(skel_path))
    atlas = read_text(atlas_path)

    version = skeleton.get('skeleton', {}).get('spine', '?')
    animations = sorted((skeleton.get('animations') or {}).keys())

    payload = {
        'version': version,
        'image': 'assets/spine/' + png_name,
        'animations': animations,
        'atlas': atlas,
        'skeleton': skeleton,
    }

    out_data = os.path.join(web_dir, 'data')
    out_tex = os.path.join(web_dir, 'assets', 'spine')
    os.makedirs(out_data, exist_ok=True)
    os.makedirs(out_tex, exist_ok=True)

    js_path = os.path.join(out_data, 'spine.js')
    with io.open(js_path, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('/* 由 tools/build_web_spine.py 生成，勿手改。\n')
        fh.write('   源：assets/textassets/skeleton.txt + atlas.txt + assets/textures/%s\n' % png_name)
        fh.write('   Spine %s，动画：%s */\n' % (version, ', '.join(animations)))
        fh.write('window.__SPINE__ = ')
        fh.write(json.dumps(payload, ensure_ascii=False, separators=(',', ':')))
        fh.write(';\n')

    shutil.copyfile(png_path, os.path.join(out_tex, png_name))

    # 同时落一份「标准三件套」（skeleton.json / skeleton.atlas / 贴图同名目录），
    # 给 pixi.Assets.load('xxx.json') 这类按扩展名找同名 .atlas 的加载器用；
    # 双击 file:// 打开时走的是 data/spine.js，用不到这两个文件。
    with io.open(os.path.join(out_tex, 'bailuozhu.json'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(json.dumps(skeleton, ensure_ascii=False, separators=(',', ':')))
    with io.open(os.path.join(out_tex, 'bailuozhu.atlas'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(atlas)
    print('wrote         : %s' % os.path.join(out_tex, 'bailuozhu.json'))
    print('wrote         : %s' % os.path.join(out_tex, 'bailuozhu.atlas'))

    print('spine version : %s' % version)
    print('animations    : %s' % ', '.join(animations))
    print('bones/slots   : %d / %d' % (len(skeleton.get('bones') or []), len(skeleton.get('slots') or [])))
    print('atlas regions : %d' % sum(1 for ln in atlas.splitlines() if ln and not ln[0].isspace() and ':' not in ln))
    print('wrote         : %s (%.1f KB)' % (js_path, os.path.getsize(js_path) / 1024.0))
    print('wrote         : %s' % os.path.join(out_tex, png_name))


if __name__ == '__main__':
    main()
