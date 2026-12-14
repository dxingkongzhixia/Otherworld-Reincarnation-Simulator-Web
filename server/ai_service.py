#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
P11 part one (ADR-0060): the reserved AI service boundary, server side.

This module does not call a model provider, and it does not route anything:
`server/api_v1.py` still serves no `/api/ai/v1/*` handler, so the frozen statement
`API v1 暂不提供 AI 接口` (V2-API-V1 section 11) stays true. What is established
here is everything that is expensive to change after a provider is wired:

- where the credential lives: this process's environment only. Never in a
  capability descriptor, a response body, an error message or a log line;
- what a client may ask for: an enumerated task plus bounded text. Never a system
  prompt, never a save snapshot, never a revision, never a key;
- what the server may answer: bounded text plus usage accounting, redacted;
- what must not happen: AI text reaching the save, a client retry paying twice,
  one account spending the operator's money.

The provider call itself is the single injected piece (`register_adapter`), so
part two adds an adapter instead of rediscovering the policy. `AiNotWired` is the
documented answer wherever part one stops.

Pure standard library, Python 3.8+, no network, no database.
"""
from __future__ import print_function

import json
import os
import re
import time

CAPABILITY_VERSION = 1
RESPONSE_VERSION = 1
CAPABILITY_FORMAT = 'isekai-ai-capability'
RESPONSE_FORMAT = 'isekai-ai-response'

# Reserved surface. Routed by nothing yet.
ROUTE_PREFIX = '/api/ai/v1'
ROUTE_CAPABILITY = ROUTE_PREFIX + '/capability'
ROUTE_GENERATE = ROUTE_PREFIX + '/generate'

TASKS = ('event-text', 'npc-dialogue', 'life-summary')
STYLE_TAGS = ('neutral', 'wuxia', 'xianxia', 'comedic', 'tragic', 'dark')
PROVIDER_KINDS = ('openai-compatible', 'opencode', 'local-template')
WORLDS = ('magic', 'xiuxian', 'city')
FINISH_REASONS = ('stop', 'length', 'filtered')

LIMITS = {
    'maxPromptChars': 8000,
    'maxOutputItems': 4,
    'maxOutputChars': 2000,
    'requestsPerMinute': 12,
    'tokensPerDay': 200000,
}
LIMIT_MAXES = {
    'maxPromptChars': 32000,
    'maxOutputItems': 8,
    'maxOutputChars': 8000,
    'requestsPerMinute': 60,
    'tokensPerDay': 2000000,
}
MAX_PROVIDERS = 16
MAX_VARS = 16
MAX_VAR_CHARS = 400
REQUEST_TTL = 600
DEFAULT_TIMEOUT_MS = 30000

# Codes come from the shared error contract (contracts/store-error.schema.json).
# value = (http status, retryable). Retryable follows V2-API-V1 section 10: a
# network-shaped failure may be retried, a refusal may not.
AI_ERRORS = {
    'AI_DISABLED': (409, False),
    'AI_PROVIDER_DENIED': (403, False),
    'AI_INPUT_DENIED': (400, False),
    'AI_QUOTA_EXCEEDED': (429, True),
    'AI_TIMEOUT': (504, True),
    'AI_PROVIDER_ERROR': (502, True),
    'AI_OUTPUT_DENIED': (502, False),
}

# Field names that may only ever mean a credential. A request or descriptor
# carrying one is refused instead of silently cleaned, so a client that believes
# its own key works does not get to keep that belief.
SECRET_FIELDS = frozenset((
    'password', 'passwordhash', 'sessiontoken', 'accesstoken', 'refreshtoken',
    'aikey', 'apikey', 'api_key', 'clientsecret', 'client_secret',
    'providerkey', 'provider_key', 'openaikey', 'openai_api_key',
    'authorization', 'bearer', 'serverinternalid',
))

# Save-side identity fields (api_v1.FORBIDDEN_FIELDS) plus the fields that must
# never appear on an AI request: identity, revision, and the server's own prompt.
FORBIDDEN_FIELDS = (
    'userId', 'accountId', 'profileId', 'passwordHash', 'sessionToken', 'accessToken',
    'serverInternalId', 'admin', 'ownerId', 'aiKey',
    'systemPrompt', 'promptTemplate', 'messages', 'snapshot', 'save', 'bundle',
    'revision', 'expectedRevision',
)

CONTROL_CHARS = re.compile(u'[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]')
KEY_SHAPES = re.compile(r'(sk-[A-Za-z0-9_\-]{8,}|Bearer\s+[A-Za-z0-9._\-]{8,})')
ID_SHAPE = re.compile(r'^[A-Za-z0-9._:-]{1,128}$')
VAR_KEY_SHAPE = re.compile(r'^[a-z][a-z0-9_]{0,23}$')
REDACTION = '***'


class AiError(Exception):
    """A refusal a client is allowed to see: code, status, retryable, no secret."""

    def __init__(self, code, message, retryable=None, secrets=()):
        if code not in AI_ERRORS:
            raise ValueError('unknown AI error code: %s' % code)
        super(AiError, self).__init__(redact(message, secrets))
        self.code = code
        self.message = redact(message, secrets)
        self.status, auto_retryable = AI_ERRORS[code]
        self.retryable = auto_retryable if retryable is None else retryable

    def to_error(self, request_id=None):
        error = {
            'code': self.code,
            'message': self.message,
            'retryable': self.retryable,
        }
        if request_id:
            error['requestId'] = request_id
        return {'ok': False, 'error': error}


class AiNotWired(AiError):
    """P11 part two work. Part one may not reach a provider."""

    def __init__(self, what):
        super(AiNotWired, self).__init__(
            'AI_PROVIDER_ERROR', 'not implemented in P11 part one: %s' % (what,),
            retryable=False)


class AiAdapterError(AiError):
    """Wraps anything an adapter raises so a provider exception cannot leak text."""

    def __init__(self, detail, secrets=()):
        # Provider error bodies routinely echo part of the request they were handed,
        # and that request carried this process's credential. Shape matching alone is
        # not enough: the key value itself has to be substituted out by name too.
        super(AiAdapterError, self).__init__('AI_PROVIDER_ERROR',
                                             redact(detail, secrets), secrets=secrets)


# ---------------------------------------------------------------------------
# primitives


def redact(text, secrets=()):
    """Scrub credential-shaped text before anything is logged or returned.

    Provider error bodies often echo the request they were handed, so a raw
    exception string is a leak path and every outward string goes through here.
    """
    out = u'' if text is None else u'%s' % (text,)
    # Shape first so a "Bearer sk-..." pair collapses whole instead of leaving the
    # scheme word behind; then the known values by name, which catches keys that do
    # not look like anything in particular.
    out = KEY_SHAPES.sub(REDACTION, out)
    for secret in secrets or ():
        value = u'' if secret is None else u'%s' % (secret,)
        if len(value) >= 6 and value in out:
            out = out.replace(value, REDACTION)
    return out


def name_of(value):
    return (u'%s' % (value,)).lower()


def has_secret_field(payload):
    """Top-level credential-shaped field names, as the client spelled them."""
    if not isinstance(payload, dict):
        return []
    return [u'%s' % (key,) for key in payload if name_of(key) in SECRET_FIELDS]


def contains_control_chars(text):
    return bool(CONTROL_CHARS.search(u'' if text is None else u'%s' % (text,)))


def key_env_name(provider_id):
    return 'ISEKAI_AI_KEY_' + re.sub(r'[^A-Za-z0-9]', '_', u'%s' % (provider_id,)).upper()


def resolve_key(provider, environ=None):
    """The only place a provider credential is read: the process environment."""
    env = os.environ if environ is None else environ
    return env.get(key_env_name((provider or {}).get('id'))) or None


def now_iso():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


def is_bare_https_origin(url):
    text = u'%s' % (url or '')
    if not text.startswith('https://'):
        return False, 'not https'
    rest = text[len('https://'):]
    if any(ch in rest for ch in ('/', '?', '#', '@', ' ')):
        return False, 'path, query, fragment or userinfo present'
    host = rest.split(':')[0]
    if not host or host == '*':
        return False, 'empty or wildcard host'
    tail = rest[len(host):]
    if tail and not re.match(r'^:[0-9]{1,5}$', tail):
        # A self-hosted endpoint on its own port is legitimate; an IPv6 literal is
        # not expressible without brackets, so anything else here is a disguised path.
        return False, 'only a numeric port may follow the host'
    if host.startswith('['):
        return False, 'IPv6 literal is not a provider origin'
    if re.match(r'^\d+(\.\d+){3}$', host):
        return False, 'IP literal is not a provider origin'
    if host in ('localhost', '127.0.0.1', '::1') or host.endswith('.localhost'):
        return False, 'loopback is not a provider origin'
    return True, ''


def find_secret_material(payload, secrets=()):
    """Field names or string values that must not leave the process. Returns paths."""
    hits = []
    extra = [value for value in (secrets or ()) if value and len(value) >= 6]

    def walk(node, trail):
        if isinstance(node, dict):
            for key in node:
                name = u'%s' % (key,)
                if name.lower() in SECRET_FIELDS:
                    hits.append(trail + '/' + name)
                walk(node[key], trail + '/' + name)
        elif isinstance(node, (list, tuple)):
            for index, value in enumerate(node):
                walk(value, '%s/%d' % (trail, index))
        elif isinstance(node, str):
            if KEY_SHAPES.search(node):
                hits.append(trail)
            for secret in extra:
                if secret in node:
                    hits.append(trail)

    walk(payload, '')
    return hits


# ---------------------------------------------------------------------------
# capability


def clean_provider(raw, environ=None):
    """Normalise one configured provider into the shape a client may be told about.

    A bad entry never raises: it comes back disabled with a reason, so one typo in
    operator config cannot take the whole capability surface down, and the reason
    is still printable because it goes through `redact`.
    """
    warnings = []
    if not isinstance(raw, dict):
        return None, ['provider entry is not an object']
    provider_id = u'%s' % (raw.get('id') or '')
    if not ID_SHAPE.match(provider_id):
        return None, ['provider id rejected: %s' % redact(provider_id)]
    kind = raw.get('kind')
    if kind not in PROVIDER_KINDS:
        return None, ['provider %s has unknown kind %s' % (provider_id, redact(kind))]

    label = u'%s' % (raw.get('label') or provider_id)[:48]
    base_url = raw.get('baseUrl')
    if kind == 'local-template':
        base_url = None
    if base_url is not None:
        ok, why = is_bare_https_origin(base_url)
        if not ok:
            warnings.append('provider %s baseUrl dropped: %s' % (provider_id, why))
            base_url = None

    models = [u'%s' % model for model in (raw.get('models') or []) if model][:8]
    default_model = u'%s' % (raw.get('defaultModel')) if raw.get('defaultModel') else None
    if not models and default_model:
        models = [default_model]
    if not models:
        models = ['default']
    if default_model and default_model not in models:
        warnings.append('provider %s defaultModel is not in models, ignored' % provider_id)
        default_model = None

    tasks = [task for task in (raw.get('tasks') or []) if task in TASKS]
    if not tasks:
        warnings.append('provider %s offers no known task, disabled' % provider_id)

    style_tags = [tag for tag in (raw.get('styleTags') or []) if tag in STYLE_TAGS]
    if not style_tags:
        style_tags = ['neutral']

    # A provider that serves no known task is disabled, not merely warned about:
    # the message above has to stay true.
    wanted = bool(raw.get('enabled')) and bool(tasks)
    if wanted and kind != 'local-template' and not resolve_key({'id': provider_id}, environ):
        warnings.append('provider %s has no credential in %s, disabled'
                        % (provider_id, key_env_name(provider_id)))
        wanted = False

    provider = {
        'id': provider_id,
        'kind': kind,
        'label': label,
        'enabled': wanted,
        'models': models,
        'tasks': tasks,
        'styleTags': style_tags,
    }
    if base_url:
        provider['baseUrl'] = base_url
    if default_model:
        provider['defaultModel'] = default_model
    return provider, warnings


def normalize_providers(providers, environ=None):
    cleaned = []
    warnings = []
    for raw in list(providers)[:MAX_PROVIDERS]:
        provider, why = clean_provider(raw, environ)
        if provider is not None:
            cleaned.append(provider)
        warnings.extend(why)
    return cleaned, warnings


def clean_limits(limits, warnings):
    values = dict(LIMITS)
    for name in sorted(limits or {}):
        if name not in LIMIT_MAXES:
            warnings.append('unknown limit %s ignored' % (name,))
            continue
        try:
            value = int(limits[name])
        except (TypeError, ValueError):
            warnings.append('limit %s is not an integer, kept default' % name)
            continue
        floor = 0 if name == 'requestsPerMinute' else 1
        if value < floor or value > LIMIT_MAXES[name]:
            warnings.append('limit %s out of range, kept default' % name)
            continue
        values[name] = value
    return values


def build_capability(providers, enabled=True, limits=None, updated_at=None, environ=None):
    """The ai-capability contract payload, proven credential-free before it leaves."""
    cleaned, warnings = normalize_providers(providers, environ)
    limit_values = clean_limits(limits, warnings)

    tasks = []
    for provider in cleaned:
        for task in provider['tasks']:
            if task not in tasks:
                tasks.append(task)
    surface_open = bool(enabled) and any(provider['enabled'] for provider in cleaned)

    capability = {
        'format': CAPABILITY_FORMAT,
        'version': CAPABILITY_VERSION,
        'enabled': surface_open,
        # A closed surface still names the tasks it would serve, so the client can
        # say "not available yet" instead of inventing a task list.
        'tasks': tasks if tasks else list(TASKS),
        'providers': cleaned,
        'limits': limit_values,
        'updatedAt': updated_at or now_iso(),
    }
    default_id = next((provider['id'] for provider in cleaned if provider['enabled']), None)
    if default_id:
        capability['defaultProviderId'] = default_id

    leak = find_secret_material(capability)
    if leak:
        raise AiError('AI_OUTPUT_DENIED', 'capability would disclose a credential: %s' % leak[0])
    return capability, warnings


# ---------------------------------------------------------------------------
# request policy


def validate_shape(body, capability):
    """Cheap, ordering-sensitive front door: shape, then surface, then provider."""
    if not isinstance(body, dict):
        raise AiError('AI_INPUT_DENIED', 'request body must be a JSON object')
    hits = has_secret_field(body)
    if hits:
        raise AiError('AI_INPUT_DENIED', 'client may not submit: ' + ', '.join(hits))
    for name in FORBIDDEN_FIELDS:
        if name in body:
            raise AiError('AI_INPUT_DENIED', 'field is not part of the AI request: ' + name)

    request_id = body.get('requestId')
    if not isinstance(request_id, str) or not ID_SHAPE.match(request_id):
        raise AiError('AI_INPUT_DENIED', 'requestId is required and must be an id')
    client_version = body.get('clientVersion')
    if not isinstance(client_version, str) or not (1 <= len(client_version) <= 64):
        raise AiError('AI_INPUT_DENIED', 'clientVersion is required')
    for name in body:
        if name not in ('requestId', 'clientVersion', 'task', 'providerId', 'input', 'options'):
            raise AiError('AI_INPUT_DENIED', 'field is not part of the contract: ' + name)

    task = body.get('task')
    if task not in TASKS:
        raise AiError('AI_INPUT_DENIED', 'unknown task')
    if not capability.get('enabled'):
        raise AiError('AI_DISABLED', 'AI is not enabled on this server')
    if task not in (capability.get('tasks') or []):
        raise AiError('AI_INPUT_DENIED', 'task is not advertised')

    limits = capability.get('limits') or LIMITS
    prompt_limit = int(limits.get('maxPromptChars', LIMITS['maxPromptChars']))
    input_body = body.get('input')
    if not isinstance(input_body, dict):
        raise AiError('AI_INPUT_DENIED', 'input is required')
    for name in input_body:
        if name not in ('prompt', 'styleTag', 'world', 'stage', 'vars'):
            raise AiError('AI_INPUT_DENIED', 'input field is not part of the contract: ' + name)

    prompt = input_body.get('prompt')
    if not isinstance(prompt, str) or not prompt.strip():
        raise AiError('AI_INPUT_DENIED', 'input.prompt must be non-empty text')
    if len(prompt) > prompt_limit:
        raise AiError('AI_INPUT_DENIED', 'input.prompt exceeds %d characters' % prompt_limit)
    if contains_control_chars(prompt):
        raise AiError('AI_INPUT_DENIED', 'input.prompt contains control characters')

    style_tag = input_body.get('styleTag')
    if style_tag is not None and style_tag not in STYLE_TAGS:
        raise AiError('AI_INPUT_DENIED', 'unknown styleTag')
    if input_body.get('world') is not None and input_body['world'] not in WORLDS:
        raise AiError('AI_INPUT_DENIED', 'unknown world')
    stage = input_body.get('stage')
    if stage is not None and (isinstance(stage, bool) or not isinstance(stage, int)
                              or not (0 <= stage <= 999)):
        raise AiError('AI_INPUT_DENIED', 'stage must be 0..999')

    entries = input_body.get('vars') or []
    if not isinstance(entries, list) or len(entries) > MAX_VARS:
        raise AiError('AI_INPUT_DENIED', 'vars must be a list of at most %d entries' % MAX_VARS)
    seen = set()
    for entry in entries:
        if not isinstance(entry, dict) or sorted(entry) != ['key', 'text']:
            raise AiError('AI_INPUT_DENIED', 'each var needs exactly key and text')
        key = entry['key']
        if not isinstance(key, str) or not VAR_KEY_SHAPE.match(key):
            raise AiError('AI_INPUT_DENIED', 'var key is not a lower snake id')
        if key in seen:
            raise AiError('AI_INPUT_DENIED', 'duplicate var key: ' + key)
        seen.add(key)
        text = entry['text']
        if not isinstance(text, str) or len(text) > MAX_VAR_CHARS:
            raise AiError('AI_INPUT_DENIED', 'var text must be at most %d characters' % MAX_VAR_CHARS)
        if contains_control_chars(text):
            raise AiError('AI_INPUT_DENIED', 'var ' + key + ' contains control characters')

    options = body.get('options') or {}
    if not isinstance(options, dict):
        raise AiError('AI_INPUT_DENIED', 'options must be an object')
    for name in options:
        if name not in ('candidates', 'maxTokens', 'temperature'):
            raise AiError('AI_INPUT_DENIED', 'option is not part of the contract: ' + name)
    candidates = options.get('candidates')
    if candidates is not None:
        ceiling = min(int(limits.get('maxOutputItems', LIMITS['maxOutputItems'])), 4)
        if isinstance(candidates, bool) or not isinstance(candidates, int) \
                or not (1 <= candidates <= ceiling):
            raise AiError('AI_INPUT_DENIED', 'candidates must be 1..%d' % ceiling)
    max_tokens = options.get('maxTokens')
    if max_tokens is not None and (isinstance(max_tokens, bool)
                                   or not isinstance(max_tokens, int)
                                   or not (1 <= max_tokens <= 2048)):
        raise AiError('AI_INPUT_DENIED', 'maxTokens must be 1..2048')
    temperature = options.get('temperature')
    if temperature is not None:
        if isinstance(temperature, bool) or not isinstance(temperature, (int, float)):
            raise AiError('AI_INPUT_DENIED', 'temperature must be a number')
        if not (0 <= temperature <= 1):
            raise AiError('AI_INPUT_DENIED', 'temperature must be 0..1; divergence is the server\'s')
    return task, style_tag


def pick_provider(body, capability, task, style_tag):
    """Choose the provider for this request. Refusals are deliberately same-shaped."""
    providers = capability.get('providers') or []
    wanted_id = body.get('providerId')
    if wanted_id is not None and (not isinstance(wanted_id, str) or not ID_SHAPE.match(wanted_id)):
        raise AiError('AI_PROVIDER_DENIED', 'providerId is not an id')
    for provider in providers:
        if wanted_id is not None and provider['id'] != wanted_id:
            continue
        if not provider.get('enabled'):
            continue
        if task not in (provider.get('tasks') or []):
            continue
        if style_tag is not None and style_tag not in (provider.get('styleTags') or []):
            continue
        return provider
    # Whether the provider is unknown, disabled, or simply cannot do this task is
    # not the client's business; a named-only answer is an enumeration channel.
    raise AiError('AI_PROVIDER_DENIED', 'no provider serves this request')


# ---------------------------------------------------------------------------
# accounting


class Quota(object):
    """In-memory per-account budget: single instance, cleared on restart.

    The same limitation ADR-0059 records for rate limiting and login locks. It is
    enough to stop one account spending the operator's money on one box.
    """

    def __init__(self, per_minute=None, per_day=None, clock=None):
        self.per_minute = LIMITS['requestsPerMinute'] if per_minute is None else per_minute
        self.per_day = LIMITS['tokensPerDay'] if per_day is None else per_day
        self.clock = clock or time.time
        self._minute = {}
        self._day = {}

    def _who(self, account):
        return u'%s' % (account or 'anonymous',)

    def check(self, account, token_cost=0):
        """None when affordable, else (code, retry_after_seconds)."""
        who = self._who(account)
        now = self.clock()
        used = self._minute.get((who, int(now // 60)), 0)
        if 0 <= self.per_minute <= used:
            return 'AI_QUOTA_EXCEEDED', max(1, int(60 - (now % 60)))
        spent = self._day.get((who, int(now // 86400)), 0)
        if 0 <= self.per_day < spent + max(0, token_cost):
            return 'AI_QUOTA_EXCEEDED', max(1, int(86400 - (now % 86400)))
        return None

    def spend(self, account, token_cost=0):
        who = self._who(account)
        now = self.clock()
        minute_key = (who, int(now // 60))
        day_key = (who, int(now // 86400))
        self._minute[minute_key] = self._minute.get(minute_key, 0) + 1
        self._day[day_key] = self._day.get(day_key, 0) + max(0, int(token_cost or 0))

    def used_today(self, account):
        who = self._who(account)
        return self._day.get((who, int(self.clock() // 86400)), 0)

    def prune(self):
        now = self.clock()
        minute_bucket = int(now // 60)
        day_bucket = int(now // 86400)
        for key in list(self._minute):
            if key[1] < minute_bucket:
                del self._minute[key]
        for key in list(self._day):
            if key[1] < day_bucket:
                del self._day[key]


class ReplayCache(object):
    """requestId idempotency for a call that costs money.

    V2-API-V1 section 10 lets a client retry after a network error. Without a
    replay window, a timeout that actually reached the provider is paid for twice,
    so generate has to be idempotent inside the window.
    """

    def __init__(self, ttl=REQUEST_TTL, clock=None):
        self.ttl = ttl
        self.clock = clock or time.time
        self._entries = {}

    def get(self, request_id):
        entry = self._entries.get(request_id)
        if not entry:
            return None
        if self.clock() - entry[0] > self.ttl:
            del self._entries[request_id]
            return None
        return entry[1]

    def put(self, request_id, response):
        if len(self._entries) > 512:
            self.prune()
        self._entries[request_id] = (self.clock(), response)

    def prune(self):
        now = self.clock()
        for key in list(self._entries):
            if now - self._entries[key][0] > self.ttl:
                del self._entries[key]


# ---------------------------------------------------------------------------
# server-owned prompt and the outbound plan


def register_system_prompt(store, task, text):
    """The system prompt exists only here. No client may send one, and no
    response ever returns one (ADR-0060)."""
    if task not in TASKS:
        raise AiError('AI_INPUT_DENIED', 'unknown task')
    if not isinstance(text, str) or not text.strip():
        raise AiError('AI_INPUT_DENIED', 'system prompt must be non-empty text')
    store[task] = text
    return store


def system_prompt(store, task):
    if task not in TASKS:
        raise AiError('AI_INPUT_DENIED', 'unknown task')
    if task not in store:
        raise AiNotWired('system prompt template for %s' % task)
    return store[task]


def plan_request(provider, key, body, prompt_text):
    """The outbound call part two will make, built here so its shape is tested now.

    The credential arrives only as `key`. Nothing a client sent is copied into the
    plan except the bounded user text, and the plan itself is never a response.
    """
    kind = provider.get('kind')
    if kind != 'openai-compatible':
        raise AiNotWired('adapter for kind %s' % (kind,))
    if not provider.get('baseUrl'):
        raise AiError('AI_PROVIDER_DENIED', 'provider has no origin')
    if not key:
        raise AiError('AI_DISABLED', 'provider has no credential in the environment')
    input_body = body.get('input') or {}
    options = body.get('options') or {}
    return {
        'method': 'POST',
        'url': provider['baseUrl'] + '/v1/chat/completions',
        'headers': {
            'Authorization': 'Bearer %s' % (key,),
            'Content-Type': 'application/json',
        },
        'json': {
            'model': provider.get('defaultModel') or provider['models'][0],
            'messages': [
                {'role': 'system', 'content': prompt_text},
                {'role': 'user', 'content': input_body.get('prompt') or ''},
            ],
            'temperature': options.get('temperature', 0.7),
            'max_tokens': options.get('maxTokens', 512),
            'n': options.get('candidates', 1),
        },
        'timeoutMs': DEFAULT_TIMEOUT_MS,
    }


def public_plan(plan):
    """The same plan with every header value redacted, for logs, audits and errors."""
    return {
        'method': plan.get('method'),
        'url': plan.get('url'),
        'headers': dict((name, REDACTION) for name in (plan.get('headers') or {})),
        'model': (plan.get('json') or {}).get('model'),
        'timeoutMs': plan.get('timeoutMs'),
    }


def build_response(provider, request, outputs, usage=None, finish_reason='stop',
                   truncated=False, cached=False, created_at=None, secrets=()):
    """Assemble an ai-response payload, refusing anything credential-shaped."""
    if not isinstance(outputs, (list, tuple)) or not outputs:
        raise AiError('AI_OUTPUT_DENIED', 'provider returned no text')
    limit = LIMITS['maxOutputChars']
    cleaned = []
    for item in list(outputs)[:LIMITS['maxOutputItems']]:
        if not isinstance(item, str):
            raise AiError('AI_OUTPUT_DENIED', 'provider output is not text')
        text = redact(item, secrets).strip()
        if not text:
            raise AiError('AI_OUTPUT_DENIED', 'provider output is empty after redaction')
        if len(text) > limit:
            text = text[:limit]
            truncated = True
        cleaned.append(text)
    if finish_reason not in FINISH_REASONS:
        raise AiError('AI_OUTPUT_DENIED', 'unknown finishReason')
    if truncated and finish_reason == 'stop':
        finish_reason = 'length'

    usage_values = {}
    for name in ('inputTokens', 'outputTokens', 'latencyMs'):
        value = (usage or {}).get(name)
        if value is None:
            continue
        try:
            usage_values[name] = max(0, int(value))
        except (TypeError, ValueError):
            pass

    model = provider.get('defaultModel') or (provider.get('models') or ['default'])[0]
    response = {
        'format': RESPONSE_FORMAT,
        'version': RESPONSE_VERSION,
        'requestId': u'%s' % ((request or {}).get('requestId'),),
        'task': (request or {}).get('task'),
        'providerId': provider.get('id'),
        'model': u'%s' % (model,),
        'outputs': cleaned,
        'finishReason': finish_reason,
        'truncated': bool(truncated),
        'cached': bool(cached),
        'usage': usage_values,
        'createdAt': created_at or now_iso(),
    }
    leak = find_secret_material(response, secrets)
    if leak:
        raise AiError('AI_OUTPUT_DENIED', 'response would disclose a credential: %s' % leak[0])
    return response


# ---------------------------------------------------------------------------
# the service


class AiService(object):
    """Reserved service. `generate` is complete except for the one injected call."""

    def __init__(self, providers=None, environ=None, enabled=False, limits=None,
                 quota=None, replays=None, prompts=None, clock=None):
        self.environ = os.environ if environ is None else environ
        self.capability, self.warnings = build_capability(
            providers or [], enabled=enabled, limits=limits, environ=self.environ)
        self.quota = quota if quota is not None else Quota(
            per_minute=self.capability['limits']['requestsPerMinute'],
            per_day=self.capability['limits']['tokensPerDay'], clock=clock)
        self.replays = replays if replays is not None else ReplayCache(clock=clock)
        self.prompts = dict(prompts or {})
        self.adapters = {}

    def register_adapter(self, kind, call):
        """`call(provider, key, plan, system_prompt) -> (outputs, usage, finish_reason)`."""
        if kind not in PROVIDER_KINDS:
            raise AiError('AI_INPUT_DENIED', 'unknown provider kind')
        if not callable(call):
            raise AiError('AI_INPUT_DENIED', 'adapter must be callable')
        self.adapters[kind] = call
        return self

    def register_prompt(self, task, text):
        register_system_prompt(self.prompts, task, text)
        return self

    def describe(self):
        return self.capability

    def startup_report(self, enabled=None):
        capability = self.capability if enabled is None else build_capability(
            self.capability['providers'], enabled=enabled, environ=self.environ)[0]
        return {
            'routePrefix': ROUTE_PREFIX,
            'routes': [ROUTE_CAPABILITY, ROUTE_GENERATE],
            'routed': False,
            'enabled': capability['enabled'],
            'providers': [{'id': provider['id'], 'kind': provider['kind'],
                           'enabled': provider['enabled'], 'tasks': provider['tasks']}
                          for provider in capability['providers']],
            'limits': capability['limits'],
            'adapters': sorted(self.adapters),
            'warnings': list(self.warnings),
        }

    def generate(self, body, account=None):
        """One generate call, end to end, up to the injected provider call.

        Order is deliberate: shape, then budget, then replay, then the server's own
        prompt, then the plan that holds a key. A refusal never reaches the key.
        """
        task, style_tag = validate_shape(body, self.capability)
        provider = pick_provider(body, self.capability, task, style_tag)
        verdict = self.quota.check(account)
        if verdict:
            code, retry_after = verdict
            raise AiError(code, 'AI budget exhausted; retry in %ds' % retry_after)
        request_id = body['requestId']
        replay = self.replays.get(request_id)
        if replay is not None:
            cached = dict(replay)
            cached['cached'] = True
            return cached

        prompt_text = system_prompt(self.prompts, task)
        kind = provider.get('kind')
        adapter = self.adapters.get(kind)
        if adapter is None:
            raise AiNotWired('adapter for %s' % (kind,))
        key = resolve_key(provider, self.environ)
        plan = plan_request(provider, key, body, prompt_text)
        try:
            outputs, usage, finish_reason = adapter(provider, key, plan, prompt_text)
        except AiError:
            raise
        except Exception as exc:  # a provider exception may carry its own request
            raise AiAdapterError('%s: %s' % (type(exc).__name__, exc), (key,))

        response = build_response(provider, body, outputs, usage=usage,
                                  finish_reason=finish_reason or 'stop', secrets=(key,))
        tokens = (response.get('usage') or {}).get('outputTokens', 0) \
            + (response.get('usage') or {}).get('inputTokens', 0)
        self.quota.spend(account, tokens)
        self.replays.put(request_id, response)
        return response


# ---------------------------------------------------------------------------
# operator config


def parse_providers_config(text):
    """`ISEKAI_AI_PROVIDERS`: a JSON array of provider objects, never a credential."""
    if not text:
        return [], []
    try:
        data = json.loads(text)
    except ValueError:
        return [], ['provider config is not valid JSON']
    if not isinstance(data, list):
        return [], ['provider config must be a JSON array']
    warnings = []
    providers = []
    for raw in data:
        if isinstance(raw, dict):
            for name in has_secret_field(raw):
                warnings.append('provider config field %s dropped: credentials come '
                                'from the environment only' % (name,))
                raw.pop(name)
            for name in ('tasks', 'styleTags', 'models'):
                if name in raw and not isinstance(raw[name], list):
                    warnings.append('provider config %s is not a list, dropped' % name)
                    raw[name] = []
        providers.append(raw)
    return providers, warnings


def load_providers_from_env(environ=None):
    env = os.environ if environ is None else environ
    providers, warnings = parse_providers_config(env.get('ISEKAI_AI_PROVIDERS'))
    cleaned, more = normalize_providers(providers, env)
    return cleaned, warnings + more


def create_service(environ=None, enabled=None, prompts=None, **kwargs):
    env = os.environ if environ is None else environ
    providers, warnings = load_providers_from_env(env)
    if enabled is None:
        enabled = env.get('ISEKAI_AI_ENABLED', '').strip().lower() in ('1', 'true', 'on')
    service = AiService(providers=providers, environ=env, enabled=enabled,
                        prompts=prompts, **kwargs)
    service.warnings = warnings + service.warnings
    return service


__all__ = [
    'AI_ERRORS', 'AiAdapterError', 'AiError', 'AiNotWired', 'AiService', 'CAPABILITY_VERSION',
    'FINISH_REASONS', 'FORBIDDEN_FIELDS', 'LIMITS', 'RESPONSE_VERSION', 'REDACTION',
    'ROUTE_CAPABILITY', 'ROUTE_GENERATE', 'ROUTE_PREFIX', 'ReplayCache', 'Quota',
    'SECRET_FIELDS', 'STYLE_TAGS', 'TASKS',
    'build_capability', 'build_response', 'clean_provider', 'contains_control_chars',
    'create_service', 'find_secret_material', 'has_secret_field', 'is_bare_https_origin',
    'key_env_name', 'load_providers_from_env', 'normalize_providers', 'parse_providers_config',
    'pick_provider', 'plan_request', 'public_plan', 'redact', 'register_system_prompt',
    'resolve_key', 'system_prompt', 'validate_shape',
]
