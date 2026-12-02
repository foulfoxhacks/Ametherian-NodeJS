import test from "node:test";
import assert from "node:assert/strict";
import { inspectMedia, createMediaPipeline } from "../src/index.js";

test("inspectMedia accepts valid bounded bytes and normalizes MIME", () => {
  assert.deepEqual(inspectMedia({ bytes: new Uint8Array(4), mimeType: "Image/PNG" }), {
    size: 4,
    mimeType: "image/png"
  });
});

test("inspectMedia rejects invalid input, sizes and limit values", () => {
  assert.throws(() => inspectMedia({ bytes: [1], mimeType: "image/png" }), TypeError);
  assert.throws(() => inspectMedia({ bytes: new Uint8Array(5), mimeType: "image/png", maxBytes: 4 }), /oversized/);
  assert.throws(() => inspectMedia({ bytes: new Uint8Array(), mimeType: "javascript:alert(1)" }), TypeError);
  assert.throws(() => inspectMedia({ bytes: new Uint8Array(), mimeType: "image/png", maxBytes: Number.NaN }), TypeError);
  assert.throws(() => inspectMedia({ bytes: new Uint8Array(), mimeType: "image/png", maxBytes: -1 }), TypeError);
});

test("pipeline runs steps in order and passes context", async () => {
  const pipeline = createMediaPipeline();
  pipeline.add("a", value => value + 1).add("b", (value, { signal }) => {
    assert.equal(signal, undefined);
    return value * 2;
  });
  assert.equal(await pipeline.run(2), 6);
});

test("pipeline stops when aborted, including during a step", async () => {
  const controller = new AbortController();
  controller.abort(new Error("stop"));
  await assert.rejects(createMediaPipeline().run(1, { signal: controller.signal }), /stop/);

  const during = new AbortController();
  const pipeline = createMediaPipeline()
    .add("abort", () => { during.abort(); return 1; })
    .add("never", () => assert.fail("must not run"));
  await assert.rejects(pipeline.run(1, { signal: during.signal }), /aborted/);
});

test("pipeline rejects duplicate names", () => {
  const pipeline = createMediaPipeline();
  pipeline.add("x", value => value);
  assert.throws(() => pipeline.add("x", value => value), /duplicate/);
});
