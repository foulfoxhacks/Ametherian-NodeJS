import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ErrorCodes } from '@foulfoxhacks/ametherian-core';
import { fuzzStrings, seededRandom } from '@foulfoxhacks/ametherian-testing';
import { createSealer, seal, unseal, SealError, SEAL_INVALID, toBase64url, fromBase64url } from '../src/index.js';

const KEY_A = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
const KEY_B = 'ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100';

// akasammythepuppy.me astro/worker/src/sealed.js, verbatim apart from the env lookup.
const ref = (() => {
  const encoder = new TextEncoder();
  const base64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const fromB64 = (value) => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  async function aesKey(hex) {
    if (!/^[0-9a-f]{64}$/i.test(String(hex || ''))) throw new Error('ADMIN_GRANT_KEY must be 64 hex characters');
    const raw = Uint8Array.from(hex.match(/../g).map((byte) => Number.parseInt(byte, 16)));
    return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  }
  return {
    async seal(env, value) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env.ADMIN_GRANT_KEY), encoder.encode(JSON.stringify(value)));
      return JSON.stringify({ v: 1, iv: base64url(iv), data: base64url(data) });
    },
    async unseal(env, stored) {
      if (!stored) return null;
      const wrapper = JSON.parse(stored);
      if (wrapper.v !== 1 || !wrapper.iv || !wrapper.data) return null;
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(wrapper.iv) }, await aesKey(env.ADMIN_GRANT_KEY), fromB64(wrapper.data));
      return JSON.parse(new TextDecoder().decode(plain));
    },
  };
})();

const VALUES = [
  { platform: 'twitch', accessToken: 'tok', refreshToken: 'ref', expiresAt: 1764633600000, scopes: ['a', 'b'] },
  'plain string',
  42,
  true,
  null,
  [],
  { nested: { deep: [1, { x: 'é😀\u0000' }] }, constructor: 'kept', __proto__x: 1 },
];
const isSealInvalid = (e) => e instanceof SealError && e.code === SEAL_INVALID && e.message === 'Sealed value could not be opened';

test('reads every value sealed by the site\'s sealed.js, unchanged', async () => {
  const sealer = createSealer({ keys: KEY_A });
  for (const value of VALUES) {
    const stored = await ref.seal({ ADMIN_GRANT_KEY: KEY_A }, value);
    assert.deepEqual(await sealer.unseal(stored), value);
    assert.deepEqual(await unseal(KEY_A, stored), value);
  }
});

test('version 1 output is readable by sealed.js, and keeps its exact shape', async () => {
  const sealer = createSealer({ keys: KEY_A, version: 1 });
  for (const value of VALUES) {
    const stored = await sealer.seal(value);
    assert.deepEqual(Object.keys(JSON.parse(stored)), ['v', 'iv', 'data']);
    assert.deepEqual(await ref.unseal({ ADMIN_GRANT_KEY: KEY_A }, stored), value);
  }
});

test('version 2 envelopes carry a key id and round-trip', async () => {
  const sealer = createSealer({ keys: { k1: KEY_A } });
  const stored = await sealer.seal(VALUES[0]);
  const w = JSON.parse(stored);
  assert.equal(w.v, 2);
  assert.equal(w.kid, 'k1');
  assert.equal(fromBase64url(w.iv).byteLength, 12);
  assert.deepEqual(await sealer.unseal(stored), VALUES[0]);
  assert.equal(await ref.unseal({ ADMIN_GRANT_KEY: KEY_A }, stored), null, 'sealed.js ignores version 2');
  assert.notEqual(await sealer.seal(VALUES[0]), stored, 'fresh IV every time');
});

test('empty input is null, like sealed.js', async () => {
  const sealer = createSealer({ keys: KEY_A });
  for (const empty of [null, undefined, '']) assert.equal(await sealer.unseal(empty), null);
});

test('key rotation: old envelopes open, new ones use the current key, needsReseal and reseal migrate', async () => {
  const old = createSealer({ keys: { old: KEY_A } });
  const oldV1 = await ref.seal({ ADMIN_GRANT_KEY: KEY_A }, { n: 1 });
  const oldV2 = await old.seal({ n: 2 });
  const rotated = createSealer({ keys: { old: KEY_A, new: KEY_B }, current: 'new' });
  assert.equal(rotated.currentKeyId, 'new');
  assert.deepEqual(await rotated.unseal(oldV1), { n: 1 });
  assert.deepEqual(await rotated.unseal(oldV2), { n: 2 });
  assert.equal(await rotated.needsReseal(oldV1), true);
  assert.equal(await rotated.needsReseal(oldV2), true);
  const fresh = await rotated.reseal(oldV2);
  assert.equal(JSON.parse(fresh).kid, 'new');
  assert.equal(await rotated.needsReseal(fresh), false);
  const retired = createSealer({ keys: { new: KEY_B } });
  assert.deepEqual(await retired.unseal(fresh), { n: 2 });
  await assert.rejects(retired.unseal(oldV2), isSealInvalid);
  assert.equal(await rotated.reseal(''), null);
});

test('context binding: a value sealed for one purpose does not open for another', async () => {
  const sealer = createSealer({ keys: KEY_A, context: 'grant' });
  const stored = await sealer.seal({ ok: 1 });
  assert.deepEqual(await sealer.unseal(stored), { ok: 1 });
  await assert.rejects(sealer.unseal(stored, { context: 'report' }), isSealInvalid);
  await assert.rejects(createSealer({ keys: KEY_A }).unseal(stored), isSealInvalid);
  await assert.rejects(createSealer({ keys: KEY_A, version: 1 }).seal(1, { context: 'x' }), { code: ErrorCodes.CONFIG });
});

test('moving an envelope to another key id fails authentication', async () => {
  const both = createSealer({ keys: { a: KEY_A, b: KEY_A }, current: 'a' });
  const stored = JSON.parse(await both.seal('v'));
  stored.kid = 'b';
  await assert.rejects(both.unseal(JSON.stringify(stored)), isSealInvalid);
});

test('every kind of bad envelope fails with the same error', async () => {
  const sealer = createSealer({ keys: KEY_A });
  const good = JSON.parse(await sealer.seal({ secret: 'x' }));
  const flip = (b64) => { const bytes = fromBase64url(b64); bytes[bytes.length - 1] ^= 1; return toBase64url(bytes); };
  const bad = [
    'not json',
    '[]',
    '42',
    '{}',
    JSON.stringify({ ...good, v: 3 }),
    JSON.stringify({ ...good, v: '2' }),
    JSON.stringify({ ...good, kid: 'nope' }),
    JSON.stringify({ ...good, kid: '__proto__' }),
    JSON.stringify({ ...good, iv: '' }),
    JSON.stringify({ ...good, iv: 'AAAA' }),
    JSON.stringify({ ...good, iv: good.iv + '!' }),
    JSON.stringify({ ...good, data: 'AAAA' }),
    JSON.stringify({ ...good, data: flip(good.data) }),
    JSON.stringify({ ...good, iv: flip(good.iv) }),
    JSON.stringify({ v: 1, iv: good.iv, data: good.data }),
    JSON.stringify({ v: 1, iv: good.iv, data: good.data, extra: 1 }),
    JSON.stringify({ ...good, data: 'A'.repeat(300_000) }),
    `{"v":2,"__proto__":{"kid":"default"},"iv":"${good.iv}","data":"${good.data}"}`,
    12,
    {},
  ];
  for (const input of bad) {
    await assert.rejects(sealer.unseal(input), isSealInvalid, String(input).slice(0, 60));
    assert.equal(await sealer.tryUnseal(input), null);
  }
  const wrongKey = createSealer({ keys: KEY_B });
  await assert.rejects(wrongKey.unseal(JSON.stringify(good)), isSealInvalid);
});

test('a version 1 envelope is tried against every key, whatever matches', async () => {
  let decrypts = 0;
  const original = crypto.subtle.decrypt;
  crypto.subtle.decrypt = function counted(...args) { decrypts++; return original.apply(this, args); };
  try {
    const keys = { a: KEY_A, b: KEY_B, c: 'aa'.repeat(32) };
    const sealer = createSealer({ keys, current: 'a' });
    const first = await ref.seal({ ADMIN_GRANT_KEY: KEY_A }, 1);
    const none = await ref.seal({ ADMIN_GRANT_KEY: 'bb'.repeat(32) }, 1);
    decrypts = 0;
    assert.equal(await sealer.unseal(first), 1);
    assert.equal(decrypts, 3);
    decrypts = 0;
    await assert.rejects(sealer.unseal(none), isSealInvalid);
    assert.equal(decrypts, 3);
  } finally {
    crypto.subtle.decrypt = original;
  }
});

test('refuses bad keys and options without echoing key material', () => {
  const cases = [
    { keys: 'abc' },
    { keys: KEY_A.slice(0, 62) + 'zz' },
    { keys: '0'.repeat(64) },
    { keys: {} },
    { keys: { a: KEY_A, b: KEY_B } },
    { keys: { a: KEY_A }, current: 'b' },
    { keys: { 'bad id!': KEY_A } },
    { keys: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`k${i}`, KEY_A])) },
    { keys: KEY_A, version: 3 },
    { keys: KEY_A, maxBytes: 10 },
    { keys: KEY_A, unknown: true },
    { keys: [KEY_A] },
  ];
  for (const options of cases) {
    assert.throws(() => createSealer(options), (e) => e.code === ErrorCodes.CONFIG && !e.message.includes(KEY_A.slice(8, 40)), JSON.stringify(options).slice(0, 80));
  }
  assert.throws(() => createSealer(undefined), { code: ErrorCodes.CONFIG });
});

test('size limits and non-serializable values', async () => {
  const sealer = createSealer({ keys: KEY_A, maxBytes: 1024 });
  await assert.rejects(sealer.seal('x'.repeat(2000)), { code: ErrorCodes.LIMIT_EXCEEDED });
  await assert.rejects(sealer.seal(undefined), { code: ErrorCodes.CONFIG });
  await assert.rejects(sealer.seal(() => 1), { code: ErrorCodes.CONFIG });
  const cyclic = {};
  cyclic.self = cyclic;
  await assert.rejects(sealer.seal(cyclic), TypeError);
  assert.equal(await seal(KEY_A, 'ok').then((s) => unseal(KEY_A, s)), 'ok');
});

test('base64url helpers round-trip and reject non-alphabet input', () => {
  const rand = seededRandom(3);
  for (let n = 0; n < 300; n += 7) {
    const bytes = Uint8Array.from({ length: n }, () => Math.floor(rand() * 256));
    assert.deepEqual(fromBase64url(toBase64url(bytes)), bytes);
  }
  const big = new Uint8Array(200_000).fill(7);
  assert.equal(fromBase64url(toBase64url(big)).byteLength, 200_000);
  for (const bad of ['a+b', 'a/b', 'ab=', 'a', 'é', ' ', null]) assert.throws(() => fromBase64url(bad), SealError);
});

test('fuzz: mutated envelopes never open and never throw anything but SealError', async () => {
  const sealer = createSealer({ keys: { a: KEY_A, b: KEY_B }, current: 'a' });
  const good = await sealer.seal({ token: 'secret' });
  const rand = seededRandom(9);
  const inputs = [...fuzzStrings({ seed: 5, count: 150 })];
  for (let i = 0; i < 300; i++) {
    const chars = [...good];
    const pos = Math.floor(rand() * chars.length);
    chars[pos] = String.fromCharCode(32 + Math.floor(rand() * 95));
    inputs.push(chars.join(''));
  }
  for (const input of inputs) {
    if (input === good) continue;
    try {
      const value = await sealer.unseal(input);
      // A mutation can only "succeed" by being an equivalent encoding of the same envelope.
      assert.ok(value === null || JSON.stringify(value) === '{"token":"secret"}', `opened mutated input ${JSON.stringify(input)}`);
    } catch (e) {
      assert.ok(isSealInvalid(e), `unexpected ${e?.name}: ${e?.message}`);
    }
  }
});

test('review: a reader enforces its own plaintext limit on envelopes from a larger producer', async () => {
  const producer = createSealer({ keys: KEY_A, maxBytes: 2048 });
  const reader = createSealer({ keys: KEY_A, maxBytes: 1024 });
  const stored = await producer.seal('x'.repeat(1100));
  await assert.rejects(reader.unseal(stored), isSealInvalid);
  assert.equal(await producer.unseal(stored), 'x'.repeat(1100));
});

test('review: needsReseal finds old-key version 1 envelopes when the sealer itself writes version 1', async () => {
  const v1 = createSealer({ keys: { old: KEY_A, new: KEY_B }, current: 'new', version: 1 });
  const withOld = await ref.seal({ ADMIN_GRANT_KEY: KEY_A }, 'o');
  const withNew = await ref.seal({ ADMIN_GRANT_KEY: KEY_B }, 'n');
  assert.equal(await v1.needsReseal(withOld), true);
  assert.equal(await v1.needsReseal(withNew), false);
  const moved = await v1.reseal(withOld);
  assert.equal(await v1.needsReseal(moved), false);
  assert.equal(await ref.unseal({ ADMIN_GRANT_KEY: KEY_B }, moved), 'o');
  assert.equal(await v1.needsReseal('garbage'), true);
  await assert.rejects(v1.reseal('garbage'), isSealInvalid);
});

test('review: reseal keeps a sealed JSON null', async () => {
  const old = createSealer({ keys: { a: KEY_A } });
  const sealer = createSealer({ keys: { a: KEY_A, b: KEY_B }, current: 'b' });
  const stored = await old.seal(null);
  const moved = await sealer.reseal(stored);
  assert.equal(typeof moved, 'string');
  assert.equal(JSON.parse(moved).kid, 'b');
  assert.equal(await sealer.unseal(moved), null);
  assert.equal(await sealer.reseal(null), null);
});
