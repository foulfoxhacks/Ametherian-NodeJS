# Releasing to npm

All 28 packages share one version and are published together.

## Routine release

1. In a branch, run `node tools/release/bump.mjs patch` (or `minor`, `major`, or an exact `x.y.z`). This sets the version in the root and every package, updates the internal dependency pins, and refreshes `package-lock.json`.
2. Move the `## Unreleased` notes in `CHANGELOG.md` under a heading for the new version, and rebuild the site (`python scripts/build_site.py && python scripts/build_text_pages.py`).
3. Open a PR. CI runs the tests on Node 22/24/26, the type check and the release gate (`tools/release/check-packages.mjs --install`).
4. Merge. The version change under `packages/*/package.json` starts **Publish to npm**. Approve it in the `npm` environment. It publishes dependencies first with provenance, skips any version already on npm, and verifies the result from the registry.

To check before a release, run the workflow by hand: it is a dry run unless `dry_run` is switched off.

## Authentication

Preferred: **npm trusted publishing**, with no stored token. On npmjs.com, open each package's *Settings → Trusted publishing*, choose GitHub Actions, and enter:

- Organization or user: `foulfoxhacks`
- Repository: `Ametherian-NodeJS`
- Workflow filename: `npm-publish.yml`
- Environment: `npm`

After that, the `NPM_TOKEN` repository secret can be deleted.

Fallback: the `NPM_TOKEN` secret, holding a granular access token with read and write access to the `@foulfoxhacks` packages and *bypass two-factor authentication* enabled. Without bypass, npm refuses automated publishes with `E403 Two-factor authentication ... is required`.

## Never

- Reuse a version: npm refuses it permanently, even after an unpublish.
- Publish from a dirty tree or without the release gate.
- Put a token in a file in the repository, a chat or a screenshot. If one leaks, revoke it on npmjs.com straight away.
