# -*- coding: utf-8 -*-
"""把 assets/audio 里导出的 WAV 转成网页版可用的音频。

输入：assets/audio/*.wav（unity_export.py 从 FMOD FSB5 解出来的原始音频）
输出：web/assets/audio/*.wav

为什么要转：原版 WAV 全是 44100Hz / 16bit / 单声道，三首 BGM 加起来 15.6 MB。
本机没有 ffmpeg，所以用标准库 wave + audioop 做**降采样**（ratecv，带抗混叠），
BGM 降到 22050Hz、音效保持原样（音效总共不到 0.6 MB，降了没意义还容易听出差别）。

用途分类（按原版 AudioSource 的挂载位置判断，见 docs/ASSETS.md）：
  BGM  ：MianAuido（主菜单）、MofaAudio（魔幻世界）、XiuXianAudio（修仙世界）
  SFX  ：MianBtnAudio（按钮）、BackOrTanle（返回/切换）、UpAudio（升级）、
         UpProperty（加属性点）、LaadingAuido（加载）

用法： python build_web_audio.py assets/audio web/assets/audio
"""
import os
import sys
import wave

import audioop

# 降采样目标（只对 BGM 生效）
BGM_RATE = 22050

BGM = {'MianAuido', 'MofaAudio', 'XiuXianAudio'}

SFX = {
    'MianBtnAudio': 'ui',
    'BackOrTanle': 'back',
    'UpAudio': 'upgrade',
    'UpProperty': 'attr',
    'LaadingAuido': 'loading',
}


def convert(src, dst, target_rate):
    w = wave.open(src, 'rb')
    try:
        width = w.getsampwidth()
        channels = w.getnchannels()
        in_rate = w.getframerate()
        frames = w.readframes(w.getnframes())
    finally:
        w.close()

    if in_rate != target_rate:
        frames, _state = audioop.ratecv(frames, width, channels, in_rate, target_rate, None)

    out = wave.open(dst, 'wb')
    try:
        out.setnchannels(channels)
        out.setsampwidth(width)
        out.setframerate(target_rate)
        out.writeframes(frames)
    finally:
        out.close()

    w2 = wave.open(dst, 'rb')
    dur = w2.getnframes() / float(w2.getframerate())
    w2.close()
    return target_rate, dur, os.path.getsize(dst)


def main():
    src_dir = sys.argv[1] if len(sys.argv) > 1 else 'assets/audio'
    out_dir = sys.argv[2] if len(sys.argv) > 2 else 'web/assets/audio'
    os.makedirs(out_dir, exist_ok=True)

    rows = []
    total_in = total_out = 0
    for name in sorted(os.listdir(src_dir)):
        if not name.lower().endswith('.wav'):
            continue
        stem = os.path.splitext(name)[0]
        src = os.path.join(src_dir, name)
        dst = os.path.join(out_dir, name)
        rate = BGM_RATE if stem in BGM else 44100
        kind = 'bgm' if stem in BGM else 'sfx'
        rate, dur, size = convert(src, dst, rate)
        before = os.path.getsize(src)
        total_in += before
        total_out += size
        rows.append((stem, kind, dur, rate, before, size))

    print('%-16s %-4s %8s %7s %10s %10s' % ('name', 'kind', 'dur', 'rate', 'in', 'out'))
    for stem, kind, dur, rate, before, size in rows:
        print('%-16s %-4s %7.2fs %7d %10d %10d' % (stem, kind, dur, rate, before, size))
    print('-' * 62)
    print('%-28s %10d %10d' % ('total', total_in, total_out))
    print('key map: sfx = %s' % ', '.join('%s->%s' % (k, v) for k, v in sorted(SFX.items())))
    print('out dir: %s' % os.path.abspath(out_dir))


if __name__ == '__main__':
    main()
