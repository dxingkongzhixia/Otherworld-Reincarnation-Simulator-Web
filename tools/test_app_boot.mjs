import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { window: {}, console, setTimeout, clearTimeout };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'app', 'boot.js'), 'utf8'), ctx, { filename: 'boot.js' });
const AppBoot = ctx.window.AppBoot;
assert.ok(AppBoot);

function meta() {
  return {
    data: { level: 0 },
    refreshed: 0,
    refreshDaily() { this.refreshed += 1; },
  };
}

// sqlite + hydrate + run
{
  const m = meta();
  let hydrateArg = null;
  const store = {
    detail: 'test.db',
    async init() { return 'sqlite'; },
    hydrate(data) { hydrateArg = data; return 2; },
    snapshot: { livesPlayed: 5 },
    async loadRun() { return { save: { eventId: 42 } }; },
  };
  const r = await AppBoot.bootPersistence({ store, meta: m });
  assert.equal(r.ok, true);
  assert.equal(r.backend, 'sqlite');
  assert.equal(r.adopted, 2);
  assert.equal(r.livesPlayed, 5);
  assert.equal(r.run.save.eventId, 42);
  assert.equal(r.loadRunSupported, true);
  assert.equal(r.detail, 'test.db');
  assert.equal(hydrateArg, m.data);
  assert.equal(m.refreshed, 1);
}

// local: no hydrate, no run
{
  const m = meta();
  let hydrated = false;
  const store = {
    async init() { return 'local'; },
    hydrate() { hydrated = true; return 1; },
    async loadRun() { return null; },
  };
  const r = await AppBoot.bootPersistence({ store, meta: m });
  assert.equal(r.backend, 'local');
  assert.equal(r.adopted, 0);
  assert.equal(r.livesPlayed, 0);
  assert.equal(r.run, null);
  assert.equal(hydrated, false);
  assert.equal(m.refreshed, 0);
}

// init throws -> explicit error result (no silent offline fallback)
{
  const m = meta();
  const store = {
    async init() { const e = new Error('offline'); e.code = 'NETWORK_ERROR'; throw e; },
    hydrate() { return 1; },
    async loadRun() { return null; },
  };
  const r = await AppBoot.bootPersistence({ store, meta: m });
  assert.equal(r.ok, false);
  assert.equal(r.backend, 'error');
  assert.equal(r.error.code, 'NETWORK_ERROR');
  assert.equal(r.error.message, 'offline');
  assert.equal(r.adopted, 0);
  assert.equal(m.refreshed, 0);
}

// loadRun throws -> null run
{
  const m = meta();
  const store = {
    async init() { return 'local'; },
    async loadRun() { throw new Error('bad run'); },
  };
  const r = await AppBoot.bootPersistence({ store, meta: m });
  assert.equal(r.ok, true);
  assert.equal(r.run, null);
  assert.equal(r.loadRunSupported, true);
}

// no store
{
  const r = await AppBoot.bootPersistence({ store: null, meta: meta() });
  assert.equal(r.ok, false);
  assert.equal(r.backend, 'error');
  assert.equal(r.error.code, 'NOT_OPEN');
  assert.equal(r.run, null);
}

console.log('APP BOOT TEST PASS');
