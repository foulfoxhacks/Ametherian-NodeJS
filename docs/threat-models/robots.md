# Threat model: ametherian-robots

## Scope

Parsing robots.txt files and answering "may this crawler fetch this URL?". Inputs are untrusted:
a crawler reads files written by any site, and a site's own tests read a file anyone on the team
may edit. Fetching is the caller's job.

## Assets

- The correctness of allow/deny answers (a wrong "allowed" crawls what the owner refused; a wrong
  "disallowed" hides pages from search).
- The CPU and memory of the process doing the parsing.

## Threats and mitigations

| # | Threat | Mitigation |
| --- | --- | --- |
| R1 | Huge file exhausts memory or time | Only the first 500 KiB is parsed (`truncated` reports it); lines over 16 KiB, patterns over 4 KiB and rules beyond 10,000 per group are skipped. |
| R2 | Pathological wildcard pattern (`/*a*a*a…b$`) causes exponential backtracking | Greedy matcher with one backtrack point, O(pattern × path); runs of `*` collapse to one; path compared is capped at 16 KiB. Tested with a 3,900-character pattern against a 16 KiB path. |
| R3 | Encoding tricks make a disallowed path look different (`/a%7Eb` vs `/a~b`, `/café` vs `/caf%C3%A9`) | Both sides normalized: unreserved escapes decoded, other escapes upper-cased, non-ASCII percent-encoded as UTF-8. Reserved escapes such as `%2F` stay encoded, as RFC 9309 requires. |
| R4 | Agent confusion: a crawler passes a full UA header or a crafted token and matches the wrong group | Only a product token (`[A-Za-z_-]{1,200}`) is accepted; anything else throws `AMETHERIAN_CONFIG`. Group names are reduced to their product token the same way. |
| R5 | Prototype pollution through `Content-Signal` keys | Keys must match `^[a-z][a-z0-9-]{0,31}$` and `__proto__` is refused; at most 32 entries per line. Results are frozen. |
| R6 | `Sitemap:` pointing at `javascript:`, `file:` or other schemes | Only http/https URLs are kept (max 1,000); others are counted in `skippedLines`. Callers should still apply their own SSRF policy before fetching a sitemap. |
| R7 | Server error read as "no rules" lets a crawler through during an outage | `robotsFromResponse` treats 5xx and unreachable as disallow-all, per RFC 9309 §2.3.1.3. |
| R8 | BOM or CR-only line endings hide rules | A leading BOM is stripped; CRLF, CR and LF are all line breaks. |

## Out of scope

- Fetching, redirects (RFC 9309 allows five), caching (up to 24 hours) and SSRF policy: use
  `ametherian-http` and the caller's own allowlist.
- Inferring a product token from a full User-Agent header.
- `Content-Signal` semantics: values are reported, not enforced.
