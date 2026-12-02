# Threat model: `@foulfoxhacks/ametherian-report`

Status: draft for review · Scope: sending error and performance reports to Sentry from Node.js, Cloudflare Workers and browsers · Date: 2026-12-02

## Purpose

Report errors and a sample of request or page-load timings to a Sentry project using Sentry's envelope protocol, without the Sentry SDKs. Reports are written by the application, but their contents (error messages, URLs, stack traces, extra data) often include data that came from visitors or from other services.

## Trust boundaries

| Input | Trusted? |
|---|---|
| Options (DSN, release, environment, limits, hooks) | Trusted (written by the application) |
| Error messages, stacks, `extra`, `tags`, request URLs | **Untrusted content** (may contain visitor input, tokens or personal data) |
| Sentry's responses (status, rate-limit headers) | Semi-trusted (authenticated by TLS to the DSN host, but parsed defensively) |
| Browser globals (`location`, `navigator`) | Untrusted content |

## Threats and mitigations

| # | Threat | Mitigation | Residual risk |
|---|---|---|---|
| R1 | Secrets or personal data leave in a report (tokens in messages, cookies, `Authorization`, query strings, IPs, emails) | Request headers, cookies, bodies and client IPs are never read; URLs lose userinfo, fragment and query (or secret query values with `query: 'redact'`), and ID-like path segments are masked; `extra`/`contexts` go through observability's `sanitize()`; every string is scrubbed of known token formats, auth schemes, `key=value` secrets, emails and IPs | A secret in a format the patterns do not know can still appear in a message; use `beforeSend` for application-specific data |
| R2 | A server secret shipped to browsers through the DSN | Only public-key `https` DSNs are accepted; `key:secret@` DSNs are refused, and DSN errors never echo the DSN | — |
| R3 | Report flood (error loop, hostile input causing errors) exhausts the Sentry quota, the Worker's subrequests or the visitor's network | Sampling, de-duplication window, per-minute cap, `maxPending` in-flight sends, per-send timeout, Sentry `429` and `X-Sentry-Rate-Limits` honoured | A long-running process with many distinct errors still sends up to `maxEventsPerMinute` |
| R4 | Oversized events (huge messages, deep `extra`) | Strings are truncated before scrubbing, depth and array length are bounded, events are trimmed to `maxEventBytes` and dropped if they still do not fit | — |
| R5 | ReDoS through hostile error text or stacks | Strings are truncated before any pattern runs; every pattern has bounded quantifiers; stack lines are parsed with `indexOf` and one end-anchored pattern; a fuzz test bounds the time per input | — |
| R6 | Envelope injection (a payload adding items, such as an attachment) | Payloads are `JSON.stringify` output (no raw newlines) and every item header carries its byte length | — |
| R7 | The reporter breaks the application (throws, rejects, hangs, changes behaviour) | `captureException` never throws or rejects; `beforeSend` errors drop the event; the Worker wrapper rethrows the original error unchanged; nothing global is replaced or wrapped, and browser listeners are added only with `globalHandlers: true` and removed by `dispose()` | — |
| R8 | Reports redirected to another host | `redirect: 'manual'`; anything but a 2xx counts as a failure | A compromised DSN host receives reports by design |
| R9 | Hostile rate-limit headers lock reporting out | Header length, entry count and back-off (24 hours) are bounded | — |
| R10 | Prototype pollution through `extra`/`tags` keys | `__proto__`, `constructor` and `prototype` keys are dropped; tag keys must match `[A-Za-z0-9_.:-]{1,32}` | — |
| R11 | Cross-request leakage in Workers (one request's data in another's report) | Request data comes only from the handler's own arguments; module-level `captureException` resolves the current request through `AsyncLocalStorage` and does nothing without one | — |

## Verification

`packages/report/test/report.test.js` covers R1–R11 with a mock `fetch`: DSN parsing and refusal, envelope shape and lengths, redaction of messages, URLs, `extra` and `Request` objects, sampling, de-duplication, per-minute and server rate limits, size trimming, filters, `beforeSend`, failing and hung sends, the Worker wrapper (error rethrown, transaction recorded, nested capture through `AsyncLocalStorage`), the browser build's opt-in listeners, and a fuzz run of the adversarial corpus through scrubbing, stack parsing and capture with a time bound per input. Sentry's ingest service is not called in CI.
