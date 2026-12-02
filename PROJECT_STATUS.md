# Project status

Ametherian is at the **implemented preview** stage.

The repository contains a 28-package npm workspace. The packages have source code, TypeScript declarations, and tests. They are **not published to npm**, have **not received an independent security audit**, and are not production-certified. The workspace targets Node.js 22, 24, and 26; the Node CI workflow defines a matrix for those major versions, but a green run must be verified for the exact commit before claiming the matrix passes.

| Area | Current status | Remaining release gate |
|---|---|---|
| Package catalog | 28 workspace packages present | Verify exports, metadata, dependency graph, and package contents for every package |
| Added modules | Ten additive modules merged with source, declarations, and tests | Deeper behavior/security review and fixes |
| Existing modules | Eighteen original packages retained | Full regression and threat-model review |
| Runtime compatibility | CI matrix configured for Node 22, 24, and 26 | Verify workflow runs and TypeScript checks on the current release candidate |
| Security engineering | Threat models, adversarial tests, and advisory baseline exist | Independent security review; do not equate tests with an audit |
| Documentation | README, audit, project status, AI discovery, and generated site require reconciliation | Regenerate site outputs from source and verify consistency |
| npm release | Packages remain private/unpublished | Confirm scope ownership, manifests, provenance, release permissions, and staged publication |
| Consumer integrations | Planned for creator website, MelloGram, BetterYTS, and ExpandVRC | Inspect each repository and add dependencies/adapters without replacing existing infrastructure |

## Claim policy

Do not describe Ametherian as production-ready, independently audited, secure against all vulnerabilities, faster than competitors, or a drop-in replacement until evidence supports the specific statement. A lockfile security gate, regression corpus, or passing CI run is useful evidence but is not a comprehensive security audit.

## Rollout order

1. Reconcile project status, README, audit documentation, and AI discovery files.
2. Audit all 28 packages for security, behavior, types, exports, dependencies, and resource bounds.
3. Fix defects in the ten additive modules without replacing existing infrastructure.
4. Verify tests and TypeScript checks on Node.js 22, 24, and 26.
5. Prepare npm publication manifests and release workflows; keep packages unpublished until gates pass.
6. Integrate approved packages into each consuming project through additive changes.
