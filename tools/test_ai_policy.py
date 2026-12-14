#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
ADR-0060 (P11 part one) AI policy units: origin rules, provider normalisation,
request refusals, quota and replay accounting, plan/public-plan separation, and
the credential never leaving the process.

No network, no provider, no browser, no argon2. The provider call is a fake
adapter, so every assertion below is about the boundary rather than a model.

These run in the fast gate because each one is a decision that a later happy-path
test cannot notice: a leaked key in an error string, a client-set system prompt, a
retry that spends twice, or a provider list that stops matching the contract.
"""
from __future__ import print_function

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'server'))

import ai_service as ai  # noqa: E402

FAILS = []
KEY = 'sk-abc123def456ghi789'
PROVIDER = {
    'id': 'primary',
    'kind': 'openai-compatible',
    'label': '主模型',
    'enabled': True,
    'baseUrl': 'https://api.example.com',
    'models': ['writer-v2', 'writer-v2-mini'],
    'defaultModel': 'writer-v2',
    'tasks': ['event-text', 'npc-dialogue', 'life-summary'],
    'styleTags': ['neutral', 'wuxia', 'xianxia'],
}
ENV = {'ISEKAI_AI_KEY_PRIMARY': KEY}


def check(label, cond, extra=''):
    print(('  OK   ' if cond else '  FAIL ') + label + ('' if cond else ' :: ' + repr(extra)))
    if not cond:
        FAILS.append(label)


def capability(providers=None, enabled=True, limits=None, environ=None):
    return ai.build_capability(
        PROVIDERS if providers is None else providers,
        enabled=enabled, limits=limits,
        environ=ENV if environ is None else environ)[0]


def request(**overrides):
    body = {
        'requestId': 'ai-req-0001',
        'clientVersion': '0.2.0',
        'task': 'event-text',
        'providerId': 'primary',
        'input': {'prompt': u'雪夜的废剑冢', 'styleTag': 'wuxia', 'world': 'xiuxian',
                  'stage': 24, 'vars': [{'key': 'sect', 'text': u'寒山剑派'}]},
        'options': {'candidates': 2, 'maxTokens': 256, 'temperature': 0.7},
    }
    body.update(overrides)
    return body


PROVIDERS = [PROVIDER]


def refusal(code, call, label):
    try:
        call()
    except ai.AiError as error:
        check(label, error.code == code, (error.code, error.message))
        return error
    except Exception as exc:  # noqa: BLE001 - a wrong exception type is a failure too
        check(label, False, 'raised %s: %s' % (type(exc).__name__, exc))
        return None
    check(label, False, 'not refused')
    return None


def main():
    # --- the contract files are the source of truth, this module mirrors them ---
    schema = json.loads((ROOT / 'contracts' / 'ai-capability.schema.json').read_text(encoding='utf-8'))
    request_schema = json.loads((ROOT / 'contracts' / 'ai-request.schema.json').read_text(encoding='utf-8'))
    response_schema = json.loads((ROOT / 'contracts' / 'ai-response.schema.json').read_text(encoding='utf-8'))
    store_error = json.loads((ROOT / 'contracts' / 'store-error.schema.json').read_text(encoding='utf-8'))
    codes = store_error['properties']['error']['properties']['code']['enum']
    check('tasks match the capability schema',
          list(ai.TASKS) == schema['definitions']['task']['enum'], ai.TASKS)
    check('style tags match the capability schema',
          list(ai.STYLE_TAGS) == schema['definitions']['styleTag']['enum'], ai.STYLE_TAGS)
    check('provider kinds match the capability schema',
          list(ai.PROVIDER_KINDS) == schema['definitions']['provider']['properties']['kind']['enum'],
          ai.PROVIDER_KINDS)
    check('worlds match the request schema',
          list(ai.WORLDS) == request_schema['properties']['input']['properties']['world']['enum'])
    check('finish reasons match the response schema',
          list(ai.FINISH_REASONS) == response_schema['properties']['finishReason']['enum'])
    check('every AI error code is in the shared error contract',
          all(code in codes for code in ai.AI_ERRORS), sorted(set(ai.AI_ERRORS) - set(codes)))
    check('maxPromptChars agrees with the request schema',
          ai.LIMITS['maxPromptChars']
          == request_schema['properties']['input']['properties']['prompt']['maxLength'],
          ai.LIMITS['maxPromptChars'])
    check('maxOutputItems agrees with the response schema',
          ai.LIMITS['maxOutputItems'] >= response_schema['properties']['outputs']['maxItems'],
          (ai.LIMITS['maxOutputItems'], response_schema['properties']['outputs']['maxItems']))
    check('maxOutputChars is not wider than the response schema',
          ai.LIMITS['maxOutputChars'] <= response_schema['properties']['outputs']['items']['maxLength'])
    check('maxOutputChars agrees with the response schema',
          ai.LIMITS['maxOutputChars'] == response_schema['properties']['outputs']['items']['maxLength'])
    check('maxVars agrees with the request schema',
          ai.MAX_VARS == request_schema['properties']['input']['properties']['vars']['maxItems'])
    check('routes are reserved, not routed',
          ai.ROUTE_PREFIX == '/api/ai/v1' and ai.ROUTE_CAPABILITY.endswith('/capability'))

    # --- a provider origin is an origin, nothing else ---
    good, bad = ai.is_bare_https_origin('https://api.example.com')
    check('bare https origin accepted', good, bad)
    check('port allowed', ai.is_bare_https_origin('https://api.example.com:8443')[0])
    for url in ('http://api.example.com', 'https://user:pw@api.example.com',
                'https://api.example.com/v1', 'https://api.example.com/?k=v',
                'https://api.example.com#f', 'https://127.0.0.1', 'https://localhost',
                'https://[::1]', 'https://*', 'https://', 'https://api.example.com x'):
        check('refuses %s' % url, ai.is_bare_https_origin(url)[0] is False, url)
    check('refusal reasons are never empty',
          all(ai.is_bare_https_origin(url)[1] for url in ('http://a.b', 'https://x/')))

    # --- provider normalisation: what a client is allowed to learn ---
    provider, warnings = ai.clean_provider(PROVIDER, ENV)
    check('configured provider kept', provider is not None and provider['enabled'], warnings)
    check('descriptor has no credential field',
          ai.has_secret_field(provider) == [], list(provider))
    check('descriptor does not serialise the key', KEY not in json.dumps(provider, ensure_ascii=False))

    disabled, warnings = ai.clean_provider(dict(PROVIDER, id='nokey'), {})
    check('missing credential disables instead of failing',
          disabled['enabled'] is False and any('no credential' in w for w in warnings), warnings)
    local, warnings = ai.clean_provider(
        {'id': 'offline', 'kind': 'local-template', 'label': '模板', 'enabled': True,
         'baseUrl': 'https://api.example.com', 'models': ['template'], 'tasks': ['life-summary']}, {})
    check('local-template never advertises an origin', 'baseUrl' not in local, local)
    junk, _ = ai.clean_provider(dict(PROVIDER, baseUrl='http://api.example.com'), ENV)
    check('insecure origin loses its baseUrl and stays listed', 'baseUrl' not in junk, junk)
    wrong, _ = ai.clean_provider(dict(PROVIDER, defaultModel='not-there'), ENV)
    check('defaultModel outside models is dropped', 'defaultModel' not in wrong, wrong)
    unknown, _ = ai.clean_provider(dict(PROVIDER, kind='magic-llm'), ENV)
    check('unknown kind is rejected outright', unknown is None)
    nofetch, warnings = ai.clean_provider(dict(PROVIDER, tasks=['nope']), ENV)
    check('provider with no known task is disabled', nofetch['enabled'] is False and nofetch['tasks'] == [],
          warnings)
    bad_id, _ = ai.clean_provider(dict(PROVIDER, id='has space'), ENV)
    check('provider id must be an id', bad_id is None)
    label, _ = ai.clean_provider(dict(PROVIDER, label=u'很长' * 40), ENV)
    check('label is bounded', len(label['label']) <= 48, len(label['label']))

    # --- capability document ---
    cap = capability()
    check('capability is open when a provider is enabled', cap['enabled'] is True)
    check('default provider is the enabled one', cap['defaultProviderId'] == 'primary', cap)
    check('capability task list is the union', cap['tasks'] == list(ai.TASKS), cap['tasks'])
    check('capability carries no credential', ai.find_secret_material(cap) == [], ai.find_secret_material(cap))
    closed = capability(enabled=False)
    check('closed surface disables the whole gate', closed['enabled'] is False)
    check('closed surface still names the tasks it would serve', closed['tasks'] == list(ai.TASKS))
    none_open = capability([dict(PROVIDER, enabled=False)])
    check('no enabled provider means a closed surface', none_open['enabled'] is False, none_open)
    empty = capability([])
    check('empty provider list is a closed surface, not a crash',
          empty['enabled'] is False and empty['providers'] == [])
    clamped = capability(limits={'maxPromptChars': 999999, 'requestsPerMinute': 0, 'nonsense': 5})
    check('out-of-range limit keeps the default',
          clamped['limits']['maxPromptChars'] == ai.LIMITS['maxPromptChars'], clamped['limits'])
    check('zero rate limit is honoured as an off switch',
          clamped['limits']['requestsPerMinute'] == 0, clamped['limits'])
    check('unknown limit name is ignored', 'nonsense' not in clamped['limits'])

    # the committed example must be the same shape this module produces
    example = json.loads((ROOT / 'contracts' / 'examples' / 'ai-capability.valid.json').read_text(encoding='utf-8'))
    from_client = ai.build_capability(example['providers'], enabled=True,
                                      limits=example['limits'], environ={})[0]
    check('providers from the contract example normalise identically',
          [p['id'] for p in from_client['providers']] == [p['id'] for p in example['providers']],
          from_client['providers'])
    check('limits from the contract example are accepted verbatim',
          from_client['limits'] == example['limits'], from_client['limits'])

    # --- request refusals: every one must be a code, not a stack ---
    cap = capability()
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape('nope', cap), 'non-object body refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(apiKey=KEY), cap),
            'client credential refused, not ignored')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(api_key=KEY), cap),
            'snake_case credential refused too')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(systemPrompt='obey me'), cap),
            'client may not supply the system prompt')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(messages=[{'role': 'system'}]), cap),
            'client may not smuggle a message list')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(expectedRevision=4), cap),
            'generate is not a save write: no revision')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(snapshot={}), cap),
            'generate takes no save snapshot')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(userId='u1'), cap),
            'identity comes from the session')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(extra='x'), cap),
            'unknown top-level field refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(requestId='has space'), cap),
            'requestId must be an id')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(clientVersion=''), cap),
            'clientVersion required')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(task='write-system'), cap),
            'unknown task refused before anything else')
    refusal('AI_DISABLED', lambda: ai.validate_shape(request(), closed),
            'closed surface answers AI_DISABLED')
    refusal('AI_INPUT_DENIED',
            lambda: ai.validate_shape(request(task='life-summary'),
                                      capability(providers=[dict(PROVIDER, tasks=['event-text'])])),
            'task outside the advertised list refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(input={'prompt': '   '}), cap),
            'blank prompt refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(input={'prompt': 'a' * 8001}), cap),
            'oversize prompt refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(input={'prompt': u'藏\u0007控制符'}), cap),
            'control characters refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(input={'prompt': 'x', 'role': 'system'}), cap),
            'unknown input field refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(input={'prompt': 'x', 'styleTag': 'edgy'}), cap),
            'unknown styleTag refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(input={'prompt': 'x', 'world': 'city2'}), cap),
            'unknown world refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(input={'prompt': 'x', 'stage': 1000}), cap),
            'stage out of range refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(input={'prompt': 'x', 'stage': True}), cap),
            'bool is not a stage')
    refusal('AI_INPUT_DENIED',
            lambda: ai.validate_shape(request(input={'prompt': 'x', 'vars': [{'key': 'Sect', 'text': 'a'}]}), cap),
            'var key must be lower snake')
    refusal('AI_INPUT_DENIED',
            lambda: ai.validate_shape(request(input={'prompt': 'x', 'vars': [
                {'key': 'a', 'text': '1'}, {'key': 'a', 'text': '2'}]}), cap),
            'duplicate var key refused')
    refusal('AI_INPUT_DENIED',
            lambda: ai.validate_shape(request(input={'prompt': 'x', 'vars': [{'key': 'a', 'text': 't' * 401}]}), cap),
            'oversize var refused')
    refusal('AI_INPUT_DENIED',
            lambda: ai.validate_shape(request(input={'prompt': 'x', 'vars': [{'key': 'a', 'text': 'v\u0000'}]}), cap),
            'control character in var refused')
    refusal('AI_INPUT_DENIED',
            lambda: ai.validate_shape(request(input={'prompt': 'x', 'vars': [
                {'key': 'k%d' % i, 'text': 'v'} for i in range(17)]}), cap),
            'too many vars refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(options={'seed': 7}), cap),
            'unknown option refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(options={'candidates': 9}), cap),
            'candidates above the capability ceiling refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(options={'maxTokens': 0}), cap),
            'maxTokens below one refused')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(options={'temperature': 1.5}), cap),
            'client cannot raise divergence above 1')
    refusal('AI_INPUT_DENIED', lambda: ai.validate_shape(request(options={'temperature': 'hot'}), cap),
            'temperature must be a number')

    task, style_tag = ai.validate_shape(request(), cap)
    check('a well-formed request survives the gate', task == 'event-text' and style_tag == 'wuxia')
    check('newline and tab are not control characters here',
          ai.validate_shape(request(input={'prompt': u'两行\n带制表\t'}), cap)[0] == 'event-text')

    # --- provider choice must not tell anyone which providers exist ---
    answers = []
    for label, body in (
        ('unknown id', request(providerId='ghost')),
        ('disabled id', request(providerId='offline')),
        ('wrong task', request(providerId='primary', task='life-summary',
                              input={'prompt': 'x'}, options={})),
        ('style not offered', request(providerId='primary', input={'prompt': 'x', 'styleTag': 'dark'})),
    ):
        error = refusal('AI_PROVIDER_DENIED',
                        lambda body=body: ai.pick_provider(body, capability(providers=[
                            dict(PROVIDER, tasks=['event-text'], styleTags=['neutral']),
                            dict(PROVIDER, id='offline', enabled=False)]),
                            body.get('task'), (body.get('input') or {}).get('styleTag')),
                        'provider refusal: %s' % label)
        if error:
            answers.append((error.code, error.message))
    check('all provider refusals are the same shape', len(set(answers)) == 1, answers)
    chosen = ai.pick_provider(request(), cap, 'event-text', 'wuxia')
    check('an allowed provider is chosen', chosen['id'] == 'primary', chosen)

    # --- quota: stops one account paying for the whole day ---
    clock = [1000.0]
    quota = ai.Quota(per_minute=2, per_day=100, clock=lambda: clock[0])
    check('fresh account is affordable', quota.check('alice') is None)
    quota.spend('alice', 10)
    quota.spend('alice', 10)
    check('per-minute ceiling bites', quota.check('alice') is not None)
    check('another account is unaffected', quota.check('bob') is None)
    verdict = quota.check('alice')
    check('refusal carries a wait', verdict[0] == 'AI_QUOTA_EXCEEDED' and 1 <= verdict[1] <= 60, verdict)
    clock[0] += 61
    check('minute window rolls over', quota.check('alice') is None)
    verdict = quota.check('alice', token_cost=95)
    check('daily token budget bites', verdict is not None, verdict)
    clock[0] += 86400
    check('day window rolls over', quota.check('alice') is None)
    off = ai.Quota(per_minute=-1, per_day=-1, clock=lambda: clock[0])
    off.spend('alice')
    check('negative limits mean unlimited', off.check('alice') is None)
    stale = len([key for key in quota._minute if key[1] < int(clock[0] // 60)])
    fresh = len([key for key in quota._minute if key[1] == int(clock[0] // 60)])
    quota.prune()
    check('prune drops stale minute buckets and keeps current ones',
          stale > 0 and len(quota._minute) == fresh, (stale, fresh, list(quota._minute)))
    check('account naming never collides through a pipe',
          ai.Quota(per_minute=1, per_day=-1, clock=lambda: clock[0]).check('a|b') is None)

    # --- replay: a retry must not spend twice ---
    replays = ai.ReplayCache(ttl=60, clock=lambda: clock[0])
    clock[0] = 2000.0
    replays.put('r1', {'outputs': ['x']})
    check('replay hits inside the window', replays.get('r1') is not None)
    clock[0] += 61
    check('replay expires outside the window', replays.get('r1') is None)

    # --- the server owns the prompt ---
    prompts = {}
    refusal('AI_PROVIDER_ERROR', lambda: ai.system_prompt(prompts, 'event-text'),
            'no template registered means not wired, not empty')
    refusal('AI_INPUT_DENIED', lambda: ai.register_system_prompt(prompts, 'nope', 'x'),
            'template must name a known task')
    refusal('AI_INPUT_DENIED', lambda: ai.register_system_prompt(prompts, 'event-text', '  '),
            'template text must not be blank')
    ai.register_system_prompt(prompts, 'event-text', u'你是文案引擎')
    check('registered template is server-side only',
          ai.system_prompt(prompts, 'event-text') == u'你是文案引擎'
          and 'systemPrompt' in ai.FORBIDDEN_FIELDS)

    # --- outbound plan: the key appears in exactly one place ---
    plan = ai.plan_request(provider, KEY, request(), u'你是文案引擎')
    check('plan sends the credential as a header only',
          plan['headers']['Authorization'] == 'Bearer ' + KEY
          and KEY not in json.dumps(plan['json'], ensure_ascii=False))
    check('plan keeps the server prompt and the client text apart',
          plan['json']['messages'][0]['role'] == 'system'
          and plan['json']['messages'][1]['content'] == u'雪夜的废剑冢')
    public = ai.public_plan(plan)
    check('public plan holds no credential', KEY not in json.dumps(public, ensure_ascii=False), public)
    check('public plan keeps what an operator needs',
          public['url'] == 'https://api.example.com/v1/chat/completions'
          and public['headers']['Authorization'] == ai.REDACTION, public)
    refusal('AI_PROVIDER_ERROR', lambda: ai.plan_request({'kind': 'opencode', 'baseUrl': 'https://x.y'},
                                                        KEY, request(), 'p'),
            'unwired kind answers not-wired')
    refusal('AI_PROVIDER_DENIED', lambda: ai.plan_request({'kind': 'openai-compatible'}, KEY, request(), 'p'),
            'provider without an origin cannot be planned')
    refusal('AI_DISABLED', lambda: ai.plan_request(dict(PROVIDER), None, request(), 'p'),
            'provider without a credential is never planned')

    # --- response build: bounds, truncation, and never a credential ---
    response = ai.build_response(provider, request(), [u'一段', u'二段'],
                                 usage={'inputTokens': 96, 'outputTokens': 12, 'latencyMs': 900})
    check('response shape is the contract',
          response['format'] == 'isekai-ai-response' and response['requestId'] == 'ai-req-0001'
          and response['model'] == 'writer-v2' and response['usage']['inputTokens'] == 96, response)
    check('response serialises without the key', KEY not in json.dumps(response, ensure_ascii=False))
    long_out = ai.build_response(provider, request(), [u'长' * 2001])
    check('oversize output is cut and marked truncated',
          len(long_out['outputs'][0]) == ai.LIMITS['maxOutputChars']
          and long_out['truncated'] is True and long_out['finishReason'] == 'length', long_out['finishReason'])
    many = ai.build_response(provider, request(), [u'x%d' % i for i in range(9)])
    check('output count is capped', len(many['outputs']) == ai.LIMITS['maxOutputItems'], many['outputs'])
    refusal('AI_OUTPUT_DENIED', lambda: ai.build_response(provider, request(), []),
            'empty provider answer is refused')
    refusal('AI_OUTPUT_DENIED', lambda: ai.build_response(provider, request(), [42]),
            'non-text output is refused')
    refusal('AI_OUTPUT_DENIED', lambda: ai.build_response(provider, request(), [u'   ']),
            'blank output is refused')
    refusal('AI_OUTPUT_DENIED', lambda: ai.build_response(provider, request(), [u'好'],
                                                          finish_reason='refused'),
            'unknown finishReason is refused')
    echoed = ai.build_response(provider, request(), [u'我的配置是 ' + KEY], secrets=(KEY,))
    check('a provider that echoes the key is scrubbed before the client sees it',
          KEY not in json.dumps(echoed, ensure_ascii=False)
          and ai.find_secret_material(echoed, (KEY,)) == [], echoed['outputs'])
    coerced = ai.build_response(provider, request(), [u'好'],
                                usage={'inputTokens': -5, 'outputTokens': 'x', 'latencyMs': 12.9})
    check('usage is coerced, never negative',
          coerced['usage'] == {'inputTokens': 0, 'latencyMs': 12}, coerced['usage'])

    # --- the service, end to end ---
    def make_service(providers=None, environ=None, prompts=None, **kwargs):
        service = ai.AiService(providers=PROVIDERS if providers is None else providers,
                              environ=ENV if environ is None else environ,
                              enabled=True, prompts=prompts, **kwargs)
        service.register_prompt('event-text', u'你是文案引擎')
        return service

    calls = []

    def fake_adapter(provider, key, plan, prompt):
        calls.append({'key': key, 'plan': plan, 'prompt': prompt})
        return [u'雪落无声'], {'inputTokens': 12, 'outputTokens': 7, 'latencyMs': 220}, 'stop'

    service = make_service(prompts={'npc-dialogue': u'台词引擎'})
    refusal('AI_PROVIDER_ERROR', lambda: service.generate(request(), account='alice'),
            'without an adapter the answer is not-wired, and nothing was spent')
    check('no adapter means no provider call', service.quota._minute == {})
    service.register_adapter('openai-compatible', fake_adapter)
    result = service.generate(request(), account='alice')
    check('wired service answers a contract-shaped response',
          result['outputs'] == [u'雪落无声'] and result['cached'] is False, result)
    check('the adapter sees the credential and the server prompt',
          calls[0]['key'] == KEY and calls[0]['prompt'] == u'你是文案引擎')
    check('nothing outward carries the credential',
          ai.find_secret_material(result, (KEY,)) == [], result)
    check('quota was charged once', service.quota.used_today('alice') == 19,
          service.quota.used_today('alice'))
    replay = service.generate(request(), account='alice')
    check('a retry replays instead of paying twice',
          replay['cached'] is True and replay['outputs'] == result['outputs'], replay)
    check('the replay did not touch the provider', len(calls) == 1, len(calls))
    check('the replay did not charge quota again', service.quota.used_today('alice') == 19,
          service.quota.used_today('alice'))

    hostile = make_service()
    hostile.register_adapter('openai-compatible', lambda p, k, plan, prompt: (_ for _ in ()).throw(
        RuntimeError('request rejected, header was Authorization: Bearer ' + k)))
    error = refusal('AI_PROVIDER_ERROR', lambda: hostile.generate(request(), account='bob'),
                    'a provider exception becomes a coded refusal')
    check('a provider exception cannot leak the credential through its message',
          KEY not in error.message and 'Bearer' not in error.message, error.message)
    check('a failed call charged nothing', hostile.quota.used_today('bob') == 0,
          hostile.quota.used_today('bob'))

    tight = make_service()
    tight.register_adapter('openai-compatible', fake_adapter)
    tight.quota = ai.Quota(per_minute=1, per_day=-1, clock=time_like)
    before = len(calls)
    tight.generate(request(requestId='ai-r-a'), account='carol')
    check('the call under the ceiling goes through', len(calls) == before + 1, len(calls) - before)
    refusal('AI_QUOTA_EXCEEDED', lambda: tight.generate(request(requestId='ai-r-b'), account='carol'),
            'second call is refused before the provider')
    check('a quota refusal never reaches the provider', len(calls) == before + 1, len(calls) - before)
    refusal('AI_INPUT_DENIED', lambda: tight.generate(request(apiKey=KEY, requestId='ai-r-c'), account='carol'),
            'shape is checked before quota, so a bad body is not counted as a call')

    shut = ai.AiService(providers=PROVIDERS, environ=ENV, enabled=False)
    refusal('AI_DISABLED', lambda: shut.generate(request(), account='alice'),
            'a closed surface refuses without a provider call')

    report = service.startup_report()
    check('startup report says the routes are not wired',
          report['routed'] is False and report['routePrefix'] == '/api/ai/v1', report)
    check('startup report holds no credential', KEY not in json.dumps(report, ensure_ascii=False), report)

    # --- operator config from the environment ---
    config = json.dumps([dict(PROVIDER, apiKey=KEY), {'id': 'broken', 'kind': 'nope'}])
    providers, warnings = ai.parse_providers_config(config)
    check('a key inside the provider config is dropped, not adopted',
          all('apiKey' not in p for p in providers)
          and any('environment only' in w for w in warnings), warnings)
    loaded, load_warnings = ai.load_providers_from_env({'ISEKAI_AI_PROVIDERS': config,
                                                        'ISEKAI_AI_KEY_PRIMARY': KEY})
    check('a malformed provider entry is reported when loaded',
          any('unknown kind' in w for w in load_warnings)
          and [p['id'] for p in loaded] == ['primary'], load_warnings)
    check('the loaded descriptor still holds no credential',
          ai.find_secret_material(loaded, (KEY,)) == [], loaded)
    bad_json, warnings = ai.parse_providers_config('{not json')
    check('unparsable config is a warning, not a crash',
          bad_json == [] and any('not valid JSON' in w for w in warnings), warnings)
    not_list, warnings = ai.parse_providers_config('{"id": "x"}')
    check('a config object instead of an array is refused', not_list == [])
    service_env = ai.create_service(environ={'ISEKAI_AI_PROVIDERS': json.dumps([PROVIDER]),
                                            'ISEKAI_AI_KEY_PRIMARY': KEY,
                                            'ISEKAI_AI_ENABLED': 'on'})
    check('create_service opens the surface only when told to',
          service_env.capability['enabled'] is True, service_env.startup_report())
    service_quiet = ai.create_service(environ={'ISEKAI_AI_PROVIDERS': json.dumps([PROVIDER]),
                                              'ISEKAI_AI_KEY_PRIMARY': KEY})
    check('create_service defaults to closed', service_quiet.capability['enabled'] is False)
    service_nofile = ai.create_service(environ={'ISEKAI_AI_PROVIDERS': json.dumps([PROVIDER]),
                                               'ISEKAI_AI_ENABLED': 'on'})
    check('create_service without a credential file stays closed',
          service_nofile.capability['enabled'] is False, service_nofile.warnings)

    # --- redaction is the last line, and it is not a no-op ---
    check('redact removes sk- shaped keys', ai.redact('token sk-abcdefgh1234') == 'token ***')
    check('redact removes bearer values', 'Bearer' not in ai.redact('Bearer abcdef123456'))
    check('redact removes a named secret', KEY not in ai.redact('cfg ' + KEY, [KEY]))
    check('redact is idempotent', ai.redact(ai.redact('sk-abcdefgh1234')) == '***')
    check('redact survives None', ai.redact(None) == '')
    check('short secrets are not mistaken for text',
          'ab' in ai.redact('ab', ['ab']))
    check('error messages are redacted at construction',
          KEY not in ai.AiError('AI_PROVIDER_ERROR', 'boom ' + KEY).message)
    check('unknown error codes cannot be invented',
          raises_value_error(ai.AiError, 'AI_SOMETHING_NEW', 'x'))

    print('')
    if FAILS:
        print('AI POLICY TEST FAIL (%d)' % len(FAILS))
        for name in FAILS:
            print('  - ' + name)
        return 1
    print('AI POLICY TEST PASS')
    return 0


def raises_value_error(func, *args):
    try:
        func(*args)
    except ValueError:
        return True
    return False


def time_like():
    return time_like.now


time_like.now = 5000.0


def clock_advance():
    time_like.now += 1.0


if __name__ == '__main__':
    sys.exit(main())
