# @foulfoxhacks/ametherian-database

A database adapter contract and an ordered, idempotent migration runner. It brings no driver: you supply the adapter.

**Status: 0.1 preview.** Apache-2.0. Not independently security audited; the API may change before 1.0.

```sh
npm install @foulfoxhacks/ametherian-database
```

No runtime dependencies. ESM only, Node.js 22 or later. TypeScript declarations are included.

```js
import { createMigrationRunner } from '@foulfoxhacks/ametherian-database';

const runner = createMigrationRunner({
  getAppliedMigrations: async () => (await db.all('SELECT id FROM migrations')).map(r => r.id),
  applyMigration: async (m) => db.transaction(async (tx) => {
    await m.up(tx);
    await tx.run('INSERT INTO migrations (id) VALUES (?)', m.id);
  }),
});
const applied = await runner.run([
  { id: '0001-create-users', up: (tx) => tx.run('CREATE TABLE users (id TEXT PRIMARY KEY)') },
]);
```

- Migrations are validated and copied before any adapter call, sorted by `id` (plain string order, so zero-pad ids), and only the ones not reported by `getAppliedMigrations` are applied, one at a time.
- Concurrent `run()` calls on the same runner share one in-flight run.
- **Not a cross-process lock.** That coalescing is in-process only. Atomicity, durable recording of applied ids, rollback and locking across processes or machines are your adapter's job, for example a transaction plus a migrations table with a unique key, or an advisory lock.
- `assertDatabaseAdapter(adapter)` checks that a general adapter exposes `query`, `transaction` and `close` functions.

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
