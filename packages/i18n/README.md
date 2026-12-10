# @foulfoxhacks/ametherian-i18n

A small translator: locale catalogs with default-locale fallback and `{name}` interpolation.

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-i18n
```

No runtime dependencies. ESM only, Node.js 22 or later. TypeScript declarations are included.

```js
import { createTranslator } from '@foulfoxhacks/ametherian-i18n';

const i18n = createTranslator({
  en: { greeting: 'Hello {name}', bye: 'Bye' },
  fr: { greeting: 'Bonjour {name}' },
}, { defaultLocale: 'en' });
i18n.t('greeting', { name: 'Sam' }, 'fr'); // 'Bonjour Sam'
i18n.t('bye', {}, 'fr');                   // 'Bye' (falls back to en)
i18n.t('missing');                         // 'missing' (returns the key)
```

- Catalogs are copied and frozen at creation, so later changes to your objects have no effect.
- Lookups use own properties only, so keys like `__proto__` or `toString` never resolve to inherited values.
- Placeholders are `{word}`. Unknown placeholders are left as written, and values are inserted as plain text with no HTML escaping. Escape for your output context.
- No plural rules or ICU message format. Use `Intl.PluralRules` alongside it if you need them.

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
