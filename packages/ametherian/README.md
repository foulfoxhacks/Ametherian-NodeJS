# @foulfoxhacks/ametherian

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian
```

Umbrella package that re-exports each Ametherian package as a namespace. Prefer the focused packages in real projects, since they keep installs small.

```js
import { http, guard, schema } from '@foulfoxhacks/ametherian';

const client = http.createHttpClient({ policy: guard.createDestinationPolicy() });
```

Namespaces: `core`, `guard`, `schema`, `cache`, `resilience`, `observability`, `http`, `security`. `ametherian-testing` is left out on purpose, because it is for tests only.
