# Additive module expansion

This file is deliberately separate from existing project documentation and configuration.

| Package | Purpose |
|---|---|
| `@foulfoxhacks/ametherian-media` | Bounded media validation and adapter-driven processing pipeline. |
| `@foulfoxhacks/ametherian-feeds` | Normalize, validate, deduplicate and order feed items from RSS/Atom/JSON Feed adapters. |
| `@foulfoxhacks/ametherian-discovery` | Framework-neutral SEO metadata validation and JSON-LD serialization. |
| `@foulfoxhacks/ametherian-i18n` | Locale catalog fallback, interpolation and translation lookup. |
| `@foulfoxhacks/ametherian-database` | Database adapter contract and ordered idempotent migration runner. |
| `@foulfoxhacks/ametherian-jobs` | Bounded in-process job queue with concurrency, deduplication and cancellation. |
| `@foulfoxhacks/ametherian-integrations` | Capability-aware integration adapter registry with lifecycle hooks. |
| `@foulfoxhacks/ametherian-build` | Deterministic dependency-graph build orchestration. |
| `@foulfoxhacks/ametherian-analytics` | Privacy-first event validation and bounded in-memory aggregate counters. |
| `@foulfoxhacks/ametherian-search` | Deterministic in-memory text index with Unicode tokenization and bounded results. |

## Non-interference contract
- No existing package, source file, public export, package manifest, lockfile, workflow, release script, site asset, or root configuration is modified.
- New packages are independently importable; the existing root `packages/*` workspace glob discovers them without changing workspace configuration.
- No new runtime dependencies are introduced.
- Preview implementations require module-specific tests, full CI, compatibility review, security review, and maintainer approval before publication.
