# Changelog

All notable changes to Ametherian are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/). Every push to `main` that passes CI is published as a numbered preview build (`vX.Y.Z-build.N`) on GitHub Releases with these notes. Packages remain unpublished previews; the project and packages use the Apache License 2.0.

## Unreleased

### Added
- Release automation: `tools/release/bump.mjs` sets one version across the workspace, including internal dependency pins and the lockfile. Merging a version bump to `main` starts **Publish to npm**, which waits for approval in the `npm` environment. The workflow supports npm trusted publishing (OIDC, no stored token), with the `NPM_TOKEN` secret as a fallback. `docs/RELEASING.md` describes the process.
- npm release preparation: every package now carries full npm metadata (repository with its directory, homepage, issue tracker, keywords, author, top-level `types`, and `publishConfig` with public access and provenance), and all 28 tarballs include `LICENSE`, `NOTICE` and `README.md`. The `private` flag and "unpublished" wording are gone from the manifests.
- Release gate `tools/release/check-packages.mjs`: it packs every package and fails on missing metadata, a mismatched version, a third-party or mis-versioned dependency, install scripts, test or sensitive files in a tarball, or an export target missing from the tarball. `--install` installs all the tarballs into a clean project and imports every entry point, and `--order` prints the publish order with dependencies first. It runs in CI on every package change.
- Publish to npm workflow (`.github/workflows/npm-publish.yml`): manual only, dry run by default, behind the `npm` environment. It runs tests, the type check and the release gate, then publishes dependencies first with npm provenance, skips versions already on npm, and verifies the result from the registry.
- `ametherian-discovery`: `buildJsonLd()` bounds its input. Depth (default 32), node count (10,000) and serialized size (64 KiB) are checked iteratively before and after serializing, so hostile or cyclic structures throw `RangeError` instead of exhausting the stack. Limits can be set per call and are exported as `JSON_LD_LIMITS`.
- `ametherian-feeds`: `invalidDates: 'skip'` drops an item with an unparseable date instead of failing the whole feed. The default, `'reject'`, now throws a `RangeError` that names the item rather than a bare "Invalid time value".
- Full READMEs for analytics, build, database, discovery, feeds, i18n, integrations, jobs, media and search, covering their limits and caveats: media checks metadata, not file signatures; database migrations are not a cross-process lock; `close()` in jobs does not abort running jobs.
- Type checks now cover all 28 packages.
- `ametherian-seal` (new package): AES-256-GCM sealing of small JSON values on Web Crypto (Node.js, Workers, browsers). It reads values sealed by akasammythepuppy.me's `sealed.js` unchanged and can still write that format; its own version 2 envelopes carry a key id and bind it, plus an optional context, into the authenticated data. Several keys can be configured for rotation, with `needsReseal()` and `reseal()` to migrate. Every failure to open a value is the same `AMETHERIAN_SEAL_INVALID` error, and a version 1 value is tried against every key so timing does not reveal which key matched.
- `ametherian-security`: NVD records now include CVSS 4.0 (preferred, then 3.1, then 3.0, taking NVD's Primary entry), `cvss3`/`cvss4`, and NVD's copy of the CISA KEV fields; `summarizeNvd()` does this for a response fetched elsewhere. `findKevEntries()` and `createKevClient().lookup()` find given CVEs in the KEV catalog in one pass without parsing the whole catalog, for runtimes with a tight CPU budget. `mergeIntelligence()` and `summarizeFindings()` combine OSV findings with NVD and KEV into one ranked list (known exploited first, then the higher of advisory and NVD severity, production before development). KEV records gain `requiredAction`, and the package now passes the Workers portability check.
- `ametherian-report` (new package): error and performance reporter that sends Sentry envelopes to a Sentry DSN, replacing `@sentry/cloudflare` and `@sentry/browser`. `withReporter()` wraps a Worker's handlers, reports unhandled errors after the response and rethrows them, and times a sample of requests; the browser build (about 22 KB minified) captures window errors and page-load Web Vitals only when asked. Request headers, cookies, bodies and IPs are never read, URLs lose their query strings, and messages are scrubbed of tokens, secrets, emails and IPs. Sampling, de-duplication, per-minute and size caps, and Sentry's own rate limits bound what is sent, and capture never throws into the application.
- `ametherian-http`: streamed request bodies. `body` accepts a web `ReadableStream` or any async iterable (Node streams included), sent chunked, as HTTP/2 DATA frames, or with an exact `contentLength` that is enforced. `maxRequestBytes` is counted while the body is read and the source is cancelled at the limit, on abort or on error. A stream body is never retried, and a 307/308 redirect throws `AMETHERIAN_STREAM_BODY_REDIRECT` rather than resending it empty. Works on the Node, HTTP/2 and fetch transports, and `createFetch()` accepts a stream body with `duplex: 'half'` as fetch() does.
- `ametherian-security`: `ametherian-audit` command. It audits an npm lockfile against OSV, flags CVEs in CISA KEV, adds NVD CVSS data and prints a text or JSON report. `--fail-on` sets the severity that fails the run (known exploited findings always fail), `--omit-dev` skips development packages, and `--advisories` runs it offline from a file. It exits 2 when any intelligence source fails, so a partial scan is never reported clean, and strips terminal escape sequences from advisory text. The repository's own release gate now uses it.
- `ametherian-youtube-chat` (new package): YouTube live chat reader for Node.js and Cloudflare Workers. It finds a stream's chat from a video ID, channel ID or @handle, polls it and returns normalized messages (text, Super Chats and Stickers, memberships, gifts, deletions, author badges). Every body is size-bounded, every request has a deadline, inputs are validated IDs, and requests only go to the fixed YouTube origin. Tests use an anonymized recorded chat page plus synthetic fixtures for paid and membership items.
- License: the project and every package are licensed under the Apache License 2.0 (`LICENSE`, `NOTICE`, also shipped in each package tarball).
- Site: light and dark themes with a System / Light / Dark switch, a mobile pass across every page, and full translations into Español, Português (Brasil), Deutsch, Français, Русский, 日本語 and 简体中文 with `hreflang` alternates.
- Site: `/sitemap.xml` is now a sitemap index with one sub-sitemap per language under `/sitemaps/`, styled for browsers with the site header.
- Site: Modules page generated from the packages themselves, and this changelog page.
- Releases: a numbered preview build with release notes and package tarballs for every green push to `main`.
- `ametherian-security`: CISA Known Exploited Vulnerabilities client; `annotateWithKev()` flags lockfile findings that are exploited in the wild and lists them first.
- `ametherian-frontmatter` (new package): strict, bounded YAML frontmatter parser with a gray-matter-shaped result. It refuses anchors, aliases, tags, merge keys, duplicate keys and prototype keys, never evaluates code, and caps input size, depth and key count.
- `ametherian-http`: edge build for Cloudflare Workers, Deno and browsers, selected by the `workerd`/`worker`/`browser`/`deno` export conditions (or `ametherian-http/edge`). `createFetchTransport()` runs the client over fetch() with the same guard, redirect, size and timeout rules; Node-only options (`ca`, `proxy`, `http2`) throw instead of being ignored.
- `ametherian-webhook` (new package): verifies signed webhooks from Twitch EventSub, GitHub, Stripe and Standard Webhooks on Web Crypto. Signatures are checked with `crypto.subtle.verify` (constant time), against up to eight secrets for rotation; timestamps must fall inside a window (10 minutes by default); a replay store refuses a message id seen before; bodies are read with a size cap before any parsing. Errors carry `AMETHERIAN_WEBHOOK_INVALID`, `_STALE` or `_REPLAY`. Replaces the hand-written check in akasammythepuppy.me's `twitch-eventsub.js`.
- `ametherian-github-app` (new package): GitHub App authentication on Web Crypto. `createAppJwt()` signs the RS256 app JWT from a PKCS#1 or PKCS#8 PEM key (backdated 60 s, 9-minute lifetime); `createGitHubApp()` finds an installation by id, repository, organization or user and issues installation tokens narrowed to given repositories and permissions, cached until five minutes before expiry. Requests are HTTPS only, time out, and read at most 1 MiB; errors carry `AMETHERIAN_GITHUB_APP` without the key or token. Replaces akasammythepuppy.me's `github-app.js`.
- `ametherian-robots` (new package): robots.txt parsing and matching per RFC 9309: product-token group selection, longest match with allow winning ties, `*` and `$` patterns, percent-encoding normalization, `/robots.txt` always allowed, and the RFC's status rules (4xx allows all, 5xx disallows all). Reports `Sitemap` (http/https only), `Crawl-delay` and `Content-Signal`. Only the first 500 KiB is parsed, long lines and patterns are skipped, and matching is O(pattern × path) so hostile wildcards cannot backtrack exponentially. Useful for testing akasammythepuppy.me's robots.txt policy.

### Changed
- `ametherian-webhook`: replay stores now require an atomic `claim(id, ttlMs)` operation rather than the racy `has/add` pair. The in-memory store fails closed at capacity instead of evicting unexpired claims. GitHub and Stripe replay keys are derived from the signed body fingerprint because GitHub delivery IDs are unsigned and Stripe has no signed delivery ID. Custom replay-store adapters must be updated before this preview API is used; this is a pre-publication contract correction.
- Site generator: raw `llms.txt`, `llms-full.txt` and `robots.txt` resources are written before their styled companion pages and content hashes, keeping generated AI-discovery outputs reproducible.
- `ametherian-http` `createFetch()` is now a closer drop-in for Node's `fetch()`. `headers` accepts arrays of `[name, value]` pairs (#25). `cache` modes add the request headers fetch() sends for them, including `pragma`/`cache-control: no-cache` on a default request with a conditional header. A `Request`'s own `redirect`, `cache` and `integrity` are honoured, where `redirect` was previously ignored. Options it cannot honour (non-empty `integrity`, a `referrer` URL, `mode: 'same-origin'`, `cache: 'only-if-cached'`, `dispatcher`, runtime-specific keys such as `cf`, unknown keys) throw `AMETHERIAN_CONFIG` instead of being silently dropped.
- Edge portability: `core`, `guard`, `schema`, `observability` and the http edge build no longer import Node built-ins statically or use `Buffer`; `guard` validates IP literals itself (cross-checked against `node:net` by a fuzz test), and Node-only features load lazily. A test walks every edge import graph to keep it that way.
- Site copy no longer states a fixed package count.
- Sitemap `lastmod` dates now change only when a page's content changes.
- The `llms.txt` and `robots.txt` companion pages use the full site header and footer.

### Fixed
- Release scripts on Windows: `check-packages.mjs` and `bump.mjs` printed nothing there, because `process.exit()` discarded console output, which Windows writes asynchronously. They also could not start `npm` (a `.cmd` shim). The scripts now set `process.exitCode`, and run npm through `npm-cli.js` with the current Node.js, without a shell.
- `ametherian-core`: `NODE_SECURITY_MINIMUMS` raised to Node.js 22.24.0, 24.24.0 and 26.15.0, the security releases of 2026-12-07. The advisory watch was failing on the old minimums.
- `ametherian-integrations` declarations: `register()` returned `this` inside a function's return type, a TypeScript error (TS2526) for every consumer with `skipLibCheck` off. The registry is now an exported `IntegrationRegistry` interface. `ametherian-media`'s pipeline gets the same treatment (`MediaPipeline`, where `add()` returned `any`).
- `ametherian-minification`: the `./javascript` and `./cascade` subpaths declared every export of the package root, so TypeScript accepted imports that fail at runtime. Each subpath now has its own declarations.

### Removed
- The obsolete `/llms/` resource directory page, nav item and footer link.
- One-off scratch scripts (some contained a local user path), inspection dumps, test images, the vendored `_pylibs/` Python tree and two dead workflows from the published site.

## 0.1.0 — 2026-11-24

First preview of all ten packages. Unpublished and unaudited; licensed under Apache 2.0 from the next build.

### Added
- `@foulfoxhacks/ametherian-core`: typed errors with stable codes, deadlines and cancellation, resource limits, redaction, runtime capability reporting, config validation, lifecycle scopes, event hooks, prototype-pollution detection and lockdown, Node.js security minimums.
- `@foulfoxhacks/ametherian-guard`: outbound destination policy against SSRF, with redirect and DNS-time checks.
- `@foulfoxhacks/ametherian-schema`: validators and bounded JSON parsing for untrusted input.
- `@foulfoxhacks/ametherian-cache`: bounded LRU/TTL cache.
- `@foulfoxhacks/ametherian-resilience`: retry, concurrency limit, rate limiter, circuit breaker.
- `@foulfoxhacks/ametherian-observability`: redacting logger, bounded metrics, event bridges.
- `@foulfoxhacks/ametherian-http`: hardened HTTP client and undici-style `fetch()`, with streaming, proxy, HTTP/2 and custom CA.
- `@foulfoxhacks/ametherian-testing`: mock transport, test server, fake clock, fuzz corpus.
- `@foulfoxhacks/ametherian-security`: OSV and NIST NVD clients with provenance, lockfile audit, Node.js release checks.
- `@foulfoxhacks/ametherian`: umbrella package.
- Vulnerability prevention model: all 111 published axios and undici advisories mapped (64 prevented with named regression tests, 47 not applicable), and a daily advisory watch.
- Threat models for guard, http, schema, cache and security, and a compatibility policy.

### Security
- Fixed before release: `baseUrl` escape via absolute URLs, prototype-pollution gadgets reaching Node's HTTP and TLS options, missing header control-character validation, missing request-body limit, and a proxy bypass when tunnelling HTTPS.
- Requests fail closed while `Object.prototype` is polluted.
- Node.js 20 dropped: end of life on 2026-04-30. Supported: Node.js 22, 24 and 26 at their latest security releases.

## 0.0.0 — 2026-11-23

### Added
- Project vision, package taxonomy, architecture direction, security principles and roadmap.
- Static project site with SEO, Open Graph, sitemap, `robots.txt` and `llms.txt`.
