# @foulfoxhacks/ametherian-github-app

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-github-app
```

GitHub App authentication on Web Crypto, so it runs on Node.js, Cloudflare Workers, Deno and browsers. No third-party dependencies.

```js
import { createGitHubApp } from '@foulfoxhacks/ametherian-github-app';

const app = createGitHubApp({ appId: env.GITHUB_APP_ID, privateKey: env.GITHUB_APP_PRIVATE_KEY });

// An installation token for one repository with contents: write and nothing else.
const { token, expiresAt } = await app.installationToken({
  repositoryId: 1067014217,          // or { owner, repo }, { org }, { user }, or { installationId }
  repositoryIds: [1067014217],
  permissions: { contents: 'write' },
});
```

- **Keys:** PKCS#1 (`BEGIN RSA PRIVATE KEY`, how GitHub issues them) is wrapped to PKCS#8 for Web Crypto; PKCS#8 is used as is; escaped `\n` from environment variables is accepted. Encrypted keys, public keys and other PEM types are refused. The key is imported once as a non-extractable `CryptoKey`.
- **JWT:** `createAppJwt({ appId, privateKey })` is RS256, backdated 60 seconds for clock drift and valid 9 minutes (GitHub's maximum is 10). Numeric App IDs and `Iv…` client IDs are accepted.
- **Tokens** are cached in memory per installation and scope, and reused until five minutes before they expire (`refreshBeforeMs`); `fresh: true` or `forgetTokens()` skips the cache. They are never stored or logged.
- **Requests** go only to `https://api.github.com` (or an `https` GitHub Enterprise `apiUrl`), with `redirect: 'manual'`, a timeout and a 1 MiB response cap. Owner, repo, org and user names and ids are validated before any request.
- **Errors** are `GitHubAppError` (`AMETHERIAN_GITHUB_APP`) with the HTTP status and GitHub's message; they never contain the key, the JWT or a token.

Matches akasammythepuppy.me's `astro/worker/src/github-app.js`: the tests check that its PKCS#1 wrapping produces the same bytes. Threat model: [docs/threat-models/github-app.md](../../docs/threat-models/github-app.md).
