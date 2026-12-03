<div align="center">

<img src="https://ametherian.foulfoxhacks.dev/assets/og/home.png" alt="Ametherian — modular Node.js and TypeScript infrastructure" width="100%">

# Ametherian

### Modular infrastructure for the JavaScript ecosystem.

**Focused Node.js and TypeScript packages for networking, security, validation, resilience, integrations, and developer tooling.**

[![Website](https://img.shields.io/badge/Website-ametherian.foulfoxhacks.dev-8656E8?style=for-the-badge)](https://ametherian.foulfoxhacks.dev/)
[![Documentation](https://img.shields.io/badge/Documentation-Explore%20the%20docs-242033?style=for-the-badge)](https://ametherian.foulfoxhacks.dev/docs/)
[![Module catalog](https://img.shields.io/badge/Modules-Browse%20the%20catalog-242033?style=for-the-badge)](https://ametherian.foulfoxhacks.dev/modules/)
[![Preview releases](https://img.shields.io/badge/Preview-Releases-242033?style=for-the-badge&logo=github)](https://github.com/foulfoxhacks/Ametherian-NodeJS/releases)

[![Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-8B5CF6.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%20%7C%2024%20%7C%2026-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Packages](https://img.shields.io/badge/Workspace-28%20packages-6D3BE0)](https://ametherian.foulfoxhacks.dev/modules/)
[![Status](https://img.shields.io/badge/Status-Preview-orange)](PROJECT_STATUS.md)

[![Node CI](https://github.com/foulfoxhacks/Ametherian-NodeJS/actions/workflows/node-ci.yml/badge.svg?branch=main)](https://github.com/foulfoxhacks/Ametherian-NodeJS/actions/workflows/node-ci.yml)
[![Security audit](https://github.com/foulfoxhacks/Ametherian-NodeJS/actions/workflows/security-audit.yml/badge.svg?branch=main)](https://github.com/foulfoxhacks/Ametherian-NodeJS/actions/workflows/security-audit.yml)
[![Advisory watch](https://github.com/foulfoxhacks/Ametherian-NodeJS/actions/workflows/advisory-watch.yml/badge.svg?branch=main)](https://github.com/foulfoxhacks/Ametherian-NodeJS/actions/workflows/advisory-watch.yml)

**An independent project by [FoulFoxHacks](https://foulfoxhacks.dev).**

</div>

---

## What is Ametherian?

Ametherian is a modular JavaScript and TypeScript package ecosystem for the infrastructure work that sits behind applications and services.

It brings related building blocks together under shared conventions: outbound networking, input validation, caching, retries, webhook verification, observability, vulnerability intelligence, and more. Packages are designed to have focused responsibilities and explicit boundaries, so projects can adopt individual capabilities instead of taking on an entire framework.

**The goal:** make common infrastructure easier to reason about, safer to compose, and simpler to maintain — without pretending one library can solve every application problem.

> [!IMPORTANT]
> **Preview project — not an npm release.** The workspace currently contains 28 packages with source, TypeScript declarations, and tests. Packages are not published to npm, have not received an independent security audit, and are not production-certified or drop-in replacements. Node.js 22, 24, and 26 are the intended supported major lines; compatibility must be verified for the exact package and release being evaluated.

## Start here

| I want to… | Start with |
|---|---|
| Understand the project and its boundaries | [Project vision](docs/vision.md) |
| Find a package for a task | [Module catalog](https://ametherian.foulfoxhacks.dev/modules/) |
| Understand package relationships | [Package map](docs/packages.md) · [Architecture](docs/architecture.md) |
| Check runtime support | [Compatibility policy](docs/compatibility.md) |
| Understand security assumptions and limitations | [Security approach](docs/security.md) · [Vulnerability model](docs/vulnerability-model.md) |
| Review current implementation and release gates | [Project status](PROJECT_STATUS.md) |
| Explore the latest preview artifacts | [GitHub Releases](https://github.com/foulfoxhacks/Ametherian-NodeJS/releases) |
| Contribute or report a concern | [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) |

## Featured modules

Start with a few concrete capabilities rather than trying to understand all 28 packages at once.

| Module | What it is for | Explore |
|---|---|---|
| **Guard** | Outbound destination policy, SSRF checks, redirect validation, and DNS-aware checks. | [Source](packages/guard/) |
| **HTTP** | HTTP client and fetch-style interfaces with bounded bodies, deadlines, retries, and transport options. | [Source](packages/http/) |
| **Webhook** | Webhook signature verification, timestamp windows, replay protection, and body limits. | [Source](packages/webhook/) |
| **Schema** | Composable validation and bounded parsing for untrusted input. | [Source](packages/schema/) |
| **Security** | Vulnerability intelligence, lockfile auditing, and the `ametherian-audit` CLI. | [Source](packages/security/) |
| **Resilience** | Retry policies, concurrency controls, rate limits, and circuit breakers. | [Source](packages/resilience/) |
| **Observability** | Structured logging with redaction, bounded metrics, and diagnostics integrations. | [Source](packages/observability/) |
| **Core** | Shared contracts for errors, cancellation, deadlines, limits, redaction, and lifecycle. | [Source](packages/core/) |

See the [complete module catalog](https://ametherian.foulfoxhacks.dev/modules/) for package details, APIs, and limitations.

## The 28-package workspace

Packages are grouped by responsibility. Some capabilities are used by several other modules; the groups below are an orientation guide, not a requirement to install them together.

<details open>
<summary><strong>Foundations and application safety</strong></summary>

| Package | Responsibility |
|---|---|
| `@foulfoxhacks/ametherian-core` | Shared contracts, errors, cancellation, deadlines, limits, and lifecycle |
| `@foulfoxhacks/ametherian-schema` | Validation and bounded parsing |
| `@foulfoxhacks/ametherian-guard` | Outbound destination policy and SSRF-aware checks |
| `@foulfoxhacks/ametherian-cache` | Bounded LRU/TTL caching and load de-duplication |
| `@foulfoxhacks/ametherian-resilience` | Retries, concurrency, rate limits, and circuit breakers |

</details>

<details>
<summary><strong>Networking, protocols, and integrations</strong></summary>

| Package | Responsibility |
|---|---|
| `@foulfoxhacks/ametherian-http` | HTTP client, fetch-style interface, and transport controls |
| `@foulfoxhacks/ametherian-webhook` | Provider-aware webhook signature verification |
| `@foulfoxhacks/ametherian-github-app` | GitHub App JWTs and scoped installation tokens |
| `@foulfoxhacks/ametherian-youtube-chat` | YouTube live chat discovery and message polling |
| `@foulfoxhacks/ametherian-integrations` | Capability-aware integration registry and lifecycle |

</details>

<details>
<summary><strong>Application services and data</strong></summary>

| Package | Responsibility |
|---|---|
| `@foulfoxhacks/ametherian-database` | Database adapter contract and migration runner |
| `@foulfoxhacks/ametherian-jobs` | Bounded in-process job queue |
| `@foulfoxhacks/ametherian-feeds` | RSS, Atom, and JSON Feed normalization |
| `@foulfoxhacks/ametherian-media` | Bounded media metadata validation and adapter pipeline |
| `@foulfoxhacks/ametherian-search` | Deterministic bounded in-memory text index |
| `@foulfoxhacks/ametherian-analytics` | Validated events and bounded in-memory counters |
| `@foulfoxhacks/ametherian-discovery` | SEO metadata validation and JSON-LD serialization |
| `@foulfoxhacks/ametherian-i18n` | Locale catalog fallback and translation lookup |

</details>

<details>
<summary><strong>Operations, security, and developer experience</strong></summary>

| Package | Responsibility |
|---|---|
| `@foulfoxhacks/ametherian-observability` | Redacting structured logging and bounded metrics |
| `@foulfoxhacks/ametherian-report` | Redacted, sampled, bounded error reporting |
| `@foulfoxhacks/ametherian-seal` | Versioned AES-256-GCM sealing for small JSON values |
| `@foulfoxhacks/ametherian-robots` | Bounded robots.txt parsing and matching |
| `@foulfoxhacks/ametherian-frontmatter` | Strict bounded YAML frontmatter parsing |
| `@foulfoxhacks/ametherian-minification` | Adapter-driven JavaScript and CSS minification orchestration |
| `@foulfoxhacks/ametherian-build` | Deterministic dependency-graph build orchestration |
| `@foulfoxhacks/ametherian-testing` | Mock transport, test server, fake clock, and adversarial fixtures |
| `@foulfoxhacks/ametherian-security` | Vulnerability intelligence and lockfile auditing |

</details>

<details>
<summary><strong>Distribution</strong></summary>

| Package | Responsibility |
|---|---|
| `@foulfoxhacks/ametherian` | Umbrella package that re-exports selected modules as namespaces |

</details>

## Design principles

### Small packages, shared standards

Each module should have a focused purpose and a clear public boundary. Shared contracts should make packages easier to combine without forcing unnecessary dependencies.

### Security is an engineering requirement

Threat models, resource limits, safe defaults, adversarial tests, and careful handling of untrusted input belong in the design process. Security-sensitive behavior must be reviewed at package boundaries.

### Explicit behavior

Runtime requirements, environment support, side effects, data handling, resource limits, and failure modes should be documented rather than left to guesswork.

### Evidence over claims

Compatibility, performance, reliability, and security statements need reproducible evidence. A passing test suite or vulnerability regression corpus is useful, but it is not a substitute for an independent security audit.

### Respect existing projects

Ametherian is intended to interoperate with established tools and libraries. Adoption should be additive: inspect the consuming application first and avoid replacing existing infrastructure without an explicit reason.

## Runtime and package status

| Area | Current position |
|---|---|
| Workspace | 28 packages in an npm workspace |
| Language | JavaScript and TypeScript; ESM-first with TypeScript declarations |
| Runtime targets | Node.js 22, 24, and 26 are the intended supported major lines |
| Distribution | Preview tarballs are attached to GitHub pre-releases; no packages are published to npm |
| Package manifests | Root workspace and individual packages remain private while publication is prepared |
| Security assurance | No independent security audit has been completed |
| Production readiness | Not production-certified; review the specific package and its documented limitations |

The latest preview build is available from [GitHub Releases](https://github.com/foulfoxhacks/Ametherian-NodeJS/releases). Preview artifacts are provided for inspection and validation; they should not be mistaken for a stable npm installation channel.

## Security and responsible disclosure

Ametherian includes security-focused modules and automated vulnerability-intelligence workflows, but those features do not establish that the ecosystem is secure against all vulnerabilities.

- Read the [security approach](docs/security.md) and [vulnerability model](docs/vulnerability-model.md).
- Review [known scope and limitations](docs/AUDIT.md).
- Read the [security reporting policy](SECURITY.md) before reporting a concern.
- Do not post sensitive vulnerability details, credentials, or personal data in public issues.

**There has not been an independent security audit.** Any future audit should be described with its actual scope, date, reviewer, and findings.

## Where Ametherian fits

Ametherian is being evaluated as shared infrastructure across FoulFoxHacks projects, including the creator website, MelloGram, BetterYTS Music, and ExpandVRC Companion.

These are intended integration targets, not a claim that every consumer already uses Ametherian. Each integration must be assessed independently, added incrementally, and tested without disrupting existing functionality.

## Contributing

Early feedback is welcome — particularly around package boundaries, API ergonomics, runtime compatibility, security assumptions, and documentation.

- [Contribution guide](CONTRIBUTING.md)
- [Code of conduct](CODE_OF_CONDUCT.md)
- [Open issues](https://github.com/foulfoxhacks/Ametherian-NodeJS/issues)
- [Project discussions](https://github.com/foulfoxhacks/Ametherian-NodeJS/discussions) — when enabled

Please check the preview status and package limitations before building on this code.

## Documentation and project links

| Resource | Description |
|---|---|
| [Project website](https://ametherian.foulfoxhacks.dev/) | Overview and entry point |
| [Documentation hub](https://ametherian.foulfoxhacks.dev/docs/) | Guides and technical reference |
| [Module catalog](https://ametherian.foulfoxhacks.dev/modules/) | Package descriptions and limitations |
| [Project vision](https://ametherian.foulfoxhacks.dev/docs/vision/) | Scope and design goals |
| [Package map](https://ametherian.foulfoxhacks.dev/docs/packages/) | Package boundaries and families |
| [Architecture](https://ametherian.foulfoxhacks.dev/docs/architecture/) | Shared contracts and design |
| [Security approach](https://ametherian.foulfoxhacks.dev/docs/security/) | Security engineering direction |
| [Roadmap](https://ametherian.foulfoxhacks.dev/docs/roadmap/) | Planned work and release stages |
| [Changelog](https://ametherian.foulfoxhacks.dev/changelog/) | Preview build history |
| [Project status](PROJECT_STATUS.md) | Current status and release gates |
| [Compatibility policy](docs/compatibility.md) | Runtime and compatibility expectations |
| [Audit](docs/AUDIT.md) | Recorded implementation review |

## Independence and licensing

Ametherian is an independent project maintained by **[FoulFoxHacks](https://foulfoxhacks.dev)** under the `@foulfoxhacks` package scope.

It is not affiliated with, endorsed by, or an official continuation of Axios, Undici, Node.js, the OpenJS Foundation, or any other project referenced in its research. Third-party names and trademarks belong to their respective owners.

The project is licensed under the **Apache License 2.0**. See [LICENSE](LICENSE) and [NOTICE](NOTICE) for the license text and attribution notices.

---

<div align="center">

**Build with care. Compose with confidence. Verify every claim.**

[Website](https://ametherian.foulfoxhacks.dev/) · [Documentation](https://ametherian.foulfoxhacks.dev/docs/) · [Modules](https://ametherian.foulfoxhacks.dev/modules/) · [Source](https://github.com/foulfoxhacks/Ametherian-NodeJS)

*An independent project by FoulFoxHacks.*

</div>
