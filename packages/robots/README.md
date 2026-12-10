# @foulfoxhacks/ametherian-robots

robots.txt parsing and matching per [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309), with the
`Sitemap`, `Crawl-delay` and `Content-Signal` extensions. Zero dependencies, runs on Node 22+,
Cloudflare Workers and browsers.

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-robots
```

Use it to check your own robots.txt in tests (does `GPTBot` really get refused? does the search
crawler still reach `/posts/`?) or in a crawler of your own that must honour other sites' files.

```js
import { parseRobots, isAllowed, policyFor, robotsFromResponse, robotsUrl } from '@foulfoxhacks/ametherian-robots';

const robots = parseRobots(await (await fetch('https://example.com/robots.txt')).text());
isAllowed(robots, 'GPTBot', '/posts/hello/');      // false when GPTBot is disallowed
policyFor(robots, 'Googlebot').contentSignal;       // { search: 'yes', 'ai-train': 'no', use: 'reference' }

// Follow RFC 9309's status rules when fetching:
const res = await fetch(robotsUrl(pageUrl), { redirect: 'follow' });
const rules = robotsFromResponse({ status: res.status, text: res.ok ? await res.text() : '' });
```

## Matching rules

- A crawler uses the groups whose `User-agent` equals its **product token** (case-insensitive;
  `Googlebot/2.1` → `googlebot`). With none, the `*` groups. With none, everything is allowed.
  Groups naming the same agent are merged; a named group does **not** inherit `*` rules.
- The **longest** matching pattern wins; on a tie `Allow` wins. `*` matches any sequence and a
  final `$` anchors the end of the path and query.
- Paths and patterns are compared after normalizing percent-encoding (`%7e` ≡ `~`, non-ASCII as
  UTF-8 octets, escapes upper-cased).
- `/robots.txt` is always allowed. An empty `Disallow:` is no rule.
- `robotsFromResponse`: 2xx parses, 4xx allows everything, 5xx or unreachable (status `0`)
  disallows everything.

`isAllowed` takes the product token, not a full browser-style User-Agent header: pass
`'Googlebot'`, not `'Mozilla/5.0 (compatible; Googlebot/2.1; …)'`. Tokens other than letters,
`_` and `-` throw `ConfigError` (`AMETHERIAN_CONFIG`).

## Limits

| Limit | Value |
| --- | --- |
| File parsed | first 500 KiB (`maxBytes`, the RFC's minimum) |
| Line length | 16 KiB; longer lines are skipped |
| Pattern length | 4 KiB |
| Rules per group | 10,000 |
| Path compared | first 16 KiB |
| Sitemaps | 1,000 (http/https only) |

Matching is greedy with a single backtrack point, so it is O(pattern × path) and a hostile
`/*a*a*a…` pattern cannot cause exponential work. See
[the threat model](../../docs/threat-models/robots.md).
