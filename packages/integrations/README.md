# @foulfoxhacks/ametherian-integrations

A capability-aware registry for integration adapters, with ordered initialization, rollback and close.

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-integrations
```

No runtime dependencies. ESM only, Node.js 22 or later. TypeScript declarations are included.

```js
import { createIntegrationRegistry } from '@foulfoxhacks/ametherian-integrations';

const registry = createIntegrationRegistry()
  .register({ id: 'mailer', capabilities: ['email'], initialize: connectSmtp, close: disconnectSmtp })
  .register({ id: 'cdn', capabilities: ['purge'] });
registry.findByCapability('email'); // [mailer]
await registry.initializeAll(config);
// … later
await registry.closeAll();
```

- **Lifecycle:** registration is only allowed while the registry is open, before `initializeAll`. Adapter ids must be unique, and capabilities must be non-empty strings.
- `initializeAll` initializes adapters in registration order. If one fails, every adapter that already started is closed in reverse order and the original error is rethrown. If any rollback `close` also fails, you get an `AggregateError` with the original error as its `cause`.
- Repeated or concurrent `initializeAll` and `closeAll` calls share one in-flight operation.
- `closeAll` waits for any initialization in progress, then closes every started adapter in reverse order, attempting all of them. If any close failed, it rejects with an `AggregateError`.
- Registered adapters and their capability arrays are frozen copies.

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
