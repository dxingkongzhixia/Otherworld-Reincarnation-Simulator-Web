# -*- coding: utf-8 -*-
"""最小 Android 二进制 XML (AXML) 解析器。

只依赖标准库，用于在不装 aapt / apktool 的情况下读出 AndroidManifest.xml 的
元素树、属性（含 android 命名空间属性的资源 ID 映射）。

用法：
    python axml.py <AndroidManifest.xml>
"""
import struct
import sys

RES_STRING_POOL = 0x0001
RES_XML = 0x0003
RES_XML_START_NS = 0x0100
RES_XML_END_NS = 0x0101
RES_XML_START_ELEMENT = 0x0102
RES_XML_END_ELEMENT = 0x0103
RES_XML_CDATA = 0x0104
RES_XML_RESOURCE_MAP = 0x0180

TYPE_NULL = 0x00
TYPE_REFERENCE = 0x01
TYPE_ATTRIBUTE = 0x02
TYPE_STRING = 0x03
TYPE_FLOAT = 0x04
TYPE_INT_DEC = 0x10
TYPE_INT_HEX = 0x11
TYPE_INT_BOOLEAN = 0x12

# 常用 android 属性资源 ID -> 可读名（取自 AOSP public.xml 的常见项）
ATTR_NAMES = {
    0x01010003: 'name',
    0x01010001: 'label',
    0x01010002: 'icon',
    0x01010000: 'theme',
    0x0101000f: 'debuggable',
    0x01010010: 'exported',
    0x01010018: 'authorities',
    0x0101001b: 'value',
    0x01010024: 'versionCode',
    0x01010025: 'versionName',
    0x01010026: 'minSdkVersion',
    0x01010027: 'targetSdkVersion',
    0x01010028: 'maxSdkVersion',
    0x0101003a: 'glEsVersion',
    0x0101020c: 'process',
    0x0101021b: 'screenOrientation',
    0x01010270: 'configChanges',
    0x010102c9: 'largeHeap',
    0x010102d9: 'hardwareAccelerated',
    0x01010572: 'extractNativeLibs',
    0x0101057a: 'usesCleartextTraffic',
    0x01010573: 'fullBackupContent',
    0x0101000e: 'permission',
    0x01010020: 'description',
    0x01010022: 'taskAffinity',
    0x01010017: 'launchMode',
    0x01010227: 'allowBackup',
    0x01010357: 'uiOptions',
    0x010104ea: 'appComponentFactory',
    0x0101055b: 'requestLegacyExternalStorage',
    0x01010535: 'usesNonSdkApi',
}


def read_string_pool(data, off):
    _type, header_size, size = struct.unpack_from('<HHI', data, off)
    count, style_count, flags, strings_start, styles_start = struct.unpack_from('<IIIII', data, off + 8)
    utf8 = bool(flags & 0x100)
    offsets = [struct.unpack_from('<I', data, off + header_size + 4 * i)[0] for i in range(count)]

    def decode(idx):
        if idx < 0 or idx >= count:
            return ''
        p = off + strings_start + offsets[idx]
        if utf8:
            # utf16 length (varint), utf8 length (varint), bytes, 0
            n = data[p]
            p += 2 if n & 0x80 else 1
            n = data[p]
            if n & 0x80:
                n = ((n & 0x7f) << 8) | data[p + 1]
                p += 2
            else:
                p += 1
            return data[p:p + n].decode('utf-8', 'replace')
        n, = struct.unpack_from('<H', data, p)
        p += 2
        if n & 0x8000:
            n2, = struct.unpack_from('<H', data, p)
            n = ((n & 0x7fff) << 16) | n2
            p += 2
        return data[p:p + 2 * n].decode('utf-16-le', 'replace')

    return [decode(i) for i in range(count)], off + size


def parse(data):
    xml_type, header_size, total = struct.unpack_from('<HHI', data, 0)
    if xml_type != RES_XML:
        raise SystemExit('不是二进制 XML（type=0x%x）' % xml_type)
    off = header_size
    strings = []
    res_map = []
    depth = 0
    out = []
    while off < total and off < len(data):
        ctype, chead, csize = struct.unpack_from('<HHI', data, off)
        if csize == 0:
            break
        if ctype == RES_STRING_POOL:
            strings, _ = read_string_pool(data, off)
        elif ctype == RES_XML_RESOURCE_MAP:
            n = (csize - chead) // 4
            res_map = [struct.unpack_from('<I', data, off + chead + 4 * i)[0] for i in range(n)]
        elif ctype == RES_XML_START_ELEMENT:
            ns, name_idx, attr_start, attr_size, attr_count = struct.unpack_from('<IIHHH', data, off + chead)
            name = strings[name_idx] if name_idx < len(strings) else '?'
            attrs = []
            for i in range(attr_count):
                a = off + chead + attr_start + i * attr_size
                a_ns, a_name, a_raw = struct.unpack_from('<III', data, a)
                a_type = data[a + 15]
                a_data = struct.unpack_from('<I', data, a + 16)[0]
                attr_name = strings[a_name] if a_name < len(strings) else ''
                # 属性名优先用字符串池里的字面量；只有为空时才按资源 ID 反查
                if not attr_name and a_name < len(res_map):
                    attr_name = ATTR_NAMES.get(res_map[a_name], '0x%08x' % res_map[a_name])
                if a_raw != 0xFFFFFFFF and a_raw < len(strings):
                    val = strings[a_raw]
                elif a_type == TYPE_STRING and a_data < len(strings):
                    val = strings[a_data]
                elif a_type == TYPE_INT_BOOLEAN:
                    val = 'true' if a_data else 'false'
                elif a_type == TYPE_INT_DEC:
                    val = str(a_data)
                elif a_type == TYPE_INT_HEX:
                    val = '0x%x' % a_data
                elif a_type == TYPE_REFERENCE:
                    val = '@ref/0x%08x' % a_data
                else:
                    val = '0x%x' % a_data
                attrs.append((attr_name, val))
            out.append(('  ' * depth) + '<' + name +
                       ('' if not attrs else '\n' + ''.join(
                           '%s  @%s=%r\n' % ('  ' * depth, k, v) for k, v in attrs)) + '>')
            depth += 1
        elif ctype == RES_XML_END_ELEMENT:
            depth = max(0, depth - 1)
        off += csize
    return '\n'.join(out)


def main():
    data = open(sys.argv[1], 'rb').read()
    text = parse(data)
    if len(sys.argv) > 2:
        open(sys.argv[2], 'w', encoding='utf-8').write(text)
        print('已写入 ' + sys.argv[2])
    else:
        print(text)


if __name__ == '__main__':
    main()
