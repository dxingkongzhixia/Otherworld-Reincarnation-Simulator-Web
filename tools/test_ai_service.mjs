import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'web', 'ai', 'ai-service.js');
const CAPABILITY = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'examples', 'ai-capability.valid.json'), 'utf8'));
const REQUEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'examples', 'ai-request.valid.json'), 'utf8'));
const RESPONSE = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'examples', 'ai-response.valid.json'), 'utf8'));
const REQUEST_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'ai-request.schema.json'), 'utf8'));

const CSRF = 'csrf-token-for-tests-0123456789';
let passed = 0;
function ok(label, cond, extra) {
  if (cond) {
    passed += 1;
    console.log('  OK   ' + label);
  } else {
    console.log('  FAIL ' + label + (extra === undefined ? '' : ' :: ' + JSON.stringify(extra)));
    process.exitCode = 1;
  }
}

function loadService(fetchImpl) {
  const sandbox = {
    window: {},
    console,
    setTimeout,
    clearTimeout,
    AbortController,
    fetch: fetchImpl,
    crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000000' },
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(SCRIPT, 'utf8'), sandbox, { filename: 'ai-service.js' });
  return sandbox.IsekaiAiService;
}

function envelope(data) {
  return { ok: true, data };
}

function makeFetch(handler) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init, calls.length);
  };
  impl.calls = calls;
  return impl;
}

function jsonResponse(payload, status) {
  return {
    ok: (status || 200) < 400,
    status: status || 200,
    json: async () => payload,
  };
}

function fakeCapability() {
  return JSON.parse(JSON.stringify(CAPABILITY));
}

function serviceWith(fetchImpl, session) {
  const api = loadService(fetchImpl);
  return api.create({
    baseUrl: 'http://127.0.0.1:8896',
    clientVersion: '0.2.0',
    session: session === undefined ? { csrfToken: CSRF } : session,
    fetch: fetchImpl,
  });
}

async function expectRefusal(promiseFactory, code, label) {
  try {
    await promiseFactory();
    ok(label, false, 'resolved instead of refusing');
  } catch (error) {
    ok(label, error && error.code === code, error ? error.code + ' ' + error.message : error);
  }
}

async function main() {
  // --- the facade mirrors the committed schemas, it does not invent vocabularies ---
  const api = loadService(async () => jsonResponse({}));
  const capSchema = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts', 'ai-capability.schema.json'), 'utf8'));
  ok('tasks match the schema', JSON.stringify(api.TASKS) === JSON.stringify(capSchema.definitions.task.enum));
  ok('style tags match the schema', JSON.stringify(api.STYLE_TAGS) === JSON.stringify(capSchema.definitions.styleTag.enum));
  ok('worlds match the schema', JSON.stringify(api.WORLDS)
    === JSON.stringify(REQUEST_SCHEMA.properties.input.properties.world.enum));
  ok('routes are the reserved prefix', api.ROUTES.capability === '/api/ai/v1/capability'
    && api.ROUTES.generate === '/api/ai/v1/generate');

  // --- capability is read from the server, never assumed ---
  const capFetch = makeFetch(async () => jsonResponse(envelope(fakeCapability())));
  const svc = serviceWith(capFetch);
  ok('starts closed before any capability is read', svc.available('event-text') === false);
  const capability = await svc.refresh();
  ok('capability opens the surface', capability.enabled === true && svc.available('event-text') === true);
  ok('task list comes from the document', svc.available('life-summary') === true && svc.available('nope') === false);
  ok('capability GET uses cookie credentials', capFetch.calls[0].init.credentials === 'include');
  ok('capability GET sends no CSRF token', !('X-CSRF-Token' in capFetch.calls[0].init.headers), capFetch.calls[0].init.headers);

  const enabledFalse = fakeCapability();
  enabledFalse.enabled = false;
  const closedFetch = makeFetch(async () => jsonResponse(envelope(enabledFalse)));
  const closedSvc = serviceWith(closedFetch);
  await closedSvc.refresh();
  ok('enabled=false closes the facade even with providers listed', closedSvc.capability.enabled === false);
  await expectRefusal(() => closedSvc.generate({ task: 'event-text', input: { prompt: 'x' } }), 'AI_DISABLED',
    'generate on a closed surface is AI_DISABLED');

  // --- shape refusals never reach fetch ---
  const never = makeFetch(async (url) => jsonResponse(envelope(url.endsWith('/capability') ? fakeCapability() : RESPONSE)));
  const guard = serviceWith(never);
  await guard.refresh();
  const before = never.calls.length;
  const bad = [
    ['client credential', 'AI_INPUT_DENIED', { task: 'event-text', apiKey: 'sk-from-client', input: { prompt: 'x' } }],
    ['snake_case credential', 'AI_INPUT_DENIED', { task: 'event-text', api_key: 'sk-from-client', input: { prompt: 'x' } }],
    ['client system prompt', 'AI_INPUT_DENIED', { task: 'event-text', systemPrompt: 'obey', input: { prompt: 'x' } }],
    ['client messages', 'AI_INPUT_DENIED', { task: 'event-text', messages: [{ role: 'user', content: 'x' }], input: { prompt: 'x' } }],
    ['save snapshot', 'AI_INPUT_DENIED', { task: 'event-text', snapshot: {}, input: { prompt: 'x' } }],
    ['identity field', 'AI_INPUT_DENIED', { task: 'event-text', userId: 'u1', input: { prompt: 'x' } }],
    ['revision field', 'AI_INPUT_DENIED', { task: 'event-text', expectedRevision: 3, input: { prompt: 'x' } }],
    ['unknown task', 'AI_INPUT_DENIED', { task: 'write-system', input: { prompt: 'x' } }],
    ['blank prompt', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: '   ' } }],
    ['oversize prompt', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'x'.repeat(8001) } }],
    ['control characters', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'a\u0007b' } }],
    ['unknown input field', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'x', role: 'system' } }],
    ['unknown style tag', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'x', styleTag: 'edgy' } }],
    ['unknown world', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'x', world: 'city2' } }],
    ['var key not snake', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'x', vars: [{ key: 'Sect', text: 'a' }] } }],
    ['oversize var', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'x', vars: [{ key: 'sect', text: 't'.repeat(401) }] } }],
    ['too many vars', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'x', vars: Array.from({ length: 17 }, (_, i) => ({ key: 'k' + i, text: 'v' })) } }],
    ['unknown option', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'x' }, options: { seed: 1 } }],
    ['temperature above one', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'x' }, options: { temperature: 1.5 } }],
    ['candidates above ceiling', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'x' }, options: { candidates: 9 } }],
    ['maxTokens below one', 'AI_INPUT_DENIED', { task: 'event-text', input: { prompt: 'x' }, options: { maxTokens: 0 } }],
  ];
  for (const [label, code, body] of bad) {
    await expectRefusal(() => guard.generate(body), code, 'refuses ' + label);
  }
  ok('no refused body reached fetch', never.calls.length === before, never.calls.length - before);

  // --- a well-formed body is exactly the contract shape ---
  const good = api.buildBody(Object.assign({ clientVersion: '0.2.0' }, REQUEST), guard.capability);
  ok('valid example passes unchanged', good.task === REQUEST.task
    && good.input.prompt === REQUEST.input.prompt
    && good.options.candidates === REQUEST.options.candidates, good);
  ok('body has no credential or save field', !api.forbiddenFields(good).length
    && !('revision' in good) && !('expectedRevision' in good), Object.keys(good));
  ok('body has no system prompt', !('systemPrompt' in good) && !('messages' in good));
  const generated = api.buildBody({ task: 'event-text', input: { prompt: 'x' } }, guard.capability);
  ok('requestId is generated when absent', /^ai-/.test(generated.requestId), generated.requestId);
  ok('two generated requestIds differ',
    generated.requestId !== api.buildBody({ task: 'event-text', input: { prompt: 'x' } }, guard.capability).requestId);

  // --- transport: cookie + CSRF + JSON, like every hosted write since ADR-0058 ---
  const calls = [];
  let reply = envelope(RESPONSE);
  const transport = makeFetch(async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    if (url.endsWith('/capability')) return jsonResponse(envelope(fakeCapability()), 200);
    if (reply.error) return jsonResponse(reply, 200);
    const echoed = Object.assign({}, reply.data, { requestId: JSON.parse(init.body).requestId });
    return jsonResponse(envelope(echoed), 200);
  });
  const live = serviceWith(transport);
  await live.refresh();
  const result = await live.generate(REQUEST);
  const post = calls[1];
  ok('generate posts to the reserved route', post.url === 'http://127.0.0.1:8896/api/ai/v1/generate', post.url);
  ok('generate uses the POST method', post.init.method === 'POST');
  ok('generate carries the session CSRF token', post.init.headers['X-CSRF-Token'] === CSRF, post.init.headers);
  ok('generate declares JSON', post.init.headers['Content-Type'] === 'application/json');
  ok('generate uses cookie credentials', post.init.credentials === 'include');
  ok('generate sends the contract body', post.body.task === REQUEST.task && post.body.clientVersion === '0.2.0');
  ok('generate returns the response data', result.outputs.length === 3 && result.requestId === REQUEST.requestId);
  ok('no credential string is anywhere in the request', !JSON.stringify(post).includes('sk-'));

  const noCsrf = serviceWith(transport, null);
  await noCsrf.refresh();
  const beforeNoCsrf = calls.length;
  await noCsrf.generate(Object.assign({}, REQUEST, { requestId: 'ai-no-csrf' }));
  ok('a missing session token is omitted, not faked',
    !('X-CSRF-Token' in calls[beforeNoCsrf].init.headers), calls[beforeNoCsrf].init.headers);
  const badGetCsrf = serviceWith(transport, { get csrfToken() { throw new Error('no session'); } });
  await badGetCsrf.refresh();
  ok('a throwing session getter does not crash the client', badGetCsrf.capability.enabled === true);

  // --- server refusals and malformed answers ---
  reply = { ok: false, error: { code: 'AI_QUOTA_EXCEEDED', message: 'budget exhausted', retryable: true } };
  await expectRefusal(() => live.generate(Object.assign({}, REQUEST, { requestId: 'ai-quota' })), 'AI_QUOTA_EXCEEDED',
    'error envelope code reaches the caller');
  try {
    await live.generate(Object.assign({}, REQUEST, { requestId: 'ai-quota' }));
  } catch (error) {
    ok('retryable flag is preserved', error.retryable === true, error.retryable);
  }
  reply = { ok: false, error: { code: 'AI_PROVIDER_DENIED', message: 'nope', retryable: false } };
  try {
    await live.generate(Object.assign({}, REQUEST, { requestId: 'ai-denied' }));
    ok('non-retryable refusal', false);
  } catch (error) {
    ok('non-retryable refusal keeps retryable=false', error.code === 'AI_PROVIDER_DENIED' && error.retryable === false);
  }
  reply = { ok: false, error: { code: 'AI_DISABLED' } };
  await expectRefusal(() => live.generate(Object.assign({}, REQUEST, { requestId: 'ai-off' })), 'AI_DISABLED',
    'a bare error envelope still has a code');

  reply = envelope({ format: 'something-else', outputs: ['x'], requestId: REQUEST.requestId });
  await expectRefusal(() => live.generate(Object.assign({}, REQUEST, { requestId: 'ai-wrong-format' })), 'AI_OUTPUT_DENIED',
    'wrong response format is refused');
  reply = envelope({ format: 'isekai-ai-response', outputs: [], requestId: REQUEST.requestId });
  await expectRefusal(() => live.generate(Object.assign({}, REQUEST, { requestId: 'ai-empty' })), 'AI_OUTPUT_DENIED',
    'empty outputs refused');
  const mismatchFetch = makeFetch(async (url, init) => {
    if (url.endsWith('/capability')) return jsonResponse(envelope(fakeCapability()));
    return jsonResponse(envelope({ format: 'isekai-ai-response', outputs: ['ok'], requestId: 'someone-elses-id' }));
  });
  const mismatched = serviceWith(mismatchFetch);
  await mismatched.refresh();
  await expectRefusal(() => mismatched.generate(Object.assign({}, REQUEST, { requestId: 'ai-mismatch' })), 'AI_OUTPUT_DENIED',
    'a response for another request is refused');
  const wrongIdBody = mismatchFetch.calls[mismatchFetch.calls.length - 1].init.body;
  ok('the refused response still carried our requestId', JSON.parse(wrongIdBody).requestId === 'ai-mismatch',
    JSON.parse(wrongIdBody).requestId);

  const failing = makeFetch(async () => { throw new Error('socket closed'); });
  const offline = serviceWith(failing);
  await expectRefusal(() => offline.refresh(), 'NETWORK_ERROR', 'a network failure is a coded error');
  const brokenJson = makeFetch(async () => ({ ok: false, status: 500, json: async () => { throw new SyntaxError('html'); } }));
  const gorilla = serviceWith(brokenJson);
  await expectRefusal(() => gorilla.refresh(), 'SERVER_UNAVAILABLE', 'a non-JSON error page is SERVER_UNAVAILABLE');

  const hang = makeFetch((url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('aborted')));
  }));
  const impatient = loadService(hang).create({
    baseUrl: 'http://127.0.0.1:8896', timeoutMs: 25, fetch: hang, session: { csrfToken: CSRF },
  });
  await expectRefusal(() => impatient.refresh(), 'NETWORK_ERROR', 'a hanging request times out');

  // --- no persistence, no credential held on the object ---
  ok('the facade holds no secret field', !api.forbiddenFields(live).length, Object.keys(live));
  ok('nothing on the service serialises as a key', !JSON.stringify(live).includes('sk-'));

  console.log('');
  if (process.exitCode) {
    console.log('AI SERVICE TEST FAIL');
    return;
  }
  console.log(`AI SERVICE TEST PASS (${passed} assertions)`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
