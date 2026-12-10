# @foulfoxhacks/ametherian-seal

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-seal
```

AES-256-GCM sealing of small JSON values (tokens, grants, reports kept in a KV store, a cookie or a file), on Web Crypto, so the same code runs on Node.js, Cloudflare Workers, Deno and browsers. No third-party dependencies.

```js
import { createSealer } from '@foulfoxhacks/ametherian-seal';

const sealer = createSealer({ keys: env.ADMIN_GRANT_KEY });          // 64 hex characters
const stored = await sealer.seal({ accessToken, refreshToken });     // JSON text, safe to store
const value = await sealer.unseal(stored);                           // null for null/undefined/''
const maybe = await sealer.tryUnseal(stored);                        // null instead of throwing
```

## Compatible with `sealed.js`

Version 1 envelopes, `{"v":1,"iv":"…","data":"…"}`, are the format of akasammythepuppy.me's `astro/worker/src/sealed.js`. Every value that file sealed opens unchanged (the tests run the file's own code against this package in both directions). `version: 1` makes `seal()` write that format too, for a rollout where older code must still read new values.

## Version 2, key ids and rotation

By default `seal()` writes `{"v":2,"kid":"…","iv":"…","data":"…"}`. The key id and a context string are bound into GCM's associated data, so an envelope moved to another key id, or opened for another purpose, fails authentication.

```js
const sealer = createSealer({
  keys: { '2026-11': env.OLD_KEY, '2026-12': env.NEW_KEY },
  current: '2026-12',
  context: 'platform-grant',  // optional; must match when opening
});
if (await sealer.needsReseal(stored)) stored = await sealer.reseal(stored); // version 1 or an older key id
```

Up to 16 keys. A version 1 envelope (no key id) is tried against every configured key.

## Failure

Anything that does not open (malformed JSON, unknown version or key id, bad base64, wrong IV or tag length, wrong key, tampering, wrong context, an oversized envelope) throws the same `SealError`, code `AMETHERIAN_SEAL_INVALID`, with the same message. A version 1 envelope is decrypted with every key every time, so neither the error nor the number of decryptions shows which check failed or which key matched. Configuration mistakes throw `AMETHERIAN_CONFIG` without echoing key material.

## Limits

Plaintext is capped at 64 KiB by default (`maxBytes`, up to 16 MiB); envelopes larger than twice that are refused before parsing. Keys must be 64 hex characters, not all zeros, and are imported as non-extractable `CryptoKey`s. IVs are 12 random bytes per seal. GCM's limit of about 2³² seals per key with random IVs is far beyond what this is for; rotate keys well before it.

## What it is not

Not a password hash, not a signature scheme for public data, and not for large files (it reads the whole value into memory). Threat model: [docs/threat-models/seal.md](../../docs/threat-models/seal.md).
