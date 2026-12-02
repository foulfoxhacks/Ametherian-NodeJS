/**
 * Error and performance reporter that speaks Sentry's envelope protocol, so
 * an existing Sentry project and dashboard keep working.
 *
 * Nothing is patched or hooked globally: the caller decides what to capture.
 * Every event is scrubbed, sampled, de-duplicated, rate limited and size
 * capped before it is sent, and captureException() never throws or rejects,
 * so a broken reporter cannot break the application it reports on.
 */
import { validateOptions, ConfigError } from '@foulfoxhacks/ametherian-core';
import { parseDsn } from './dsn.js';
import { parseStack } from './stack.js';
import { scrubText, scrubValue, cleanUrl, maskPath } from './scrub.js';
import { byteLength } from './envelope.js';

export const SDK = Object.freeze({ name: 'ametherian.report', version: '0.1.0' });
const LEVELS = ['fatal', 'error', 'warning', 'log', 'info', 'debug'];
const MAX_SERVER_BACKOFF_MS = 24 * 3600_000;
const TAG_KEY = /^[A-Za-z0-9_.:-]{1,32}$/;
const MEASUREMENT = /^[a-z][a-z0-9_.]{0,31}$/;

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n) => hex(globalThis.crypto.getRandomValues(new Uint8Array(n)));

const releaseCheck = (v) => (/[\n\r\t/\\]/.test(v) || v === '.' || v === '..' || !v.trim() ? 'must not contain newlines, tabs or slashes, or be "." or ".."' : undefined);
const patternsCheck = (v) => (v.every((p) => p instanceof RegExp || typeof p === 'string') ? undefined : 'expected RegExp or string entries');

/** Sentry's span status for an HTTP status code. */
export function spanStatus(status) {
  if (typeof status !== 'number') return 'unknown_error';
  if (status < 400) return 'ok';
  return { 401: 'unauthenticated', 403: 'permission_denied', 404: 'not_found', 409: 'already_exists', 429: 'resource_exhausted', 501: 'unimplemented', 503: 'unavailable', 504: 'deadline_exceeded' }[status] ?? (status < 500 ? 'invalid_argument' : 'internal_error');
}

/**
 * Parse Sentry's X-Sentry-Rate-Limits header into {category: untilMs}.
 * Format: `retry_after:categories:scope[:reason[:namespaces]], ...`; an empty
 * category list means every category. Bounded: 2 KiB, 20 entries, 24 hours.
 */
export function parseRateLimits(header, now) {
  const out = {};
  for (const entry of String(header).slice(0, 2048).split(',', 20)) {
    const [after, categories = ''] = entry.trim().split(':');
    const seconds = Number(after);
    if (!Number.isFinite(seconds) || seconds < 0 || after === '') continue;
    const until = now + Math.min(seconds * 1000, MAX_SERVER_BACKOFF_MS);
    const names = categories.split(';').filter((c) => /^[a-z_]{1,32}$/.test(c));
    for (const name of names.length ? names : ['*']) out[name] = Math.max(out[name] ?? 0, until);
  }
  return out;
}

function matches(patterns, value) {
  return patterns.some((p) => (typeof p === 'string' ? value.includes(p) : (p.lastIndex = 0, p.test(value))));
}

/**
 * @param {import('./index.js').ReporterOptions} [options]
 */
export function createReporter(options) {
  const o = validateOptions(options, {
    dsn: { type: 'string', max: 512 },
    enabled: { type: 'boolean' },
    release: { type: 'string', min: 1, max: 200, validate: releaseCheck },
    environment: { type: 'string', min: 1, max: 64, validate: releaseCheck },
    sampleRate: { type: 'number', min: 0, max: 1, default: 1 },
    tracesSampleRate: { type: 'number', min: 0, max: 1, default: 0 },
    maxEventBytes: { type: 'integer', min: 1024, max: 1_000_000, default: 64 * 1024 },
    maxEventsPerMinute: { type: 'integer', min: 1, max: 10_000, default: 30 },
    maxPending: { type: 'integer', min: 1, max: 1000, default: 10 },
    maxFrames: { type: 'integer', min: 1, max: 200, default: 50 },
    maxCauses: { type: 'integer', min: 0, max: 20, default: 5 },
    maxString: { type: 'integer', min: 64, max: 65_536, default: 4096 },
    dedupeWindowMs: { type: 'integer', min: 0, default: 60_000 },
    timeoutMs: { type: 'integer', min: 100, max: 120_000, default: 5000 },
    query: { type: 'string', oneOf: ['drop', 'redact'], default: 'drop' },
    scrubEmails: { type: 'boolean', default: true },
    scrubIps: { type: 'boolean', default: true },
    maskPaths: { type: 'boolean', default: true },
    tags: { type: 'object', default: {} },
    contexts: { type: 'object', default: {} },
    allowUrls: { type: 'array', default: [], validate: patternsCheck },
    denyUrls: { type: 'array', default: [], validate: patternsCheck },
    beforeSend: { type: 'function' },
    fetch: { type: 'function' },
    fetchInit: { type: 'object', default: {} },
    authIn: { type: 'string', oneOf: ['header', 'query'], default: 'header' },
    userAgent: { type: 'string', max: 512 },
    pageUrl: { type: 'function' },
    random: { type: 'function', default: Math.random },
    now: { type: 'function', default: Date.now },
  }, { name: 'reporter options' });

  const dsn = o.dsn ? parseDsn(o.dsn) : null;
  const enabled = Boolean(dsn) && o.enabled !== false;
  if (o.enabled === true && !dsn) throw new ConfigError('Reporter enabled without a DSN', { problems: ['dsn: required when enabled is true'] });
  const doFetch = o.fetch ?? globalThis.fetch?.bind(globalThis);
  if (enabled && typeof doFetch !== 'function') throw new ConfigError('No fetch available for the reporter', { problems: ['fetch: required on this runtime'] });
  const scrub = { query: o.query, scrubEmails: o.scrubEmails, scrubIps: o.scrubIps, maxString: o.maxString, maskPaths: o.maskPaths };
  const baseTags = cleanTags(o.tags);
  const baseContexts = scrubValue(o.contexts, scrub);

  const stats = { sent: 0, failed: 0, sampled: 0, filtered: 0, duplicate: 0, rateLimited: 0, serverRateLimited: 0, beforeSend: 0, tooLarge: 0, queueFull: 0 };
  const pending = new Set();
  let serverLimits = {};
  let windowStart = 0;
  let windowCount = 0;
  const recent = new Map();

  function cleanTags(tags) {
    const out = {};
    for (const [k, v] of Object.entries(tags ?? {}).slice(0, 50)) {
      if (!TAG_KEY.test(k) || v === undefined || v === null) continue;
      out[k] = scrubText(String(v), { ...scrub, maxString: 200 });
    }
    return out;
  }

  function requestOf(request) {
    let method;
    let url;
    if (request && typeof request === 'object') {
      method = typeof request.method === 'string' && /^[A-Za-z]{1,16}$/.test(request.method) ? request.method.toUpperCase() : undefined;
      url = typeof request.url === 'string' || request.url instanceof URL ? cleanUrl(request.url, scrub) : undefined;
    } else if (o.pageUrl) {
      try { url = cleanUrl(o.pageUrl(), scrub); } catch { url = undefined; }
    }
    const out = {};
    if (method) out.method = method;
    if (url) out.url = url;
    if (o.userAgent) out.headers = { 'User-Agent': o.userAgent };
    return Object.keys(out).length ? out : undefined;
  }

  function exceptionValues(error, mechanism, handled) {
    const chain = [];
    const seen = new Set();
    let current = error;
    while (chain.length <= o.maxCauses && current !== undefined && current !== null && !seen.has(current)) {
      if (typeof current === 'object') seen.add(current);
      chain.push(current);
      current = current instanceof Error ? current.cause : undefined;
    }
    const values = chain.map((err, i) => {
      const isError = err instanceof Error;
      let type = 'Error';
      let value;
      if (isError) {
        type = scrubText(String(err.name || err.constructor?.name || 'Error'), { ...scrub, maxString: 100 });
        value = scrubText(String(err.message ?? ''), scrub);
      } else {
        let text;
        try { text = typeof err === 'string' ? err : JSON.stringify(scrubValue(err, scrub)); } catch { text = String(err); }
        value = `Non-Error exception captured: ${scrubText(text ?? String(err), scrub)}`;
      }
      const entry = { type, value };
      const frames = isError ? parseStack(err.stack, { maxFrames: o.maxFrames, ...scrub }) : [];
      if (frames.length) entry.stacktrace = { frames };
      entry.mechanism = i === 0 ? { type: mechanism, handled } : { type: 'chained', source: 'cause', handled };
      return entry;
    });
    return values.reverse();
  }

  function finish(event, hint) {
    const level = LEVELS.includes(hint.level) ? hint.level : event.level;
    const tags = { ...baseTags, ...cleanTags(hint.tags) };
    const out = {
      ...event,
      event_id: event.event_id ?? randomHex(16),
      timestamp: event.timestamp ?? o.now() / 1000,
      platform: 'javascript',
      level,
      sdk: SDK,
    };
    if (o.release) out.release = o.release;
    if (o.environment) out.environment = o.environment;
    const request = requestOf(hint.request);
    if (request) out.request = request;
    if (Object.keys(tags).length) out.tags = tags;
    const contexts = { ...baseContexts, ...(hint.contexts ? scrubValue(hint.contexts, scrub) : {}), ...(event.contexts ?? {}) };
    if (Object.keys(contexts).length) out.contexts = contexts;
    if (hint.extra !== undefined) out.extra = scrubValue(hint.extra, scrub);
    if (Array.isArray(hint.fingerprint)) out.fingerprint = hint.fingerprint.slice(0, 10).map((f) => scrubText(String(f), { ...scrub, maxString: 200 }));
    return out;
  }

  /** Shrink an event until it fits maxEventBytes, or return null. */
  function fit(event) {
    let json = JSON.stringify(event);
    if (byteLength(json) <= o.maxEventBytes) return json;
    const steps = [
      (e) => { delete e.extra; },
      (e) => { for (const v of e.exception?.values ?? []) if (v.stacktrace) v.stacktrace.frames = v.stacktrace.frames.slice(-10); },
      (e) => { if (e.exception) e.exception.values = e.exception.values.slice(-1); },
      (e) => { for (const v of e.exception?.values ?? []) v.value = String(v.value).slice(0, 1000); if (e.message) e.message.formatted = String(e.message.formatted).slice(0, 1000); },
      (e) => { delete e.contexts; delete e.spans; },
    ];
    for (const step of steps) {
      step(event);
      json = JSON.stringify(event);
      if (byteLength(json) <= o.maxEventBytes) return json;
    }
    return null;
  }

  function limited(category, now) {
    const until = Math.max(serverLimits[category] ?? 0, serverLimits['*'] ?? 0);
    return until > now;
  }

  function topFrameFile(event) {
    const values = event.exception?.values;
    const frames = values?.[values.length - 1]?.stacktrace?.frames;
    return frames?.[frames.length - 1]?.filename;
  }

  async function send(category, event) {
    const now = o.now();
    if (limited(category, now)) { stats.serverRateLimited++; return null; }
    if (pending.size >= o.maxPending) { stats.queueFull++; return null; }
    const payload = fit(event);
    if (payload === null) { stats.tooLarge++; return null; }
    const header = { event_id: event.event_id, sent_at: new Date(now).toISOString(), sdk: SDK };
    const body = `${JSON.stringify(header)}\n${JSON.stringify({ type: category === 'transaction' ? 'transaction' : 'event', length: byteLength(payload) })}\n${payload}\n`;
    let url = dsn.envelopeUrl;
    const headers = {};
    if (o.authIn === 'query') {
      url += `?sentry_version=7&sentry_key=${encodeURIComponent(dsn.publicKey)}&sentry_client=${encodeURIComponent(`${SDK.name}/${SDK.version}`)}`;
      headers['content-type'] = 'text/plain;charset=UTF-8';
    } else {
      headers['content-type'] = 'application/x-sentry-envelope';
      headers['x-sentry-auth'] = `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=${SDK.name}/${SDK.version}`;
    }
    const task = (async () => {
      try {
        const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(o.timeoutMs) : undefined;
        const response = await doFetch(url, { ...o.fetchInit, method: 'POST', headers, body, redirect: 'manual', signal });
        const limits = response.headers?.get?.('x-sentry-rate-limits');
        if (limits) serverLimits = { ...serverLimits, ...parseRateLimits(limits, o.now()) };
        else if (response.status === 429) {
          const retryAfter = Number(response.headers?.get?.('retry-after'));
          serverLimits = { ...serverLimits, '*': o.now() + Math.min((Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter : 60) * 1000, MAX_SERVER_BACKOFF_MS) };
        }
        try { await response.body?.cancel?.(); } catch { /* already consumed */ }
        if (response.status >= 200 && response.status < 300) { stats.sent++; return event.event_id; }
        stats.failed++;
        return null;
      } catch {
        stats.failed++;
        return null;
      }
    })();
    pending.add(task);
    task.finally(() => pending.delete(task));
    return task;
  }

  function admit(event, category) {
    const now = o.now();
    if (category !== 'transaction') {
      const file = topFrameFile(event);
      if (o.allowUrls.length && (!file || !matches(o.allowUrls, file))) { stats.filtered++; return false; }
      if (o.denyUrls.length && file && matches(o.denyUrls, file)) { stats.filtered++; return false; }
      if (o.dedupeWindowMs > 0) {
        const last = event.exception?.values?.at(-1);
        const key = `${last?.type}|${last?.value}|${file}|${event.message?.formatted ?? ''}`;
        for (const [k, at] of recent) if (now - at > o.dedupeWindowMs) recent.delete(k);
        if (recent.has(key)) { stats.duplicate++; return false; }
        if (recent.size >= 100) recent.delete(recent.keys().next().value);
        recent.set(key, now);
      }
    }
    if (now - windowStart >= 60_000) { windowStart = now; windowCount = 0; }
    if (windowCount >= o.maxEventsPerMinute) { stats.rateLimited++; return false; }
    windowCount++;
    return true;
  }

  async function dispatch(category, build, hint) {
    if (!enabled) return null;
    try {
      let event = build();
      if (!admit(event, category)) return null;
      if (o.beforeSend && category !== 'transaction') {
        try { event = await o.beforeSend(event, hint); } catch { event = null; }
        if (!event || typeof event !== 'object') { stats.beforeSend++; return null; }
      }
      return await send(category, event);
    } catch {
      stats.failed++;
      return null;
    }
  }

  function sampled(rate) {
    if (rate >= 1) return true;
    if (rate <= 0) return false;
    try { return o.random() < rate; } catch { return false; }
  }

  return Object.freeze({
    get enabled() { return enabled; },
    get dsn() { return dsn; },

    /**
     * Report an error. Resolves to the event id, or null if the event was not
     * sent (disabled, sampled out, filtered, limited, too large or failed).
     */
    captureException(error, hint = {}) {
      if (!enabled) return Promise.resolve(null);
      if (!sampled(o.sampleRate)) { stats.sampled++; return Promise.resolve(null); }
      const h = hint && typeof hint === 'object' ? hint : {};
      const mechanism = typeof h.mechanism === 'string' && /^[a-z0-9_.]{1,64}$/i.test(h.mechanism) ? h.mechanism : 'generic';
      return dispatch('error', () => {
        const tags = {};
        if (error && typeof error.code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(error.code)) tags['error.code'] = error.code;
        const event = finish({ level: 'error', exception: { values: exceptionValues(error, mechanism, h.handled !== false) } }, { ...h, tags: { ...tags, ...(h.tags ?? {}) } });
        return event;
      }, h);
    },

    /** Report a message (level defaults to "info"). */
    captureMessage(message, hint = {}) {
      if (!enabled) return Promise.resolve(null);
      if (!sampled(o.sampleRate)) { stats.sampled++; return Promise.resolve(null); }
      const h = hint && typeof hint === 'object' ? hint : {};
      return dispatch('error', () => finish({ level: 'info', message: { formatted: scrubText(String(message), scrub) } }, h), h);
    },

    /** Whether to time this request or page load (tracesSampleRate). */
    shouldSampleTrace() {
      return enabled && sampled(o.tracesSampleRate);
    },

    /**
     * Report a finished transaction (a timed request or page load). Pass
     * `sampled: true` when shouldSampleTrace() already decided.
     */
    captureTransaction(tx) {
      if (!enabled || !tx || typeof tx !== 'object') return Promise.resolve(null);
      if (tx.sampled !== true && !sampled(o.tracesSampleRate)) { stats.sampled++; return Promise.resolve(null); }
      return dispatch('transaction', () => {
        const start = Number(tx.start);
        const end = Number.isFinite(Number(tx.end)) ? Number(tx.end) : o.now();
        const measurements = {};
        for (const [name, m] of Object.entries(tx.measurements ?? {}).slice(0, 20)) {
          const value = Number(m?.value);
          if (MEASUREMENT.test(name) && Number.isFinite(value)) measurements[name] = { value, unit: typeof m.unit === 'string' && /^[a-z]{0,16}$/.test(m.unit) ? m.unit : 'millisecond' };
        }
        const status = typeof tx.status === 'string' ? tx.status.slice(0, 32) : spanStatus(tx.status);
        const op = typeof tx.op === 'string' && /^[a-z0-9_.]{1,64}$/.test(tx.op) ? tx.op : 'function';
        const name = scrubText(maskPath(String(tx.name ?? 'unknown')), { ...scrub, maxString: 200 });
        const tags = { ...(tx.tags ?? {}) };
        if (typeof tx.status === 'number') tags['http.status_code'] = String(tx.status);
        const event = finish({
          type: 'transaction',
          level: 'info',
          transaction: name,
          transaction_info: { source: 'route' },
          start_timestamp: (Number.isFinite(start) ? start : end) / 1000,
          timestamp: end / 1000,
          spans: [],
          contexts: { trace: { trace_id: randomHex(16), span_id: randomHex(8), op, status } },
        }, { request: tx.request, tags });
        if (Object.keys(measurements).length) event.measurements = measurements;
        return event;
      }, tx);
    },

    /** Wait for queued sends. Resolves true if all finished within timeoutMs. */
    async flush(timeoutMs = 2000) {
      if (!pending.size) return true;
      let timer;
      const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs); });
      const done = Promise.allSettled([...pending]).then(() => true);
      try { return await Promise.race([done, timeout]); } finally { clearTimeout(timer); }
    },

    /** Counters of sent and dropped events, by reason. */
    stats() {
      return Object.freeze({ ...stats, pending: pending.size });
    },
  });
}
