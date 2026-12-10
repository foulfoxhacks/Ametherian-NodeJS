# @foulfoxhacks/ametherian-feeds

Normalize, validate, deduplicate and order feed items that an RSS, Atom or JSON Feed parser has already produced. It does not fetch or parse XML.

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-feeds
```

No runtime dependencies. ESM only, Node.js 22 or later. TypeScript declarations are included.

```js
import { mergeFeeds } from '@foulfoxhacks/ametherian-feeds';

const items = mergeFeeds([rssItems, jsonFeedItems], { maxItems: 50, invalidDates: 'skip' });
// frozen [{ id, title, url?, date?, summary? }], newest first
```

- **Fields:** `id` comes from `id`, then `guid`, then the URL; the URL from `url` or `link`; the date from `date`, `published` or `updated`. Titles are capped at 500 characters and summaries at 5,000.
- **Untrusted URLs:** only `http:` and `https:` URLs without credentials, up to `maxUrlLength` (2,048), are kept. Items with any other URL are dropped.
- **Duplicates:** the first item with a given id wins. Items without a usable id are dropped.
- **Bounds:** at most `maxItems` (1,000) are returned. Scanning more than `maxScannedItems` (10,000) input records throws `RangeError`. `mergeFeeds` reads its feeds lazily.
- **Invalid dates:** `invalidDates: 'reject'` (the default) throws `RangeError` naming the item. `'skip'` drops just that item. Items with no date sort last.

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
