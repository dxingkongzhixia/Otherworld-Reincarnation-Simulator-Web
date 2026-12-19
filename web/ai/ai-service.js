/**
 * Reserved AI facade for the browser (P11 part one, ADR-0060).
 *
 * This file is NOT loaded by web/index.html yet. It exists so the client half of
 * the AI boundary has one implementation to grow into, and so the rules that are
 * easy to get wrong in a hurry are already written down in code:
 *
 * - the page never holds, sends or asks for a model credential. A request body
 *   containing one is refused before it reaches fetch, because a silently dropped
 *   field teaches the caller that their key works;
 * - the page never sends a system prompt or a save snapshot. The task list, the
 *   limits and the provider set all come from the server's capability document;
 * - a generate call is not a save write: no revision, no StorePort call, nothing
 *   persisted (ADR-0060 keeps AI text out of the archive);
 * - transport follows the hosted session rules of ADR-0058: cookie credentials,
 *   `Content-Type: application/json`, and the session CSRF token on every
 *   mutating request. No new auth mechanism is introduced here.
 *
 * Classic script + IIFE, like every other file under web/ (file:// forbids
 * modules). Plugins must not reach this object: plugin network access stays on
 * the manifest allowlist in web/extensions/world-runtime-host.js (v1 plugins retired).
 */
(() => {
  const ROUTES = {
    capability: '/api/ai/v1/capability',
    generate: '/api/ai/v1/generate',
  };
  const CAPABILITY_FORMAT = 'isekai-ai-capability';
  const RESPONSE_FORMAT = 'isekai-ai-response';
  const TASKS = ['event-text', 'npc-dialogue', 'life-summary'];
  const STYLE_TAGS = ['neutral', 'wuxia', 'xianxia', 'comedic', 'tragic', 'dark'];
  const WORLDS = ['magic', 'xiuxian', 'city'];
  const MAX_PROMPT_CHARS = 8000;
  const MAX_VARS = 16;
  const DEFAULT_TIMEOUT_MS = 30000;

  // Mirrors tools/contract-check.mjs SECRET_KEYS and server/ai_service.py.
  const SECRET_FIELDS = new Set([
    'password', 'passwordhash', 'sessiontoken', 'accesstoken', 'refreshtoken',
    'aikey', 'apikey', 'api_key', 'clientsecret', 'client_secret',
    'providerkey', 'provider_key', 'openaikey', 'openai_api_key',
    'authorization', 'bearer', 'serverinternalid',
  ]);
  // Fields the AI surface must never accept from a caller.
  const FORBIDDEN_FIELDS = new Set([
    'userid', 'accountid', 'profileid', 'passwordhash', 'sessiontoken', 'accesstoken',
    'serverinternalid', 'admin', 'ownerid', 'systemprompt', 'prompttemplate',
    'messages', 'snapshot', 'save', 'bundle', 'revision', 'expectedrevision',
  ]);
  const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
  const ID_SHAPE = /^[A-Za-z0-9._:-]{1,128}$/;
  const VAR_KEY_SHAPE = /^[a-z][a-z0-9_]{0,23}$/;
  const ALLOWED_ROOT = new Set([
    'requestId', 'clientVersion', 'task', 'providerId', 'input', 'options',
  ]);
  const ALLOWED_INPUT = new Set(['prompt', 'styleTag', 'world', 'stage', 'vars']);
  const ALLOWED_OPTIONS = new Set(['candidates', 'maxTokens', 'temperature']);

  function deny(code, message, retryable) {
    const error = new Error(message);
    error.code = code;
    error.retryable = retryable !== false;
    return error;
  }

  function lowerName(name) {
    return String(name).toLowerCase();
  }

  /** Any credential- or identity-shaped field name, at the top level. */
  function forbiddenFields(payload) {
    const hits = [];
    Object.keys(payload || {}).forEach((key) => {
      const name = lowerName(key);
      if (SECRET_FIELDS.has(name) || FORBIDDEN_FIELDS.has(name)) hits.push(key);
    });
    return hits;
  }

  function assertNoSecrets(payload, label) {
    const hits = forbiddenFields(payload);
    if (hits.length) {
      throw deny('AI_INPUT_DENIED',
        `${label} must not carry: ${hits.join(', ')} (credentials are server-side only)`,
        false);
    }
  }

  let counter = 0;
  function requestId() {
    counter += 1;
    const random = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    return `ai-${random}-${counter}`.slice(0, 128);
  }

  function readCapability(payload) {
    if (!payload || payload.format !== CAPABILITY_FORMAT) {
      throw deny('AI_OUTPUT_DENIED', 'capability document has the wrong format', false);
    }
    const providers = Array.isArray(payload.providers) ? payload.providers : [];
    return {
      enabled: payload.enabled === true && providers.some((item) => item && item.enabled),
      tasks: Array.isArray(payload.tasks)
        ? payload.tasks.filter((task) => TASKS.indexOf(task) >= 0)
        : [],
      providers,
      limits: payload.limits || {},
      defaultProviderId: payload.defaultProviderId || null,
      updatedAt: payload.updatedAt || null,
    };
  }

  function buildBody(request, capability) {
    assertNoSecrets(request, 'ai request');
    const task = request.task;
    if (TASKS.indexOf(task) < 0) {
      throw deny('AI_INPUT_DENIED', `unknown AI task: ${task}`, false);
    }
    if (!capability.enabled) {
      throw deny('AI_DISABLED', 'this server has not enabled AI', false);
    }
    if (capability.tasks.indexOf(task) < 0) {
      throw deny('AI_INPUT_DENIED', `task is not advertised: ${task}`, false);
    }
    const input = request.input || {};
    Object.keys(input).forEach((key) => {
      if (!ALLOWED_INPUT.has(key)) {
        throw deny('AI_INPUT_DENIED', `input.${key} is not part of the contract`, false);
      }
    });
    const prompt = input.prompt;
    if (typeof prompt !== 'string' || !prompt.trim()) {
      throw deny('AI_INPUT_DENIED', 'input.prompt must be non-empty text', false);
    }
    const ceiling = Number(capability.limits.maxPromptChars) || MAX_PROMPT_CHARS;
    if (prompt.length > ceiling) {
      throw deny('AI_INPUT_DENIED', `input.prompt exceeds ${ceiling} characters`, false);
    }
    if (CONTROL_CHARS.test(prompt)) {
      throw deny('AI_INPUT_DENIED', 'input.prompt contains control characters', false);
    }
    if (input.styleTag !== undefined && STYLE_TAGS.indexOf(input.styleTag) < 0) {
      throw deny('AI_INPUT_DENIED', 'unknown styleTag', false);
    }
    if (input.world !== undefined && WORLDS.indexOf(input.world) < 0) {
      throw deny('AI_INPUT_DENIED', 'unknown world', false);
    }
    const vars = input.vars || [];
    if (!Array.isArray(vars) || vars.length > MAX_VARS) {
      throw deny('AI_INPUT_DENIED', `vars must be a list of at most ${MAX_VARS} entries`, false);
    }
    vars.forEach((entry) => {
      if (!entry || !VAR_KEY_SHAPE.test(String(entry.key || ''))) {
        throw deny('AI_INPUT_DENIED', 'var key is not a lower snake id', false);
      }
      if (typeof entry.text !== 'string' || entry.text.length > 400) {
        throw deny('AI_INPUT_DENIED', `var ${entry.key} text must be at most 400 characters`, false);
      }
      if (CONTROL_CHARS.test(entry.text)) {
        throw deny('AI_INPUT_DENIED', `var ${entry.key} contains control characters`, false);
      }
    });

    const options = request.options || {};
    Object.keys(options).forEach((key) => {
      if (!ALLOWED_OPTIONS.has(key)) {
        throw deny('AI_INPUT_DENIED', `options.${key} is not part of the contract`, false);
      }
    });
    const temperature = options.temperature;
    if (temperature !== undefined
        && (typeof temperature !== 'number' || temperature < 0 || temperature > 1)) {
      throw deny('AI_INPUT_DENIED',
        'temperature must be 0..1; divergence is decided by the server', false);
    }
    const maxOutputItems = Number(capability.limits.maxOutputItems) || 4;
    if (options.candidates !== undefined
        && (!Number.isInteger(options.candidates)
            || options.candidates < 1
            || options.candidates > Math.min(maxOutputItems, 4))) {
      throw deny('AI_INPUT_DENIED', `candidates must be 1..${Math.min(maxOutputItems, 4)}`, false);
    }
    if (options.maxTokens !== undefined
        && (!Number.isInteger(options.maxTokens)
            || options.maxTokens < 1
            || options.maxTokens > 2048)) {
      throw deny('AI_INPUT_DENIED', 'maxTokens must be 1..2048', false);
    }

    const body = {
      requestId: request.requestId || requestId(),
      clientVersion: request.clientVersion || '',
      task,
      input: { prompt },
    };
    if (!ID_SHAPE.test(body.requestId)) {
      throw deny('AI_INPUT_DENIED', 'requestId is not a valid id', false);
    }
    if (input.styleTag !== undefined) body.input.styleTag = input.styleTag;
    if (input.world !== undefined) body.input.world = input.world;
    if (input.stage !== undefined) body.input.stage = input.stage;
    if (vars.length) body.input.vars = vars;
    if (request.providerId !== undefined) body.providerId = request.providerId;
    if (Object.keys(options).length) body.options = options;
    Object.keys(body).forEach((key) => {
      if (!ALLOWED_ROOT.has(key)) throw deny('AI_INPUT_DENIED', `unexpected ${key}`, false);
    });
    return body;
  }

  function AiService(options) {
    const settings = options || {};
    this.baseUrl = String(settings.baseUrl || '').replace(/\/+$/, '');
    this.fetch = settings.fetch || ((typeof fetch !== 'undefined') ? fetch.bind(globalThis) : null);
    this.clientVersion = settings.clientVersion || '';
    this.timeoutMs = Number(settings.timeoutMs) || DEFAULT_TIMEOUT_MS;
    // The CSRF token belongs to the hosted session (ADR-0058). Take it from the
    // session object rather than copying it anywhere the page can keep it.
    this.session = settings.session || null;
    this.getCsrf = typeof settings.getCsrf === 'function'
      ? settings.getCsrf
      : () => (this.session ? this.session.csrfToken : null);
    this.capability = { enabled: false, tasks: [], providers: [], limits: {}, defaultProviderId: null };
    this.lastError = null;
  }

  AiService.prototype._csrf = function _csrf() {
    try {
      const token = this.getCsrf();
      return typeof token === 'string' && token ? token : null;
    } catch (error) {
      return null;
    }
  };

  AiService.prototype._send = async function _send(method, path, body) {
    if (!this.fetch) throw deny('NETWORK_ERROR', 'fetch is unavailable in this context');
    if (!this.baseUrl) throw deny('AI_INPUT_DENIED', 'baseUrl is required', false);
    const headers = { 'Content-Type': 'application/json' };
    const csrf = this._csrf();
    if (csrf && method !== 'GET' && method !== 'HEAD') headers['X-CSRF-Token'] = csrf;
    const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null;
    let response;
    try {
      response = await this.fetch(this.baseUrl + path, {
        method,
        headers,
        body: method === 'GET' ? undefined : JSON.stringify(body),
        credentials: 'include',
        signal: controller ? controller.signal : undefined,
      });
    } catch (error) {
      throw deny('NETWORK_ERROR', `${method} ${path} failed: ${error && error.name}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
    let payload = null;
    try {
      payload = await response.json();
    } catch (error) {
      payload = null;
    }
    if (!response.ok || !payload || payload.ok !== true) {
      const error = (payload && payload.error) || {};
      const code = error.code || 'SERVER_UNAVAILABLE';
      throw deny(code, error.message || `${method} ${path} -> ${response.status}`,
        error.retryable !== false);
    }
    return payload.data || {};
  };

  /** Pull the server capability document. Nothing is assumed about the provider set. */
  AiService.prototype.refresh = async function refresh() {
    const data = await this._send('GET', ROUTES.capability, null);
    this.capability = readCapability(data);
    this.lastError = null;
    return this.capability;
  };

  AiService.prototype.available = function available(task) {
    if (!this.capability.enabled) return false;
    if (!task) return true;
    return this.capability.tasks.indexOf(task) >= 0;
  };

  /**
   * Ask for bounded text. Resolves with the ai-response payload, or rejects with an
   * error carrying a store-error code plus `retryable`. Never throws synchronously
   * for a bad request shape the server would reject anyway.
   */
  AiService.prototype.generate = async function generate(request) {
    let body;
    try {
      body = buildBody(Object.assign({ clientVersion: this.clientVersion }, request || {}),
        this.capability);
    } catch (error) {
      this.lastError = error;
      throw error;
    }
    try {
      const data = await this._send('POST', ROUTES.generate, body);
      if (data.format && data.format !== RESPONSE_FORMAT) {
        throw deny('AI_OUTPUT_DENIED', 'response has the wrong format', false);
      }
      const outputs = Array.isArray(data.outputs) ? data.outputs : [];
      if (!outputs.length || outputs.some((item) => typeof item !== 'string' || !item.trim())) {
        throw deny('AI_OUTPUT_DENIED', 'response carried no usable text', false);
      }
      if (typeof data.requestId === 'string' && data.requestId !== body.requestId) {
        throw deny('AI_OUTPUT_DENIED', 'response requestId does not match', false);
      }
      this.lastError = null;
      return data;
    } catch (error) {
      this.lastError = error;
      throw error;
    }
  };

  /** Forget the cached capability document; the next refresh() re-reads it. */
  AiService.prototype.reset = function reset() {
    this.capability = { enabled: false, tasks: [], providers: [], limits: {}, defaultProviderId: null };
    this.lastError = null;
    return this;
  };

  function create(options) {
    return new AiService(options);
  }

  globalThis.IsekaiAiService = {
    create,
    AiService,
    ROUTES,
    TASKS,
    STYLE_TAGS,
    WORLDS,
    MAX_VARS,
    SECRET_FIELDS,
    buildBody,
    forbiddenFields,
    assertNoSecrets,
    readCapability,
    requestId,
  };
})();
