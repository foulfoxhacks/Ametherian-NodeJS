import test from "node:test";
import assert from "node:assert/strict";
import { createIntegrationRegistry } from "../src/index.js";

test("registers adapters and searches capabilities", () => {
  const registry = createIntegrationRegistry();
  registry.register({ id: "one", capabilities: ["http", "events"] });
  assert.equal(registry.get("one").id, "one");
  assert.equal(registry.findByCapability("http").length, 1);
  assert.throws(() => registry.register({ id: "one" }), /unique adapter/);
});

test("initializes in order and closes in reverse order", async () => {
  const calls = [];
  const registry = createIntegrationRegistry();
  registry.register({ id: "a", async initialize() { calls.push("ia"); }, async close() { calls.push("ca"); } });
  registry.register({ id: "b", async initialize() { calls.push("ib"); }, async close() { calls.push("cb"); } });
  await registry.initializeAll();
  await registry.closeAll();
  assert.deepEqual(calls, ["ia", "ib", "cb", "ca"]);
});

test("rolls back every started adapter after initialization failure", async () => {
  const calls = [];
  const registry = createIntegrationRegistry();
  registry.register({ id: "a", async initialize() { calls.push("ia"); }, async close() { calls.push("ca"); } });
  registry.register({ id: "b", async initialize() { calls.push("ib"); throw Error("boom"); }, async close() { calls.push("cb"); } });
  await assert.rejects(registry.initializeAll(), /boom/);
  await registry.closeAll();
  assert.deepEqual(calls, ["ia", "ib", "cb", "ca"]);
});

test("initialization and close are idempotent", async () => {
  let initializes = 0;
  let closes = 0;
  const registry = createIntegrationRegistry();
  registry.register({ id: "adapter", async initialize() { initializes++; }, async close() { closes++; } });
  await registry.initializeAll();
  await registry.initializeAll();
  await registry.closeAll();
  await registry.closeAll();
  assert.equal(initializes, 1);
  assert.equal(closes, 1);
});

test("close continues after adapter errors and reports an aggregate", async () => {
  const calls = [];
  const registry = createIntegrationRegistry();
  registry.register({ id: "a", async close() { calls.push("a"); throw Error("close a"); } });
  registry.register({ id: "b", async close() { calls.push("b"); } });
  await registry.initializeAll();
  await assert.rejects(registry.closeAll(), AggregateError);
  assert.deepEqual(calls, ["b", "a"]);
  await registry.closeAll();
  assert.deepEqual(calls, ["b", "a"]);
});

test("prevents registration after initialization and validates hooks", async () => {
  const registry = createIntegrationRegistry();
  assert.throws(() => registry.register({ id: "bad", initialize: "no" }), /lifecycle hooks/);
  await registry.initializeAll();
  assert.throws(() => registry.register({ id: "late" }), /lifecycle hooks/);
});
