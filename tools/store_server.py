#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Local StorePort server (v6 SQLite, JSON-RPC over HTTP).

Schema v6 stores the four mutable state blocks (profile / activeRun /
awardRain / pluginState) as one JSON document in save_state.data_json.
lives / life_events stay relational for history queries; event_votes / event_stats
store per-voter votes and aggregate deltas.

ADR-0061: tools/serve.py mounts this same Store/dispatch on its own origin at
the same path, so the http default (`?store=local`) works with just
`python tools/serve.py`. This standalone process remains the default target
for `?store=local` from a file:// page (127.0.0.1:8794) and explicit ?localBase=.

Usage:
  python tools/store_server.py --db _tmp/local-store-v6.db --port 8794
  POST /api/v1/store/rpc  {"method":"snapshot","params":{}}
"""
from __future__ import print_function

import argparse
import base64
import copy
import json
import os
import re
import sqlite3
import tempfile
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SCHEMA_V6 = PROJECT_ROOT / 'db' / 'schema-v6.sql'
PROFILE_ID = 'local:main'
GUEST_ID = 'local-guest:main'
# ADR-0111: content worlds are data-driven; accept any world id matching the
# content-pack id grammar instead of a fixed magic/xiuxian/city allowlist.
LEGACY_WORLDS = {'magic', 'xiuxian', 'city'}
WORLD_ID_RE = re.compile(r'^[a-z0-9][a-z0-9_-]{0,63}$')
STORE_RPC_PATH = '/api/v1/store/rpc'
SCHEMA_VERSION = '6'


def is_valid_world_id(world):
    return bool(WORLD_ID_RE.match(text_of(world).strip()))


def now():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


class StoreError(Exception):
    def __init__(self, code, message, status=400, details=None):
        Exception.__init__(self, message)
        self.code = code
        self.message = message
        self.status = status
        self.details = details or {}


def q(con, sql, params=()):
    return con.execute(sql, params).fetchall()


def q1(con, sql, params=()):
    return con.execute(sql, params).fetchone()


def to_int(value, default=0):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def parse_json(value, default):
    if value is None or value == '':
        return default
    try:
        return json.loads(value)
    except Exception:
        return default


def text_of(value, default=''):
    return default if value is None else str(value)


def is_object(value):
    return isinstance(value, dict)


def table_exists(con, name):
    return bool(q1(con, "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)))


def table_columns(con, table):
    try:
        return [r['name'] for r in q(con, 'PRAGMA table_info(%s)' % table)]
    except Exception:
        return []


def row_get(row, key, default=None):
    if row is None:
        return default
    try:
        keys = row.keys()
    except Exception:
        return default
    return row[key] if key in keys else default


def blank_role(role_id, rank):
    return {
        'id': role_id, 'name': '白洛竹', 'rank': rank, 'level': 0, 'exp': 0,
        'giftNumber': 5, 'giftNumberMax': 10, 'giftMax': 10,
    }


def blank_profile():
    return {
        'level': 0,
        'unExperience': 0,
        'useProgressExp': 0,
        'attribute': 0,
        'resetUnmber': 1,
        'powerAtt': 0,
        'wisdomAtt': 0,
        'physiqueAtt': 0,
        'familyAtt': 0,
        'giftTalents': 0,
        'giftsToday': 0,
        'giftDay': '',
        'unUsedTime': '',
        'usedCodes': [],
        'roles': [blank_role(0, 'SR'), blank_role(1, 'SSR')],
    }


def blank_state():
    return {'profile': blank_profile(), 'activeRun': None, 'awardRain': None, 'pluginState': {}}


def normalize_state(value):
    state = copy.deepcopy(value) if is_object(value) else {}
    if not is_object(state.get('profile')):
        state['profile'] = blank_profile()
    profile = state['profile']
    profile.pop('eventVotes', None)
    if not isinstance(profile.get('roles'), list):
        profile['roles'] = blank_profile()['roles']
    if not isinstance(profile.get('usedCodes'), list):
        profile['usedCodes'] = []
    if not is_object(state.get('activeRun')):
        state['activeRun'] = None
    if not is_object(state.get('awardRain')):
        state['awardRain'] = None
    if not is_object(state.get('pluginState')):
        state['pluginState'] = {}
    return state


def merge_profile(current, incoming):
    if not is_object(incoming):
        return current
    out = dict(current or {})
    out.update(copy.deepcopy(incoming))
    out.pop('eventVotes', None)
    if not isinstance(out.get('roles'), list):
        out['roles'] = blank_profile()['roles']
    if not isinstance(out.get('usedCodes'), list):
        out['usedCodes'] = []
    return out


def normalize_award_rain(rain):
    if not is_object(rain):
        return None
    ts = now()
    total = rain.get('totalExp')
    if total is None:
        total = rain.get('total', 0)
    collected = rain.get('collectedExp')
    if collected is None:
        collected = rain.get('collected', 0)
    balls = []
    raw_balls = rain.get('balls') if isinstance(rain.get('balls'), list) else []
    for i, b in enumerate(raw_balls):
        ball = b if is_object(b) else {}
        value = ball.get('collectedAt') or (ts if ball.get('collected') else None)
        kind = ball.get('kind') or ('gold' if ball.get('gold') else 'white')
        side = 'right' if ball.get('side') == 'right' else 'left'
        balls.append({
            'id': to_int(ball.get('id') if ball.get('id') is not None else i + 1),
            'value': to_int(ball.get('value')),
            'kind': kind,
            'side': side,
            'collectedAt': value,
        })
    all_collected = bool(balls) and all(bool(b.get('collectedAt')) for b in balls)
    status = rain.get('status') or ('completed' if all_collected else 'pending')
    return {
        'id': None if rain.get('id') is None else str(rain.get('id')),
        'seed': None if rain.get('seed') is None else to_int(rain.get('seed')),
        'level': to_int(rain.get('level')),
        'totalExp': to_int(total),
        'collectedExp': to_int(collected),
        'status': status,
        'balls': balls,
    }


def state_dumps(state):
    return json.dumps(state, ensure_ascii=False, separators=(',', ':'))


# Only used by v5 -> v6 legacy eventVotes migration (historical worlds).
VOTE_WORLDS = {'magic', 'xiuxian', 'city'}


def vote_voter_key(profile_id):
    return 'profile:' + text_of(profile_id, 'local:main')


def normalize_vote_world(world):
    w = text_of(world).strip()
    if not is_valid_world_id(w):
        raise StoreError('VALIDATION_FAILED', 'invalid event world: %s' % w, 400)
    return w


def normalize_event_id(event_id):
    value = text_of(event_id).strip()
    if not value or len(value) > 128:
        raise StoreError('VALIDATION_FAILED', 'invalid eventId', 400)
    return value


def normalize_vote_value(value):
    try:
        v = int(value)
    except (TypeError, ValueError):
        raise StoreError('VALIDATION_FAILED', 'vote value must be 1, -1 or 0', 400)
    if v not in (-1, 0, 1):
        raise StoreError('VALIDATION_FAILED', 'vote value must be 1, -1 or 0', 400)
    return v


def normalize_voter_key(voter_key):
    value = text_of(voter_key).strip()
    if not value:
        raise StoreError('VALIDATION_FAILED', 'voterKey is required', 400)
    return value


def get_event_stats(con, world, event_ids, voter_key):
    w = normalize_vote_world(world)
    voter = normalize_voter_key(voter_key)
    ids = []
    seen = set()
    for raw in (event_ids if isinstance(event_ids, list) else []):
        eid = text_of(raw).strip()
        if not eid or eid in seen:
            continue
        seen.add(eid)
        ids.append(eid)
        if len(ids) >= 500:
            break
    out = {}
    for eid in ids:
        out[eid] = {'world': w, 'eventId': eid, 'likeDelta': 0, 'dislikeDelta': 0, 'myVote': 0}
    if not ids:
        return out
    placeholders = ','.join(['?'] * len(ids))
    for row in q(con, 'SELECT event_id, like_delta, dislike_delta FROM event_stats WHERE world = ? AND event_id IN (' + placeholders + ')', [w] + ids):
        eid = str(row['event_id'])
        if eid in out:
            out[eid]['likeDelta'] = to_int(row['like_delta'])
            out[eid]['dislikeDelta'] = to_int(row['dislike_delta'])
    for row in q(con, 'SELECT event_id, value FROM event_votes WHERE voter_key = ? AND world = ? AND event_id IN (' + placeholders + ')', [voter, w] + ids):
        eid = str(row['event_id'])
        v = to_int(row['value'])
        if eid in out and v in (-1, 1):
            out[eid]['myVote'] = v
    return out


def apply_event_vote(con, voter_key, world, event_id, value):
    w = normalize_vote_world(world)
    eid = normalize_event_id(event_id)
    voter = normalize_voter_key(voter_key)
    nxt = normalize_vote_value(value)
    old_row = q1(con, 'SELECT value FROM event_votes WHERE voter_key = ? AND world = ? AND event_id = ?', (voter, w, eid))
    old = to_int(old_row['value']) if old_row and to_int(old_row['value']) in (-1, 1) else 0
    stat = q1(con, 'SELECT like_delta, dislike_delta FROM event_stats WHERE world = ? AND event_id = ?', (w, eid))
    like = to_int(stat['like_delta']) if stat else 0
    dislike = to_int(stat['dislike_delta']) if stat else 0
    if old != nxt:
        like = max(0, like + (1 if nxt == 1 else 0) - (1 if old == 1 else 0))
        dislike = max(0, dislike + (1 if nxt == -1 else 0) - (1 if old == -1 else 0))
        ts = now()
        if nxt == 0:
            con.execute('DELETE FROM event_votes WHERE voter_key = ? AND world = ? AND event_id = ?', (voter, w, eid))
        else:
            con.execute(
                'INSERT INTO event_votes(voter_key, world, event_id, value, updated_at) VALUES (?, ?, ?, ?, ?) '
                'ON CONFLICT(voter_key, world, event_id) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
                (voter, w, eid, nxt, ts),
            )
        con.execute(
            'INSERT INTO event_stats(world, event_id, like_delta, dislike_delta, updated_at) VALUES (?, ?, ?, ?, ?) '
            'ON CONFLICT(world, event_id) DO UPDATE SET like_delta=excluded.like_delta, dislike_delta=excluded.dislike_delta, updated_at=excluded.updated_at',
            (w, eid, like, dislike, ts),
        )
    return {'ok': True, 'world': w, 'eventId': eid, 'value': nxt, 'myVote': nxt, 'likeDelta': like, 'dislikeDelta': dislike}


def migrate_v5_to_v6(con):
    """Migrate an open v5 connection to schema v6 (event_votes/event_stats).

    Reads the legacy ``profile.eventVotes`` map *before* normalize_state strips
    it, records one row per profile/event and rebuilds aggregate deltas across
    all profiles stored in this database file.
    """
    con.executescript(SCHEMA_V6.read_text(encoding='utf-8'))
    con.execute('BEGIN IMMEDIATE')
    try:
        ts = now()
        for row in q(con, 'SELECT profile_id, data_json FROM save_state ORDER BY profile_id'):
            pid = row['profile_id']
            raw_state = parse_json(row['data_json'], {})
            raw_profile = raw_state.get('profile') if is_object(raw_state) and is_object(raw_state.get('profile')) else {}
            votes = raw_profile.get('eventVotes') if is_object(raw_profile.get('eventVotes')) else {}
            for key, raw in votes.items():
                try:
                    val = int(raw)
                except (TypeError, ValueError):
                    continue
                if val not in (-1, 1):
                    continue
                text = text_of(key)
                if ':' not in text:
                    continue
                world, eid = text.split(':', 1)
                if world not in VOTE_WORLDS or not eid or len(eid) > 128:
                    continue
                apply_event_vote(con, vote_voter_key(pid), world, eid, val)
            state = normalize_state(raw_state)
            con.execute('UPDATE save_state SET data_json = ?, updated_at = ? WHERE profile_id = ?',
                        (state_dumps(state), ts, pid))
        con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', ?)", (SCHEMA_VERSION,))
        if not q1(con, 'SELECT 1 FROM schema_migrations WHERE version = 6'):
            con.execute("INSERT OR REPLACE INTO schema_migrations(version, name, checksum, applied_at) VALUES (6, 'v5-to-v6-event-votes', 'inline', ?)", (ts,))
        con.commit()
    except Exception:
        try:
            con.rollback()
        except Exception:
            pass
        raise


def ensure_database(db_path, store_kind='local'):
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(db_path))
    con.row_factory = sqlite3.Row
    try:
        con.execute('PRAGMA foreign_keys = ON')
        con.execute('PRAGMA busy_timeout = 5000')
        has_meta = q1(con, "SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_meta'")
        if not has_meta:
            con.executescript(SCHEMA_V6.read_text(encoding='utf-8'))
            ts = now()
            con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', ?)", (SCHEMA_VERSION,))
            con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('store_kind', ?)", (store_kind,))
            con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('created_at', ?)", (ts,))
            con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('updated_at', ?)", (ts,))
            if not q1(con, 'SELECT 1 FROM schema_migrations WHERE version = 6'):
                con.execute("INSERT OR REPLACE INTO schema_migrations(version, name, checksum, applied_at) VALUES (6, 'schema-v6', 'inline', ?)", (ts,))
            con.commit()
            return
        version = q1(con, "SELECT value FROM schema_meta WHERE key='schema_version'")
        if not version:
            raise StoreError('MIGRATION_REQUIRED', 'schema_version missing', 409)
        if version['value'] == '5':
            migrate_v5_to_v6(con)
            return
        if version['value'] != SCHEMA_VERSION:
            raise StoreError('MIGRATION_REQUIRED', 'database schema is %s, expected %s (v4 and older saves are discarded)' % (version['value'], SCHEMA_VERSION), 409)
    finally:
        con.close()


class Store(object):
    def __init__(self, db_path, profile_id=PROFILE_ID, guest_id=GUEST_ID,
                 display_name='local', account_id=None, kind='local-guest',
                 store_kind='local', backend='local-sqlite', source='local'):
        self.db_path = str(db_path)
        self.profile_id = profile_id
        self.guest_id = guest_id
        self.display_name = display_name
        self.account_id = account_id
        self.kind = kind
        self.store_kind = store_kind
        self.backend = backend
        self.source = source

    def connect(self):
        con = sqlite3.connect(self.db_path)
        con.row_factory = sqlite3.Row
        con.execute('PRAGMA foreign_keys = ON')
        con.execute('PRAGMA busy_timeout = 5000')
        return con

    def init_db(self):
        ensure_database(self.db_path, self.store_kind)
        con = self.connect()
        try:
            self.ensure_profile(con)
            con.commit()
        finally:
            con.close()

    def ensure_profile(self, con):
        row = q1(con, 'SELECT id FROM profiles WHERE id = ?', (self.profile_id,))
        if not row:
            ts = now()
            con.execute(
                'INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) '
                'VALUES (?, ?, ?, ?, ?, 0, ?, ?)',
                (self.profile_id, self.account_id, self.guest_id, self.kind, self.display_name, ts, ts),
            )
        if not q1(con, 'SELECT profile_id FROM save_state WHERE profile_id = ?', (self.profile_id,)):
            con.execute(
                'INSERT INTO save_state(profile_id, data_json, updated_at) VALUES (?, ?, ?)',
                (self.profile_id, state_dumps(blank_state()), now()),
            )

    def revision(self, con):
        row = q1(con, 'SELECT revision FROM profiles WHERE id = ?', (self.profile_id,))
        if not row:
            raise StoreError('NOT_FOUND', 'profile not found', 404)
        return to_int(row['revision'])

    def check_revision(self, con, expected):
        current = self.revision(con)
        if expected is not None and to_int(expected, -1) != current:
            raise StoreError('REVISION_CONFLICT', 'profile revision changed', 409, {
                'serverRevision': current,
                'clientRevision': to_int(expected),
                'userAction': 'review-and-choose',
            })
        return current

    def bump(self, con, reason):
        ts = now()
        current = self.revision(con) + 1
        con.execute('UPDATE profiles SET revision = ?, updated_at = ? WHERE id = ?', (current, ts, self.profile_id))
        con.execute(
            'INSERT INTO save_revisions(profile_id, revision, reason, snapshot_hash, source, created_at) '
            'VALUES (?, ?, ?, ?, ?, ?)',
            (self.profile_id, current, reason or 'local-store', 'py:' + str(current), self.source, ts),
        )
        return current

    def load_state(self, con):
        row = q1(
            con,
            'SELECT p.revision, p.updated_at, s.data_json FROM profiles p '
            'LEFT JOIN save_state s ON s.profile_id = p.id WHERE p.id = ?',
            (self.profile_id,),
        )
        if not row:
            raise StoreError('NOT_FOUND', 'profile not found', 404)
        state = normalize_state(parse_json(row['data_json'], {}))
        return state, to_int(row['revision']), text_of(row['updated_at']) or now()

    def save_state(self, con, state, ts=None):
        con.execute(
            'INSERT INTO save_state(profile_id, data_json, updated_at) VALUES (?, ?, ?) '
            'ON CONFLICT(profile_id) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at',
            (self.profile_id, state_dumps(normalize_state(state)), ts or now()),
        )

    def snapshot(self, con):
        state, revision, updated_at = self.load_state(con)
        return {
            'format': 'isekai-save-snapshot',
            'formatVersion': 6,
            'revision': revision,
            'updatedAt': updated_at,
            'profile': state['profile'],
            'activeRun': state['activeRun'],
            'awardRain': state['awardRain'],
            'pluginState': state['pluginState'],
        }

    def _voter_key(self, params):
        if self.store_kind == 'hosted':
            return normalize_voter_key(params.get('voterKey'))
        return vote_voter_key(self.profile_id)

    def get_event_stats(self, con, params):
        return get_event_stats(con, params.get('world'), params.get('eventIds') or [], self._voter_key(params))

    def set_event_vote(self, con, params):
        return apply_event_vote(con, self._voter_key(params), params.get('world'), params.get('eventId'), params.get('value'))

    def checkpoint(self, con, params):
        self.check_revision(con, params.get('expectedRevision'))
        state, _, _ = self.load_state(con)
        if params.get('profile'):
            state['profile'] = merge_profile(state['profile'], params['profile'])
        if 'activeRun' in params:
            active = params.get('activeRun')
            if active is not None:
                if not is_object(active):
                    raise StoreError('VALIDATION_FAILED', 'activeRun must be an object or null', 400)
                world = text_of(active.get('world'))
                if not is_valid_world_id(world):
                    raise StoreError('VALIDATION_FAILED', 'activeRun.world is invalid', 400)
            state['activeRun'] = active
        if params.get('awardRain'):
            state['awardRain'] = normalize_award_rain(params['awardRain'])
        if params.get('pluginState'):
            for plugin_id, value in params['pluginState'].items():
                item = value if is_object(value) else {}
                state['pluginState'][plugin_id] = {
                    'version': to_int(item.get('version'), 1),
                    'state': item.get('state') if is_object(item.get('state')) else {},
                }
        self.save_state(con, state)
        revision = self.bump(con, params.get('reason') or 'checkpoint')
        return {'ok': True, 'revision': revision, 'snapshot': self.snapshot(con)}

    def record_life(self, con, params):
        self.check_revision(con, params.get('expectedRevision'))
        state, _, _ = self.load_state(con)
        if params.get('profile'):
            state['profile'] = merge_profile(state['profile'], params['profile'])
        life = params.get('life') or params
        events = params.get('events')
        if not isinstance(events, list):
            events = life.get('events') if isinstance(life.get('events'), list) else []
        life_id = params.get('lifeId') or life.get('id') or ('life-%s' % int(datetime.now().timestamp() * 1000))
        rain = normalize_award_rain(params.get('awardRain')) if params.get('awardRain') else state.get('awardRain')
        if params.get('awardRain'):
            state['awardRain'] = rain
        world = text_of(life.get('world'), 'magic')
        if not is_valid_world_id(world):
            raise StoreError('VALIDATION_FAILED', 'life.world is invalid', 400)
        con.execute(
            'INSERT INTO lives(id, profile_id, world, seed, root_id, years, events_played, reason, exp_gain, attrs_json, talents_json, award_rain_id, created_at) '
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            (life_id, self.profile_id, world,
             None if life.get('seed') is None else to_int(life.get('seed')),
             None if life.get('rootId') is None else str(life.get('rootId')),
             to_int(life.get('years')), to_int(life.get('eventsPlayed')), text_of(life.get('reason')),
             to_int(life.get('expGain')), state_dumps(life.get('attrs') or {}), state_dumps(life.get('talents') or []),
             life.get('awardRainId') or (rain.get('id') if is_object(rain) else None), now()),
        )
        for index, event in enumerate(events):
            eid = event.get('eventId', event.get('id'))
            con.execute(
                'INSERT INTO life_events(profile_id, life_id, seq, year, event_id, content, delta) VALUES (?, ?, ?, ?, ?, ?, ?)',
                (self.profile_id, life_id, to_int(event.get('seq'), index),
                 None if event.get('year') is None else to_int(event.get('year')),
                 None if eid is None else str(eid),
                 text_of(event.get('content')), text_of(event.get('delta'))),
            )
        state['activeRun'] = None
        self.save_state(con, state)
        revision = self.bump(con, params.get('reason') or 'record-life')
        return {'ok': True, 'revision': revision, 'lifeId': life_id, 'snapshot': self.snapshot(con)}

    def collect_award(self, con, params):
        self.check_revision(con, params.get('expectedRevision'))
        state, revision_now, _ = self.load_state(con)
        rain = state.get('awardRain')
        if not is_object(rain) or str(rain.get('id')) != str(params.get('rainId')):
            raise StoreError('NOT_FOUND', 'award rain not found', 404)
        ball_id = to_int(params.get('ballId'))
        ball = None
        for item in rain.get('balls') or []:
            if to_int(item.get('id')) == ball_id:
                ball = item
                break
        if ball is None:
            raise StoreError('NOT_FOUND', 'award ball not found', 404)
        profile = state['profile']
        if ball.get('collectedAt') or ball.get('collected'):
            return {'ok': True, 'revision': revision_now, 'collectedExp': to_int(rain.get('collectedExp')),
                    'unExperience': to_int(profile.get('unExperience')), 'rainStatus': rain.get('status'), 'idempotent': True}
        ts = now()
        value = to_int(ball.get('value'))
        ball['collectedAt'] = ts
        ball['collected'] = True
        collected = to_int(rain.get('collectedExp')) + value
        un_experience = to_int(profile.get('unExperience')) + value
        rain['collectedExp'] = collected
        if collected >= to_int(rain.get('totalExp')):
            rain['status'] = 'completed'
        profile['unExperience'] = un_experience
        self.save_state(con, state, ts)
        revision = self.bump(con, params.get('reason') or 'award-collect')
        return {'ok': True, 'revision': revision, 'collectedExp': collected,
                'unExperience': un_experience, 'rainStatus': rain.get('status')}

    def clear_run(self, con, params):
        self.check_revision(con, params.get('expectedRevision'))
        state, _, _ = self.load_state(con)
        state['activeRun'] = None
        self.save_state(con, state)
        revision = self.bump(con, params.get('reason') or 'clear-run')
        return {'ok': True, 'revision': revision, 'snapshot': self.snapshot(con)}

    def list_lives(self, con, params):
        limit = max(1, min(100, to_int(params.get('limit'), 30)))
        rows = q(con, 'SELECT id, world, years, events_played, reason, exp_gain, created_at FROM lives WHERE profile_id = ? ORDER BY created_at DESC, id DESC LIMIT ?', (self.profile_id, limit))
        return [{'id': r['id'], 'world': r['world'], 'years': to_int(r['years']), 'eventsPlayed': to_int(r['events_played']),
                 'reason': r['reason'], 'expGain': to_int(r['exp_gain']), 'createdAt': r['created_at']} for r in rows]

    def load_life(self, con, params):
        life_id = params.get('lifeId')
        life = q1(con, 'SELECT * FROM lives WHERE id = ? AND profile_id = ?', (life_id, self.profile_id))
        if not life:
            raise StoreError('NOT_FOUND', 'life not found', 404)
        events = [{'seq': to_int(e['seq']), 'year': None if e['year'] is None else to_int(e['year']),
                   'eventId': e['event_id'], 'content': e['content'], 'delta': e['delta']}
                  for e in q(con, 'SELECT seq, year, event_id, content, delta FROM life_events WHERE life_id = ? ORDER BY seq', (life_id,))]
        return {'id': life['id'], 'world': life['world'], 'seed': life['seed'], 'rootId': life['root_id'],
                'years': to_int(life['years']), 'eventsPlayed': to_int(life['events_played']),
                'reason': life['reason'], 'expGain': to_int(life['exp_gain']),
                'attrs': parse_json(life['attrs_json'], {}), 'talents': parse_json(life['talents_json'], []),
                'createdAt': life['created_at'], 'events': events}

    def load_plugin(self, con, params):
        state, _, updated_at = self.load_state(con)
        item = state['pluginState'].get(params.get('pluginId'))
        if not item:
            return None
        return {'pluginId': params.get('pluginId'), 'version': to_int(item.get('version'), 1),
                'state': item.get('state') if is_object(item.get('state')) else {}, 'updatedAt': updated_at}

    def save_plugin(self, con, params):
        self.check_revision(con, params.get('expectedRevision'))
        state, _, _ = self.load_state(con)
        value = params.get('state') if is_object(params.get('state')) else {}
        state['pluginState'][params.get('pluginId')] = {
            'version': to_int(value.get('version'), 1),
            'state': value.get('state') if is_object(value.get('state')) else {},
        }
        self.save_state(con, state)
        revision = self.bump(con, 'plugin-state')
        return {'ok': True, 'revision': revision, 'pluginState': self.load_plugin(con, params)}

    def export_bundle(self, con, params):
        tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.sqlite')
        tmp.close()
        try:
            src = sqlite3.connect(self.db_path)
            dst = sqlite3.connect(tmp.name)
            try:
                src.backup(dst)
            finally:
                dst.close()
                src.close()
            with open(tmp.name, 'rb') as f:
                data = f.read()
            return {'ok': True, 'bytesBase64': base64.b64encode(data).decode('ascii'), 'byteLength': len(data)}
        finally:
            try:
                os.unlink(tmp.name)
            except OSError:
                pass

    def import_bundle(self, con, params):
        raw = base64.b64decode(params.get('bytesBase64') or '')
        if not raw:
            raise StoreError('VALIDATION_FAILED', 'empty import bundle')
        tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.sqlite', dir=str(Path(self.db_path).resolve().parent))
        tmp.close()
        try:
            with open(tmp.name, 'wb') as f:
                f.write(raw)
            check = sqlite3.connect(tmp.name)
            check.row_factory = sqlite3.Row
            try:
                from pathlib import Path as _Path  # noqa: F401
                con.close()
                # Validate/replace using a separate migrate-able connection.
                version = q1(check, "SELECT value FROM schema_meta WHERE key='schema_version'")
                if version and version['value'] == '5':
                    migrate_v5_to_v6(check)
                    version = q1(check, "SELECT value FROM schema_meta WHERE key='schema_version'")
                if not version or version['value'] != SCHEMA_VERSION:
                    raise StoreError('VALIDATION_FAILED', 'import bundle is not schema v6')
                if q1(check, 'PRAGMA integrity_check')[0] != 'ok':
                    raise StoreError('CORRUPT_DATABASE', 'import integrity_check failed')
            finally:
                check.close()
            os.replace(tmp.name, self.db_path)
            con = self.connect()
            self.ensure_profile(con)
            con.commit()
            return {'ok': True, 'snapshot': self.snapshot(con)}
        finally:
            try:
                if os.path.exists(tmp.name):
                    os.unlink(tmp.name)
            except OSError:
                pass

    def dispatch(self, method, params):
        con = self.connect()
        try:
            self.init_db()
            if method in ('checkpoint', 'recordLife', 'collectAwardBall', 'clearRun', 'savePluginState', 'importBundle', 'setEventVote'):
                con.execute('BEGIN IMMEDIATE')
            if method == 'status':
                return {'status': 'open', 'backend': self.backend, 'profileId': self.profile_id,
                        'schemaVersion': q1(con, "SELECT value FROM schema_meta WHERE key='schema_version'")['value'],
                        'revision': self.revision(con)}
            if method == 'snapshot':
                return self.snapshot(con)
            if method == 'getEventStats':
                return self.get_event_stats(con, params)
            if method == 'setEventVote':
                result = self.set_event_vote(con, params); con.commit(); return result
            if method == 'checkpoint':
                result = self.checkpoint(con, params); con.commit(); return result
            if method == 'recordLife':
                result = self.record_life(con, params); con.commit(); return result
            if method == 'collectAwardBall':
                result = self.collect_award(con, params); con.commit(); return result
            if method == 'clearRun':
                result = self.clear_run(con, params); con.commit(); return result
            if method == 'listLives':
                return self.list_lives(con, params)
            if method == 'loadLife':
                return self.load_life(con, params)
            if method == 'loadPluginState':
                return self.load_plugin(con, params)
            if method == 'savePluginState':
                result = self.save_plugin(con, params); con.commit(); return result
            if method == 'exportBundle':
                return self.export_bundle(con, params)
            if method == 'importBundle':
                result = self.import_bundle(con, params); return result
            if method == 'capabilities':
                return {'persistentStore': True, 'remoteStore': False, 'account': False, 'importExport': True, 'plugins': True, 'ai': False}
            raise StoreError('NOT_FOUND', 'unknown method: %s' % method, 404)
        except StoreError:
            try:
                con.rollback()
            except Exception:
                pass
            raise
        except Exception as e:
            try:
                con.rollback()
            except Exception:
                pass
            raise StoreError('VALIDATION_FAILED', str(e), 400)
        finally:
            try:
                con.close()
            except Exception:
                pass


class Handler(BaseHTTPRequestHandler):
    store = None

    def _send(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS')
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._send(200, {'ok': True})

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != STORE_RPC_PATH:
            self._send(404, {'ok': False, 'error': {'code': 'NOT_FOUND', 'message': 'unknown path', 'retryable': False}})
            return
        try:
            length = int(self.headers.get('Content-Length') or 0)
            body = json.loads(self.rfile.read(length).decode('utf-8') or '{}')
            method = body.get('method')
            params = body.get('params') or {}
            result = self.store.dispatch(method, params)
            revision = result.get('revision') if isinstance(result, dict) else None
            self._send(200, {'ok': True, 'revision': revision, 'data': result})
        except StoreError as e:
            self._send(e.status, {'ok': False, 'error': {'code': e.code, 'message': e.message, 'retryable': False, 'details': e.details}})
        except Exception as e:
            self._send(500, {'ok': False, 'error': {'code': 'SERVER_UNAVAILABLE', 'message': str(e), 'retryable': True}})

    def log_message(self, fmt, *args):
        pass


def main(argv=None):
    parser = argparse.ArgumentParser(description='Local StorePort server (v6)')
    parser.add_argument('--db', required=True)
    parser.add_argument('--port', type=int, default=8794)
    args = parser.parse_args(argv)
    store = Store(args.db)
    store.init_db()
    Handler.store = store
    server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    print(json.dumps({'ok': True, 'url': 'http://127.0.0.1:%d%s' % (server.server_address[1], STORE_RPC_PATH), 'db': args.db}))
    server.serve_forever()


if __name__ == '__main__':
    main()
