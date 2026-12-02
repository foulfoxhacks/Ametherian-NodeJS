# Ametherian

> Modular JavaScript and TypeScript packages for application infrastructure, developer tooling, integrations, and security-conscious services.

Ametherian is an independent package ecosystem maintained under the `@foulfoxhacks` npm scope. The repository contains a 28-package npm workspace, including shared foundations, networking, data handling, security, observability, integrations, and developer tooling.

**Project status:** Implemented preview packages. The packages are present in the repository with source, TypeScript declarations, and tests. They are **not published to npm**, have **not received an independent security audit**, and should not yet be treated as production-certified or drop-in replacements.

## Package families

The current workspace includes:

- **Foundations:** core, schema, guard, cache, resilience.
- **Networking and integrations:** HTTP, webhook, GitHub App, YouTube Chat, integrations.
- **Application services:** database, jobs, feeds, media, search, analytics, discovery, i18n.
- **Operations and developer experience:** observability, report, seal, robots, frontmatter, minification, build, testing, security.
- **Distribution:** the Ametherian umbrella package.

See [the module catalog](https://ametherian.foulfoxhacks.dev/modules/) and each package's README for its current API and limitations.

## Engineering principles

**Security is an engineering requirement.** Controls must be reviewed at package boundaries and tested against misuse, hostile input, and failure cases.

**Small packages, shared standards.** Install only the modules an application needs. Shared contracts should reduce fragmentation without creating unnecessary coupling.

**Explicit behavior.** Defaults, runtime requirements, side effects, data handling, and failure modes must be documented.

**Evidence over claims.** Compatibility, performance, security, and reliability statements require reproducible evidence. A test suite or advisory regression corpus is not a substitute for an independent security audit.

**Respect existing projects.** Ametherian should interoperate with established libraries and preserve existing application infrastructure when adopted.

## Runtime and package status

- Node.js 22, 24, and 26 are the intended supported major lines; CI defines the test matrix.
- Packages are ESM-first and include TypeScript declarations.
- Packages are currently unpublished previews. npm scope ownership, release automation, provenance, and package-by-package release gates must be confirmed before the first public release.
- The root workspace is private; individual packages are also marked private while publication is being prepared.

See [project status](PROJECT_STATUS.md), [compatibility policy](docs/compatibility.md), [security approach](docs/security.md), and [code audit](docs/AUDIT.md).

## Intended ecosystem use

Ametherian is being evaluated as shared infrastructure for FoulFoxHacks projects, including the creator website, MelloGram, BetterYTS Music, and ExpandVRC Companion. Integration is staged: each consuming repository must be inspected, dependencies must be added additively, and existing infrastructure must remain intact unless separately approved.

## Independence and licensing

Ametherian is not affiliated with, endorsed by, or an official continuation of Axios, Undici, Node.js, OpenJS, or any other project referenced in its research.

The project is licensed under Apache License 2.0. See [LICENSE](LICENSE), [NOTICE](NOTICE), and [LICENSE-STATUS.md](LICENSE-STATUS.md).
