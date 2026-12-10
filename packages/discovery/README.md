# @foulfoxhacks/ametherian-discovery

Framework-neutral SEO metadata: validate title, description and canonical URL, build Open Graph fields, and serialize JSON-LD that is safe to embed in a `<script>` element.

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-discovery
```

No runtime dependencies. ESM only, Node.js 22 or later. TypeScript declarations are included.

```js
import { auditPageMetadata, buildPageMetadata, buildJsonLd } from '@foulfoxhacks/ametherian-discovery';

auditPageMetadata({ title: 'Home', description: 'x'.repeat(200), canonical: '/' });
// [{ code: 'DESCRIPTION_LONG', … }, { code: 'CANONICAL_INVALID', … }]
const meta = buildPageMetadata({ title: 'Home', description: 'Welcome', canonical: 'https://example.com/' });
const ld = buildJsonLd({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Example' });
// <script type="application/ld+json">${ld}</script>
```

- `auditPageMetadata` returns advisory findings: `TITLE_MISSING` and `TITLE_LONG` (over 70 characters), `DESCRIPTION_MISSING` and `DESCRIPTION_LONG` (over 160), and `CANONICAL_INVALID` (not an absolute http(s) URL). `buildPageMetadata` throws `TypeError` on missing fields or an invalid canonical; length findings are only advisory.
- `buildJsonLd` escapes `<`, `>`, `&`, U+2028 and U+2029, so the output cannot close the script element. It accepts any JSON-serializable object or array.
- **JSON-LD bounds:** before serializing, the value is walked iteratively, and depth over `maxDepth` (default 32) or more than `maxNodes` (10,000) values throws `RangeError`. Output over `maxBytes` (64 KiB, UTF-8) also throws `RangeError`. Cycles hit the depth limit; BigInt and other unserializable values throw `TypeError`. The defaults are exported as `JSON_LD_LIMITS`.
- It does not check that the JSON-LD matches a schema.org vocabulary.

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
