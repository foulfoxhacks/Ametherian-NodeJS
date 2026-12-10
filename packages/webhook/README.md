# @foulfoxhacks/ametherian-webhook

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-webhook
```

Verifies signed webhooks on Web Crypto, so it runs on Node.js, Cloudflare Workers, Deno and browsers. No third-party dependencies.

```js
import { createWebhookVerifier, createMemoryReplayStore, WebhookErrorCodes } from '@foulfoxhacks/ametherian-webhook';

const verifier = createWebhookVerifier({
  scheme: 'twitch',                 // 'twitch' | 'github' | 'stripe' | 'standard'
  secrets: [env.EVENTSUB_SECRET],   // several during a rotation
  toleranceMs: 10 * 60_000,         // default
  replay: kvReplayStore,            // { claim(id, ttlMs) }; claim must be atomic (e.g. Redis SET NX PX)
});

try {
  const hook = await verifier.verify(request);   // a Request, or { headers, body }
  hook.id; hook.type; hook.json();
} catch (error) {
  // AMETHERIAN_WEBHOOK_INVALID → 403, _STALE → 403, _REPLAY → 204 (already handled), AMETHERIAN_LIMIT_EXCEEDED → 413
}
```

| Scheme | Signed content | Header |
|---|---|---|
| `twitch` | message id + timestamp + body | `Twitch-Eventsub-Message-Signature: sha256=<hex>` |
| `github` | body | `X-Hub-Signature-256: sha256=<hex>` |
| `stripe` | `t.body` | `Stripe-Signature: t=…,v1=<hex>` |
| `standard` | `id.t.body` | `webhook-signature: v1,<base64>` (Standard Webhooks, Svix); `whsec_` secrets |

**Order of checks:** body size (declared, then while reading), header shape, signature, timestamp window, replay. Nothing is remembered before the signature holds, so forged requests cannot fill the replay store. Signatures are compared by `crypto.subtle.verify` (constant time) and every secret is tried against every offered signature without stopping early. `json()` drops `__proto__` keys.

**GitHub** signs only the body; its delivery ID and event name are unsigned, and it sends no timestamp. When a replay store is configured, the verifier uses a SHA-256 fingerprint of the signed body for GitHub and Stripe, so changing an unsigned delivery-ID header does not bypass duplicate detection. Because GitHub does not sign a timestamp, use application-level idempotency as well.

`signWebhook(scheme, secret, { body, id, timestamp })` returns the headers a sender would attach. Threat model: [docs/threat-models/webhook.md](../../docs/threat-models/webhook.md).
