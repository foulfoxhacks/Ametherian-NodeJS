/**
 * GitHub App authentication on Web Crypto (Node.js, Workers, browsers):
 * the App's RS256 JSON Web Token, and installation access tokens narrowed
 * to the repositories and permissions a job needs, cached in memory until
 * shortly before they expire.
 *
 * GitHub issues private keys as PKCS#1 ("BEGIN RSA PRIVATE KEY"); Web Crypto
 * imports only PKCS#8, so PKCS#1 keys are wrapped. Neither the key, the JWT
 * nor an installation token ever appears in an error message.
 */
import { AmetherianError, ConfigError, LimitExceededError, collectBytes, validateOptions } from '@foulfoxhacks/ametherian-core';

export const GITHUB_APP_ERROR = 'AMETHERIAN_GITHUB_APP';
export const GITHUB_API = 'https://api.github.com';

export class GitHubAppError extends AmetherianError {
  constructor(message, details = {}) {
    super(message, { code: GITHUB_APP_ERROR, retryable: details.status === undefined || details.status >= 500 || details.status === 429, details });
  }
}

const encoder = new TextEncoder();
const APP_ID = /^(?:\d{1,20}|Iv[0-9A-Za-z.]{1,40})$/;
const PERMISSION_NAME = /^[a-z_]{1,64}$/;
const PERMISSION_LEVEL = new Set(['read', 'write', 'admin']);

const derLength = (length) => {
  if (length < 0x80) return [length];
  const bytes = [];
  for (let rest = length; rest > 0; rest >>= 8) bytes.unshift(rest & 0xff);
  return [0x80 | bytes.length, ...bytes];
};
const der = (tag, body) => Uint8Array.from([tag, ...derLength(body.length), ...body]);
// AlgorithmIdentifier for rsaEncryption (1.2.840.113549.1.1.1) with NULL parameters.
const RSA_ALGORITHM = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];

const base64url = (bytes) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
};
const json64 = (value) => base64url(encoder.encode(JSON.stringify(value)));

/**
 * A PEM RSA private key as PKCS#8 DER bytes. PKCS#1 keys are wrapped;
 * encrypted keys, public keys, certificates and other types are refused.
 * @param {string} pem
 */
export function privateKeyToPkcs8(pem) {
  const bad = (why) => new ConfigError(`Invalid GitHub App private key: ${why}`, { problems: [`privateKey: ${why}`] });
  if (typeof pem !== 'string' || pem.length > 16 * 1024) throw bad('expected a PEM string of at most 16 KiB');
  const text = pem.replaceAll('\\n', '\n');
  const match = /-----BEGIN (RSA )?PRIVATE KEY-----([A-Za-z0-9+/=\s]+)-----END (RSA )?PRIVATE KEY-----/.exec(text);
  if (!match || (match[1] ?? '') !== (match[3] ?? '')) throw bad('expected "BEGIN RSA PRIVATE KEY" (PKCS#1) or "BEGIN PRIVATE KEY" (PKCS#8)');
  let body;
  try {
    body = Uint8Array.from(atob(match[2].replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  } catch {
    throw bad('the key body is not valid base64');
  }
  if (body.length < 64 || body[0] !== 0x30) throw bad('the key body is not DER');
  if (!match[1]) return body;
  return der(0x30, [0x02, 0x01, 0x00, ...RSA_ALGORITHM, ...der(0x04, [...body])]);
}

async function importKey(pem) {
  try {
    return await globalThis.crypto.subtle.importKey('pkcs8', privateKeyToPkcs8(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  } catch (error) {
    if (error?.code === 'AMETHERIAN_CONFIG') throw error;
    throw new ConfigError('Invalid GitHub App private key: not an RSA private key Web Crypto can use', { problems: ['privateKey: import failed'] });
  }
}

/**
 * The App's JSON Web Token (RS256), valid from `backdateSeconds` ago for
 * `expiresInSeconds` (GitHub allows at most ten minutes).
 * @param {{ appId: string | number, privateKey: string | CryptoKey, now?: number, expiresInSeconds?: number, backdateSeconds?: number }} options
 */
export async function createAppJwt(options) {
  const o = validateOptions(options, {
    appId: { required: true, type: typeof options?.appId === 'number' ? 'integer' : 'string' },
    privateKey: { required: true, type: typeof options?.privateKey === 'string' ? 'string' : 'object' },
    now: { type: 'number', default: Date.now() },
    expiresInSeconds: { type: 'integer', min: 30, max: 600, default: 540 },
    backdateSeconds: { type: 'integer', min: 0, max: 120, default: 60 },
  }, { name: 'GitHub App JWT options' });
  const appId = String(o.appId);
  if (!APP_ID.test(appId)) throw new ConfigError('Invalid GitHub App id', { problems: ['appId: expected a numeric App ID or an Iv… client ID'] });
  const key = typeof o.privateKey === 'string' ? await importKey(o.privateKey) : o.privateKey;
  const seconds = Math.floor(o.now / 1000);
  const unsigned = `${json64({ alg: 'RS256', typ: 'JWT' })}.${json64({ iat: seconds - o.backdateSeconds, exp: seconds + o.expiresInSeconds, iss: appId })}`;
  const signature = new Uint8Array(await globalThis.crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(unsigned)));
  return `${unsigned}.${base64url(signature)}`;
}

function checkPermissions(permissions) {
  if (permissions === undefined) return undefined;
  if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) throw new ConfigError('Invalid permissions', { problems: ['permissions: expected an object'] });
  const out = {};
  for (const [name, level] of Object.entries(permissions)) {
    if (!PERMISSION_NAME.test(name) || !PERMISSION_LEVEL.has(level)) throw new ConfigError('Invalid permissions', { problems: [`permissions.${name.slice(0, 64)}: expected read, write or admin`] });
    out[name] = level;
  }
  return out;
}

const segment = (value, what) => {
  const text = String(value ?? '');
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(text) || text === '.' || text === '..') throw new ConfigError(`Invalid ${what}`, { problems: [`${what}: expected a GitHub name`] });
  return encodeURIComponent(text);
};
const numeric = (value, what) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) throw new ConfigError(`Invalid ${what}`, { problems: [`${what}: expected a positive integer`] });
  return n;
};

/**
 * @param {{ appId: string | number, privateKey: string, fetch?: typeof fetch, apiUrl?: string,
 *           userAgent?: string, timeoutMs?: number, maxResponseBytes?: number, refreshBeforeMs?: number, now?: () => number }} options
 */
export function createGitHubApp(options) {
  const o = validateOptions(options, {
    appId: { required: true, type: typeof options?.appId === 'number' ? 'integer' : 'string' },
    privateKey: { required: true, type: 'string', max: 16 * 1024 },
    fetch: { type: 'function' },
    apiUrl: { type: 'string', default: GITHUB_API },
    userAgent: { type: 'string', min: 1, max: 200, default: 'ametherian-github-app' },
    timeoutMs: { type: 'integer', min: 1000, max: 120_000, default: 15_000 },
    maxResponseBytes: { type: 'integer', min: 1024, max: 16 * 1024 * 1024, default: 1024 * 1024 },
    refreshBeforeMs: { type: 'integer', min: 0, max: 30 * 60_000, default: 5 * 60_000 },
    now: { type: 'function', default: Date.now },
  }, { name: 'GitHub App options' });
  if (!APP_ID.test(String(o.appId))) throw new ConfigError('Invalid GitHub App id', { problems: ['appId: expected a numeric App ID or an Iv… client ID'] });
  let api;
  try { api = new URL(o.apiUrl); } catch { api = null; }
  if (!api || api.protocol !== 'https:' || api.username || api.password || api.search || api.hash) {
    throw new ConfigError('Invalid GitHub API URL', { problems: ['apiUrl: expected an https URL without credentials, query or fragment'] });
  }
  const base = api.href.replace(/\/$/, '');
  const doFetch = o.fetch ?? globalThis.fetch?.bind(globalThis);
  let keyPromise;
  const key = () => (keyPromise ??= importKey(o.privateKey));
  const cache = new Map();

  const jwt = async () => createAppJwt({ appId: String(o.appId), privateKey: await key(), now: o.now() });

  async function call(method, path, bearer, body) {
    let response;
    try {
      const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(o.timeoutMs) : undefined;
      response = await doFetch(`${base}${path}`, {
        method,
        redirect: 'manual',
        signal,
        headers: {
          authorization: `Bearer ${bearer}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          'user-agent': o.userAgent,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (error) {
      throw new GitHubAppError(`GitHub could not be reached (${method} ${path})`, { path, cause: error?.name });
    }
    let data = null;
    try {
      const bytes = response.body ? await collectBytes(response.body, { maxBytes: o.maxResponseBytes, resource: 'GitHub response' }) : new Uint8Array(0);
      data = bytes.byteLength ? JSON.parse(new TextDecoder().decode(bytes)) : null;
    } catch (error) {
      if (error instanceof LimitExceededError) throw error;
      data = null;
    }
    if (response.status < 200 || response.status >= 300) {
      const message = typeof data?.message === 'string' ? data.message.replace(/[\u0000-\u001f]/g, ' ').slice(0, 200) : '';
      throw new GitHubAppError(`GitHub answered ${response.status} to ${method} ${path}${message ? `: ${message}` : ''}`, { status: response.status, path });
    }
    return data;
  }

  /**
   * The installation id for a repository (by id or owner/repo), an
   * organization or a user.
   * @param {{ repositoryId?: number, owner?: string, repo?: string, org?: string, user?: string }} target
   */
  async function installationId(target = {}) {
    let path;
    if (target.repositoryId !== undefined) path = `/repositories/${numeric(target.repositoryId, 'repositoryId')}/installation`;
    else if (target.owner !== undefined && target.repo !== undefined) path = `/repos/${segment(target.owner, 'owner')}/${segment(target.repo, 'repo')}/installation`;
    else if (target.org !== undefined) path = `/orgs/${segment(target.org, 'org')}/installation`;
    else if (target.user !== undefined) path = `/users/${segment(target.user, 'user')}/installation`;
    else throw new ConfigError('No installation target', { problems: ['target: give repositoryId, owner and repo, org, or user'] });
    const data = await call('GET', path, await jwt());
    return numeric(data?.id, 'installation id');
  }

  /**
   * An installation access token, narrowed when repository ids, names or
   * permissions are given. Reused until `refreshBeforeMs` before expiry.
   * @param {{ installationId?: number, repositoryId?: number, owner?: string, repo?: string, org?: string, user?: string,
   *           repositoryIds?: number[], repositories?: string[], permissions?: Record<string, 'read' | 'write' | 'admin'>, fresh?: boolean }} request
   */
  async function installationToken(request = {}) {
    const permissions = checkPermissions(request.permissions);
    const repositoryIds = request.repositoryIds?.map((id) => numeric(id, 'repositoryIds'));
    const repositories = request.repositories?.map((name) => decodeURIComponent(segment(name, 'repositories')));
    if ((repositoryIds?.length ?? 0) > 500 || (repositories?.length ?? 0) > 500) throw new ConfigError('Too many repositories', { problems: ['repositories: at most 500'] });
    const id = request.installationId !== undefined ? numeric(request.installationId, 'installationId') : await installationId(request);
    const body = {};
    if (repositoryIds?.length) body.repository_ids = repositoryIds;
    if (repositories?.length) body.repositories = repositories;
    if (permissions) body.permissions = permissions;
    const cacheKey = `${id}:${JSON.stringify(body)}`;
    const hit = cache.get(cacheKey);
    if (!request.fresh && hit && hit.expires - o.refreshBeforeMs > o.now()) return hit.result;
    const data = await call('POST', `/app/installations/${id}/access_tokens`, await jwt(), body);
    if (typeof data?.token !== 'string' || !/^[\x21-\x7e]{10,512}$/.test(data.token)) throw new GitHubAppError('GitHub returned no installation token', { path: 'access_tokens' });
    const expires = Date.parse(data.expires_at);
    const result = Object.freeze({
      token: data.token,
      expiresAt: Number.isFinite(expires) ? new Date(expires).toISOString() : null,
      installationId: id,
      permissions: Object.freeze({ ...(data.permissions ?? {}) }),
      repositorySelection: data.repository_selection ?? null,
    });
    cache.set(cacheKey, { result, expires: Number.isFinite(expires) ? expires : o.now() + 50 * 60_000 });
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    return result;
  }

  return Object.freeze({
    jwt,
    installationId,
    installationToken,
    /** Drop cached installation tokens (for example after a key rotation). */
    forgetTokens: () => cache.clear(),
  });
}
