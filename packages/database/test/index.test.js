import test from "node:test";
import assert from "node:assert/strict";
import { assertDatabaseAdapter, createMigrationRunner } from "../src/index.js";

test("validates required database adapter methods", () => {
  assert.doesNotThrow(() => assertDatabaseAdapter({ query() {}, transaction() {}, close() {} }));
  assert.throws(() => assertDatabaseAdapter({ query() {} }), /transaction/);
  assert.throws(() => assertDatabaseAdapter(null), /object/);
});

test("applies migrations in deterministic order and skips applied ids", async () => {
  const applied = [];
  const runner = createMigrationRunner({
    async getAppliedMigrations() { return ["001"]; },
    async applyMigration(migration) { applied.push(migration.id); }
  });
  const result = await runner.run([
    { id: "003", up() {} }, { id: "001", up() {} }, { id: "002", up() {} }
  ]);
  assert.deepEqual(result, ["002", "003"]);
  assert.deepEqual(applied, ["002", "003"]);
});

test("coalesces concurrent migration runs", async () => {
  let calls = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const runner = createMigrationRunner({
    async getAppliedMigrations() { calls++; await gate; return []; },
    async applyMigration() {}
  });
  const first = runner.run([]);
  const second = runner.run([]);
  release();
  assert.deepEqual(await first, []);
  assert.deepEqual(await second, []);
  assert.equal(calls, 1);
});

test("rejects duplicate or malformed migrations", async () => {
  const runner = createMigrationRunner({
    async getAppliedMigrations() { return []; },
    async applyMigration() {}
  });
  await assert.rejects(runner.run([{ id: "x", up() {} }, { id: "x", up() {} }]), /invalid migration/);
  await assert.rejects(runner.run([{ id: " ", up() {} }]), /invalid migration/);
});

test("snapshots migrations before awaiting the adapter", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const observed = [];
  const runner = createMigrationRunner({
    async getAppliedMigrations() { await gate; return []; },
    async applyMigration(migration) { observed.push(migration.id); }
  });
  const migrations = [{ id: "001", up() {}, metadata: "captured" }];
  const pending = runner.run(migrations);
  migrations[0].id = "999";
  migrations.push({ id: "002", up() {} });
  release();
  assert.deepEqual(await pending, ["001"]);
  assert.deepEqual(observed, ["001"]);
});

test("rejects malformed adapter migration state", async () => {
  const runner = createMigrationRunner({
    async getAppliedMigrations() { return "not-an-array"; },
    async applyMigration() {}
  });
  await assert.rejects(runner.run([]), /invalid applied migration ids/);
});
