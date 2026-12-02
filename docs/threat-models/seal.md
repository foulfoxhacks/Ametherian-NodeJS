# Threat model: `@foulfoxhacks/ametherian-seal`

Status: draft for review · Scope: encrypting small JSON values at rest with AES-256-GCM · Date: 2026-12-02

## Purpose

Keep secrets (OAuth tokens, admin grants, private reports) in storage that may be listed, exported or leaked (a KV namespace, a backup, a cookie) so that the leak alone does not expose them, and so that a changed value is detected rather than trusted.

## Trust boundaries

| Input | Trusted? |
|---|---|
| Keys, key ids, `current`, `context`, limits | Trusted (application configuration and secrets) |
| Stored envelopes passed to `unseal()` | **Untrusted** (storage may be read or written by someone else) |
| Values passed to `seal()` | Trusted application data |

## Threats and mitigations

| # | Threat | Mitigation | Residual risk |
|---|---|---|---|
| S1 | Reading a sealed value from a leaked store | AES-256-GCM with a 32-byte key from configuration; keys are imported non-extractable | Anyone with the key reads everything; keep keys in secret bindings |
| S2 | Modifying or forging a sealed value | GCM authentication; any change to IV, ciphertext or tag fails | — |
| S3 | Moving an envelope between key ids or purposes (confused deputy) | Version 2 binds `kid` and `context` into the associated data | Version 1 envelopes (sealed.js format) carry neither; reseal them |
| S4 | Learning which check failed (oracle) or which key matched | One `SealError` code and message for every failure; version 1 envelopes are decrypted with every key every time | Total time still depends on envelope size and key count, which are not secret |
| S5 | IV reuse | 12 random bytes from `crypto.getRandomValues` for every seal | Random IVs bound a key to about 2³² seals; rotate well before |
| S6 | Malformed or hostile envelopes (huge, deeply nested, prototype keys, bad base64) | Size cap before parsing; bounded JSON parse with depth 2 that drops `__proto__`/`constructor`/`prototype`; strict base64url alphabet and length; exact IV and minimum tag lengths | — |
| S7 | Weak or mistyped keys | Exactly 64 hex characters, not all zeros; configuration errors never echo key material | A low-entropy key written as hex is not detected |
| S8 | Downgrade to version 1 | Version 1 is read for compatibility; new values are version 2 unless `version: 1` is set; `needsReseal()` finds version 1 values to migrate | An attacker with write access can replace a v2 value with an older v1 value sealed under the same key (replay) |
| S9 | Replay of an older sealed value | Out of scope: sealing has no notion of time | Put an expiry inside the value and check it, or store a version counter |

## Verification

`packages/seal/test/seal.test.js`: compatibility with the site's `sealed.js` in both directions, version 2 round trips, rotation and resealing, context and key-id binding, twenty kinds of malformed or tampered envelopes all producing the same error, the decryption count for version 1 envelopes, key and option validation, size limits, base64url round trips, and a fuzz run of mutated envelopes.
