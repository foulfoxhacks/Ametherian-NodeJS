/**
 * AES-256-GCM sealing of small JSON values, for secrets kept in KV stores,
 * cookies or files. Web Crypto only, so it runs unchanged on Node.js,
 * Cloudflare Workers, Deno and browsers.
 *
 * Envelopes (JSON text):
 *   v1  {"v":1,"iv":"<b64url 12 bytes>","data":"<b64url ciphertext+tag>"}
 *       The format of akasammythepuppy.me's worker/src/sealed.js: no key id,
 *       no associated data. Read with every configured key; written only
 *       when asked (`version: 1`), for rollouts where old code still reads.
 *   v2  {"v":2,"kid":"<key id>","iv":"...","data":"..."}
 *       The key id and an optional context string are bound into the GCM
 *       associated data, so an envelope cannot be moved to another key id or
 *       another purpose without failing authentication.
 *
 * Every failure to open an envelope (malformed JSON, unknown version or key
 * id, bad base64, wrong length, wrong key, tampering, wrong context) is the
 * same SealError with code AMETHERIAN_SEAL_INVALID and the same message, and
 * a v1 envelope is tried against every key, so neither the error nor the
 * number of decryptions tells an attacker which check failed.
 */
import { AmetherianError, ConfigError, LimitExceededError, validateOptions } from '@foulfoxhacks/ametherian-core';
import { parseJson } from '@foulfoxhacks/ametherian-schema';

export const SEAL_INVALID = 'AMETHERIAN_SEAL_INVALID';
const KEY_HEX = /^[0-9a-f]{64}$/i;
const KID = /^[A-Za-z0-9._-]{1,64}$/;
const B64URL = /^[A-Za-z0-9_-]*$/;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

/** The one error every failed unseal produces. */
export class SealError extends AmetherianError {
  constructor(options = {}) {
    super('Sealed value could not be opened', { ...options, code: SEAL_INVALID, retryable: false });
  }
}

export function toBase64url(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function fromBase64url(text) {
  if (typeof text !== 'string' || !B64URL.test(text) || text.length % 4 === 1) throw new SealError();
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function hexToBytes(hex) {
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function aad(kid, context) {
  return encoder.encode(`ametherian-seal:v2:${kid}:${context}`);
}

/**
 * @param {{ keys: string | Record<string, string>, current?: string, version?: 1 | 2,
 *           context?: string, maxBytes?: number }} options
 */
export function createSealer(options) {
  const o = validateOptions(options, {
    keys: { required: true, type: typeof options?.keys === 'string' ? 'string' : 'object' },
    current: { type: 'string', validate: (v) => (KID.test(v) ? undefined : 'must match [A-Za-z0-9._-]{1,64}') },
    version: { type: 'integer', oneOf: [1, 2], default: 2 },
    context: { type: 'string', max: 256, default: '' },
    maxBytes: { type: 'integer', min: 256, max: 16 * 1024 * 1024, default: 64 * 1024 },
  }, { name: 'sealer options' });

  const keyMap = typeof o.keys === 'string' ? { default: o.keys } : { ...o.keys };
  const ids = Object.keys(keyMap);
  const problems = [];
  if (!ids.length) problems.push('keys: at least one key is required');
  if (ids.length > 16) problems.push('keys: at most 16 keys');
  for (const id of ids) {
    if (!KID.test(id)) problems.push(`keys: key id ${JSON.stringify(id.slice(0, 64))} must match [A-Za-z0-9._-]{1,64}`);
    if (typeof keyMap[id] !== 'string' || !KEY_HEX.test(keyMap[id])) problems.push(`keys.${id}: must be 64 hex characters (32 bytes)`);
    else if (/^0+$/.test(keyMap[id])) problems.push(`keys.${id}: must not be all zeros`);
  }
  const current = o.current ?? (ids.length === 1 ? ids[0] : undefined);
  if (!current) problems.push('current: required when more than one key is configured');
  else if (!Object.hasOwn(keyMap, current)) problems.push('current: must name one of the keys');
  if (problems.length) throw new ConfigError(`Invalid sealer options: ${problems.join('; ')}`, { problems });

  const cryptoKeys = new Map();
  const keyFor = (id) => {
    if (!cryptoKeys.has(id)) {
      cryptoKeys.set(id, globalThis.crypto.subtle.importKey('raw', hexToBytes(keyMap[id]), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']));
    }
    return cryptoKeys.get(id);
  };

  async function decrypt(id, iv, data, additionalData) {
    try {
      const params = additionalData ? { name: 'AES-GCM', iv, additionalData } : { name: 'AES-GCM', iv };
      return new Uint8Array(await globalThis.crypto.subtle.decrypt(params, await keyFor(id), data));
    } catch {
      return null;
    }
  }

  /** Parse and authenticate an envelope; resolves to the plaintext bytes. Throws SealError. */
  async function open(stored, context) {
    if (typeof stored !== 'string') throw new SealError();
    if (encoder.encode(stored).byteLength > o.maxBytes * 2) throw new SealError();
    let wrapper;
    try { wrapper = parseJson(stored, { maxBytes: o.maxBytes * 2, maxDepth: 2 }); } catch { throw new SealError(); }
    if (!wrapper || typeof wrapper !== 'object' || Array.isArray(wrapper)) throw new SealError();
    const iv = fromBase64url(wrapper.iv);
    const data = fromBase64url(wrapper.data);
    if (iv.byteLength !== IV_BYTES || data.byteLength < TAG_BYTES) throw new SealError();
    if (wrapper.v === 1) {
      if (Object.keys(wrapper).some((k) => !['v', 'iv', 'data'].includes(k))) throw new SealError();
      // Try every key, always, so timing does not reveal which key (if any) matched.
      let plain = null;
      for (const id of ids) {
        const attempt = await decrypt(id, iv, data);
        if (attempt && !plain) plain = { bytes: attempt, kid: id };
      }
      if (!plain) throw new SealError();
      return { ...plain, version: 1 };
    }
    if (wrapper.v === 2) {
      if (typeof wrapper.kid !== 'string' || !KID.test(wrapper.kid) || !Object.hasOwn(keyMap, wrapper.kid)) throw new SealError();
      const bytes = await decrypt(wrapper.kid, iv, data, aad(wrapper.kid, context));
      if (!bytes) throw new SealError();
      return { bytes, kid: wrapper.kid, version: 2 };
    }
    throw new SealError();
  }

  function contextOf(opts) {
    const context = opts?.context ?? o.context;
    if (typeof context !== 'string' || context.length > 256) throw new ConfigError('Invalid seal context', { problems: ['context: expected a string of at most 256 characters'] });
    return context;
  }

  return Object.freeze({
    /** The key id new envelopes are sealed with. */
    get currentKeyId() { return current; },

    /**
     * Seal a JSON-serializable value. Resolves to the envelope text.
     * @param {unknown} value
     * @param {{ context?: string }} [opts]
     */
    async seal(value, opts) {
      const context = contextOf(opts);
      const json = JSON.stringify(value);
      if (json === undefined) throw new ConfigError('Value is not JSON-serializable', { problems: ['value: JSON.stringify returned undefined'] });
      const plain = encoder.encode(json);
      if (plain.byteLength > o.maxBytes) throw new LimitExceededError(`Sealed value exceeds ${o.maxBytes} bytes`, { limit: o.maxBytes, actual: plain.byteLength, resource: 'seal' });
      if (o.version === 1 && context) throw new ConfigError('Version 1 envelopes cannot carry a context', { problems: ['context: not supported with version 1'] });
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const params = o.version === 2 ? { name: 'AES-GCM', iv, additionalData: aad(current, context) } : { name: 'AES-GCM', iv };
      const data = await globalThis.crypto.subtle.encrypt(params, await keyFor(current), plain);
      return o.version === 2
        ? JSON.stringify({ v: 2, kid: current, iv: toBase64url(iv), data: toBase64url(data) })
        : JSON.stringify({ v: 1, iv: toBase64url(iv), data: toBase64url(data) });
    },

    /**
     * Open an envelope. Resolves to null for an empty value (null, undefined
     * or ''), the value otherwise; throws SealError for anything that does
     * not authenticate.
     * @param {string | null | undefined} stored
     * @param {{ context?: string }} [opts]
     */
    async unseal(stored, opts) {
      if (stored === null || stored === undefined || stored === '') return null;
      const { bytes } = await open(stored, contextOf(opts));
      // The envelope cap is twice maxBytes; the plaintext itself must fit maxBytes.
      if (bytes.byteLength > o.maxBytes) throw new SealError();
      try { return JSON.parse(decoder.decode(bytes)); } catch { throw new SealError(); }
    },

    /** Like unseal(), but resolves to null instead of throwing. */
    async tryUnseal(stored, opts) {
      try { return await this.unseal(stored, opts); } catch (error) {
        if (error?.code === SEAL_INVALID) return null;
        throw error;
      }
    },

    /**
     * Whether an envelope should be re-sealed: it is not in the version this
     * sealer writes, or was sealed with a key other than the current one.
     * Version 1 envelopes carry no key id, so they are opened to find out
     * which key they use. An envelope that does not open resolves to true
     * (reseal() will then throw SealError).
     * @param {string} stored
     * @param {{ context?: string }} [opts]
     */
    async needsReseal(stored, opts) {
      try {
        const opened = await open(stored, contextOf(opts));
        return !(opened.version === o.version && opened.kid === current);
      } catch {
        return true;
      }
    },

    /**
     * Open an envelope and seal its value again with the current key and
     * version. Resolves to null only for an empty input; a sealed JSON null
     * is resealed like any other value.
     */
    async reseal(stored, opts) {
      if (stored === null || stored === undefined || stored === '') return null;
      const value = await this.unseal(stored, opts);
      return this.seal(value, opts);
    },
  });
}

/** One-shot helpers for a single 64-hex-character key (the sealed.js shape). */
export async function seal(keyHex, value, options = {}) {
  return createSealer({ keys: keyHex, ...options }).seal(value);
}

export async function unseal(keyHex, stored, options = {}) {
  return createSealer({ keys: keyHex, ...options }).unseal(stored);
}
