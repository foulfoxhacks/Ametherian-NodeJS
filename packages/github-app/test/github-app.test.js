import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { ErrorCodes } from '@foulfoxhacks/ametherian-core';
import { fuzzStrings } from '@foulfoxhacks/ametherian-testing';
import { privateKeyToPkcs8, createAppJwt, createGitHubApp, GitHubAppError, GITHUB_APP_ERROR } from '../src/index.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PKCS1 = privateKey.export({ type: 'pkcs1', format: 'pem' });
const PKCS8 = privateKey.export({ type: 'pkcs8', format: 'pem' });
const NOW = Date.parse('2026-12-02T12:00:00Z');

// akasammythepuppy.me astro/worker/src/github-app.js privateKeyBytes(), verbatim.
const siteDer = (() => {
  const derLength = (length) => { if (length < 0x80) return [length]; const bytes = []; for (let rest = length; rest > 0; rest >>= 8) bytes.unshift(rest & 0xff); return [0x80 | bytes.length, ...bytes]; };
  const der = (tag, body) => Uint8Array.from([tag, ...derLength(body.length), ...body]);
  const RSA_ALGORITHM = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  return (pem) => {
    const match = /-----BEGIN (RSA )?PRIVATE KEY-----([\s\S]+?)-----END \1?PRIVATE KEY-----/.exec(String(pem ?? ''));
    const body = Uint8Array.from(atob(match[2].replace(/\s+/g, '')), (char) => char.charCodeAt(0));
    if (!match[1]) return body;
    return der(0x30, [0x02, 0x01, 0x00, ...RSA_ALGORITHM, ...der(0x04, [...body])]);
  };
})();

function decodeJwt(jwt) {
  const [h, p, s] = jwt.split('.');
  const part = (x) => JSON.parse(Buffer.from(x, 'base64url').toString());
  return { header: part(h), payload: part(p), signed: `${h}.${p}`, signature: Buffer.from(s, 'base64url') };
}

test('PKCS#1 keys are wrapped to the same PKCS#8 bytes as the site, and match Node\'s own PKCS#8', () => {
  const ours = privateKeyToPkcs8(PKCS1);
  assert.deepEqual(ours, siteDer(PKCS1));
  assert.deepEqual(Buffer.from(ours), privateKey.export({ type: 'pkcs8', format: 'der' }));
  assert.deepEqual(Buffer.from(privateKeyToPkcs8(PKCS8)), privateKey.export({ type: 'pkcs8', format: 'der' }));
  assert.deepEqual(privateKeyToPkcs8(PKCS1.replaceAll('\n', '\\n')), ours, 'escaped newlines from environment variables');
});

test('refuses keys that are not unencrypted RSA private keys, without echoing them', () => {
  const pub = publicKey.export({ type: 'spki', format: 'pem' });
  const encrypted = privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'pw' });
  for (const bad of [pub, encrypted, PKCS1.replace('-----END RSA PRIVATE KEY-----', '-----END PRIVATE KEY-----'), '-----BEGIN PRIVATE KEY-----\n!!!\n-----END PRIVATE KEY-----', 'x'.repeat(20_000), 42, '']) {
    assert.throws(() => privateKeyToPkcs8(bad), (e) => e.code === ErrorCodes.CONFIG && !e.message.includes(PKCS1.slice(40, 80)));
  }
});

test('the App JWT is RS256, backdated a minute, valid nine minutes, and verifies with the public key', async () => {
  const jwt = await createAppJwt({ appId: 123456, privateKey: PKCS1, now: NOW });
  const { header, payload, signed, signature } = decodeJwt(jwt);
  assert.deepEqual(header, { alg: 'RS256', typ: 'JWT' });
  assert.deepEqual(payload, { iat: NOW / 1000 - 60, exp: NOW / 1000 + 540, iss: '123456' });
  assert.equal(createVerify('RSA-SHA256').update(signed).verify(publicKey, signature), true);
  assert.equal(decodeJwt(await createAppJwt({ appId: 'Iv23liAbCdEf', privateKey: PKCS8, now: NOW })).payload.iss, 'Iv23liAbCdEf');
  for (const appId of ['12a', '../1', '', 'Iv1 2']) await assert.rejects(createAppJwt({ appId, privateKey: PKCS1 }), { code: ErrorCodes.CONFIG });
  await assert.rejects(createAppJwt({ appId: 1, privateKey: PKCS1, expiresInSeconds: 3600 }), { code: ErrorCodes.CONFIG });
});

function mockGitHub(handler) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined });
    const { status = 200, json } = await handler(url, init);
    return new Response(json === undefined ? null : JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, calls };
}

test('installation tokens: repository lookup, narrowed scope, fixed origin, cached until near expiry', async () => {
  let now = NOW;
  let issued = 0;
  const { fetch, calls } = mockGitHub((url, init) => {
    if (url.endsWith('/repositories/1067014217/installation')) return { json: { id: 555 } };
    if (url.endsWith('/app/installations/555/access_tokens') && init.method === 'POST') {
      issued++;
      return { status: 201, json: { token: `ghs_token${issued}abcdefghij`, expires_at: new Date(now + 3600_000).toISOString(), permissions: { contents: 'write' }, repository_selection: 'selected' } };
    }
    return { status: 404, json: { message: 'Not Found' } };
  });
  const app = createGitHubApp({ appId: 123456, privateKey: PKCS1, fetch, now: () => now });
  const request = { repositoryId: 1067014217, repositoryIds: [1067014217], permissions: { contents: 'write' } };
  const first = await app.installationToken(request);
  assert.equal(first.token, 'ghs_token1abcdefghij');
  assert.equal(first.installationId, 555);
  assert.deepEqual(calls[1].body, { repository_ids: [1067014217], permissions: { contents: 'write' } });
  for (const c of calls) {
    assert.ok(c.url.startsWith('https://api.github.com/'));
    assert.equal(c.init.redirect, 'manual');
    assert.equal(c.init.headers['x-github-api-version'], '2022-11-28');
    const { payload } = decodeJwt(c.init.headers.authorization.slice(7));
    assert.equal(payload.iss, '123456');
  }
  assert.equal((await app.installationToken({ ...request, installationId: 555 })).token, 'ghs_token1abcdefghij', 'cached');
  now += 56 * 60_000;
  assert.equal((await app.installationToken({ ...request, installationId: 555 })).token, 'ghs_token2abcdefghij', 'refreshed five minutes before expiry');
  assert.equal((await app.installationToken({ installationId: 555, fresh: true, permissions: { contents: 'write' } })).token, 'ghs_token3abcdefghij');
  app.forgetTokens();
  assert.equal((await app.installationToken({ ...request, installationId: 555 })).token, 'ghs_token4abcdefghij');
});

test('installation lookup by owner/repo, org and user, with names validated before any request', async () => {
  const { fetch, calls } = mockGitHub(() => ({ json: { id: 9 } }));
  const app = createGitHubApp({ appId: 1, privateKey: PKCS8, fetch });
  assert.equal(await app.installationId({ owner: 'foulfoxhacks', repo: 'Ametherian-NodeJS' }), 9);
  assert.equal(await app.installationId({ org: 'example' }), 9);
  assert.equal(await app.installationId({ user: 'octocat' }), 9);
  assert.deepEqual(calls.map((c) => new URL(c.url).pathname), ['/repos/foulfoxhacks/Ametherian-NodeJS/installation', '/orgs/example/installation', '/users/octocat/installation']);
  for (const target of [{ owner: '..', repo: 'x' }, { owner: 'a/b', repo: 'c' }, { org: 'x?y' }, { repositoryId: -1 }, { repositoryId: 'abc' }, {}]) {
    await assert.rejects(app.installationId(target), { code: ErrorCodes.CONFIG });
  }
  for (const permissions of [{ contents: 'owner' }, { 'Bad-Name': 'read' }, []]) {
    await assert.rejects(app.installationToken({ installationId: 1, permissions }), { code: ErrorCodes.CONFIG });
  }
  assert.equal(calls.length, 3);
});

test('errors carry status and GitHub\'s message, never the key, JWT or a token', async () => {
  let jwtSeen = '';
  const { fetch } = mockGitHub((url, init) => {
    jwtSeen = init.headers.authorization;
    if (url.includes('/access_tokens')) return { status: 201, json: { token: 'not a token\n' } };
    return { status: 401, json: { message: 'A JSON web token could not be decoded\u0007' } };
  });
  const app = createGitHubApp({ appId: 1, privateKey: PKCS1, fetch });
  await assert.rejects(app.installationId({ repositoryId: 1 }), (e) => {
    assert.ok(e instanceof GitHubAppError);
    assert.equal(e.code, GITHUB_APP_ERROR);
    assert.equal(e.details.status, 401);
    assert.equal(e.retryable, false);
    assert.match(e.message, /401 .*could not be decoded $/);
    assert.ok(!e.message.includes(jwtSeen.slice(7, 40)));
    return true;
  });
  await assert.rejects(app.installationToken({ installationId: 1 }), { code: GITHUB_APP_ERROR, message: 'GitHub returned no installation token' });
  const down = createGitHubApp({ appId: 1, privateKey: PKCS1, fetch: async () => { throw new TypeError('fetch failed: secret-ish detail'); } });
  await assert.rejects(down.installationId({ org: 'x' }), (e) => e.code === GITHUB_APP_ERROR && e.retryable && !e.message.includes('secret-ish'));
  const redirect = createGitHubApp({ appId: 1, privateKey: PKCS1, fetch: async () => new Response(null, { status: 302, headers: { location: 'https://evil.test/' } }) });
  await assert.rejects(redirect.installationId({ org: 'x' }), (e) => e.details.status === 302);
});

test('responses are size-bounded', async () => {
  const app = createGitHubApp({ appId: 1, privateKey: PKCS1, maxResponseBytes: 2048, fetch: async () => new Response(JSON.stringify({ id: 1, pad: 'x'.repeat(10_000) })) });
  await assert.rejects(app.installationId({ org: 'x' }), { code: ErrorCodes.LIMIT_EXCEEDED });
});

test('options: https API only, GitHub Enterprise path allowed, bad app ids refused', () => {
  for (const apiUrl of ['http://api.github.com', 'https://user:pw@api.github.com', 'https://api.github.com/?x=1', 'nope']) {
    assert.throws(() => createGitHubApp({ appId: 1, privateKey: PKCS1, apiUrl }), { code: ErrorCodes.CONFIG });
  }
  createGitHubApp({ appId: 1, privateKey: PKCS1, apiUrl: 'https://ghe.example.com/api/v3' });
  assert.throws(() => createGitHubApp({ appId: 'x y', privateKey: PKCS1 }), { code: ErrorCodes.CONFIG });
  assert.throws(() => createGitHubApp({ appId: 1 }), { code: ErrorCodes.CONFIG });
});

test('fuzz: hostile PEM text and names fail closed', async () => {
  for (const s of fuzzStrings({ seed: 13, count: 150, maxLength: 2048 })) {
    for (const pem of [s, `-----BEGIN RSA PRIVATE KEY-----\n${s}\n-----END RSA PRIVATE KEY-----`]) {
      try { privateKeyToPkcs8(pem); } catch (e) { assert.equal(e.code, ErrorCodes.CONFIG); }
    }
    const app = createGitHubApp({ appId: 1, privateKey: PKCS1, fetch: async () => new Response('{"id":1}') });
    try { await app.installationId({ owner: s, repo: s }); } catch (e) { assert.equal(e.code, ErrorCodes.CONFIG); }
  }
});
