#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Hash helpers for reverse-kit manifests."""
from __future__ import print_function

import hashlib
import os
from pathlib import Path


def sha256_file(path):
    h = hashlib.sha256()
    with open(str(path), 'rb') as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


def file_record(path, base):
    p = Path(path)
    return {
        'path': str(p.relative_to(base)).replace('\\', '/'),
        'bytes': p.stat().st_size,
        'sha256': sha256_file(p),
    }


def tree_hashes(paths, base):
    out = []
    for item in paths:
        p = Path(item)
        if p.is_file():
            out.append(file_record(p, base))
        elif p.is_dir():
            for child in sorted(p.rglob('*')):
                if child.is_file():
                    out.append(file_record(child, base))
    return out


def same_file(a, b):
    return Path(a).stat().st_size == Path(b).stat().st_size and sha256_file(a) == sha256_file(b)


def ensure_under(path, allowed_root):
    target = Path(path).resolve()
    root = Path(allowed_root).resolve()
    try:
        target.relative_to(root)
        return True
    except ValueError:
        return False
