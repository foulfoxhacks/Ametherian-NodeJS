/**
 * Webhook signature verification on Web Crypto (Node.js, Workers, browsers).
 *
 * Schemes:
 *   twitch    Twitch EventSub: HMAC-SHA256 over id + timestamp + body,
 *             `Twitch-Eventsub-Message-Signature: sha256=<hex>`
 *   github    GitHub: HMAC-SHA256 over the body, `X-Hub-Signature-256: sha256=<hex>`,
 *             delivery id from `X-GitHub-Delivery` (no timestamp is signed)
 *   stripe    Stripe: HMAC-SHA256 over `t.body`, `Stripe-Signature: t=…,v1=<hex>[,v1=…]`
 *   standard  Standard Webhooks (Svix and others): HMAC-SHA256 over `id.t.body`,
 *             `webhook-signature: v1,<base64> [v1,<base64> …]`, `whsec_` secrets
 *
 * Order of checks: body size, header shape, signature, timestamp window,
 * replay. The signature is checked before anything is remembered, so a
 * forged request cannot fill or poison the replay store. Signatures are
 * compared with crypto.subtle.verify (constant time), and every configured
 * secret is tried against every offered signature with no early exit, so
 * timing does not reveal which secret or signature matched.
 */
import { AmetherianError, ConfigError, LimitExceededError, collectBytes, validateOptions } from '@foulfoxhacks/ametherian-core';

export const WebhookErrorCodes = Object.freeze({
  INVALID: 'AMETHERIAN_WEBHOOK_INVALID',
  STALE: 'AMETHERIAN_WEBHOOK_STALE',
  REPLAY: 'AMETHERIAN_WEBHOOK_REPLAY',
});

export class WebhookError extends AmetherianError {
  /** @param {keyof typeof WebhookErrorCodes} kind */
  constructor(kind, message) {
    super(message, { code: WebhookErrorCodes[kind], retryable: false });
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const HEX64 = /^[0-9a-f]{64}$/i;
const B64 = /^[A-Za-z0-9+/]{43}=$/;
const ID = /^[\x21-\x7e]{1,200}$/;

const hexBytes = (hex) => Uint8Array.from(hex.match(/../g), (pair) => Number.parseInt(pair, 16));
const b64Bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const toHex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
const toB64 = (bytes) => { let s = ''; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b); return btoa(s); };

function concat(...parts) {
  const bytes = parts.map((p) => (typeof p === 'string' ? encoder.encode(p) : p));
  const out = new Uint8Array(bytes.reduce((n, b) => n + b.byteLength, 0));
  let at = 0;
  for (const b of bytes) { out.set(b, at); at += b.byteLength; }
  return out;
}

function headerGetter(headers) {
  if (headers && typeof headers.get === 'function') return (name) => headers.get(name);
  const lower = Object.create(null);
  for (const [k, v] of Object.entries(headers ?? {})) lower[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v;
  return (name) => (lower[name] === undefined ? null : String(lower[name]));
}

/** Secret bytes for a scheme. Standard Webhooks secrets are `whsec_<base64>`. */
function secretBytes(scheme, secret) {
  if (secret instanceof Uint8Array) return secret;
  if (scheme === 'standard') {
    const raw = secret.startsWith('whsec_') ? secret.slice(6) : secret;
    try { return b64Bytes(raw); } catch { throw new ConfigError('Invalid Standard Webhooks secret', { problems: ['secrets: expected whsec_<base64>'] }); }
  }
  return encoder.encode(secret);
}

/**
 * Per-scheme parsing: what was signed, the offered signatures (raw bytes),
 * the delivery id and the timestamp (ms), or null when the headers are malformed.
 */
const SCHEMES = {
  twitch(get, body) {
    const id = get('twitch-eventsub-message-id');
    const ts = get('twitch-eventsub-message-timestamp');
    const sig = /^sha256=([0-9a-f]{64})$/i.exec(get('twitch-eventsub-message-signature') ?? '')?.[1];
    if (!id || !ID.test(id) || !ts || ts.length > 64 || !sig) return null;
    const at = Date.parse(ts);
    if (!Number.isFinite(at)) return null;
    return { id, timestamp: at, signed: concat(id, ts, body), offered: [hexBytes(sig)], type: get('twitch-eventsub-message-type') };
  },
  github(get, body) {
    const sig = /^sha256=([0-9a-f]{64})$/i.exec(get('x-hub-signature-256') ?? '')?.[1];
    const id = get('x-github-delivery');
    if (!sig || (id !== null && !ID.test(id))) return null;
    return { id, timestamp: null, signed: body, offered: [hexBytes(sig)], type: get('x-github-event') };
  },
  stripe(get, body) {
    const header = get('stripe-signature') ?? '';
    if (header.length > 2048) return null;
    let t = null;
    const offered = [];
    for (const part of header.split(',', 32)) {
      const [k, v] = part.trim().split('=', 2);
      if (k === 't' && /^\d{1,12}$/.test(v ?? '')) t = v;
      else if (k === 'v1' && HEX64.test(v ?? '')) offered.push(hexBytes(v));
    }
    if (t === null || !offered.length) return null;
    return { id: null, timestamp: Number(t) * 1000, signed: concat(t, '.', body), offered, type: null };
  },
  standard(get, body) {
    const id = get('webhook-id');
    const t = get('webhook-timestamp');
    const header = get('webhook-signature') ?? '';
    if (!id || !ID.test(id) || !/^\d{1,12}$/.test(t ?? '') || header.length > 4096) return null;
    const offered = [];
    for (const part of header.split(' ', 32)) {
      const [version, sig] = part.split(',', 2);
      if (version === 'v1' && B64.test(sig ?? '')) offered.push(b64Bytes(sig));
    }
    if (!offered.length) return null;
    return { id, timestamp: Number(t) * 1000, signed: concat(id, '.', t, '.', body), offered, type: null };
  },
};

/** A bounded in-memory replay store (per isolate or process). For several instances use a shared atomic store. */
export function createMemoryReplayStore(options = {}) {
  const max = options.max ?? 10_000;
  const now = options.now ?? Date.now;
  if (!Number.isSafeInteger(max) || max < 1 || typeof now !== 'function') {
    throw new ConfigError('Invalid replay store options', { problems: ['max: positive safe integer; now: function'] });
  }
  const seen = new Map();

  function clock() {
    const value = now();
    if (!Number.isFinite(value)) throw new ConfigError('Replay store clock returned an invalid time');
    return value;
  }

  function purgeExpired(at) {
    for (const [id, until] of seen) {
      if (until <= at) seen.delete(id);
    }
  }

  function validateClaim(id, ttlMs) {
    if (typeof id !== 'string' || !id || id.length > 512) throw new TypeError('replay id must be a non-empty string of at most 512 characters');
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 1) throw new RangeError('replay ttlMs must be a positive safe integer');
  }

  return Object.freeze({
    /**
     * Atomically claim a replay key. Returns false when it is already claimed;
     * throws rather than evicting a live entry when the store is full.
     */
    claim(id, ttlMs) {
      validateClaim(id, ttlMs);
      const at = clock();
      purgeExpired(at);
      if (seen.has(id)) return false;
      if (seen.size >= max) {
        throw new LimitExceededError('Webhook replay store is full', {
          limit: max, actual: seen.size + 1, resource: 'webhook-replay-store'
        });
      }
      seen.set(id, at + ttlMs);
      return true;
    },

    async has(id) {
      const until = seen.get(id);
      if (until === undefined) return false;
      if (until <= clock()) { seen.delete(id); return false; }
      return true;
    },

    get size() {
      purgeExpired(clock());
      return seen.size;
    },
  });
}

/**
 * @param {{ scheme: 'twitch' | 'github' | 'stripe' | 'standard', secrets: string | Uint8Array | Array<string | Uint8Array>,
 *           toleranceMs?: number, maxBodyBytes?: number, replay?: { claim(id: string, ttlMs: number): boolean | Promise<boolean> },
 *           requireId?: boolean, now?: () => number }} options
 */
export function createWebhookVerifier(options) {
  const o = validateOptions(options, {
    scheme: { type: 'string', required: true, oneOf: Object.keys(SCHEMES) },
    secrets: { required: true, type: Array.isArray(options?.secrets) ? 'array' : options?.secrets instanceof Uint8Array ? 'object' : 'string' },
    toleranceMs: { type: 'integer', min: 1000, max: 24 * 3600_000, default: 10 * 60_000 },
    maxBodyBytes: { type: 'integer', min: 1, max: 64 * 1024 * 1024, default: 1024 * 1024 },
    replay: { type: 'object' },
    requireId: { type: 'boolean' },
    now: { type: 'function', default: Date.now },
  }, { name: 'webhook verifier options' });
  const list = Array.isArray(o.secrets) ? o.secrets : [o.secrets];
  const problems = [];
  if (!list.length || list.length > 8) problems.push('secrets: between 1 and 8 secrets');
  for (const s of list) {
    if (!(s instanceof Uint8Array) && typeof s !== 'string') problems.push('secrets: each secret must be a string or Uint8Array');
    else if ((s.length ?? s.byteLength) < 8) problems.push('secrets: each secret must be at least 8 characters or bytes');
  }
  if (o.replay && typeof o.replay.claim !== 'function') problems.push('replay: must provide an atomic claim(id, ttlMs) operation');
  if (problems.length) throw new ConfigError(`Invalid webhook verifier options: ${problems.join('; ')}`, { problems });
  const keys = list.map((s) => globalThis.crypto.subtle.importKey('raw', secretBytes(o.scheme, s), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']));
  const requireId = o.requireId ?? (o.scheme === 'twitch' || o.scheme === 'standard');
  const invalid = () => new WebhookError('INVALID', 'Webhook signature verification failed');

  async function readBody(input) {
    if (typeof input.body === 'string') return encoder.encode(input.body);
    if (input.body instanceof Uint8Array) return input.body.slice();
    if (input.body instanceof ArrayBuffer) return new Uint8Array(input.body.slice(0));
    if (typeof input.arrayBuffer === 'function' && (input.body === null || input.body === undefined)) return new Uint8Array(0);
    if (input.body && typeof input.body[Symbol.asyncIterator] === 'function') return collectBytes(input.body, { maxBytes: o.maxBodyBytes, resource: 'webhook body' });
    if (input.body && typeof input.body.getReader === 'function') {
      const reader = input.body.getReader();
      return collectBytes({ async *[Symbol.asyncIterator]() { for (;;) { const { done, value } = await reader.read(); if (done) return; yield value; } } }, { maxBytes: o.maxBodyBytes, resource: 'webhook body' });
    }
    throw new ConfigError('verify() needs a Request or { headers, body }', { problems: ['input: unsupported body'] });
  }

  return Object.freeze({
    scheme: o.scheme,
    /**
     * Verify a webhook. Resolves to { id, timestamp, type, body (Uint8Array), text(), json() };
     * throws WebhookError (INVALID, STALE or REPLAY) or LimitExceededError (body too large).
     * @param {Request | { headers: Headers | Record<string, string>, body: string | Uint8Array | ArrayBuffer | ReadableStream }} input
     */
    async verify(input) {
      if (!input || typeof input !== 'object') throw invalid();
      const get = headerGetter(input.headers);
      const declared = Number(get('content-length'));
      if (Number.isFinite(declared) && declared > o.maxBodyBytes) {
        throw new LimitExceededError(`webhook body exceeded ${o.maxBodyBytes} bytes`, { limit: o.maxBodyBytes, actual: declared, resource: 'webhook body' });
      }
      const body = await readBody(input);
      if (body.byteLength > o.maxBodyBytes) throw new LimitExceededError(`webhook body exceeded ${o.maxBodyBytes} bytes`, { limit: o.maxBodyBytes, actual: body.byteLength, resource: 'webhook body' });
      const parsed = SCHEMES[o.scheme](get, body);
      if (!parsed || (requireId && !parsed.id)) throw invalid();
      // Every secret against every offered signature, no early exit.
      const results = await Promise.all((await Promise.all(keys)).flatMap((key) => parsed.offered.map((sig) => globalThis.crypto.subtle.verify('HMAC', key, sig, parsed.signed))));
      if (!results.some(Boolean)) throw invalid();
      const now = o.now();
      if (parsed.timestamp !== null && Math.abs(now - parsed.timestamp) > o.toleranceMs) throw new WebhookError('STALE', 'Webhook timestamp is outside the allowed window');
      if (o.replay) {
        // GitHub's delivery ID is not covered by its HMAC, and Stripe signs a
        // timestamp but has no ID header. A body fingerprint is stable across
        // delivery-ID or timestamp changes and prevents replay-key substitution.
        let replayId;
        if (o.scheme === 'github' || o.scheme === 'stripe') {
          const digest = await globalThis.crypto.subtle.digest('SHA-256', body);
          replayId = `${o.scheme}:sha256:${toB64(digest).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}`;
        } else {
          replayId = `${o.scheme}:${parsed.id}`;
        }
        if (!await o.replay.claim(replayId, o.toleranceMs * 2)) {
          throw new WebhookError('REPLAY', 'Webhook delivery was already processed');
        }
      }
      return Object.freeze({
        id: parsed.id,
        timestamp: parsed.timestamp,
        type: parsed.type ?? null,
        body,
        text: () => decoder.decode(body),
        json: () => JSON.parse(decoder.decode(body), (k, v) => (k === '__proto__' ? undefined : v)),
      });
    },
  });
}

/**
 * Produce the signature headers a sender would attach (for tests, and for
 * sending webhooks of your own).
 * @param {'twitch' | 'github' | 'stripe' | 'standard'} scheme
 * @param {string | Uint8Array} secret
 * @param {{ body: string | Uint8Array, id?: string, timestamp?: number }} message timestamp in ms
 * @returns {Promise<Record<string, string>>}
 */
export async function signWebhook(scheme, secret, message) {
  if (!SCHEMES[scheme]) throw new ConfigError('Unknown webhook scheme', { problems: [`scheme: ${String(scheme).slice(0, 32)}`] });
  const key = await globalThis.crypto.subtle.importKey('raw', secretBytes(scheme, secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const body = typeof message.body === 'string' ? encoder.encode(message.body) : message.body;
  const ms = message.timestamp ?? Date.now();
  const seconds = String(Math.floor(ms / 1000));
  const id = message.id ?? globalThis.crypto.randomUUID();
  const sign = async (data) => new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', key, data));
  switch (scheme) {
    case 'twitch': {
      const ts = new Date(ms).toISOString();
      return { 'twitch-eventsub-message-id': id, 'twitch-eventsub-message-timestamp': ts, 'twitch-eventsub-message-signature': `sha256=${toHex(await sign(concat(id, ts, body)))}` };
    }
    case 'github':
      return { 'x-github-delivery': id, 'x-hub-signature-256': `sha256=${toHex(await sign(body))}` };
    case 'stripe':
      return { 'stripe-signature': `t=${seconds},v1=${toHex(await sign(concat(seconds, '.', body)))}` };
    default:
      return { 'webhook-id': id, 'webhook-timestamp': seconds, 'webhook-signature': `v1,${toB64(await sign(concat(id, '.', seconds, '.', body)))}` };
  }
}
