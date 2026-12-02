/**
 * robots.txt parsing and matching per RFC 9309 (Robots Exclusion Protocol),
 * plus the widely used extensions Sitemap, Crawl-delay and Content-Signal.
 *
 * - Groups start at one or more consecutive `user-agent` lines; rules apply
 *   to the group above them. Groups naming the same agent are merged.
 * - A crawler uses the groups whose user-agent equals its product token
 *   (case-insensitive); with none, the `*` groups; with none, everything is
 *   allowed. `/robots.txt` itself is always allowed.
 * - The most specific (longest) matching rule wins; on a tie, allow wins.
 *   `*` matches any sequence and a final `$` anchors the end.
 * - Paths are compared after normalizing percent-encoding, so `/a%7e` and
 *   `/a~` are the same and non-ASCII is compared as UTF-8 octets.
 *
 * Bounded: only the first `maxBytes` (500 KiB, the RFC's minimum) are
 * parsed, lines over 16 KiB are skipped, and matching is O(pattern × path)
 * with both capped, so hostile files cannot cause runaway work.
 */
import { ConfigError } from '@foulfoxhacks/ametherian-core';

const PRODUCT_TOKEN = /^[A-Za-z_-]{1,200}$/;
const MAX_LINE = 16 * 1024;
const MAX_PATTERN = 4096;
const MAX_PATH = 16 * 1024;
const UNRESERVED = /[A-Za-z0-9\-._~]/;
const encoder = new TextEncoder();

/**
 * Normalize a path (or pattern) for comparison: decode percent-escapes of
 * unreserved characters, upper-case the remaining escapes, and percent-encode
 * non-ASCII and controls as UTF-8. `*` and `$` are left alone.
 * @param {string} value
 */
export function normalizePath(value) {
  let out = '';
  const text = String(value);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '%' && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) {
      const decoded = String.fromCharCode(Number.parseInt(text.slice(i + 1, i + 3), 16));
      out += UNRESERVED.test(decoded) ? decoded : `%${text.slice(i + 1, i + 3).toUpperCase()}`;
      i += 2;
    } else if (c.charCodeAt(0) > 0x7e || c.charCodeAt(0) < 0x21) {
      const point = text.codePointAt(i);
      const char = String.fromCodePoint(point);
      for (const b of encoder.encode(char)) out += `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
      i += char.length - 1;
    } else {
      out += c;
    }
  }
  return out;
}

/**
 * Does `pattern` (with `*` and a final `$`) match the start of `path`?
 * Greedy matching with one backtrack point: O(pattern × path) worst case.
 */
export function matchPattern(pattern, path) {
  let p = pattern;
  let anchored = false;
  if (p.endsWith('$')) { anchored = true; p = p.slice(0, -1); }
  let pi = 0;
  let si = 0;
  let star = -1;
  let mark = 0;
  while (si < path.length) {
    if (pi < p.length && p[pi] === '*') { star = pi++; mark = si; continue; }
    if (pi < p.length && p[pi] === path[si]) { pi++; si++; continue; }
    if (pi === p.length && !anchored) return true;
    if (star < 0) return false;
    pi = star + 1;
    si = ++mark;
  }
  while (pi < p.length && p[pi] === '*') pi++;
  return pi === p.length;
}

function parseContentSignal(value) {
  const out = {};
  for (const part of value.split(',', 32)) {
    const [k, v] = part.split('=', 2).map((s) => s?.trim().toLowerCase());
    if (k && /^[a-z][a-z0-9-]{0,31}$/.test(k) && v && /^[a-z0-9-]{1,32}$/.test(v) && k !== '__proto__') out[k] = v;
  }
  return out;
}

/**
 * @param {string} text robots.txt content
 * @param {{ maxBytes?: number }} [options]
 */
export function parseRobots(text, options = {}) {
  const maxBytes = options.maxBytes ?? 500 * 1024;
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > 32 * 1024 * 1024) throw new ConfigError('Invalid maxBytes', { problems: ['maxBytes: 1 to 32 MiB'] });
  if (typeof text !== 'string') throw new TypeError('parseRobots expects text');
  let body = text.length > maxBytes ? text.slice(0, maxBytes) : text;
  if (body.charCodeAt(0) === 0xfeff) body = body.slice(1);
  const groups = [];
  const sitemaps = [];
  let current = null;
  let lastWasAgent = false;
  let skipped = 0;
  for (const raw of body.split(/\r\n|\r|\n/)) {
    if (raw.length > MAX_LINE) { skipped++; continue; }
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 1) { skipped++; continue; }
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (!lastWasAgent) { current = { agents: [], rules: [], crawlDelay: null, contentSignal: null }; groups.push(current); }
      current.agents.push(value.split(/[\s/]/, 1)[0].toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === 'sitemap') {
      try {
        const url = new URL(value);
        if ((url.protocol === 'https:' || url.protocol === 'http:') && sitemaps.length < 1000) sitemaps.push(url.href);
        else skipped++;
      } catch { skipped++; }
      continue;
    }
    if (!current) { skipped++; continue; }
    if (key === 'allow' || key === 'disallow') {
      if (!value) continue; // An empty disallow is no rule.
      if (value.length > MAX_PATTERN || current.rules.length >= 10_000) { skipped++; continue; }
      current.rules.push({ allow: key === 'allow', pattern: normalizePath(value.replace(/\*+/g, '*')) });
    } else if (key === 'crawl-delay') {
      const delay = Number(value);
      if (Number.isFinite(delay) && delay >= 0 && delay <= 86_400) current.crawlDelay = delay;
    } else if (key === 'content-signal') {
      current.contentSignal = { ...(current.contentSignal ?? {}), ...parseContentSignal(value) };
    } else {
      skipped++;
    }
  }
  return Object.freeze({ groups: Object.freeze(groups.map((g) => Object.freeze({ ...g, agents: Object.freeze(g.agents), rules: Object.freeze(g.rules) }))), sitemaps: Object.freeze(sitemaps), skippedLines: skipped, truncated: body.length < text.length });
}

/** The product token of a user-agent string ("Mozilla/5.0 (compatible; Googlebot/2.1)" → "googlebot" is not inferred; pass the token). */
function token(userAgent) {
  const value = String(userAgent ?? '').trim();
  const first = value.split(/[\s/]/, 1)[0];
  if (!PRODUCT_TOKEN.test(first)) throw new ConfigError('Invalid user-agent product token', { problems: ['userAgent: letters, "_" and "-" only, such as "Googlebot"'] });
  return first.toLowerCase();
}

function groupsFor(robots, userAgent) {
  const name = token(userAgent);
  const exact = robots.groups.filter((g) => g.agents.includes(name));
  return exact.length ? exact : robots.groups.filter((g) => g.agents.includes('*'));
}

function pathOf(target) {
  if (target instanceof URL) return target.pathname + target.search;
  const text = String(target);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const url = new URL(text);
    return url.pathname + url.search;
  }
  return text.startsWith('/') ? text : `/${text}`;
}

/**
 * The deciding rule for a crawler and URL or path, or null when no rule matches.
 * @param {ReturnType<typeof parseRobots>} robots
 * @param {string} userAgent product token, such as "Googlebot"
 * @param {string | URL} target
 */
export function matchingRule(robots, userAgent, target) {
  const path = normalizePath(pathOf(target)).slice(0, MAX_PATH);
  let best = null;
  for (const group of groupsFor(robots, userAgent)) {
    for (const rule of group.rules) {
      if (!matchPattern(rule.pattern, path)) continue;
      const length = rule.pattern.length;
      if (!best || length > best.pattern.length || (length === best.pattern.length && rule.allow && !best.allow)) best = rule;
    }
  }
  return best;
}

/**
 * Whether `userAgent` may crawl `target`.
 * @param {ReturnType<typeof parseRobots>} robots
 * @param {string} userAgent product token, such as "Googlebot"
 * @param {string | URL} target URL or path (with query)
 */
export function isAllowed(robots, userAgent, target) {
  if (pathOf(target) === '/robots.txt') return true;
  const rule = matchingRule(robots, userAgent, target);
  return rule ? rule.allow : true;
}

/** Crawl-delay (seconds) and Content-Signal for the groups that apply to a crawler. */
export function policyFor(robots, userAgent) {
  const groups = groupsFor(robots, userAgent);
  const delays = groups.map((g) => g.crawlDelay).filter((d) => d !== null);
  const signals = groups.map((g) => g.contentSignal).filter(Boolean);
  return Object.freeze({
    matched: groups.length > 0,
    crawlDelay: delays.length ? Math.max(...delays) : null,
    contentSignal: signals.length ? Object.freeze(Object.assign({}, ...signals)) : null,
  });
}

/**
 * What RFC 9309 §2.3.1 says to do with a robots.txt response: 2xx → parse,
 * 4xx ("unavailable") → everything allowed, 5xx or unreachable → everything
 * disallowed. Returns an object usable with isAllowed().
 * @param {{ status: number, text?: string }} response
 */
export function robotsFromResponse(response) {
  const status = Number(response?.status);
  if (status >= 200 && status < 300) return parseRobots(String(response.text ?? ''));
  if (status >= 400 && status < 500) return parseRobots('');
  return parseRobots('User-agent: *\nDisallow: /\n');
}

/** The robots.txt URL for any URL on a host. */
export function robotsUrl(url) {
  const u = new URL(String(url));
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new ConfigError('robots.txt applies to http and https URLs', { problems: ['url: expected http or https'] });
  return `${u.origin}/robots.txt`;
}
