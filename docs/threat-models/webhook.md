# Threat model: `@foulfoxhacks/ametherian-webhook`

Status: draft for review · Scope: verifying HMAC-signed webhooks (Twitch EventSub, GitHub, Stripe, Standard Webhooks) · Date: 2026-12-02

## Trust boundaries

| Input | Trusted? |
|---|---|
| Secrets, scheme, tolerance, limits, replay store | Trusted (application configuration) |
| Request headers and body | **Untrusted** until the signature is verified |

## Threats and mitigations

| # | Threat | Mitigation | Residual risk |
|---|---|---|---|
| W1 | Forged webhook | HMAC-SHA256 over the scheme's signed content with a shared secret; unsigned or malformed signature headers are refused | A leaked secret lets anyone sign; rotate with several `secrets` |
| W2 | Timing attack on the comparison | `crypto.subtle.verify` (constant time); every secret is checked against every offered signature, no early exit | — |
| W3 | Replay of a captured, valid message | Signed timestamps must be within `toleranceMs` (10 minutes); `replay.claim(id, ttlMs)` atomically claims signed delivery IDs, or a SHA-256 body fingerprint for GitHub and Stripe, for twice the window | GitHub signs neither a timestamp nor its delivery id; the body fingerprint mitigates header substitution, while application-level idempotency is still recommended |
| W4 | Replay-store poisoning or exhaustion by forged requests | The store is called only after signature and timestamp validation; its atomic claim never evicts an unexpired entry and fails closed at capacity | A valid signer can still fill the store; monitor capacity and size it for the expected delivery rate |
| W5 | Memory exhaustion through huge bodies | `content-length` checked first, then the body is read with a running limit (1 MiB default) and the stream is stopped at the limit | — |
| W6 | Header parsing abuse (huge or repeated signature lists) | Header length and entry counts are capped; ids must be printable ASCII up to 200 characters; hex and base64 are strictly matched | — |
| W7 | Oracle through distinct errors | Every signature or header problem is the same `AMETHERIAN_WEBHOOK_INVALID`; staleness and replay are reported only after the signature holds | — |
| W8 | Prototype pollution through the payload | `json()` drops `__proto__` keys | Applications should still validate the payload shape |

## Verification

`packages/webhook/test/webhook.test.js`: the site's own EventSub check run side by side, independent `node:crypto` signatures for GitHub, Stripe and Standard Webhooks, ten kinds of tampering, stale and future timestamps, replay with forged requests, rotation, body limits on declared length and endless streams, option validation, and a timed fuzz run of hostile header values.
