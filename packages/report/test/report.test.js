import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { ErrorCodes } from '@foulfoxhacks/ametherian-core';
import { fuzzStrings, seededRandom } from '@foulfoxhacks/ametherian-testing';
import {
  createReporter, parseDsn, parseEnvelope, serializeEnvelope, parseRateLimits, parseStack,
  scrubText, scrubValue, cleanUrl, maskPath, spanStatus, SDK,
} from '../src/index.js';
import { withReporter, captureException as captureActive, getActiveReporter } from '../src/worker.js';
import { init } from '../src/browser.js';

const DSN = 'https://0123456789abcdef0123456789abcdef@o42.ingest.us.sentry.io/4510801596514304';
const ENVELOPE = 'https://o42.ingest.us.sentry.io/api/4510801596514304/envelope/';

function mockFetch(respond = () => new Response('{}', { status: 200 })) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init, envelope: parseEnvelope(init.body) });
    return respond(url, init);
  };
  return { fetch, calls, events: () => calls.map((c) => c.envelope.items[0].payload) };
}

const reporterWith = (extra = {}) => {
  const m = mockFetch(extra.respond);
  delete extra.respond;
  const r = createReporter({ dsn: DSN, fetch: m.fetch, ...extra });
  return { r, ...m };
};

// --- DSN -------------------------------------------------------------------

test('parses a Sentry DSN into the envelope endpoint', () => {
  const d = parseDsn(DSN);
  assert.equal(d.publicKey, '0123456789abcdef0123456789abcdef');
  assert.equal(d.projectId, '4510801596514304');
  assert.equal(d.envelopeUrl, ENVELOPE);
  assert.equal(parseDsn('https://0123456789abcdef0123456789abcdef@sentry.example.com/relay/7').envelopeUrl, 'https://sentry.example.com/relay/api/7/envelope/');
});

test('refuses insecure, secret-bearing or malformed DSNs without echoing them', () => {
  for (const bad of [
    'http://0123456789abcdef0123456789abcdef@o1.ingest.sentry.io/1',
    'https://0123456789abcdef0123456789abcdef:topsecretvalue@o1.ingest.sentry.io/1',
    'https://o1.ingest.sentry.io/1',
    'https://0123456789abcdef0123456789abcdef@o1.ingest.sentry.io/',
    'https://0123456789abcdef0123456789abcdef@o1.ingest.sentry.io/1?x=1',
    'javascript:alert(1)',
    'not a url',
  ]) {
    assert.throws(() => parseDsn(bad), (e) => e.code === ErrorCodes.CONFIG && !e.message.includes('topsecretvalue'), bad);
  }
  assert.throws(() => createReporter({ dsn: 'http://x@y/1' }), { code: ErrorCodes.CONFIG });
});

test('no DSN means a disabled reporter that never calls fetch', async () => {
  let called = false;
  const r = createReporter({ fetch: async () => { called = true; } });
  assert.equal(r.enabled, false);
  assert.equal(await r.captureException(new Error('x')), null);
  assert.equal(await r.captureMessage('x'), null);
  assert.equal(r.shouldSampleTrace(), false);
  assert.equal(called, false);
  assert.throws(() => createReporter({ enabled: true }), { code: ErrorCodes.CONFIG });
  assert.throws(() => createReporter({ dsn: DSN, unknownOption: 1 }), { code: ErrorCodes.CONFIG });
  assert.throws(() => createReporter({ dsn: DSN, release: 'a/b' }), { code: ErrorCodes.CONFIG });
  assert.throws(() => createReporter({ dsn: DSN, sampleRate: 2 }), { code: ErrorCodes.CONFIG });
});

// --- Envelope and event shape ---------------------------------------------

test('sends a Sentry envelope with header auth and a well-formed error event', async () => {
  const { r, calls } = reporterWith({ release: 'abc123', environment: 'production', tags: { site: 'main' } });
  const inner = new TypeError('inner failure');
  const err = new Error('outer failure', { cause: inner });
  const id = await r.captureException(err, { request: { method: 'post', url: 'https://example.com/a/b?token=1#h' }, tags: { route: 'a' } });
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal(calls.length, 1);
  const { url, init, envelope } = calls[0];
  assert.equal(url, ENVELOPE);
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'manual');
  assert.equal(init.headers['content-type'], 'application/x-sentry-envelope');
  assert.match(init.headers['x-sentry-auth'], /^Sentry sentry_version=7, sentry_key=0123456789abcdef0123456789abcdef, sentry_client=ametherian\.report\/0\.1\.0$/);
  assert.equal(envelope.header.event_id, id);
  assert.equal(envelope.items[0].header.type, 'event');
  const e = envelope.items[0].payload;
  assert.equal(e.event_id, id);
  assert.equal(e.platform, 'javascript');
  assert.equal(e.level, 'error');
  assert.equal(e.release, 'abc123');
  assert.equal(e.environment, 'production');
  assert.deepEqual(e.sdk, { name: SDK.name, version: SDK.version });
  assert.deepEqual(e.request, { method: 'POST', url: 'https://example.com/a/b' });
  assert.deepEqual(e.tags, { site: 'main', route: 'a' });
  assert.equal(typeof e.timestamp, 'number');
  // Oldest exception first, the thrown one last; frames oldest call first.
  assert.deepEqual(e.exception.values.map((v) => [v.type, v.value]), [['TypeError', 'inner failure'], ['Error', 'outer failure']]);
  assert.deepEqual(e.exception.values[1].mechanism, { type: 'generic', handled: true });
  assert.equal(e.exception.values[0].mechanism.type, 'chained');
  const frames = e.exception.values[1].stacktrace.frames;
  assert.ok(frames.length > 1);
  assert.match(frames.at(-1).filename, /report\.test\.js$/);
  assert.equal(frames.at(-1).in_app, true);
});

test('envelope payloads cannot inject items: newlines stay escaped and lengths match', () => {
  const text = serializeEnvelope({ event_id: 'a' }, [{ type: 'event', payload: { message: '\n{"type":"attachment"}\n' } }]);
  assert.equal(text.split('\n').length, 4);
  const parsed = parseEnvelope(text);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].payload.message, '\n{"type":"attachment"}\n');
  assert.throws(() => parseEnvelope('{}\n{"type":"event","length":99}\n{}\n'), SyntaxError);
});

test('error codes become a tag; non-Error throws and cycles are reported safely', async () => {
  const { r, events } = reporterWith();
  const coded = Object.assign(new Error('x'), { code: 'AMETHERIAN_TIMEOUT' });
  await r.captureException(coded);
  const cyclic = { a: 1 };
  cyclic.self = cyclic;
  await r.captureException(cyclic);
  await r.captureException('plain string thrown');
  await r.captureException(undefined);
  const [a, b, c, d] = events();
  assert.equal(a.tags['error.code'], 'AMETHERIAN_TIMEOUT');
  assert.match(b.exception.values[0].value, /^Non-Error exception captured: .*circular/);
  assert.equal(c.exception.values[0].value, 'Non-Error exception captured: plain string thrown');
  assert.equal(d.exception.values.length, 0);
});

test('captureMessage sends a message event', async () => {
  const { r, events } = reporterWith();
  await r.captureMessage('deploy finished for user@example.com', { level: 'warning' });
  const [e] = events();
  assert.equal(e.level, 'warning');
  assert.equal(e.message.formatted, 'deploy finished for [email]');
});

// --- Redaction -------------------------------------------------------------

test('scrubs tokens, secrets, query strings, emails and IPs from free text', () => {
  const s = scrubText(
    'GET https://api.example.com/v1/users?access_token=abc123&page=2 failed with Authorization: Bearer abcdefghijklmnop ' +
    'ghp_0123456789abcdefghijABCDEFGHIJ012345 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.c2lnbmF0dXJlLXZhbHVl ' +
    'password=hunter2 api_key: "k-123" from 203.0.113.9 and 2001:db8::1 for jane.doe@example.org AKIAABCDEFGHIJKLMNOP',
  );
  for (const leaked of ['abc123', 'abcdefghijklmnop', 'ghp_0123', 'eyJhbGci', 'hunter2', 'k-123', '203.0.113.9', '2001:db8::1', 'jane.doe', 'AKIAABCDEFGHIJKLMNOP', 'page=2']) {
    assert.ok(!s.includes(leaked), `${leaked} leaked: ${s}`);
  }
  assert.match(s, /https:\/\/api\.example\.com\/v1\/users failed/);
  // Ordinary text is left alone.
  assert.equal(scrubText('Unexpected token < in JSON at position 0 (12:30:45)'), 'Unexpected token < in JSON at position 0 (12:30:45)');
  assert.equal(scrubText('exit code: 1'), 'exit code: 1');
});

test('URLs lose userinfo and fragments; query is dropped or redacted; opaque path segments are masked', () => {
  assert.equal(cleanUrl('https://u:p@x.test/reset/0123456789abcdefghijABCDEFGH?code=1#frag'), 'https://x.test/reset/*');
  assert.equal(cleanUrl('https://x.test/a?token=1&page=2&sig=3', { query: 'redact' }), 'https://x.test/a?token=%5BREDACTED%5D&page=2&sig=%5BREDACTED%5D');
  assert.equal(cleanUrl('not a url'), '[url]');
  assert.equal(maskPath('/posts/2026/hello-world/123e4567-e89b-12d3-a456-426614174000/9876543'), '/posts/2026/hello-world/*/*');
});

test('extra data goes through observability rules: secret keys, headers and URLs are redacted', async () => {
  const { r, events } = reporterWith();
  await r.captureException(new Error('x'), {
    extra: { password: 'p', apiKey: 'k', headers: { authorization: 'Bearer zzz', cookie: 'a=b', accept: 'x' }, url: 'https://x.test/?token=t', note: 'contact ops@example.com', nested: { session: 's' } },
  });
  const e = events()[0];
  assert.equal(e.extra.password, '[REDACTED]');
  assert.equal(e.extra.apiKey, '[REDACTED]');
  assert.equal(e.extra.headers.authorization, '[REDACTED]');
  assert.equal(e.extra.headers.cookie, '[REDACTED]');
  assert.equal(e.extra.headers.accept, 'x');
  assert.equal(e.extra.url, 'https://x.test/');
  assert.equal(e.extra.note, 'contact [email]');
  assert.equal(e.extra.nested.session, '[REDACTED]');
  assert.deepEqual(scrubValue({ __proto__: { polluted: true }, ok: 1 }), { ok: 1 });
});

test('a Request is reduced to method and URL: headers, cookies, body and IP never leave', async () => {
  const { r, calls } = reporterWith();
  const request = new Request('https://site.test/report?email=a@b.c', {
    method: 'POST',
    headers: { cookie: 'session=SECRETCOOKIE', authorization: 'Bearer SECRETAUTH', 'cf-connecting-ip': '198.51.100.7', 'x-real-ip': '198.51.100.7' },
    body: 'SECRETBODY',
  });
  await r.captureException(new Error('boom'), { request });
  const body = calls[0].init.body;
  for (const leaked of ['SECRETCOOKIE', 'SECRETAUTH', '198.51.100.7', 'SECRETBODY', 'email=']) assert.ok(!body.includes(leaked), leaked);
  assert.deepEqual(parseEnvelope(body).items[0].payload.request, { method: 'POST', url: 'https://site.test/report' });
});

test('stack frame URLs lose their query strings', () => {
  const frames = parseStack('Error: x\n    at f (https://cdn.test/app.js?token=abc:10:5)\n    at https://cdn.test/node_modules/lib.js:1:2');
  assert.deepEqual(frames.map((f) => f.filename), ['https://cdn.test/node_modules/lib.js', 'https://cdn.test/app.js']);
  assert.deepEqual(frames.map((f) => f.in_app), [false, true]);
});

test('parses V8, Firefox and Safari stack formats', () => {
  assert.deepEqual(parseStack('TypeError: x\n    at async Object.run (file:///w/a.js:3:9)\n    at new Thing (/w/b.js:4:1)\n    at /w/c.js:5:2\n    at node:internal/x:1:1'), [
    { filename: 'node:internal/x', function: '?', lineno: 1, colno: 1, in_app: false },
    { filename: '/w/c.js', function: '?', lineno: 5, colno: 2, in_app: true },
    { filename: '/w/b.js', function: 'Thing', lineno: 4, colno: 1, in_app: true },
    { filename: 'file:///w/a.js', function: 'Object.run', lineno: 3, colno: 9, in_app: true },
  ]);
  assert.deepEqual(parseStack('go@https://s.test/a.js:1:2\n@https://s.test/b.js:3:4\n[native code]').map((f) => [f.function, f.lineno]), [['?', 3], ['go', 1]]);
  assert.deepEqual(parseStack(42), []);
});

// --- Sampling, limits, filtering ------------------------------------------

test('sampleRate drops a share of errors using the injected random source', async () => {
  const rand = seededRandom(7);
  const { r, calls } = reporterWith({ sampleRate: 0.25, random: rand, dedupeWindowMs: 0, maxEventsPerMinute: 1000 });
  for (let i = 0; i < 400; i++) await r.captureException(new Error(`e${i}`));
  assert.ok(calls.length > 60 && calls.length < 140, String(calls.length));
  assert.equal(r.stats().sampled, 400 - calls.length);
  const none = reporterWith({ sampleRate: 0 });
  await none.r.captureException(new Error('x'));
  assert.equal(none.calls.length, 0);
});

test('identical errors are de-duplicated within the window', async () => {
  let now = 0;
  const { r, calls } = reporterWith({ now: () => now });
  const make = () => new Error('same');
  for (let i = 0; i < 5; i++) await r.captureException(make());
  assert.equal(calls.length, 1);
  now = 61_000;
  await r.captureException(make());
  assert.equal(calls.length, 2);
  assert.equal(r.stats().duplicate, 4);
});

test('maxEventsPerMinute caps a burst', async () => {
  let now = 0;
  const { r, calls } = reporterWith({ maxEventsPerMinute: 3, dedupeWindowMs: 0, now: () => now });
  for (let i = 0; i < 10; i++) await r.captureException(new Error(String(i)));
  assert.equal(calls.length, 3);
  assert.equal(r.stats().rateLimited, 7);
  now = 60_000;
  await r.captureException(new Error('later'));
  assert.equal(calls.length, 4);
});

test('honours Sentry 429 and X-Sentry-Rate-Limits per category', async () => {
  let now = 1000;
  let respond = () => new Response('', { status: 429, headers: { 'retry-after': '30' } });
  const m = mockFetch((...a) => respond(...a));
  const r = createReporter({ dsn: DSN, fetch: m.fetch, now: () => now, dedupeWindowMs: 0, tracesSampleRate: 1 });
  await r.captureException(new Error('a'));
  await r.captureException(new Error('b'));
  assert.equal(m.calls.length, 1);
  assert.equal(r.stats().serverRateLimited, 1);
  now += 31_000;
  respond = () => new Response('', { status: 200, headers: { 'x-sentry-rate-limits': '120:transaction:organization' } });
  await r.captureException(new Error('c'));
  await r.captureTransaction({ name: '/x', start: now - 5, end: now, sampled: true });
  await r.captureException(new Error('d'));
  assert.equal(m.calls.length, 3);
  assert.deepEqual(parseRateLimits('60::organization, 10:error;transaction:key, x:error, 99999999:default', 0), { '*': 60_000, error: 10_000, transaction: 10_000, default: 86_400_000 });
  assert.deepEqual(parseRateLimits('a'.repeat(100_000), 0), {});
});

test('oversized events are trimmed, and dropped when they still do not fit', async () => {
  const { r, events } = reporterWith({ maxEventBytes: 4096, maxString: 65_536 });
  await r.captureException(new Error('x'), { extra: { blob: 'y'.repeat(50_000) } });
  const e = events()[0];
  assert.equal(e.extra, undefined);
  assert.ok(JSON.stringify(e).length <= 4096);
  const tiny = reporterWith({ maxEventBytes: 2048, maxString: 65_536 });
  await tiny.r.captureMessage('z'.repeat(5000).split('').join(' '));
  assert.equal(tiny.calls.length, 1);
  assert.ok(JSON.stringify(tiny.events()[0]).length <= 2048);
  const hopeless = reporterWith({ maxEventBytes: 1024, tags: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`t${i}`, 'v'.repeat(100)])) });
  assert.equal(await hopeless.r.captureException(new Error('x')), null);
  assert.equal(hopeless.r.stats().tooLarge, 1);
});

test('allowUrls and denyUrls filter on the throwing frame', async () => {
  const { r, calls } = reporterWith({ allowUrls: [/^https:\/\/site\.test\//], dedupeWindowMs: 0 });
  const at = (file) => Object.assign(new Error('x'), { stack: `Error: x\n    at f (${file}:1:1)` });
  await r.captureException(at('https://site.test/app.js'));
  await r.captureException(at('https://ads.test/tag.js'));
  await r.captureException(new Error('no stack frames from site'));
  assert.equal(calls.length, 1);
  const d = reporterWith({ denyUrls: ['extension://'] });
  await d.r.captureException(at('chrome-extension://abc/x.js'));
  assert.equal(d.calls.length, 0);
});

test('beforeSend can edit or drop events, and a throwing beforeSend drops quietly', async () => {
  let mode = 'edit';
  const { r, events } = reporterWith({
    dedupeWindowMs: 0,
    beforeSend: (e) => {
      if (mode === 'edit') return { ...e, tags: { ...e.tags, edited: 'yes' } };
      if (mode === 'drop') return null;
      throw new Error('hook bug');
    },
  });
  await r.captureException(new Error('1'));
  mode = 'drop';
  await r.captureException(new Error('2'));
  mode = 'throw';
  await r.captureException(new Error('3'));
  assert.equal(events().length, 1);
  assert.equal(events()[0].tags.edited, 'yes');
  assert.equal(r.stats().beforeSend, 2);
});

test('never throws or rejects into the application: failing fetch, hung fetch, bad hints', async () => {
  const failing = createReporter({ dsn: DSN, fetch: async () => { throw new Error('network down'); } });
  assert.equal(await failing.captureException(new Error('x')), null);
  assert.equal(failing.stats().failed, 1);
  const hung = createReporter({ dsn: DSN, timeoutMs: 100, fetch: (_u, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))) });
  // AbortSignal.timeout() timers are unref'd; keep the loop alive while the hung send times out.
  const keepAlive = setTimeout(() => {}, 5000);
  assert.equal(await hung.captureException(new Error('x')), null);
  clearTimeout(keepAlive);
  const { r } = reporterWith({ dedupeWindowMs: 0 });
  for (const hint of [null, 5, 'x', { tags: null, extra: Symbol('s'), request: { method: 'GET\r\nX: y', url: 42 }, fingerprint: 'nope' }]) {
    assert.match(String(await r.captureException(new Error(String(hint)), hint)), /^[0-9a-f]{32}$/);
  }
  const redirected = reporterWith({ respond: () => new Response(null, { status: 302, headers: { location: 'https://evil.test/' } }) });
  assert.equal(await redirected.r.captureException(new Error('x')), null);
});

test('maxPending bounds concurrent sends and flush waits for them', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const r = createReporter({ dsn: DSN, maxPending: 2, dedupeWindowMs: 0, fetch: async () => { await gate; return new Response('', { status: 200 }); } });
  const sends = [1, 2, 3].map((i) => r.captureException(new Error(String(i))));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(r.stats().pending, 2);
  assert.equal(await r.flush(20), false);
  release();
  assert.equal(await r.flush(1000), true);
  const ids = await Promise.all(sends);
  assert.equal(ids.filter(Boolean).length, 2);
  assert.equal(r.stats().queueFull, 1);
});

// --- Transactions ----------------------------------------------------------

test('transactions carry trace context, status and validated measurements', async () => {
  const { r, calls } = reporterWith({ tracesSampleRate: 1 });
  await r.captureTransaction({ name: 'GET /posts/0123456789abcdefghijABCDEFGH', op: 'http.server', start: 1000, end: 1250, status: 503, measurements: { lcp: { value: 1200 }, 'bad name': { value: 1 }, cls: { value: 0.1, unit: '' }, ttfb: { value: 'nan' } } });
  const { envelope } = calls[0];
  assert.equal(envelope.items[0].header.type, 'transaction');
  const t = envelope.items[0].payload;
  assert.equal(t.type, 'transaction');
  assert.equal(t.transaction, 'GET /posts/*');
  assert.equal(t.start_timestamp, 1);
  assert.equal(t.timestamp, 1.25);
  assert.equal(t.contexts.trace.status, 'unavailable');
  assert.equal(t.contexts.trace.op, 'http.server');
  assert.match(t.contexts.trace.trace_id, /^[0-9a-f]{32}$/);
  assert.match(t.contexts.trace.span_id, /^[0-9a-f]{16}$/);
  assert.equal(t.tags['http.status_code'], '503');
  assert.deepEqual(t.measurements, { lcp: { value: 1200, unit: 'millisecond' }, cls: { value: 0.1, unit: '' } });
  assert.equal(spanStatus(200), 'ok');
  assert.equal(spanStatus(404), 'not_found');
  assert.equal(spanStatus(418), 'invalid_argument');
  assert.equal(spanStatus(500), 'internal_error');
});

// --- Workers ---------------------------------------------------------------

function fakeCtx() {
  const waits = [];
  return { waits, waitUntil: (p) => waits.push(p), settle: () => Promise.all(waits) };
}

test('withReporter reports an unhandled fetch error and rethrows it unchanged', async () => {
  const m = mockFetch();
  const boom = new Error('handler failed');
  const worker = withReporter((env) => ({ dsn: env.SENTRY_DSN, fetch: m.fetch, release: 'v1' }), {
    async fetch() { throw boom; },
    other: 42,
  }, { AsyncLocalStorage });
  assert.equal(worker.other, 42);
  const ctx = fakeCtx();
  const env = { SENTRY_DSN: DSN };
  await assert.rejects(worker.fetch(new Request('https://site.test/x?q=1', { headers: { cookie: 'c=1' } }), env, ctx), (e) => e === boom);
  await ctx.settle();
  const e = m.events()[0];
  assert.equal(e.release, 'v1');
  assert.deepEqual(e.exception.values.at(-1).mechanism, { type: 'cloudflare', handled: false });
  assert.deepEqual(e.request, { method: 'GET', url: 'https://site.test/x' });
});

test('withReporter is a no-op passthrough when SENTRY_DSN is unbound', async () => {
  const worker = withReporter((env) => ({ dsn: env.SENTRY_DSN }), { fetch: async () => new Response('ok') }, { AsyncLocalStorage });
  const ctx = fakeCtx();
  assert.equal(await (await worker.fetch(new Request('https://site.test/'), {}, ctx)).text(), 'ok');
  assert.equal(ctx.waits.length, 0);
});

test('withReporter times sampled requests and captureException works from nested code', async () => {
  const m = mockFetch();
  async function deepInHandler() {
    assert.ok(getActiveReporter());
    await captureActive(new Error('handled inside'), { tags: { area: 'guestbook' } });
  }
  const worker = withReporter({ dsn: DSN, fetch: m.fetch, tracesSampleRate: 1 }, {
    async fetch() { await deepInHandler(); return new Response('ok', { status: 201 }); },
    async scheduled() { throw new Error('cron failed'); },
  }, { AsyncLocalStorage });
  const ctx = fakeCtx();
  const res = await worker.fetch(new Request('https://site.test/api/items/123e4567-e89b-12d3-a456-426614174000?x=1', { method: 'POST' }), {}, ctx);
  assert.equal(res.status, 201);
  await ctx.settle();
  const [handled, tx] = m.events();
  assert.equal(handled.tags.area, 'guestbook');
  assert.equal(tx.transaction, 'POST /api/items/*');
  assert.equal(tx.contexts.trace.status, 'ok');
  const sctx = fakeCtx();
  await assert.rejects(worker.scheduled({ cron: '*/5 * * * *' }, {}, sctx), /cron failed/);
  await sctx.settle();
  const cron = m.events()[2];
  assert.equal(cron.tags.cron, '*/5 * * * *');
  assert.equal(cron.exception.values.at(-1).mechanism.type, 'cloudflare.scheduled');
  assert.equal(await captureActive(new Error('outside any handler')), null);
});

// --- Browser ---------------------------------------------------------------

function fakeWindow() {
  const listeners = new Map();
  return {
    listeners,
    navigator: { userAgent: 'Mozilla/5.0 Test' },
    location: { href: 'https://site.test/blog/post?utm_source=x&email=a@b.c#top', pathname: '/blog/post' },
    addEventListener: (type, fn) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    removeEventListener: (type, fn) => listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn)),
    emit: (type, event) => (listeners.get(type) ?? []).forEach((fn) => fn(event)),
  };
}

test('browser init adds nothing global unless asked, and sends with query auth and keepalive', async () => {
  const win = fakeWindow();
  const m = mockFetch();
  const quiet = init({ dsn: DSN, window: win, fetch: m.fetch });
  assert.equal(win.listeners.size, 0);
  await quiet.captureException(new Error('manual'));
  const { url, init: req, envelope } = m.calls[0];
  assert.ok(url.startsWith(`${ENVELOPE}?sentry_version=7&sentry_key=0123456789abcdef0123456789abcdef&sentry_client=`));
  assert.equal(req.headers['content-type'], 'text/plain;charset=UTF-8');
  assert.equal(req.headers['x-sentry-auth'], undefined);
  assert.equal(req.keepalive, true);
  assert.equal(req.credentials, 'omit');
  const e = envelope.items[0].payload;
  assert.deepEqual(e.request, { url: 'https://site.test/blog/post', headers: { 'User-Agent': 'Mozilla/5.0 Test' } });
  assert.equal(typeof e.contexts.culture.timezone, 'string');
});

test('browser globalHandlers captures window errors and rejections until disposed', async () => {
  const win = fakeWindow();
  const m = mockFetch();
  const b = init({ dsn: DSN, window: win, fetch: m.fetch, globalHandlers: true, dedupeWindowMs: 0 });
  win.emit('error', { error: new Error('uncaught') });
  win.emit('error', { message: 'Script error.' });
  win.emit('unhandledrejection', { reason: new Error('rejected') });
  await b.flush(1000);
  assert.deepEqual(m.events().map((e) => [e.exception.values.at(-1).value, e.exception.values.at(-1).mechanism.type]), [['uncaught', 'onerror'], ['rejected', 'onunhandledrejection']]);
  b.dispose();
  assert.equal(win.listeners.get('error').length, 0);
  win.emit('error', { error: new Error('after dispose') });
  await b.flush(100);
  assert.equal(m.calls.length, 2);
});

// --- Fuzz ------------------------------------------------------------------

test('fuzz: hostile strings through scrubbing, stack parsing and capture stay fast and well-formed', async () => {
  const { r, calls } = reporterWith({ dedupeWindowMs: 0, maxEventsPerMinute: 10_000, maxPending: 1000 });
  const corpus = [
    ...fuzzStrings({ seed: 11, count: 300, maxLength: 4096 }),
    `${'at '.repeat(5000)}x:1:1`,
    `    at ${'('.repeat(1000)}a:1:1)`,
    `${'a'.repeat(4000)}@${'b'.repeat(4000)}.com`,
    `password=${'='.repeat(10_000)}`,
    `https://${'a.'.repeat(5000)}test/?token=${'x'.repeat(5000)}`,
    '1.1.1.1.'.repeat(2000),
    ':'.repeat(10_000),
    `eyJ${'A'.repeat(9000)}.`,
    '-----BEGIN PRIVATE KEY-----'.repeat(500),
  ];
  for (const s of corpus) {
    const t0 = performance.now();
    const out = scrubText(s);
    parseStack(s);
    parseStack(`Error\n${s}\n    at ${s} (${s}:1:1)`);
    const err = new Error(s);
    err.stack = `Error: ${s}\n    at f (${s}:1:2)\n${s}`;
    await r.captureException(err, { extra: { s }, tags: { s }, request: { method: s, url: s } });
    const ms = performance.now() - t0;
    assert.ok(ms < 250, `slow input (${ms.toFixed(1)} ms): ${JSON.stringify(s.slice(0, 40))}`);
    assert.equal(typeof out, 'string');
  }
  assert.equal(calls.length, corpus.length);
  for (const c of calls) {
    assert.equal(c.init.body.split('\n').length, 4);
    assert.ok(c.init.body.length <= 64 * 1024 + 1024);
  }
});
