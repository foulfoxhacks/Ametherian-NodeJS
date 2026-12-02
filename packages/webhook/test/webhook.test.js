import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { ErrorCodes } from '@foulfoxhacks/ametherian-core';
import { fuzzStrings, seededRandom } from '@foulfoxhacks/ametherian-testing';
import { createWebhookVerifier, signWebhook, createMemoryReplayStore, WebhookError, WebhookErrorCodes } from '../src/index.js';

const SECRET = 'eventsub-secret-0123456789';
const NOW = Date.parse('2026-12-02T12:00:00Z');
const BODY = '{"subscription":{"type":"stream.online"},"event":{"type":"live","__proto__":{"polluted":true}}}';
const code = (c) => (e) => e instanceof WebhookError && e.code === c;
const INVALID = code(WebhookErrorCodes.INVALID);

// akasammythepuppy.me astro/worker/src/twitch-eventsub.js signatureMatches(), verbatim.
async function siteSignatureMatches(secret, id, timestamp, body, offered) {
  const encoder = new TextEncoder();
  const expected = /^sha256=([0-9a-f]{64})$/.exec(offered ?? '')?.[1];
  if (!expected) return false;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const bytes = Uint8Array.from(expected.match(/../g), (pair) => Number.parseInt(pair, 16));
  return crypto.subtle.verify('HMAC', key, bytes, encoder.encode(`${id}${timestamp}${body}`));
}

test('twitch: verifies EventSub messages exactly as the site does, and parses the body safely', async () => {
  const headers = await signWebhook('twitch', SECRET, { id: 'msg-1', timestamp: NOW, body: BODY });
  assert.equal(await siteSignatureMatches(SECRET, headers['twitch-eventsub-message-id'], headers['twitch-eventsub-message-timestamp'], BODY, headers['twitch-eventsub-message-signature']), true);
  const v = createWebhookVerifier({ scheme: 'twitch', secrets: SECRET, now: () => NOW + 1000 });
  const request = new Request('https://site.test/api/twitch/eventsub', { method: 'POST', headers: { ...headers, 'twitch-eventsub-message-type': 'notification' }, body: BODY });
  const r = await v.verify(request);
  assert.equal(r.id, 'msg-1');
  assert.equal(r.type, 'notification');
  assert.equal(r.timestamp, NOW);
  const json = r.json();
  assert.equal(json.event.type, 'live');
  assert.equal({}.polluted, undefined);
  assert.equal(Object.getPrototypeOf(json.event), Object.prototype);
});

test('github, stripe and standard webhooks verify against independently computed signatures', async () => {
  const hmac = (key, data, enc = 'hex') => createHmac('sha256', key).update(data).digest(enc);
  const gh = createWebhookVerifier({ scheme: 'github', secrets: SECRET });
  assert.equal((await gh.verify({ headers: { 'X-Hub-Signature-256': `sha256=${hmac(SECRET, BODY)}`, 'X-GitHub-Delivery': 'd-1', 'X-GitHub-Event': 'push' }, body: BODY })).type, 'push');
  const t = String(NOW / 1000);
  const stripe = createWebhookVerifier({ scheme: 'stripe', secrets: SECRET, now: () => NOW });
  await stripe.verify({ headers: { 'stripe-signature': `t=${t},v1=${'0'.repeat(64)},v1=${hmac(SECRET, `${t}.${BODY}`)},v0=abc` }, body: BODY });
  const raw = Buffer.from('standard-secret-bytes-0123456789');
  const std = createWebhookVerifier({ scheme: 'standard', secrets: `whsec_${raw.toString('base64')}`, now: () => NOW });
  const sig = hmac(raw, `msg_1.${t}.${BODY}`, 'base64');
  await std.verify({ headers: { 'webhook-id': 'msg_1', 'webhook-timestamp': t, 'webhook-signature': `v1,${'A'.repeat(43)}= v1,${sig}` }, body: new TextEncoder().encode(BODY) });
});

test('signWebhook output verifies for every scheme, from strings, bytes and streams', async () => {
  for (const scheme of ['twitch', 'github', 'stripe', 'standard']) {
    const secret = scheme === 'standard' ? `whsec_${btoa('0123456789abcdef0123')}` : SECRET;
    const headers = await signWebhook(scheme, secret, { id: 'id-1', timestamp: NOW, body: BODY });
    const v = createWebhookVerifier({ scheme, secrets: secret, now: () => NOW });
    await v.verify({ headers, body: BODY });
    const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(BODY.slice(0, 10))); c.enqueue(new TextEncoder().encode(BODY.slice(10))); c.close(); } });
    await v.verify(new Request('https://x.test/', { method: 'POST', headers, body: stream, duplex: 'half' }));
  }
});

test('a changed body, id, timestamp or signature, or a wrong secret, is refused with one error', async () => {
  const headers = await signWebhook('twitch', SECRET, { id: 'msg-2', timestamp: NOW, body: BODY });
  const v = createWebhookVerifier({ scheme: 'twitch', secrets: SECRET, now: () => NOW });
  const tamper = [
    { headers, body: BODY.replace('live', 'lime') },
    { headers: { ...headers, 'twitch-eventsub-message-id': 'msg-3' }, body: BODY },
    { headers: { ...headers, 'twitch-eventsub-message-timestamp': new Date(NOW + 1).toISOString() }, body: BODY },
    { headers: { ...headers, 'twitch-eventsub-message-signature': headers['twitch-eventsub-message-signature'].replace(/.$/, (c) => (c === '0' ? '1' : '0')) }, body: BODY },
    { headers: { ...headers, 'twitch-eventsub-message-signature': 'sha256=' + 'g'.repeat(64) }, body: BODY },
    { headers: { ...headers, 'twitch-eventsub-message-signature': 'sha1=' + 'a'.repeat(40) }, body: BODY },
    { headers: { ...headers, 'twitch-eventsub-message-signature': undefined }, body: BODY },
    { headers: { ...headers, 'twitch-eventsub-message-id': undefined }, body: BODY },
    { headers: { ...headers, 'twitch-eventsub-message-id': 'bad id with spaces' }, body: BODY },
    { headers: { ...headers, 'twitch-eventsub-message-timestamp': 'yesterday' }, body: BODY },
  ];
  for (const input of tamper) await assert.rejects(v.verify(input), INVALID);
  await assert.rejects(createWebhookVerifier({ scheme: 'twitch', secrets: 'another-secret-value', now: () => NOW }).verify({ headers, body: BODY }), INVALID);
  await assert.rejects(v.verify(null), INVALID);
  const gh = createWebhookVerifier({ scheme: 'github', secrets: SECRET });
  await assert.rejects(gh.verify({ headers: {}, body: BODY }), INVALID);
  const stripe = createWebhookVerifier({ scheme: 'stripe', secrets: SECRET, now: () => NOW });
  await assert.rejects(stripe.verify({ headers: { 'stripe-signature': 'v1=' + 'a'.repeat(64) }, body: BODY }), INVALID);
  await assert.rejects(stripe.verify({ headers: { 'stripe-signature': 'x'.repeat(5000) }, body: BODY }), INVALID);
});

test('timestamps outside the window are stale, checked only after the signature', async () => {
  const old = await signWebhook('twitch', SECRET, { id: 'm', timestamp: NOW - 11 * 60_000, body: BODY });
  const future = await signWebhook('stripe', SECRET, { timestamp: NOW + 11 * 60_000, body: BODY });
  await assert.rejects(createWebhookVerifier({ scheme: 'twitch', secrets: SECRET, now: () => NOW }).verify({ headers: old, body: BODY }), code(WebhookErrorCodes.STALE));
  await assert.rejects(createWebhookVerifier({ scheme: 'stripe', secrets: SECRET, now: () => NOW }).verify({ headers: future, body: BODY }), code(WebhookErrorCodes.STALE));
  // A forged old message is INVALID, not STALE: nothing is learned before the signature holds.
  await assert.rejects(createWebhookVerifier({ scheme: 'twitch', secrets: SECRET, now: () => NOW }).verify({ headers: old, body: BODY + ' ' }), INVALID);
  await createWebhookVerifier({ scheme: 'twitch', secrets: SECRET, toleranceMs: 20 * 60_000, now: () => NOW }).verify({ headers: old, body: BODY });
});

test('atomically claims replay IDs, rejects concurrent duplicates and fails closed at capacity', async () => {
  let now = NOW;
  const replay = createMemoryReplayStore({ now: () => now, max: 2 });
  const v = createWebhookVerifier({ scheme: 'twitch', secrets: SECRET, replay, now: () => now });
  const headers = await signWebhook('twitch', SECRET, { id: 'once', timestamp: NOW, body: BODY });
  const results = await Promise.allSettled(
    Array.from({ length: 12 }, () => v.verify({ headers, body: BODY }))
  );
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(results.filter(x => x.status === 'rejected' && x.reason.code === WebhookErrorCodes.REPLAY).length, 11);
  assert.equal(replay.size, 1);

  const forged = { ...headers, 'twitch-eventsub-message-id': 'other' };
  await assert.rejects(v.verify({ headers: forged, body: BODY }), INVALID);
  now += 21 * 60_000;
  assert.equal(await replay.has('twitch:once'), false, 'entries expire after twice the window');

  assert.equal(replay.claim('first', 1000), true);
  assert.equal(replay.claim('second', 1000), true);
  assert.throws(() => replay.claim('third', 1000), { code: ErrorCodes.LIMIT_EXCEEDED });
  assert.throws(() => createMemoryReplayStore({ max: 0 }), /replay store options/);
});

test('GitHub delivery IDs cannot be changed to bypass body-based replay detection', async () => {
  const replay = createMemoryReplayStore();
  const v = createWebhookVerifier({ scheme: 'github', secrets: SECRET, replay });
  const headers = await signWebhook('github', SECRET, { id: 'delivery-a', body: BODY });
  await v.verify({ headers, body: BODY });
  await assert.rejects(v.verify({
    headers: { ...headers, 'x-github-delivery': 'delivery-b' },
    body: BODY
  }), code(WebhookErrorCodes.REPLAY));
});

test('mutable byte input is copied before asynchronous signature verification', async () => {
  const input = new TextEncoder().encode(BODY);
  const headers = await signWebhook('github', SECRET, { body: input });
  const v = createWebhookVerifier({ scheme: 'github', secrets: SECRET });
  const pending = v.verify({ headers, body: input });
  input[0] ^= 0xff;
  const verified = await pending;
  assert.equal(verified.text(), BODY);
});

test('key rotation: any configured secret verifies', async () => {
  const v = createWebhookVerifier({ scheme: 'github', secrets: ['old-secret-value', new TextEncoder().encode('new-secret-value')] });
  for (const s of ['old-secret-value', 'new-secret-value']) await v.verify({ headers: await signWebhook('github', s, { body: BODY }), body: BODY });
});

test('bodies over the limit are refused, by declared length and while reading', async () => {
  const v = createWebhookVerifier({ scheme: 'github', secrets: SECRET, maxBodyBytes: 1024 });
  const big = 'x'.repeat(2000);
  const headers = await signWebhook('github', SECRET, { body: big });
  await assert.rejects(v.verify({ headers: { ...headers, 'content-length': '999999' }, body: '' }), { code: ErrorCodes.LIMIT_EXCEEDED });
  await assert.rejects(v.verify({ headers, body: big }), { code: ErrorCodes.LIMIT_EXCEEDED });
  let pulled = 0;
  const endless = new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(512)); } });
  await assert.rejects(v.verify({ headers, body: endless }), { code: ErrorCodes.LIMIT_EXCEEDED });
  assert.ok(pulled < 10, `stopped reading after ${pulled} chunks`);
});

test('options are validated', () => {
  for (const bad of [
    { scheme: 'nope', secrets: SECRET },
    { scheme: 'github' },
    { scheme: 'github', secrets: 'short' },
    { scheme: 'github', secrets: [] },
    { scheme: 'github', secrets: Array(9).fill(SECRET) },
    { scheme: 'github', secrets: SECRET, toleranceMs: 1 },
    { scheme: 'github', secrets: SECRET, replay: {} },
    { scheme: 'standard', secrets: 'whsec_!!!notbase64!!!' },
  ]) assert.throws(() => createWebhookVerifier(bad), { code: ErrorCodes.CONFIG }, JSON.stringify(bad));
});

test('fuzz: hostile header values never verify and only throw typed errors', async () => {
  const rand = seededRandom(4);
  const values = fuzzStrings({ seed: 8, count: 120, maxLength: 512 });
  for (const scheme of ['twitch', 'github', 'stripe', 'standard']) {
    const secret = scheme === 'standard' ? `whsec_${btoa('0123456789abcdef0123')}` : SECRET;
    const good = await signWebhook(scheme, secret, { id: 'f', timestamp: NOW, body: BODY });
    const v = createWebhookVerifier({ scheme, secrets: secret, now: () => NOW });
    for (const value of values) {
      // GitHub does not sign X-GitHub-Delivery, so only its signature header is fuzzed.
      const names = Object.keys(good).filter((n) => n !== 'x-github-delivery');
      const headers = { ...good, [names[Math.floor(rand() * names.length)]]: value };
      if (JSON.stringify(headers) === JSON.stringify(good)) continue;
      const t0 = performance.now();
      await assert.rejects(v.verify({ headers, body: BODY }), (e) => e instanceof WebhookError);
      assert.ok(performance.now() - t0 < 100);
    }
  }
});
