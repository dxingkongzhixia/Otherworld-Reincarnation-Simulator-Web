# -*- coding: utf-8 -*-
"""异世界转生模拟器 · 网页复刻版本地服务

做三件事：
  1. 静态托管 web/（这样双击 index.html 之外，还有一条 http:// 的路）
  2. 提供 v1 原生 SQLite 存档 API（/api/*），存档落在 saves/isekai.db
  3. ADR-0061 起，把 v4 StorePort RPC 同源挂到 /api/v1/store/rpc（库默认
     saves/isekai-v4.db），这样 http 页面开箱默认的 `local` 存储只要
     `python tools/serve.py` 一条命令就能用，不必再另起 store_server.py

为什么需要它：浏览器里没有可用的 SQLite。
  - file:// 下不能 fetch 本地 .wasm，也没有 OPFS，sql.js / wa-sqlite 都跑不起来；
  - 就算跑起来，JS 版 SQLite 也写不回磁盘（持久化还得靠 localStorage / IndexedDB）。
所以真正的 SQLite 只能放在一个本地进程里，网页通过 HTTP 跟它说话。

网页版现在是**两种默认**（ADR-0057 / ADR-0061）：
  - 双击 index.html（file://）→ 默认 v4：sql.js + IndexedDB，不依赖本服务
  - 跑本脚本（http://）→ 默认 local：LocalSqliteStore 走同源 v4 RPC，存档进 v4 库
  - 显式 `?store=v1` 仍强制旧路径：localStorage / 本服务的 /api/* v3 库，且不加载 sql.js

两套库是分开的，互不迁移、互不覆盖：
  - --db       v1/v3 库（/api/*，?store=v1 使用）
  - --v4-db    v4 库（/api/v1/store/rpc，http 默认 local 使用）

用法：
  python tools/serve.py                 # http://127.0.0.1:8787 ，自动开浏览器
  python tools/serve.py --port 9000     # 换端口
  python tools/serve.py --no-open       # 不自动开浏览器
  python tools/serve.py --db D:\\x.db    # 换 v1 库文件
  python tools/serve.py --v4-db D:\\v4.db  # 换 v4 库文件

仅标准库，兼容 Python 3.8。
"""
from __future__ import print_function

import argparse
import io
import json
import os
import sqlite3
import sys
import threading
import webbrowser
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
WEB_DIR = os.path.join(PROJECT, 'web')
SCHEMA = os.path.join(PROJECT, 'db', 'schema.sql')

API_PREFIX = '/api/'
STORE_RPC_PATH = '/api/v1/store/rpc'

# ADR-0061: serve.py shares the v4 store engine with tools/store_server.py so
# the same-origin RPC and the standalone process cannot drift apart.
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import store_server  # noqa: E402  (project-local tools module)

# 直接查 /api/health 时返回的字段名映射：DB 列 -> 前端字段
PLAYER_COLS = [
    ('level', 'level'),
    ('un_experience', 'unExperience'),
    ('use_progress_exp', 'useProgressExp'),
    ('attribute', 'attribute'),
    ('reset_unmber', 'resetUnmber'),
    ('power_att', 'powerAtt'),
    ('wisdom_att', 'wisdomAtt'),
    ('physique_att', 'physiqueAtt'),
    ('family_att', 'familyAtt'),
    ('gift_talents', 'giftTalents'),
    ('gifts_today', 'giftsToday'),
    ('gift_day', 'giftDay'),
    ('un_used_time', 'unUsedTime'),
    ('event_votes_json', 'eventVotes'),
]

DEFAULTS = {
    'level': 0, 'unExperience': 0, 'useProgressExp': 0, 'attribute': 0,
    'resetUnmber': 1, 'powerAtt': 0, 'wisdomAtt': 0, 'physiqueAtt': 0,
    'familyAtt': 0, 'giftTalents': 0, 'giftsToday': 0, 'giftDay': '', 'unUsedTime': '',
    'eventVotes': {},
}

now = lambda: datetime.utcnow().strftime('%Y-%m-%dT%H:%M:%SZ')


def connect(db_path):
    conn = sqlite3.connect(db_path, timeout=5)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys = ON')
    return conn


def ensure_column(conn, table, column, ddl):
    cols = [r[1] for r in conn.execute('PRAGMA table_info(%s)' % table).fetchall()]
    if cols and column not in cols:
        conn.execute('ALTER TABLE %s ADD COLUMN %s %s' % (table, column, ddl))


def init_db(db_path):
    os.makedirs(os.path.dirname(db_path) or '.', exist_ok=True)
    with io.open(SCHEMA, encoding='utf-8') as fh:
        ddl = fh.read()
    conn = connect(db_path)
    try:
        conn.executescript(ddl)
        # ?????v3 bond_roles ???? gift_number????????????? 5?
        ensure_column(conn, 'bond_roles', 'gift_number', 'INTEGER NOT NULL DEFAULT 5')
        ensure_column(conn, 'player_state', 'un_used_time', "TEXT NOT NULL DEFAULT ''")
        ensure_column(conn, 'player_state', 'event_votes_json', "TEXT NOT NULL DEFAULT '{}'")
        conn.commit()
    finally:
        conn.close()


def ensure_slot(conn, name):
    row = conn.execute('SELECT id FROM slots WHERE name = ?', (name,)).fetchone()
    if row:
        return row['id']
    cur = conn.execute(
        'INSERT INTO slots(name, created_at, updated_at) VALUES (?, ?, ?)',
        (name, now(), now()),
    )
    return cur.lastrowid


def read_save(conn, slot):
    row = conn.execute('SELECT * FROM slots WHERE name = ?', (slot,)).fetchone()
    if not row:
        return None
    slot_id = row['id']
    player = dict(DEFAULTS)
    prow = conn.execute('SELECT * FROM player_state WHERE slot_id = ?', (slot_id,)).fetchone()
    if prow:
        for col, key in PLAYER_COLS:
            if key == 'eventVotes':
                try:
                    parsed = json.loads(prow[col] or '{}')
                    player[key] = parsed if isinstance(parsed, dict) else {}
                except Exception:
                    player[key] = {}
            else:
                player[key] = prow[col]
    roles = [
        {'id': r['role_id'], 'name': r['name'], 'rank': r['rank'],
         'level': r['level'], 'exp': r['exp'], 'giftMax': r['gift_max'],
         'giftNumber': r['gift_number'], 'giftNumberMax': r['gift_max']}
        for r in conn.execute(
            'SELECT * FROM bond_roles WHERE slot_id = ? ORDER BY role_id', (slot_id,))
    ]
    codes = [r['code'] for r in conn.execute(
        'SELECT code FROM used_codes WHERE slot_id = ? ORDER BY redeemed_at', (slot_id,))]
    return {
        'slot': slot,
        'player': player,
        'roles': roles,
        'usedCodes': codes,
        'livesPlayed': conn.execute(
            'SELECT COUNT(*) AS n FROM lives WHERE slot_id = ?', (slot_id,)).fetchone()['n'],
        'updatedAt': row['updated_at'],
    }


def write_save(conn, slot, payload):
    """整份存档覆盖写。一个事务内完成，避免写一半断电留下半套数据。"""
    player = payload.get('player') or payload
    roles = payload.get('roles') or []
    codes = payload.get('usedCodes') or []
    stamp = now()

    with conn:
        slot_id = ensure_slot(conn, slot)
        conn.execute('UPDATE slots SET updated_at = ? WHERE id = ?', (stamp, slot_id))

        vals = []
        for _col, key in PLAYER_COLS:
            value = player.get(key, DEFAULTS[key])
            if key == 'eventVotes':
                if not isinstance(value, dict):
                    value = {}
                value = json.dumps(value, ensure_ascii=False, separators=(',', ':'))
            vals.append(value)
        cols = [c for c, _k in PLAYER_COLS]
        placeholders = ', '.join('?' * (len(cols) + 2))
        conn.execute(
            'INSERT OR REPLACE INTO player_state(slot_id, %s, updated_at) VALUES (%s)'
            % (', '.join(cols), placeholders),
            [slot_id] + vals + [stamp],
        )

        # 角色表：整表替换（只有 2 行，省得写 diff 逻辑）
        conn.execute('DELETE FROM bond_roles WHERE slot_id = ?', (slot_id,))
        for r in roles:
            conn.execute(
                'INSERT INTO bond_roles(slot_id, role_id, name, rank, level, exp, gift_max, gift_number) '
                'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                (slot_id, r.get('id', 0), r.get('name', ''), r.get('rank', 'SR'),
                 r.get('level', 0), r.get('exp', 0),
                 r.get('giftNumberMax', r.get('giftMax', 10)), r.get('giftNumber', 5)),
            )

        # 礼包码：只增不删，保留首次兑换时间
        existing = set(row['code'] for row in conn.execute(
            'SELECT code FROM used_codes WHERE slot_id = ?', (slot_id,)))
        for code in codes:
            if code and code not in existing:
                conn.execute(
                    'INSERT INTO used_codes(slot_id, code, redeemed_at) VALUES (?, ?, ?)',
                    (slot_id, code, stamp),
                )
    return read_save(conn, slot)


def record_life(conn, slot, run):
    stamp = now()
    with conn:
        slot_id = ensure_slot(conn, slot)
        cur = conn.execute(
            'INSERT INTO lives(slot_id, world, seed, root_id, years, events_played, reason,'
            ' exp_gain, attrs_json, talents_json, created_at)'
            ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            (slot_id, run.get('world', '?'), run.get('seed'), run.get('rootId'),
             run.get('years', 0), run.get('eventsPlayed', 0), run.get('reason', ''),
             run.get('expGain', 0),
             json.dumps(run.get('attrs') or {}, ensure_ascii=False),
             json.dumps(run.get('talents') or [], ensure_ascii=False), stamp),
        )
        life_id = cur.lastrowid
        for i, ev in enumerate(run.get('events') or []):
            if isinstance(ev, list):
                year, content = (ev + [None, ''])[:2]
                event_id = None
            else:
                year = ev.get('year')
                content = ev.get('content', '')
                event_id = ev.get('id')
            conn.execute(
                'INSERT INTO life_events(life_id, seq, year, event_id, content)'
                ' VALUES (?, ?, ?, ?, ?)',
                (life_id, i, year, event_id, content),
            )
    return {'ok': True, 'id': life_id}


def list_lives(conn, slot, limit):
    row = conn.execute('SELECT id FROM slots WHERE name = ?', (slot,)).fetchone()
    if not row:
        return []
    return [dict(r) for r in conn.execute(
        'SELECT id, world, seed, years, events_played, reason, exp_gain, created_at'
        ' FROM lives WHERE slot_id = ? ORDER BY id DESC LIMIT ?', (row['id'], limit))]


def read_run(conn, slot):
    """进行中的一世（原版 isekai_save.json）。没有就返回 None。"""
    srow = conn.execute('SELECT id FROM slots WHERE name = ?', (slot,)).fetchone()
    if not srow:
        return None
    r = conn.execute('SELECT * FROM run_save WHERE slot_id = ?', (srow['id'],)).fetchone()
    if not r:
        return None
    try:
        talent_ids = json.loads(r['talent_ids'])
    except ValueError:
        talent_ids = []
    try:
        consumed = json.loads(r['consumed'])
    except ValueError:
        consumed = []
    try:
        history = json.loads(r['history_json'])
    except ValueError:
        history = []
    return {
        'world': r['world'],
        'rootId': r['root_id'],
        'seed': r['seed'],
        # 原版 save_data 的 14 个字段
        'save': {
            'version': r['version'],
            'eventId': r['event_id'],
            'year': r['year'],
            'ended': bool(r['ended']),
            'str': r['str'], 'wit': r['wit'], 'physique': r['physique'], 'fam': r['fam'],
            'phy': r['phy'], 'lick': r['lick'], 'agi': r['agi'], 'charm': r['charm'],
            'site': r['site'], 'profession': r['profession'],
        },
        # 网页续玩的上下文（原版没有）
        'extras': {
            'talentIds': talent_ids,
            'consumed': consumed,
            'eventsPlayed': r['events_played'],
            'history': history,
        },
        'updatedAt': r['updated_at'],
    }


def write_run(conn, slot, payload):
    save = payload.get('save') or {}
    extras = payload.get('extras') or {}
    stamp = now()
    with conn:
        slot_id = ensure_slot(conn, slot)
        conn.execute('UPDATE slots SET updated_at = ? WHERE id = ?', (stamp, slot_id))
        conn.execute(
            'INSERT OR REPLACE INTO run_save('
            ' slot_id, version, world, root_id, seed, event_id, year, ended,'
            ' str, wit, physique, fam, phy, lick, agi, charm, site, profession,'
            ' talent_ids, consumed, events_played, history_json, updated_at)'
            ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            (
                slot_id,
                save.get('version', 1),
                payload.get('world', ''),
                payload.get('rootId'),
                payload.get('seed'),
                save.get('eventId'),
                save.get('year', 0),
                1 if save.get('ended') else 0,
                save.get('str', 0), save.get('wit', 0), save.get('physique', 0), save.get('fam', 0),
                save.get('phy', 0), save.get('lick', 0), save.get('agi', 0), save.get('charm', 0),
                save.get('site', 0), save.get('profession', 0),
                json.dumps(extras.get('talentIds') or [], ensure_ascii=False),
                json.dumps(extras.get('consumed') or [], ensure_ascii=False),
                extras.get('eventsPlayed', 0),
                json.dumps(extras.get('history') or [], ensure_ascii=False),
                stamp,
            ),
        )
    return read_run(conn, slot)


def delete_run(conn, slot):
    with conn:
        srow = conn.execute('SELECT id FROM slots WHERE name = ?', (slot,)).fetchone()
        if srow:
            conn.execute('DELETE FROM run_save WHERE slot_id = ?', (srow['id'],))
    return {'ok': True, 'run': None}


class Handler(SimpleHTTPRequestHandler):
    db_path = None
    # ADR-0061: v4 store state. `store_v4` is created lazily on the first RPC so
    # a v1-only run (?store=v1 / old clients) leaves no stray v4 database behind.
    store_v4 = None
    v4_db_path = None
    _v4_lock = threading.Lock()

    def __init__(self, *args, **kwargs):
        super(Handler, self).__init__(*args, directory=WEB_DIR, **kwargs)

    # ---------- 工具 ----------
    def log_message(self, fmt, *args):
        if API_PREFIX in (self.path or ''):
            sys.stderr.write('[api] %s %s\n' % (self.command, self.path))
        else:
            super(Handler, self).log_message(fmt, *args)

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        length = int(self.headers.get('Content-Length') or 0)
        if not length:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode('utf-8'))
        except ValueError:
            return {}

    def end_headers(self):
        # 开发期别缓存，改完刷新就生效
        if self.path.endswith(('.html', '.js', '.css')):
            self.send_header('Cache-Control', 'no-store')
        super(Handler, self).end_headers()

    def _slot(self):
        query = self.path.split('?', 1)[1] if '?' in self.path else ''
        for part in query.split('&'):
            if part.startswith('slot='):
                return part[5:] or 'main'
        return 'main'

    # ---------- v4 store RPC（ADR-0061，同源挂载） ----------
    def _v4_store(self):
        with Handler._v4_lock:
            if Handler.store_v4 is None:
                store = store_server.Store(Handler.v4_db_path)
                store.init_db()
                Handler.store_v4 = store
            return Handler.store_v4

    def _store_rpc(self):
        """POST /api/v1/store/rpc: same JSON envelope as tools/store_server.py.

        Deliberately same-origin only: no Access-Control-Allow-Origin here, so a
        random web page cannot drive the local v4 database. A file:// page that
        wants local storage uses the standalone store_server.py (CORS *) or an
        explicit ?localBase=.
        """
        try:
            body = self._body()
            method = body.get('method')
            params = body.get('params') or {}
            result = self._v4_store().dispatch(method, params)
            revision = result.get('revision') if isinstance(result, dict) else None
            return self._json(200, {'ok': True, 'revision': revision, 'data': result})
        except store_server.StoreError as exc:
            return self._json(exc.status, {
                'ok': False,
                'error': {'code': exc.code, 'message': exc.message, 'retryable': False, 'details': exc.details},
            })
        except Exception as exc:  # noqa: BLE001 - 别让页面拿不到响应
            return self._json(500, {
                'ok': False,
                'error': {'code': 'SERVER_UNAVAILABLE', 'message': str(exc), 'retryable': True},
            })

    # ---------- 路由 ----------
    def do_OPTIONS(self):
        # Same-origin pages never preflight a JSON POST; answer OPTIONS for the
        # RPC path only, and without CORS headers (same-origin only, ADR-0061).
        if self.path.split('?', 1)[0] == STORE_RPC_PATH:
            self.send_response(204)
            self.send_header('Allow', 'POST, OPTIONS')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        return self._json(405, {'ok': False, 'error': 'method not allowed'})

    def do_GET(self):
        if not self.path.startswith(API_PREFIX):
            return super(Handler, self).do_GET()
        route = self.path.split('?', 1)[0]
        slot = self._slot()
        conn = connect(self.db_path)
        try:
            if route == '/api/health':
                return self._json(200, {
                    'ok': True,
                    'backend': 'sqlite',
                    'db': os.path.basename(self.db_path),
                    'slot': slot,
                    'schema': conn.execute(
                        "SELECT value FROM schema_meta WHERE key = 'schema_version'"
                    ).fetchone()['value'],
                })
            if route == '/api/save':
                return self._json(200, {'ok': True, 'save': read_save(conn, slot)})
            if route == '/api/lives':
                return self._json(200, {'ok': True, 'lives': list_lives(conn, slot, 30)})
            if route == '/api/run':
                return self._json(200, {'ok': True, 'run': read_run(conn, slot)})
            if route == '/api/life':
                life_id = int((self.path.split('life_id=', 1) + ['0'])[1].split('&')[0] or 0)
                rows = [dict(r) for r in conn.execute(
                    'SELECT seq, year, event_id, content FROM life_events'
                    ' WHERE life_id = ? ORDER BY seq', (life_id,))]
                return self._json(200, {'ok': True, 'events': rows})
            return self._json(404, {'ok': False, 'error': 'unknown route ' + route})
        except Exception as exc:  # noqa: BLE001 - 服务端兜底，别让页面拿不到响应
            return self._json(500, {'ok': False, 'error': '%s: %s' % (type(exc).__name__, exc)})
        finally:
            conn.close()

    def do_PUT(self):
        route = self.path.split('?', 1)[0]

        def action(conn, slot, body):
            if route == '/api/run':
                return {'run': write_run(conn, slot, body)}
            return write_save(conn, slot, body)

        self._mutate(action)

    def do_POST(self):
        route = self.path.split('?', 1)[0]

        # ADR-0061: the http default (`local`) talks to the v4 store on this
        # same origin. The v1 endpoints below are untouched and keep serving
        # `?store=v1` from the separate --db database.
        if route == STORE_RPC_PATH:
            return self._store_rpc()

        def action(conn, slot, body):
            if route == '/api/life':
                return record_life(conn, slot, body)
            if route == '/api/run':
                return {'run': write_run(conn, slot, body)}
            return write_save(conn, slot, body)

        self._mutate(action)

    def do_DELETE(self):
        route = self.path.split('?', 1)[0]

        def action(conn, slot, body):
            if route == '/api/run':
                return delete_run(conn, slot)
            with conn:
                row = conn.execute('SELECT id FROM slots WHERE name = ?', (slot,)).fetchone()
                if row:
                    conn.execute('DELETE FROM slots WHERE id = ?', (row['id'],))
            return {'ok': True, 'save': None}

        self._mutate(action)

    def _mutate(self, action):
        if not self.path.startswith(API_PREFIX):
            return self._json(405, {'ok': False, 'error': 'only /api/* accepts writes'})
        body = self._body()
        slot = body.get('slot') or self._slot()
        conn = connect(self.db_path)
        try:
            result = action(conn, slot, body)
            return self._json(200, dict(result, ok=True))
        except Exception as exc:  # noqa: BLE001
            return self._json(500, {'ok': False, 'error': '%s: %s' % (type(exc).__name__, exc)})
        finally:
            conn.close()


def main():
    parser = argparse.ArgumentParser(description='网页复刻版本地服务 + SQLite 存档')
    parser.add_argument('--port', type=int, default=8787)
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--db', default=os.path.join(PROJECT, 'saves', 'isekai.db'))
    parser.add_argument('--v4-db', default=os.path.join(PROJECT, 'saves', 'isekai-v4.db'),
                        help='v4 store database for /api/v1/store/rpc (http default local)')
    parser.add_argument('--no-open', action='store_true')
    args = parser.parse_args()

    db_path = os.path.abspath(args.db)
    v4_db_path = os.path.abspath(args.v4_db)
    if v4_db_path == db_path:
        parser.error('--v4-db 必须与 --db 不同：v1/v3 与 v4 的 schema 不能共用一个库')
    init_db(db_path)
    Handler.db_path = db_path
    Handler.v4_db_path = v4_db_path
    Handler.store_v4 = None

    url = 'http://%s:%d/' % (args.host, args.port)
    print('web dir : %s' % WEB_DIR)
    print('database: %s  (v1 /api/*, ?store=v1)' % db_path)
    print('v4 store: %s  (%s, http default local)' % (v4_db_path, STORE_RPC_PATH))
    print('serving : %s' % url)

    if not args.no_open:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nbye')
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
