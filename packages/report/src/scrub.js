/**
 * Scrubbing for anything that leaves in a report. Object keys follow
 * ametherian-observability's rules (sanitize() and SECRET_KEY_PATTERN);
 * free text additionally loses URL query strings, bearer and API tokens,
 * key=value secrets, email addresses and IP addresses.
 *
 * Every pattern here is linear or bounded: strings are truncated before any
 * pattern runs, so hostile input cannot cause catastrophic backtracking.
 */
import { REDACTED } from '@foulfoxhacks/ametherian-core';
import { sanitize, SECRET_KEY_PATTERN } from '@foulfoxhacks/ametherian-observability';

export { REDACTED, SECRET_KEY_PATTERN };

const URL_IN_TEXT = /\b(?:https?|wss?):\/\/[^\s"'<>`\\]+/gi;
const TRAILING_PUNCTUATION = /[).,;:!?\]}]+$/;
const AUTH_SCHEME = /\b(Bearer|Basic|Token|Digest|Bot)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const TOKENS = [
  /\bgh[pousr]_[A-Za-z0-9]{20,255}/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,255}/g,
  /\beyJ[A-Za-z0-9_-]{5,4096}\.[A-Za-z0-9_-]{5,4096}\.[A-Za-z0-9_-]{0,4096}/g, // JWT / JWS
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, // AWS access key id
  /\bxox[abprs]-[A-Za-z0-9-]{10,255}/g, // Slack
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,255}/g, // Stripe
  /\bAIza[0-9A-Za-z_-]{35}\b/g, // Google API key
  /\bnpm_[A-Za-z0-9]{36}\b/g, // npm
  /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[^]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g,
];
const KEY_VALUE =
  /\b(pass(?:word|wd)?|secret|client_secret|token|access_token|refresh_token|id_token|api[-_]?key|apikey|authorization|cookie|set-cookie|credentials?|private[-_]?key|session(?:id|_id)?|signature|sig)(\s{0,4}[=:]\s{0,4})("[^"\n]{0,4096}"|'[^'\n]{0,4096}'|[^\s&,;"'<>]{1,4096})/gi;
const EMAIL = /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24}\b/g;
const IPV4 = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\d.])/g;
const IPV6 = /(?<![\w:.])(?:[0-9a-f]{0,4}:){2,7}(?:[0-9a-f]{0,4}|(?:\d{1,3}\.){3}\d{1,3})(?![\w:])/gi;
const OPAQUE_SEGMENT = /^(?:[A-Za-z0-9_-]{24,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{6,})$/i;

/** @typedef {{ query?: 'drop' | 'redact', scrubEmails?: boolean, scrubIps?: boolean, maxString?: number, maskPaths?: boolean }} ScrubOptions */

/** Mask path segments that look like IDs or tokens (UUIDs, long opaque strings, long numbers). */
export function maskPath(pathname) {
  return String(pathname)
    .split('/')
    .map((segment) => (OPAQUE_SEGMENT.test(segment) ? '*' : segment))
    .join('/');
}

/**
 * A URL safe to report: never userinfo; the query and fragment are dropped
 * (`query: 'drop'`, the default) or have secret-looking values replaced
 * (`'redact'`). Opaque path segments are masked. Unparseable input is never
 * echoed back.
 * @param {string | URL} value
 * @param {ScrubOptions} [options]
 */
export function cleanUrl(value, options = {}) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return '[url]';
  }
  url.username = '';
  url.password = '';
  url.hash = '';
  if ((options.query ?? 'drop') === 'drop') {
    url.search = '';
  } else if (url.search) {
    const params = new URLSearchParams();
    for (const [k, v] of url.searchParams) {
      params.append(k, SECRET_KEY_PATTERN.test(k) || /^(?:key|sig|signature|code|state|auth|jwt|t)$/i.test(k) ? REDACTED : scrubText(v, { ...options, query: 'drop' }));
    }
    url.search = params.toString();
  }
  if (options.maskPaths !== false) url.pathname = maskPath(url.pathname);
  return url.href;
}

/**
 * Scrub free text (error messages, extra strings, tag values).
 * @param {unknown} value
 * @param {ScrubOptions} [options]
 */
export function scrubText(value, options = {}) {
  const max = options.maxString ?? 4096;
  let text = typeof value === 'string' ? value : String(value);
  if (text.length > max) text = `${text.slice(0, max)}…[truncated]`;
  text = text.replace(URL_IN_TEXT, (match) => {
    const tail = TRAILING_PUNCTUATION.exec(match)?.[0] ?? '';
    return cleanUrl(match.slice(0, match.length - tail.length), options) + tail;
  });
  text = text.replace(AUTH_SCHEME, `$1 ${REDACTED}`);
  for (const pattern of TOKENS) text = text.replace(pattern, REDACTED);
  text = text.replace(KEY_VALUE, (_m, key, sep) => `${key}${sep}${REDACTED}`);
  if (options.scrubEmails !== false) text = text.replace(EMAIL, '[email]');
  if (options.scrubIps !== false) {
    text = text.replace(IPV4, '[ip]');
    text = text.replace(IPV6, (match) => (match.includes('::') || match.split(':').length >= 6 ? '[ip]' : match));
  }
  return text;
}

function scrubStrings(value, options, depth) {
  if (typeof value === 'string') return scrubText(value, options);
  if (value === null || typeof value !== 'object' || depth > 8) return value;
  if (Array.isArray(value)) return value.map((v) => scrubStrings(v, options, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    out[scrubText(k, { ...options, maxString: 200 })] = scrubStrings(v, options, depth + 1);
  }
  return out;
}

/**
 * Deep-copy arbitrary data for a report: observability's sanitize() (secret
 * keys, headers, URLs, depth, cycles, Errors), then free-text scrubbing of
 * every string and key.
 * @param {unknown} value
 * @param {ScrubOptions} [options]
 */
export function scrubValue(value, options = {}) {
  return scrubStrings(sanitize(value), options, 0);
}
