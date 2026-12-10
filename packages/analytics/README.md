# @foulfoxhacks/ametherian-analytics

Privacy-first event counting: validated event names and dimensions, aggregated into bounded in-memory counters. No identifiers, no storage, no network.

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-analytics
```

No runtime dependencies. ESM only, Node.js 22 or later. TypeScript declarations are included.

```js
import { createAnalytics } from '@foulfoxhacks/ametherian-analytics';

const analytics = createAnalytics({ maxDistinctEventNames: 500 });
analytics.track('signup', { plan: 'free' });
analytics.count('signup');   // 1
analytics.snapshot();        // { signup: 1 } (frozen)
analytics.reset();
```

- **Event names:** non-empty strings up to `maxEventNameLength` (default 80) characters.
- **Dimensions:** at most 8 per event; keys up to 40 characters; values are strings, numbers or booleans up to 100 characters. Dimensions are validated and then discarded. Only per-name counts are kept, so nothing that identifies a person is retained.
- **Cardinality cap:** at most `maxDistinctEventNames` (default 10,000) distinct names. Once the cap is reached, a new name throws `RangeError`, and names already being counted keep counting.
- Invalid input throws `TypeError` or `RangeError`. Wrap `track` if a bad event must never interrupt the caller.

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
