import test from "node:test";
import assert from "node:assert/strict";
import { createJobRunner } from "../src/index.js";

test("executes jobs and reports lifecycle stats before resolving", async () => {
  const queue = createJobRunner({ concurrency: 1 });
  assert.equal(await queue.enqueue("a", () => 42), 42);
  assert.deepEqual(queue.stats(), { pending: 0, running: 0 });
  queue.close();
  await assert.rejects(queue.enqueue("b", () => 1), /closed/);
});

test("deduplicates active job ids", async () => {
  const queue = createJobRunner();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let count = 0;
  const job = () => {
    count++;
    return gate.then(() => 7);
  };
  const first = queue.enqueue("same", job);
  const second = queue.enqueue("same", job);
  assert.equal(first, second);
  release();
  assert.equal(await first, 7);
  assert.equal(count, 1);
  queue.close();
});

test("enforces pending queue bound", async () => {
  const queue = createJobRunner({ concurrency: 1, maxPending: 1 });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const first = queue.enqueue("a", () => gate);
  const second = queue.enqueue("b", () => 2);
  await assert.rejects(queue.enqueue("c", () => 3), /full/);
  release();
  await first;
  assert.equal(await second, 2);
  queue.close();
});

test("rejects already-aborted queued work", async () => {
  const queue = createJobRunner();
  const controller = new AbortController();
  controller.abort(new Error("cancelled"));
  await assert.rejects(queue.enqueue("x", () => 1, { signal: controller.signal }), /cancelled/);
  assert.deepEqual(queue.stats(), { pending: 0, running: 0 });
  queue.close();
});

test("close rejects pending jobs and lets running jobs finish", async () => {
  const queue = createJobRunner({ concurrency: 1 });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const running = queue.enqueue("running", () => gate);
  const pending = queue.enqueue("pending", () => assert.fail("closed pending work must not run"));
  queue.close();
  await assert.rejects(pending, /closed/);
  assert.deepEqual(queue.stats(), { pending: 0, running: 1 });
  release();
  assert.equal(await running, undefined);
  assert.deepEqual(queue.stats(), { pending: 0, running: 0 });
});
