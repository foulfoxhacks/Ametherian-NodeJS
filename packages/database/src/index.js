export function assertDatabaseAdapter(adapter) {
  if (!adapter || typeof adapter !== "object") throw new TypeError("adapter must be an object");
  for (const method of ["query", "transaction", "close"]) {
    if (typeof adapter[method] !== "function") throw new TypeError("adapter requires " + method);
  }
}

function snapshotMigrations(migrations) {
  if (!Array.isArray(migrations)) throw new TypeError("migrations must be an array");
  const seen = new Set();
  return Object.freeze(migrations.map(migration => {
    if (!migration || typeof migration.id !== "string" ||
        !migration.id.trim() || migration.id.length > 200 ||
        typeof migration.up !== "function" || seen.has(migration.id)) {
      throw new TypeError("invalid migration");
    }
    seen.add(migration.id);
    return Object.freeze({ ...migration });
  }));
}

export function createMigrationRunner(adapter) {
  if (typeof adapter?.getAppliedMigrations !== "function" ||
      typeof adapter?.applyMigration !== "function") {
    throw new TypeError("migration adapter incomplete");
  }

  let pending;
  return Object.freeze({
    run(migrations) {
      let snapshot;
      try {
        snapshot = snapshotMigrations(migrations);
      } catch (error) {
        return Promise.reject(error);
      }
      if (pending) return pending;

      const ordered = [...snapshot].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      pending = (async () => {
        const applied = await adapter.getAppliedMigrations();
        if (!Array.isArray(applied) || applied.some(id => typeof id !== "string")) {
          throw new TypeError("adapter returned invalid applied migration ids");
        }
        const done = new Set(applied);
        const completed = [];
        for (const migration of ordered) {
          if (!done.has(migration.id)) {
            await adapter.applyMigration(migration);
            completed.push(migration.id);
          }
        }
        return completed;
      })().finally(() => {
        pending = undefined;
      });
      return pending;
    }
  });
}
