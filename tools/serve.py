# -*- coding: utf-8 -*-
"""异世界转生模拟器 · 网页复刻版本地服务（v6 存储）

做两件事：
  1. 静态托管 web/ 并自动打开浏览器（本地一键启动入口）
  2. 同源挂载 v6 StorePort RPC：POST /api/v1/store/rpc
     （复用 tools/store_server.py 的 Store/dispatch；库文件名默认沿用 saves/isekai-v5.db，内部 schema 自动为 v6）

页面规则（v6 两模式）：
  - 运行本脚本（http://）→ local 模式：LocalSqliteStore（同源 RPC，落磁盘 SQLite）
  - 直接双击 file:// 已不再支持离线浏览器模式；请用 start-local.bat / start-local.sh
  - 服务器模式见 server/api_v1.py + deploy/，页面用 ?store=remote 选择 RemoteSqliteStore

已废弃的 v1 本地 API（/api/save、/api/run、/api/life 等）不再提供。
仅标准库，兼容 Python 3.8。
"""
from __future__ import print_function

import argparse
import json
import os
import sys
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

# Console output must never crash on non-UTF8/legacy Windows code pages (e.g.
# cp1252 English Windows runners): replace unencodable help/error chars instead.
for _stream in (sys.stdout, sys.stderr):
    try:
        if hasattr(_stream, 'reconfigure'):
            _stream.reconfigure(errors='replace')
    except Exception:
        pass

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
WEB_DIR = os.path.join(PROJECT, 'web')
API_PREFIX = '/api/'
STORE_RPC_PATH = '/api/v1/store/rpc'

if HERE not in sys.path:
    sys.path.insert(0, HERE)
import store_server  # noqa: E402  (project-local tools module)


class Handler(SimpleHTTPRequestHandler):
    store = None
    db_path = None

    def __init__(self, *args, **kwargs):
        super(Handler, self).__init__(*args, directory=WEB_DIR, **kwargs)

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

    def _store_rpc(self):
        """POST /api/v1/store/rpc: same JSON envelope as tools/store_server.py.

        Same-origin only: no Access-Control-Allow-Origin here, so a random web
        page cannot drive the local database. A file:// page that wants local
        storage uses the standalone store_server.py (or an explicit ?localBase=).
        """
        try:
            body = self._body()
            method = body.get('method')
            params = body.get('params') or {}
            result = self.store.dispatch(method, params)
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

    def do_OPTIONS(self):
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
        if route == '/api/health':
            try:
                status = self.store.dispatch('status', {})
                return self._json(200, {
                    'ok': True,
                    'backend': 'sqlite',
                    'store': 'v6',
                    'db': os.path.basename(self.db_path),
                    'schema': status.get('schemaVersion'),
                    'revision': status.get('revision'),
                })
            except Exception as exc:  # noqa: BLE001
                return self._json(500, {'ok': False, 'error': '%s: %s' % (type(exc).__name__, exc)})
        return self._json(404, {'ok': False, 'error': 'unknown route ' + route})

    def do_POST(self):
        route = self.path.split('?', 1)[0]
        if route == STORE_RPC_PATH:
            return self._store_rpc()
        if self.path.startswith(API_PREFIX):
            return self._json(404, {'ok': False, 'error': 'unknown route ' + route})
        return self._json(405, {'ok': False, 'error': 'static files do not accept POST'})

    def do_PUT(self):
        if self.path.startswith(API_PREFIX):
            return self._json(404, {'ok': False, 'error': 'unknown route ' + self.path.split('?', 1)[0]})
        return self._json(405, {'ok': False, 'error': 'static files do not accept PUT'})

    def do_DELETE(self):
        if self.path.startswith(API_PREFIX):
            return self._json(404, {'ok': False, 'error': 'unknown route ' + self.path.split('?', 1)[0]})
        return self._json(405, {'ok': False, 'error': 'static files do not accept DELETE'})


def main():
    parser = argparse.ArgumentParser(description='网页复刻版本地服务 + v6 SQLite 存档')
    parser.add_argument('--port', type=int, default=8787)
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--db', default=os.path.join(PROJECT, 'saves', 'isekai-v5.db'))
    parser.add_argument('--no-open', action='store_true')
    args = parser.parse_args()

    db_path = os.path.abspath(args.db)
    store = store_server.Store(db_path, store_kind='local')
    store.init_db()
    Handler.store = store
    Handler.db_path = db_path

    try:
        server = ThreadingHTTPServer((args.host, args.port), Handler)
    except OSError as exc:
        sys.stderr.write(
            '错误：无法监听 %s:%d（%s）。端口可能已被占用，请关闭占用该端口的程序，'
            '或使用 --port 指定其他端口（例如 --port 8788）。\n'
            % (args.host, args.port, exc)
        )
        return 1

    url = 'http://%s:%d/' % (args.host, args.port)
    print('web dir : %s' % WEB_DIR)
    print('database: %s  (v6 SQLite, store RPC)' % db_path)
    print('serving : %s' % url)

    if not args.no_open:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nbye')
    finally:
        server.server_close()
    return 0


if __name__ == '__main__':
    sys.exit(main())
