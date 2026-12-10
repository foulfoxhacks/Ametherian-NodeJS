# @foulfoxhacks/ametherian-report

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-report
```

An error and performance reporter that sends [Sentry envelopes](https://develop.sentry.dev/sdk/data-model/envelopes/) to a Sentry DSN, so an existing Sentry project and dashboard keep working. It replaces `@sentry/cloudflare` in a Worker and `@sentry/browser` on a page, with no third-party dependencies. The browser build is about 22 KB minified (9 KB gzipped); the bundle it was measured against, `@sentry/browser` 11.10 with tracing, is about 200 KB.

## Cloudflare Workers

```js
import { AsyncLocalStorage } from 'node:async_hooks';
import { withReporter, captureException } from '@foulfoxhacks/ametherian-report/worker';

export default withReporter(
  (env) => ({ dsn: env.SENTRY_DSN, environment: 'production', release: env.CF_VERSION_METADATA?.id, tracesSampleRate: 0.1 }),
  { async fetch(request, env, ctx) { /* ... */ }, async scheduled(controller, env, ctx) { /* ... */ } },
  { AsyncLocalStorage },
);

// Anywhere inside a wrapped handler:
try { await work(); } catch (error) { captureException(error); }
```

An unhandled error in `fetch`, `scheduled`, `queue`, `email`, `tail` or `trace` is reported inside `ctx.waitUntil()` and then thrown again, so the request fails exactly as it would without the wrapper. With `tracesSampleRate`, that share of requests is reported as `http.server` transactions named `METHOD /path` (ID-like path segments become `*`). With no DSN (for example in local previews) the wrapper does nothing.

Module-level `captureException()` needs an `AsyncLocalStorage` to find the current request: pass the class as above, or enable `nodejs_compat`, which makes one available through `process.getBuiltinModule`.

## Browser

```js
import { init } from '@foulfoxhacks/ametherian-report/browser';

const reporter = init({
  dsn: 'https://<public key>@o0.ingest.sentry.io/<project>',
  environment: 'production',
  allowUrls: [/^https:\/\/example\.com\//],
  globalHandlers: true,   // window "error" and "unhandledrejection" listeners
  pageload: true,         // time sampled page loads with TTFB, FCP, LCP and CLS
  tracesSampleRate: 0.1,
});
reporter.captureException(new Error('handled'));
reporter.dispose();       // removes the listeners
```

Events carry the page URL without its query string or fragment, the user agent and the time zone. Sends use `fetch` with `keepalive`, `credentials: 'omit'`, and authentication in the query string, so there is no CORS preflight. Nothing is wrapped or replaced: `fetch`, `XMLHttpRequest`, timers, `console` and `history` are left alone, and `sentry-trace` headers are not added to outgoing requests.

## Anywhere

```js
import { createReporter } from '@foulfoxhacks/ametherian-report';
const reporter = createReporter({ dsn, release, environment, fetch });
await reporter.captureException(error, { request, tags, extra, level, fingerprint });
await reporter.captureMessage('text', { level: 'warning' });
await reporter.captureTransaction({ name, op, start, end, status, measurements });
await reporter.flush(2000);
reporter.stats(); // { sent, failed, sampled, filtered, duplicate, rateLimited, serverRateLimited, beforeSend, tooLarge, queueFull, pending }
```

`captureException()` never throws or rejects. It resolves to the event id, or `null` when the event was not sent.

## What leaves the process

| Data | Reported |
|---|---|
| Error type, message and stack (file, function, line, column) | Yes, scrubbed |
| Request method and URL | Method and URL **without** query string, fragment or userinfo; ID-like path segments masked |
| Request headers, cookies, body, client IP | **Never read** |
| `extra`, `contexts`, `tags` | Copied through `ametherian-observability`'s `sanitize()` (secret-looking keys, `headers`, `url`), then scrubbed |
| Browser | Page URL (as above), user agent, time zone |

Free text (messages, extra strings, tag values) is scrubbed of URL query strings, `Bearer`/`Basic` credentials, GitHub, npm, Slack, Stripe, AWS and Google tokens, JWTs, PEM private keys, `password=`/`token:`-style pairs, email addresses and IPv4/IPv6 addresses. `query: 'redact'` keeps query strings with secret-looking values replaced; `scrubEmails`, `scrubIps` and `maskPaths` can be turned off.

## Limits

| Option | Default |
|---|---|
| `sampleRate` / `tracesSampleRate` | 1 / 0 |
| `maxEventsPerMinute` | 30 (errors and transactions together) |
| `dedupeWindowMs` | 60 000 (identical error and top frame) |
| `maxEventBytes` | 64 KiB: `extra`, then frames, causes, message length and contexts are trimmed; still too big is dropped |
| `maxPending` | 10 sends in flight |
| `timeoutMs` | 5 000 per send |
| `maxFrames` / `maxCauses` / `maxString` | 50 / 5 / 4 096 |

Sentry's `429` responses and `X-Sentry-Rate-Limits` headers are honoured per category (capped at 24 hours). Redirects are not followed. `allowUrls`/`denyUrls` filter on the file of the throwing frame, and `beforeSend(event)` can edit or drop an event (a `beforeSend` that throws drops the event).

## DSN

Only `https` DSNs with a public key are accepted. A DSN with a secret key (`key:secret@`) is refused, so a server secret cannot end up in a page or on every request.

## Not included

Session replay, user feedback, profiling, breadcrumbs, distributed trace propagation (`sentry-trace`/`baggage` headers), source map upload, Durable Object instrumentation and the Sentry `Hub`/`Scope` API. Threat model: [docs/threat-models/report.md](../../docs/threat-models/report.md).
