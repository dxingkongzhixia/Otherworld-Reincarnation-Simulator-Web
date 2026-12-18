#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
P4 local StorePort server (v4 SQLite, JSON-RPC over HTTP).

This is a prototype local adapter endpoint for LocalSqliteStore. It does not
replace tools/serve.py and does not touch the v3 game save.

ADR-0061: tools/serve.py mounts this same Store/dispatch on its own origin at
the same path, so the http default (`?store=local`) works with just
`python tools/serve.py`. This standalone process remains the default target for
`?store=local` from a file:// page (127.0.0.1:8794) and for explicit `?localBase=`.

Usage:
  python tools/store_server.py --db _tmp/local-store-v4.db --port 8794
  POST /api/v1/store/rpc  {"method":"snapshot","params":{}}
"""
from __future__ import print_function

import argparse
import base64
import json
import os
import sqlite3
import tempfile
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SCHEMA_V4 = PROJECT_ROOT / 'db' / 'schema-v4.sql'
PROFILE_ID = 'local:main'
GUEST_ID = 'local-guest:main'
ALLOWED_WORLDS = {'magic', 'xiuxian', 'city'}
STORE_RPC_PATH = '/api/v1/store/rpc'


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
        path = Path(self.db_path)
        path.parent.mkdir(parents=True, exist_ok=True)
        con = self.connect()
        try:
            has_meta = q1(con, "SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_meta'")
            if not has_meta:
                con.executescript(SCHEMA_V4.read_text(encoding='utf-8'))
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', '4')")
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('store_kind', ?)", (self.store_kind,))
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('created_at', ?)", (now(),))
                con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('updated_at', ?)", (now(),))
                con.commit()
            version = q1(con, "SELECT value FROM schema_meta WHERE key='schema_version'")
            if not version:
                raise StoreError('MIGRATION_REQUIRED', 'schema_version missing', 409)
            if version['value'] != '4':
                raise StoreError('MIGRATION_REQUIRED', 'database schema is %s, expected 4' % version['value'], 409)
            # ?????bond_roles ?????????????? 5????? gift_number??
            role_cols = [r['name'] for r in q(con, 'PRAGMA table_info(bond_roles)')]
            if role_cols and 'gift_number' not in role_cols:
                con.execute('ALTER TABLE bond_roles ADD COLUMN gift_number INTEGER NOT NULL DEFAULT 5')
            prof_cols = [r['name'] for r in q(con, 'PRAGMA table_info(profile_state)')]
            if prof_cols and 'un_used_time' not in prof_cols:
                con.execute("ALTER TABLE profile_state ADD COLUMN un_used_time TEXT NOT NULL DEFAULT ''")
            if prof_cols and 'event_votes_json' not in prof_cols:
                con.execute("ALTER TABLE profile_state ADD COLUMN event_votes_json TEXT NOT NULL DEFAULT '{}'")
            self.ensure_profile(con)
            con.commit()
        finally:
            con.close()

    def ensure_profile(self, con):
        row = q1(con, 'SELECT id FROM profiles WHERE id = ?', (self.profile_id,))
        if row:
            return
        ts = now()
        con.execute(
            'INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) '
            'VALUES (?, ?, ?, ?, ?, 0, ?, ?)',
            (self.profile_id, self.account_id, self.guest_id, self.kind, self.display_name, ts, ts),
        )
        con.execute(
            'INSERT INTO profile_state(profile_id, level, un_experience, use_progress_exp, attribute, reset_unmber, '
            'power_att, wisdom_att, physique_att, family_att, gift_talents, gifts_today, gift_day, un_used_time, '
            'play_event_number, local_award_number, award_frequency, updated_at) '
            "VALUES (?, 0, 0, 0, 0, 1, 8, 0, 8, 4, 0, 0, '', '', 0, 0, 0, ?)",
            (self.profile_id, ts),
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

    def snapshot(self, con):
        row = q1(con, 'SELECT p.revision, p.updated_at, s.* FROM profiles p JOIN profile_state s ON s.profile_id = p.id WHERE p.id = ?', (self.profile_id,))
        if not row:
            raise StoreError('NOT_FOUND', 'profile state not found', 404)
        roles = [
            {'id': to_int(r['role_id']), 'name': r['name'], 'rank': r['rank'], 'level': to_int(r['level']),
             'exp': to_int(r['exp']), 'giftMax': to_int(r['gift_max']), 'giftNumberMax': to_int(r['gift_max']),
             'giftNumber': to_int(r['gift_number'])}
            for r in q(con, 'SELECT role_id, name, rank, level, exp, gift_max, gift_number FROM bond_roles WHERE profile_id = ? ORDER BY role_id', (self.profile_id,))
        ]
        codes = [r['code'] for r in q(con, 'SELECT code FROM used_codes WHERE profile_id = ? ORDER BY code', (self.profile_id,))]
        profile = {
            'level': to_int(row['level']),
            'unExperience': to_int(row['un_experience']),
            'useProgressExp': to_int(row['use_progress_exp']),
            'attribute': to_int(row['attribute']),
            'resetUnmber': to_int(row['reset_unmber']),
            'powerAtt': to_int(row['power_att']),
            'wisdomAtt': to_int(row['wisdom_att']),
            'physiqueAtt': to_int(row['physique_att']),
            'familyAtt': to_int(row['family_att']),
            'giftTalents': to_int(row['gift_talents']),
            'giftsToday': to_int(row['gifts_today']),
            'giftDay': text_of(row['gift_day']),
            'unUsedTime': text_of(row['un_used_time']),
            'eventVotes': parse_json(row['event_votes_json'], {}) if 'event_votes_json' in row.keys() else {},
            'usedCodes': codes,
            'roles': roles,
        }
        run = q1(con, 'SELECT * FROM active_runs WHERE profile_id = ?', (self.profile_id,))
        active = None
        if run:
            active = {
                'world': run['world'],
                'rootId': None if run['root_id'] is None else str(run['root_id']),
                'seed': None if run['seed'] is None else to_int(run['seed']),
                'save': {
                    'version': to_int(run['version'], 1),
                    'eventId': None if run['event_id'] is None else str(run['event_id']),
                    'year': to_int(run['year']),
                    'ended': bool(run['ended']),
                    'str': to_int(run['str']), 'wit': to_int(run['wit']), 'physique': to_int(run['physique']),
                    'fam': to_int(run['fam']), 'phy': to_int(run['phy']), 'lick': to_int(run['lick']),
                    'agi': to_int(run['agi']), 'charm': to_int(run['charm']), 'site': to_int(run['site']),
                    'profession': to_int(run['profession']),
                },
                'extras': {
                    'talentIds': parse_json(run['talent_ids_json'], []),
                    'consumed': parse_json(run['consumed_json'], []),
                    'eventsPlayed': to_int(run['events_played']),
                    'history': parse_json(run['history_json'], []),
                },
            }
        rain = q1(con, 'SELECT * FROM award_rains WHERE profile_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', (self.profile_id,))
        award = None
        if rain:
            balls = [
                {'id': to_int(b['ball_id']), 'value': to_int(b['value']), 'kind': b['kind'], 'side': b['side'],
                 'collectedAt': b['collected_at']}
                for b in q(con, 'SELECT ball_id, value, kind, side, collected_at FROM award_balls WHERE rain_id = ? ORDER BY ball_id', (rain['id'],))
            ]
            award = {
                'id': rain['id'], 'seed': None if rain['seed'] is None else to_int(rain['seed']),
                'level': to_int(rain['level']), 'totalExp': to_int(rain['total_exp']),
                'collectedExp': to_int(rain['collected_exp']), 'status': rain['status'], 'balls': balls,
            }
        plugins = {}
        for p in q(con, 'SELECT plugin_id, version, state_json FROM plugin_state WHERE profile_id = ? ORDER BY plugin_id', (self.profile_id,)):
            plugins[p['plugin_id']] = {'version': to_int(p['version'], 1), 'state': parse_json(p['state_json'], {})}
        return {
            'format': 'isekai-save-snapshot', 'formatVersion': 4,
            'revision': to_int(row['revision']), 'updatedAt': row['updated_at'] or now(),
            'profile': profile, 'activeRun': active, 'awardRain': award, 'pluginState': plugins,
        }

    def apply_profile(self, con, profile):
        if not profile:
            return
        current = q1(con, 'SELECT * FROM profile_state WHERE profile_id = ?', (self.profile_id,))
        if not current:
            raise StoreError('NOT_FOUND', 'profile state not found', 404)
        def pick(key, column):
            return profile[key] if key in profile else current[column]
        votes = profile.get('eventVotes') if 'eventVotes' in profile else parse_json(current['event_votes_json'], {})
        if not isinstance(votes, dict):
            votes = {}
        con.execute(
            'UPDATE profile_state SET level=?, un_experience=?, use_progress_exp=?, attribute=?, reset_unmber=?, '
            'power_att=?, wisdom_att=?, physique_att=?, family_att=?, gift_talents=?, gifts_today=?, gift_day=?, '
            'un_used_time=?, event_votes_json=?, updated_at=? WHERE profile_id=?',
            (to_int(pick('level', 'level')), to_int(pick('unExperience', 'un_experience')),
             to_int(pick('useProgressExp', 'use_progress_exp')), to_int(pick('attribute', 'attribute')),
             to_int(pick('resetUnmber', 'reset_unmber'), 1), to_int(pick('powerAtt', 'power_att')),
             to_int(pick('wisdomAtt', 'wisdom_att')), to_int(pick('physiqueAtt', 'physique_att')),
             to_int(pick('familyAtt', 'family_att')), to_int(pick('giftTalents', 'gift_talents')),
             to_int(pick('giftsToday', 'gifts_today')), text_of(pick('giftDay', 'gift_day')),
             text_of(pick('unUsedTime', 'un_used_time')), json.dumps(votes, ensure_ascii=False, separators=(',', ':')),
             now(), self.profile_id),
        )
        if isinstance(profile.get('roles'), list):
            con.execute('DELETE FROM bond_roles WHERE profile_id = ?', (self.profile_id,))
            for role in profile['roles']:
                con.execute(
                    'INSERT INTO bond_roles(profile_id, role_id, name, rank, level, exp, gift_max, gift_number) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    (self.profile_id, to_int(role.get('id')), text_of(role.get('name')), text_of(role.get('rank')),
                     to_int(role.get('level')), to_int(role.get('exp')),
                     to_int(role.get('giftNumberMax') if role.get('giftNumberMax') is not None else role.get('giftMax'), 10),
                     to_int(role.get('giftNumber'), 5)),
                )
        if isinstance(profile.get('usedCodes'), list):
            con.execute('DELETE FROM used_codes WHERE profile_id = ?', (self.profile_id,))
            seen = set()
            for code in profile['usedCodes']:
                code = text_of(code)
                if not code or code in seen:
                    continue
                seen.add(code)
                con.execute('INSERT INTO used_codes(profile_id, code, redeemed_at) VALUES (?, ?, ?)', (self.profile_id, code, now()))

    def apply_active(self, con, active):
        if active is None:
            con.execute('DELETE FROM active_runs WHERE profile_id = ?', (self.profile_id,))
            return
        if not isinstance(active, dict):
            raise StoreError('VALIDATION_FAILED', 'activeRun must be an object or null')
        world = text_of(active.get('world'))
        if world not in ALLOWED_WORLDS:
            raise StoreError('VALIDATION_FAILED', 'activeRun.world is invalid')
        save = active.get('save') or {}
        extras = active.get('extras') or {}
        con.execute(
            'INSERT INTO active_runs(profile_id, version, world, root_id, seed, event_id, year, ended, str, wit, physique, fam, phy, lick, agi, charm, site, profession, talent_ids_json, consumed_json, history_json, events_played, award_rain_id, updated_at) '
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) '
            'ON CONFLICT(profile_id) DO UPDATE SET version=excluded.version, world=excluded.world, root_id=excluded.root_id, seed=excluded.seed, event_id=excluded.event_id, year=excluded.year, ended=excluded.ended, str=excluded.str, wit=excluded.wit, physique=excluded.physique, fam=excluded.fam, phy=excluded.phy, lick=excluded.lick, agi=excluded.agi, charm=excluded.charm, site=excluded.site, profession=excluded.profession, talent_ids_json=excluded.talent_ids_json, consumed_json=excluded.consumed_json, history_json=excluded.history_json, events_played=excluded.events_played, award_rain_id=excluded.award_rain_id, updated_at=excluded.updated_at',
            (self.profile_id, to_int(save.get('version'), 1), world,
             None if active.get('rootId') is None else str(active.get('rootId')),
             None if active.get('seed') is None else to_int(active.get('seed')),
             None if save.get('eventId') is None else str(save.get('eventId')),
             to_int(save.get('year')), 1 if save.get('ended') else 0,
             to_int(save.get('str')), to_int(save.get('wit')), to_int(save.get('physique')), to_int(save.get('fam')),
             to_int(save.get('phy')), to_int(save.get('lick')), to_int(save.get('agi')), to_int(save.get('charm')),
             to_int(save.get('site')), to_int(save.get('profession')),
             json.dumps(extras.get('talentIds', [])), json.dumps(extras.get('consumed', [])),
             json.dumps(extras.get('history', [])), to_int(extras.get('eventsPlayed')), active.get('awardRainId'), now()),
        )

    def apply_award(self, con, rain, life_id=None):
        if not rain:
            return
        total_exp = rain.get('totalExp', rain.get('total'))
        collected_exp = rain.get('collectedExp', rain.get('collected'))
        con.execute(
            'INSERT INTO award_rains(id, profile_id, life_id, seed, level, total_exp, collected_exp, status, created_at) '
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) '
            'ON CONFLICT(id) DO UPDATE SET profile_id=excluded.profile_id, life_id=excluded.life_id, seed=excluded.seed, level=excluded.level, total_exp=excluded.total_exp, collected_exp=excluded.collected_exp, status=excluded.status',
            (rain.get('id'), self.profile_id, life_id or rain.get('lifeId'),
             None if rain.get('seed') is None else to_int(rain.get('seed')), to_int(rain.get('level')),
             to_int(total_exp), to_int(collected_exp), rain.get('status') or 'pending', now()),
        )
        ts = now()
        for ball in rain.get('balls') or []:
            kind = ball.get('kind') or ('gold' if ball.get('gold') else 'white')
            collected_at = ball.get('collectedAt') or (ts if ball.get('collected') else None)
            con.execute(
                'INSERT INTO award_balls(rain_id, ball_id, value, kind, side, collected_at) VALUES (?, ?, ?, ?, ?, ?) '
                'ON CONFLICT(rain_id, ball_id) DO UPDATE SET value=excluded.value, kind=excluded.kind, side=excluded.side, collected_at=excluded.collected_at',
                (rain.get('id'), to_int(ball.get('id')), to_int(ball.get('value')),
                 kind, ball.get('side') or 'left', collected_at),
            )

    def checkpoint(self, con, params):
        self.check_revision(con, params.get('expectedRevision'))
        if params.get('profile'):
            self.apply_profile(con, params['profile'])
        if 'activeRun' in params:
            self.apply_active(con, params.get('activeRun'))
        if params.get('awardRain'):
            self.apply_award(con, params.get('awardRain'))
        if params.get('pluginState'):
            for plugin_id, state in params['pluginState'].items():
                con.execute(
                    'INSERT INTO plugin_state(profile_id, plugin_id, version, state_json, updated_at) VALUES (?, ?, ?, ?, ?) '
                    'ON CONFLICT(profile_id, plugin_id) DO UPDATE SET version=excluded.version, state_json=excluded.state_json, updated_at=excluded.updated_at',
                    (self.profile_id, plugin_id, to_int(state.get('version'), 1), json.dumps(state.get('state') or {}), now()),
                )
        revision = self.bump(con, params.get('reason') or 'checkpoint')
        return {'ok': True, 'revision': revision, 'snapshot': self.snapshot(con)}

    def record_life(self, con, params):
        self.check_revision(con, params.get('expectedRevision'))
        if params.get('profile'):
            self.apply_profile(con, params['profile'])
        life = params.get('life') or params
        events = params.get('events')
        if not isinstance(events, list):
            events = life.get('events') if isinstance(life.get('events'), list) else []
        life_id = params.get('lifeId') or life.get('id') or ('life-%s' % int(datetime.now().timestamp() * 1000))
        con.execute(
            'INSERT INTO lives(id, profile_id, world, seed, root_id, years, events_played, reason, exp_gain, attrs_json, talents_json, award_rain_id, created_at) '
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            (life_id, self.profile_id, text_of(life.get('world'), 'magic'),
             None if life.get('seed') is None else to_int(life.get('seed')),
             None if life.get('rootId') is None else str(life.get('rootId')),
             to_int(life.get('years')), to_int(life.get('eventsPlayed')), text_of(life.get('reason')),
             to_int(life.get('expGain')), json.dumps(life.get('attrs') or {}), json.dumps(life.get('talents') or []),
             life.get('awardRainId') or (params.get('awardRain') or {}).get('id'), now()),
        )
        for index, event in enumerate(events):
            con.execute(
                'INSERT INTO life_events(profile_id, life_id, seq, year, event_id, content, delta) VALUES (?, ?, ?, ?, ?, ?, ?)',
                (self.profile_id, life_id, to_int(event.get('seq'), index),
                 None if event.get('year') is None else to_int(event.get('year')),
                 None if event.get('eventId') is None else str(event.get('eventId')),
                 text_of(event.get('content')), text_of(event.get('delta'))),
            )
        con.execute('DELETE FROM active_runs WHERE profile_id = ?', (self.profile_id,))
        self.apply_award(con, params.get('awardRain'), life_id)
        revision = self.bump(con, params.get('reason') or 'record-life')
        return {'ok': True, 'revision': revision, 'lifeId': life_id, 'snapshot': self.snapshot(con)}

    def collect_award(self, con, params):
        self.check_revision(con, params.get('expectedRevision'))
        rain = q1(con, 'SELECT * FROM award_rains WHERE id = ? AND profile_id = ?', (params.get('rainId'), self.profile_id))
        if not rain:
            raise StoreError('NOT_FOUND', 'award rain not found', 404)
        ball = q1(con, 'SELECT * FROM award_balls WHERE rain_id = ? AND ball_id = ?', (params.get('rainId'), to_int(params.get('ballId'))))
        if not ball:
            raise StoreError('NOT_FOUND', 'award ball not found', 404)
        state = q1(con, 'SELECT un_experience FROM profile_state WHERE profile_id = ?', (self.profile_id,))
        if ball['collected_at']:
            return {'ok': True, 'revision': self.revision(con), 'collectedExp': to_int(rain['collected_exp']),
                    'unExperience': to_int(state['un_experience']), 'rainStatus': rain['status'], 'idempotent': True}
        collected = to_int(rain['collected_exp']) + to_int(ball['value'])
        un_experience = to_int(state['un_experience']) + to_int(ball['value'])
        status = 'completed' if collected >= to_int(rain['total_exp']) else rain['status']
        con.execute('UPDATE award_balls SET collected_at = ? WHERE rain_id = ? AND ball_id = ?', (now(), params.get('rainId'), to_int(params.get('ballId'))))
        con.execute('UPDATE award_rains SET collected_exp = ?, status = ? WHERE id = ?', (collected, status, params.get('rainId')))
        con.execute('UPDATE profile_state SET un_experience = ?, updated_at = ? WHERE profile_id = ?', (un_experience, now(), self.profile_id))
        revision = self.bump(con, params.get('reason') or 'award-collect')
        return {'ok': True, 'revision': revision, 'collectedExp': collected, 'unExperience': un_experience, 'rainStatus': status}

    def clear_run(self, con, params):
        self.check_revision(con, params.get('expectedRevision'))
        con.execute('DELETE FROM active_runs WHERE profile_id = ?', (self.profile_id,))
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
        row = q1(con, 'SELECT version, state_json, updated_at FROM plugin_state WHERE profile_id = ? AND plugin_id = ?', (self.profile_id, params.get('pluginId')))
        if not row:
            return None
        return {'pluginId': params.get('pluginId'), 'version': to_int(row['version'], 1),
                'state': parse_json(row['state_json'], {}), 'updatedAt': row['updated_at']}

    def save_plugin(self, con, params):
        self.check_revision(con, params.get('expectedRevision'))
        state = params.get('state') or {}
        con.execute(
            'INSERT INTO plugin_state(profile_id, plugin_id, version, state_json, updated_at) VALUES (?, ?, ?, ?, ?) '
            'ON CONFLICT(profile_id, plugin_id) DO UPDATE SET version=excluded.version, state_json=excluded.state_json, updated_at=excluded.updated_at',
            (self.profile_id, params.get('pluginId'), to_int(state.get('version'), 1), json.dumps(state.get('state') or {}), now()),
        )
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
                version = q1(check, "SELECT value FROM schema_meta WHERE key='schema_version'")
                if not version or version['value'] != '4':
                    raise StoreError('VALIDATION_FAILED', 'import bundle is not schema v4')
                if q1(check, 'PRAGMA integrity_check')[0] != 'ok':
                    raise StoreError('CORRUPT_DATABASE', 'import integrity_check failed')
            finally:
                check.close()
            con.close()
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
            con.execute('BEGIN IMMEDIATE') if method in ('checkpoint', 'recordLife', 'collectAwardBall', 'clearRun', 'savePluginState', 'importBundle') else None
            if method == 'status':
                return {'status': 'open', 'backend': self.backend, 'profileId': self.profile_id,
                        'schemaVersion': q1(con, "SELECT value FROM schema_meta WHERE key='schema_version'")['value'],
                        'revision': self.revision(con)}
            if method == 'snapshot':
                return self.snapshot(con)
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
        # Keep the local server quiet by default.
        pass


def main(argv=None):
    parser = argparse.ArgumentParser(description='P4 local StorePort server (v4)')
    parser.add_argument('--db', required=True)
    parser.add_argument('--port', type=int, default=8794)
    args = parser.parse_args(argv)
    store = Store(args.db)
    store.init_db()
    Handler.store = store
    server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    print(json.dumps({'ok': True, 'url': 'http://127.0.0.1:%d%s' % (args.port, STORE_RPC_PATH), 'db': args.db}))
    server.serve_forever()


if __name__ == '__main__':
    main()
