# Ametherian code audit

Audit date: 2026-11-24 · First audited commit: `798c70e` (main, before any package code) · Statuses below updated through branch `dev/modules` (PR #12)

## Blueprint sources

The project outline lives in these files. They are the reference for every status below.

| File | What it defines |
|---|---|
| `AMETHERIAN-PROJECT-BRIEF.txt` | Scope, design principles, proposed package names |
| `README.md` | Principles, naming (`@foulfoxhacks` scope), status disclaimer |
| `docs/vision.md` | Why an ecosystem; boundaries; principles |
| `docs/architecture.md` | Shared contracts (typed errors, cancellation, deadlines, lifecycle, config validation, logging hooks), runtime boundaries, resource safety, compatibility policy |
| `docs/packages.md` | Package families: networking, data, app infrastructure, security, observability/DX |
| `docs/security.md` | Threat-model areas, secure engineering practices, vulnerability-intelligence sources |
| `docs/roadmap.md` | Stages: research → specs/threat models → implementation/verification → release readiness |
| `PROJECT_STATUS.md` | Current status table and wording rules |

## What the repository is today

The repository is the **public proposal website** served by GitHub Pages at
`https://ametherian.foulfoxhacks.dev/` (via `CNAME`, `.nojekyll`). It contains
generated HTML pages, a Python site generator (`scripts/build_site.py`,
`scripts/sitegen/`), a site checker (`scripts/check-site.py`), brand assets
(`assets/`), `sitemap.xml`/`robots.txt`/`llms.txt`, and CI that builds and
checks the site.

There is **no JavaScript or TypeScript package code**: no `package.json`, no
`packages/`, no tests for library code.

### Indexing safety

The site build reads an explicit list of pages (`scripts/build_site.py`, the
`docs/*.html` map). New Markdown files in `docs/` and a new `packages/`
folder are not turned into pages and are not added to the sitemap. With
`.nojekyll`, GitHub Pages will still serve them as raw files once merged to
`main` (for example `/docs/AUDIT.md`), but nothing links to them from the site
and canonical URLs, `sitemap.xml` and `robots.txt` are unchanged.

## Module-by-module status

Status key: **Missing** = no code; **Partial** = some code exists but not to spec; **Done** = implemented with tests; **Doc only** = described in the blueprint, no code expected yet.

| Module / area | Blueprint source | Status at first audit | Current status | Notes |
|---|---|---|---|---|
| Monorepo tooling (npm workspaces, test runner, CI for Node) | architecture: compatibility & releases | Missing | Done | No runtime deps; Node ≥ 20 |
| `@foulfoxhacks/ametherian-core` — typed errors | architecture: shared contracts | Missing | Done | `AmetherianError` + subclasses, stable `code`, `retryable`, `cause` |
| `ametherian-core` — cancellation & deadlines | architecture: shared contracts, resource safety | Missing | Done | `createDeadline`, `throwIfAborted`, `abortable` |
| `ametherian-core` — resource limits | architecture: resource safety; security: bounded resource use | Missing | Done | `assertWithinLimit`, byte-limit transform for streams |
| `ametherian-core` — redaction | security: avoid logging secrets | Missing | Done | `redactHeaders`, `redactUrl` |
| `ametherian-core` — runtime capability reporting | brief: clear runtime capability reporting; architecture: runtime boundaries | Missing | Done | `getRuntimeCapabilities`, `requireCapability` |
| `ametherian-core` — config validation | architecture: shared contracts | Missing | Done | `validateOptions`: collects all problems, rejects unknown keys, ignores inherited keys |
| `ametherian-core` — lifecycle / logging hooks | architecture: shared contracts | Missing | Done | `createResourceScope` (LIFO, once, all failures reported), `createEventHub` (isolated listeners) |
| `ametherian-guard` — destination policy (SSRF, redirects, DNS rebinding) | security: threat-model areas | Missing | Done | `classifyAddress`, `createDestinationPolicy` (`checkUrl`, `checkRedirect`, `lookup`); threat model in `docs/threat-models/guard.md` |
| `ametherian-http` / `ametherian-transport` | brief, packages: networking | Missing | Done (http); transport is an interface inside http | Guarded destinations incl. DNS time, credential stripping on cross-origin redirects (plus configurable extras), decompression-safe body limits, deadlines, idempotent-only retries, streaming response bodies, HTTP proxy (absolute-form + CONNECT), opt-in HTTP/2, custom CA. Threat model `docs/threat-models/http.md`. No streaming request bodies, cookies or SOCKS |
| `ametherian-schema` | packages: data & serialization | Missing | Done | Composable validators, all-issues errors, pollution-safe objects, bounded `parseJson` |
| `ametherian-cache` | packages: app infrastructure | Missing | Done | Bounded LRU/TTL, size budget, load de-duplication, collision-free scopes |
| `ametherian-resilience` (retries, concurrency, rate limits, circuit breaker) | packages: app infrastructure; brief: queues, retries, rate limiting | Missing | Done | Not in the brief's example names; added as its own focused package |
| `ametherian-observability` | packages: observability | Missing | Done | Redacting structured logger, bounded-cardinality metrics + Prometheus text, event hub and diagnostics_channel bridges |
| `ametherian-testing` | packages: observability & DX | Missing | Done | Mock transport, test server, fake clock, deterministic adversarial fuzz corpus (used to fuzz schema and guard) |
| `ametherian-security` (vuln intelligence, supply chain) | security: vulnerability intelligence | Missing | Partial | OSV fetch (HTTPS-only, host-locked) and normalisation with provenance, SemVer range matching, lockfile audit with staleness + human-review flag. Not yet: GHSA/NVD/CISA KEV adapters, build provenance/attestation checks |
| `@foulfoxhacks/ametherian` meta package | brief | Missing | Done | Re-exports packages as namespaces (testing excluded) |
| Threat models (per package family) | roadmap: specs & threat models | Doc only | Done for shipped security-sensitive packages | `docs/threat-models/`: guard, http, schema, cache, security. Resilience/observability not modelled separately |
| Compatibility policy (Node versions, ESM/CJS, TS, semver) | architecture: compatibility | Doc only | Done (draft) | `docs/compatibility.md`; CI on Node 20/22/24 plus strict `tsc` check of all `.d.ts` (`types-check/`). Needs maintainer sign-off |
| Vulnerability prevention model (axios/undici advisories vs OSV + NIST NVD) | security: vulnerability intelligence; regression tests for confirmed vulnerabilities | Missing | Done | `docs/vulnerability-model.md`, `docs/vulnerability-baseline.json` (111 advisories: 64 prevented with named tests, 47 not applicable), daily `advisory-watch.yml` |
| undici-style `fetch()` and pooled transport | brief: Axios/Undici comparison | Missing | Done | `createFetch` returns standard `Response`; per-origin and total socket limits |
| License | LICENSE-STATUS.md | Not chosen | Done | Apache License 2.0; `LICENSE` and `NOTICE` at the root and in every package. Packages stay `private` until a release process is agreed |
| Public website | README, site files | Done | Unchanged | Do not alter canonicals, sitemap, robots without saying so |

## Repository hygiene

Fixed on 2026-11-25: one-off scratch scripts (including several that read a
local AI-assistant session database and contained a local user path), dumped
HTML inspection files, test images, the 55 MB vendored `_pylibs/` tree and two
workflows that only triggered on long-merged branches were removed from the
published tree. They remain in git history. Root-level `_*.py` files are now
ignored so scratch work cannot be published by accident.

## Wording rules carried forward

Per `PROJECT_STATUS.md`: nothing here makes Ametherian production-ready,
audited, or a drop-in replacement. `ametherian-core` on this branch is
unpublished preview code with unit tests only.


---

## Current-state reconciliation and follow-up audit (2026-12-02)

The earlier sections above are historical audit notes and must not be read as a current inventory. The repository has since grown beyond the 18-package state described in the original audit. The current workspace contains **28 package directories** under `packages/`: the original 18 plus the ten modules listed in `docs/ADDITIVE-MODULE-EXPANSION.md`. Each of those ten modules has `src/index.js`, `src/index.d.ts`, and `test/index.test.js`.

### Verified repository facts

- Root `package.json` declares an npm workspace over `packages/*`, private workspace status, and `engines.node >=22`.
- `.github/workflows/node-ci.yml` defines test jobs for Node.js 22, 24, and 26 and a TypeScript check on Node.js 22.
- The CI matrix is configured. On 2026-12-02, GitHub Actions verified that the TypeScript check passed and the dependency audit passed after the workspace lockfile was synchronized. The Node test matrix then exposed a regression-test assertion in the build module; that assertion has been corrected in the current draft PR, but a fresh green matrix is still required.
- The ten additive package manifests currently set `private: true`, use version `0.1.0`, declare `engines.node >=22`, and export JavaScript plus declarations from `src/`. This is consistent with unpublished preview status, not npm release readiness.
- The root README and project status were reconciled in merged PR #43. The older baseline above remains historical context; it is superseded by the 28-package inventory and current release gates in this section.
- `scripts/build_site.py` builds `llms.txt` from `scripts/sitegen/release_pages.py` and renders `llms.html` through `scripts/sitegen/companions.py`. Update the generator source and regenerate outputs; do not hand-edit generated HTML.

### Initial source-level findings requiring fixes or deeper validation

These are code-review findings from source inspection, not confirmed CVEs. They require regression tests and CI before being marked resolved.

| Package | Observation | Required follow-up |
|---|---|---|
| analytics | The initial review found unbounded distinct event-name cardinality. | Addressed in PR #43 with a default 10,000-name cap, configurable limit, validation, and regression tests. CI verification of the full matrix remains pending. |
| search | The initial review found that document count was bounded but document text and query length were not. | Addressed in PR #43 with per-document combined-character, aggregate indexed-character, and query-length limits. PR #44 adds per-document and aggregate token budgets, frequency-map scoring, and deterministic tie ordering; the refreshed Node matrix must pass before these changes are marked verified. |
| media | `inspectMedia` validates the declared MIME string and byte count but does not inspect file signatures or prove that bytes match the claimed media type. PR #44 validates the byte limit input and keeps this distinction explicit. | Clarify the API as metadata validation or add opt-in signature sniffing with mismatch tests. Never describe it as content verification until implemented. |
| feeds | Invalid dates currently throw from `toISOString()`; the test explicitly expects rejection. PR #44 makes feed merging lazy and adds scanned-record, URL-length, and URL-scheme bounds. The strict invalid-date rejection policy should remain documented. | Decide whether invalid entries are rejected, skipped, or reported as per-item errors; test each supported behavior. |
| database | PR #44 snapshots and validates migration input before asynchronous adapter work, validates applied IDs, and sorts IDs deterministically. Transactional atomicity, durable migration recording, rollback, and cross-process locking remain adapter responsibilities; in-process promise coalescing is not a distributed lock. | Add adapter contract tests and document that in-process promise coalescing is not a cross-process migration lock. |
| integrations | PR #44 defines explicit lifecycle states, coalesces repeated initialization/close calls, rolls back every started adapter, and attempts all cleanup hooks while reporting aggregate failures. Await the refreshed CI run. | Define lifecycle states, idempotency, and aggregate cleanup-error behavior with tests. |
| jobs | Pending work is rejected on close, while already-running jobs continue and are not forcibly aborted. PR #44 fixes completion accounting so running/active state is cleared before the returned job promise settles. | Document this behavior or add explicit shutdown/abort semantics and tests. |
| i18n | The initial review found that nested locale dictionaries remained externally mutable after translator creation. | Addressed in PR #43 by copying/freezing locale dictionaries and using own-property lookups, with mutation and prototype-inheritance tests; CI verification remains pending. |
| discovery | PR #44 escapes HTML-significant characters in JSON-LD output and rejects unserializable root values. Metadata validation still focuses on title, description, and canonical URL; a serialized-size/depth limit remains a further hardening opportunity. | Document accepted JSON-LD inputs, bound serialized size/depth, and test hostile/oversized structures. |
| build | PR #44 uses deterministic topological planning, bounds task and dependency counts, snapshots dependency arrays, and returns a frozen ordinary result object that safely handles special property names. Execution remains sequential. | Add graph-size/depth limits and test large/cyclic inputs. |

### Release gate

No package should be made public merely because it has a manifest and tests. Before publishing, verify package metadata and tarball contents, public scope ownership, clean install from packed artifacts, Node 22/24/26 CI, declaration checks, license/NOTICE inclusion, provenance, and a release workflow with least-privilege permissions. Keep all packages unpublished until the maintainer-approved gate is satisfied.


### 2026-12-02 CI triage and follow-up

The first post-merge run for PR #43 failed before meaningful package validation because the npm lockfile omitted the ten new workspaces. PR #44 adds the missing workspace links and package metadata to `package-lock.json`. The dependency security-audit workflow then passed against a commit containing that lockfile correction, and the Node workflow progressed through `npm ci`; it also reported a passing TypeScript check.

The first post-lockfile Node test run exposed two behaviors that were corrected in PR #44:
- `build`: result objects now have ordinary object semantics without sacrificing safe handling of special task IDs; graph planning and dependency counts are bounded.
- `jobs`: active/running bookkeeping is updated before the job promise settles, making immediately-read lifecycle statistics consistent.

On commit `6463b8b`, the full Node.js 22/24/26 test matrix and Node 22 TypeScript check passed, and the dependency security audit passed. On temporary PR-validation commit `c957d90`, the site workflow passed after regenerating and committing the translated module pages, changelog pages, search indexes, and AI-discovery outputs. The temporary workflow-only permission and auto-commit change was then removed from the final PR diff; the final branch must pass the restored site workflow and a fresh Node/security workflow again before merge. The package release and consumer integration gates remain closed until those final checks pass.

These workflow results are CI evidence for specific commits only. They do not constitute an independent security audit or a production-readiness certification.


### 2026-12-02 webhook replay review and final validation

The original webhook replay store used a separate `has(id)` then `add(id, ttlMs)` sequence. That is not atomic: concurrent copies of one signed delivery could both pass the lookup before either write completed. The in-memory implementation also evicted a still-live entry when full, which could reopen its replay window. PR #44 changes the contract to atomic `claim(id, ttlMs)`, refuses new claims at capacity (fail closed), validates TTL and identifier bounds, and copies mutable byte inputs before asynchronous signature verification.

For GitHub and Stripe, replay keys use a SHA-256 fingerprint of the signed body: GitHub delivery IDs are unsigned, and Stripe's timestamp is signed but does not identify a delivery. Twitch and Standard Webhooks retain their signed message IDs. Regression tests exercise concurrent duplicates, GitHub delivery-ID substitution, expiry, capacity exhaustion, and mutable input buffers. A custom distributed replay adapter must implement a truly atomic claim operation; the in-memory store only coordinates a single process/isolate. GitHub applications should still implement domain-level idempotency because GitHub does not provide a signed timestamp.

This changes the custom replay-store adapter contract from `has/add` to `claim`. Since the package is unpublished preview software, this is treated as a pre-release contract correction; document it in any eventual migration notes before publishing.

The static-site builder now writes current `llms.txt`, `llms-full.txt`, and `robots.txt` before generating their styled companion pages and calculating content hashes. This removes the stale-input ordering that caused `scripts/lastmod.json` and localized search/module pages to drift in a fresh CI build.

On temporary validation commit `efe4ee2`, GitHub Actions passed the Node.js 22, 24, and 26 test jobs, the TypeScript check, dependency security audit, and generated-site consistency check. The site workflow used a temporary permission-limited-to-this-repository, branch-guarded auto-commit to refresh generated files; that workflow change is being reverted and must not remain in the PR. Fresh CI against the restored workflow and final PR head is the remaining merge gate.
