#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""v4 -> v5 SQLite document-state migration regression (Python store_server)."""
from __future__ import print_function

import json
import shutil
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import store_server  # noqa: E402

TMP = ROOT / '_tmp' / 'migrate-v4-v5-py'
DB = TMP / 'v4.db'
TS = '2026-01-02T03:04:05Z'


def make_v4_db(path):
    con = sqlite3.connect(str(path))
    try:
        con.executescript((ROOT / 'tools' / 'fixtures' / 'schema-v4.sql').read_text(encoding='utf-8'))
        con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('schema_version', '4')")
        con.execute("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('store_kind', 'local')")
        con.execute(
            "INSERT INTO profiles(id, account_id, guest_id, kind, display_name, revision, created_at, updated_at) "
            "VALUES ('local:main', NULL, 'local-guest:main', 'local-guest', 'local', 7, ?, ?)",
            (TS, TS),
        )
        con.execute(
            'INSERT INTO profile_state(profile_id, level, un_experience, use_progress_exp, attribute, reset_unmber, '
            'power_att, wisdom_att, physique_att, family_att, gift_talents, gifts_today, gift_day, un_used_time, '
            'event_votes_json, play_event_number, local_award_number, award_frequency, updated_at) '
            "VALUES ('local:main', 12, 340, 80, 3, 2, 15, 8, 12, 6, 2, 1, '2026-01-02', 'today', ?, 0, 0, 0, ?)",
            (json.dumps({'xiuxian:2000001': 1}), TS),
        )
        con.execute("INSERT INTO bond_roles(profile_id, role_id, name, rank, level, exp, gift_max, gift_number) VALUES ('local:main', 0, '白洛竹', 'SR', 5, 40, 10, 3)")
        con.execute("INSERT INTO bond_roles(profile_id, role_id, name, rank, level, exp, gift_max, gift_number) VALUES ('local:main', 1, '白洛竹', 'SSR', 0, 0, 10, 5)")
        con.execute("INSERT INTO used_codes(profile_id, code, redeemed_at) VALUES ('local:main', 'SEED', ?)", (TS,))
        con.execute(
            'INSERT INTO active_runs(profile_id, version, world, root_id, seed, event_id, year, ended, str, wit, physique, fam, '
            'phy, lick, agi, charm, site, profession, talent_ids_json, consumed_json, history_json, events_played, award_rain_id, updated_at) '
            "VALUES ('local:main', 1, 'xiuxian', '1000001', 42, '2000001', 3, 0, 9, 8, 7, 6, 5, 4, 3, 2, 1, 2, ?, ?, ?, 4, NULL, ?)",
            ('[89]', '["2000001"]', '[{"year":1,"content":"开始"}]', TS),
        )
        con.execute("INSERT INTO award_rains(id, profile_id, life_id, seed, level, total_exp, collected_exp, status, created_at) VALUES ('rain-1', 'local:main', NULL, 7, 2, 20, 0, 'active', ?)", (TS,))
        con.execute("INSERT INTO award_balls(rain_id, ball_id, value, kind, side, collected_at) VALUES ('rain-1', 0, 8, 'white', 'left', NULL)")
        con.execute("INSERT INTO award_balls(rain_id, ball_id, value, kind, side, collected_at) VALUES ('rain-1', 1, 12, 'gold', 'right', NULL)")
        con.execute("INSERT INTO plugin_state(profile_id, plugin_id, version, state_json, updated_at) VALUES ('local:main', 'example.plugin', 1, ?, ?)", (json.dumps({'theme': 'dark'}), TS))
        con.execute("INSERT INTO lives(id, profile_id, world, seed, root_id, years, events_played, reason, exp_gain, attrs_json, talents_json, award_rain_id, created_at) VALUES ('life-1', 'local:main', 'magic', 42, '1000001', 20, 2, '寿终', 20, '{}', '[]', NULL, ?)", (TS,))
        con.execute("INSERT INTO life_events(profile_id, life_id, seq, year, event_id, content, delta) VALUES ('local:main', 'life-1', 0, 0, '1000001', '开始', '')")
        con.commit()
    finally:
        con.close()


def check(cond, message):
    if not cond:
        raise AssertionError(message)
    print('PASS ' + message)


def main():
    if TMP.exists():
        shutil.rmtree(str(TMP))
    TMP.mkdir(parents=True)
    make_v4_db(DB)

    store = store_server.Store(str(DB), store_kind='local')
    store.init_db()
    snap = store.dispatch('snapshot', {})
    check(snap['formatVersion'] == 5, 'snapshot formatVersion is 5')
    check(snap['revision'] == 7, 'revision preserved')
    p = snap['profile']
    check(p['level'] == 12 and p['unExperience'] == 340, 'profile scalar fields migrated')
    check(p['powerAtt'] == 15 and p['physiqueAtt'] == 12 and p['familyAtt'] == 6, 'profile attributes migrated')
    check(p['giftDay'] == '2026-01-02' and p['unUsedTime'] == 'today', 'profile day/time fields migrated')
    check(p['eventVotes'] == {'xiuxian:2000001': 1}, 'eventVotes JSON preserved')
    check(p['usedCodes'] == ['SEED'], 'usedCodes migrated')
    check(len(p['roles']) == 2 and p['roles'][0]['giftNumber'] == 3 and p['roles'][0]['giftMax'] == 10, 'roles migrated')
    check(snap['activeRun']['world'] == 'xiuxian' and snap['activeRun']['rootId'] == '1000001', 'activeRun migrated')
    check(snap['activeRun']['save']['eventId'] == '2000001', 'activeRun save fields migrated')
    check(snap['activeRun']['extras']['talentIds'] == [89] and snap['activeRun']['extras']['eventsPlayed'] == 4, 'activeRun extras migrated')
    check(snap['awardRain']['id'] == 'rain-1' and len(snap['awardRain']['balls']) == 2, 'awardRain + balls migrated')
    check(snap['awardRain']['balls'][1]['kind'] == 'gold', 'award ball kind preserved')
    check(snap['pluginState']['example.plugin']['state'] == {'theme': 'dark'}, 'pluginState migrated')
    check(store.dispatch('listLives', {})[0]['world'] == 'magic', 'lives table preserved')
    check(len(store.dispatch('loadLife', {'lifeId': 'life-1'})['events']) == 1, 'life_events preserved')

    con = sqlite3.connect(str(DB))
    try:
        version = con.execute("SELECT value FROM schema_meta WHERE key = 'schema_version'").fetchone()[0]
        tables = set(r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall())
    finally:
        con.close()
    check(version == '5', 'schema_version bumped to 5')
    for old in ['profile_state', 'bond_roles', 'used_codes', 'active_runs', 'award_rains', 'award_balls', 'plugin_state']:
        check(old not in tables, 'old table dropped: ' + old)
    check('save_state' in tables, 'save_state table exists')

    # Idempotent reopen + normal v5 operations still work.
    store.init_db()
    snap = store.dispatch('snapshot', {})
    check(snap['profile']['level'] == 12, 'reopen after migration keeps data')
    result = store.dispatch('collectAwardBall', {'expectedRevision': 7, 'rainId': 'rain-1', 'ballId': 0})
    check(result['collectedExp'] == 8 and result['unExperience'] == 348, 'collectAwardBall works after migration')
    versions = store_server.Store(str(DB))
    versions.init_db()
    con = sqlite3.connect(str(DB))
    try:
        rev = con.execute("SELECT revision FROM profiles WHERE id = 'local:main'").fetchone()[0]
    finally:
        con.close()
    check(rev == 8, 'revision increments after migrated write')
    print('MIGRATE V4->V5 PY TEST PASS')


if __name__ == '__main__':
    main()
