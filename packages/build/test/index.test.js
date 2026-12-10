import test from "node:test";
import assert from "node:assert/strict";
import { createBuildGraph } from "../src/index.js";

test("plans tasks in dependency order and executes with prior results", async () => {
  const graph = createBuildGraph([
    { id: "b", dependsOn: ["a"], run: ({ results }) => results.a + 1 },
    { id: "a", run: () => 2 }
  ]);
  assert.deepEqual(graph.plan(), ["a", "b"]);
  const result = await graph.run();
  assert.deepEqual(result, { a: 2, b: 3 });
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
});

test("keeps special task ids as safe own properties", async () => {
  const graph = createBuildGraph([
    { id: "__proto__", run: () => "safe" },
    { id: "constructor", dependsOn: ["__proto__"], run: ({ results }) => results.__proto__ }
  ]);
  const result = await graph.run();
  assert.equal(result.__proto__, "safe");
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
});

test("rejects duplicate task ids and invalid declarations", () => {
  assert.throws(() => createBuildGraph([
    { id: "x", run() {} }, { id: "x", run() {} }
  ]), /unique task/);
  assert.throws(() => createBuildGraph([{ id: "x", dependsOn: ["x", "x"], run() {} }]), /unique/);
  assert.throws(() => createBuildGraph([], { maxTasks: 0 }), /bounds/);
});

test("detects missing dependencies and cycles", () => {
  assert.throws(() => createBuildGraph([{ id: "a", dependsOn: ["missing"], run() {} }]).plan(), /unknown/);
  assert.throws(() => createBuildGraph([
    { id: "a", dependsOn: ["b"], run() {} },
    { id: "b", dependsOn: ["a"], run() {} }
  ]).plan(), /cycle/);
});

test("bounds graph size and dependency counts", () => {
  assert.throws(() => createBuildGraph([
    { id: "a", run() {} }, { id: "b", run() {} }
  ], { maxTasks: 1 }), /task list/);
  assert.throws(() => createBuildGraph([
    { id: "a", run() {} },
    { id: "b", dependsOn: ["a"], run() {} },
    { id: "c", dependsOn: ["b"], run() {} }
  ], { maxTotalDependencies: 1 }), /dependency/);
});

test("snapshots dependency lists so caller mutation cannot change the graph", () => {
  const dependencies = ["a"];
  const tasks = [
    { id: "a", run: () => 1 },
    { id: "b", dependsOn: dependencies, run: ({ results }) => results.a }
  ];
  const graph = createBuildGraph(tasks);
  dependencies.push("unknown");
  tasks[1].dependsOn = [];
  assert.deepEqual(graph.plan(), ["a", "b"]);
});

test("stops execution when a task fails", async () => {
  const ran = [];
  const graph = createBuildGraph([
    { id: "a", run() { ran.push("a"); throw Error("fail"); } },
    { id: "b", dependsOn: ["a"], run() { ran.push("b"); } }
  ]);
  await assert.rejects(graph.run(), /fail/);
  assert.deepEqual(ran, ["a"]);
});

test("a maximum-length dependency chain plans without recursion", async () => {
  const tasks = Array.from({ length: 1000 }, (_, i) => ({
    id: "t" + i,
    dependsOn: i ? ["t" + (i - 1)] : [],
    run: ({ results }) => (i ? results["t" + (i - 1)] + 1 : 0)
  }));
  const graph = createBuildGraph(tasks.reverse());
  const order = graph.plan();
  assert.equal(order[0], "t0");
  assert.equal(order.at(-1), "t999");
  assert.equal((await graph.run()).t999, 999);
  assert.throws(() => createBuildGraph([...tasks, { id: "extra", run() {} }]), /oversized task list/);
});

test("large cycles are detected and never run", async () => {
  let ran = 0;
  const tasks = Array.from({ length: 500 }, (_, i) => ({ id: "c" + i, dependsOn: ["c" + ((i + 1) % 500)], run: () => ran++ }));
  const graph = createBuildGraph(tasks);
  assert.throws(() => graph.plan(), /cycle/);
  await assert.rejects(graph.run(), /cycle/);
  assert.equal(ran, 0);
});
