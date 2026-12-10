# @foulfoxhacks/ametherian-search

A deterministic in-memory full-text index with Unicode tokenization, title boosting and strict size budgets.

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-search
```

No runtime dependencies. ESM only, Node.js 22 or later. TypeScript declarations are included.

```js
import { createSearchIndex } from '@foulfoxhacks/ametherian-search';

const index = createSearchIndex({ maxDocuments: 5000 });
index.add({ id: '/docs/http', title: 'HTTP client', text: 'Guarded destinations and retries' });
index.search('http retries', { limit: 10 }); // [{ id: '/docs/http', score: 4 }]
index.remove('/docs/http');
```

- **Tokenization:** NFKC-normalized, lower-cased runs of Unicode letters and numbers. There is no stemming or stop-word list.
- **Scoring:** for each query term, the query count × (title count × 3 + body count). Ties are ordered by id, so results are stable.
- **Budgets:** `maxDocuments` (10,000), `maxDocumentLength` (100,000 characters for title and text together), `maxTotalCharacters` (10 M), `maxTokensPerDocument` (20,000), `maxTotalTokens` (500,000) and `maxQueryLength` (1,000). Going over a budget throws `RangeError` and leaves the index unchanged. Re-adding an id replaces that document.
- `limit` is 1–1,000 (default 20). Search scans every document, so it suits indexes of thousands of documents, not millions.

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
