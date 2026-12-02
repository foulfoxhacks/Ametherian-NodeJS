# Threat model: `@foulfoxhacks/ametherian-github-app`

Status: draft for review · Scope: authenticating as a GitHub App and obtaining installation access tokens · Date: 2026-12-02

## Trust boundaries

| Input | Trusted? |
|---|---|
| App ID, private key, API URL, limits | Trusted (secrets and configuration) |
| Installation targets (owner, repo, org, user, ids), permissions | Trusted application input, validated anyway (often derived from requests) |
| GitHub's responses | Semi-trusted (TLS to the fixed origin), parsed with limits |

## Threats and mitigations

| # | Threat | Mitigation | Residual risk |
|---|---|---|---|
| G1 | Private key disclosure through errors, logs or responses | Key imported non-extractable; no error message includes the key, JWT or tokens; network error details are reduced to their name | The key exists in configuration; keep it in a secret binding |
| G2 | Over-privileged tokens | `repositoryIds`/`repositories` and `permissions` narrow each token; permission names and levels are validated | Without narrowing, a token gets everything the installation has |
| G3 | Long-lived credentials | JWT lives 9 minutes; installation tokens expire within an hour and are cached only in memory | — |
| G4 | Request forgery / path injection through names | Owner, repo, org and user must be GitHub-style names (no `/`, `..`, `?`); ids must be positive safe integers; URLs are built against the fixed API origin | — |
| G5 | Token or JWT sent to another host | Fixed `https` API origin, no userinfo, query or fragment; `redirect: 'manual'` | A compromised GitHub Enterprise host receives the JWT by design |
| G6 | Clock drift making tokens fail or last longer | `iat` backdated 60 seconds, `exp` capped at 10 minutes | — |
| G7 | Malformed keys or hostile PEM text | Strict PEM framing (matching BEGIN/END types), base64 alphabet, 16 KiB cap, DER sequence check; import failures become `AMETHERIAN_CONFIG` | — |
| G8 | Oversized or hostile responses | 1 MiB response cap while reading; the token must be printable ASCII of plausible length | — |

## Verification

`packages/github-app/test/github-app.test.js`: PKCS#1 wrapping compared byte-for-byte with the site's code and with Node's own PKCS#8 export, refusal of public, encrypted and mismatched keys, JWT claims and an RS256 signature verified with `node:crypto`, narrowed token requests, caching and refresh, name validation before any request, error contents, redirect refusal, response limits and a fuzz run.
