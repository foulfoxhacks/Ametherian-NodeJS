import test from "node:test";
import assert from "node:assert/strict";
import { normalizeFeed, mergeFeeds } from "../src/index.js";

test("normalizes, deduplicates and sorts newest first", () => {
  const got = normalizeFeed([
    { id: "old", title: "Old", date: "2024-01-01" },
    { id: "new", title: "New", date: "2025-01-01" },
    { id: "new", title: "duplicate" }
  ]);
  assert.deepEqual(got.map(x => x.id), ["new", "old"]);
  assert.equal(got[0].date, "2025-01-01T00:00:00.000Z");
  assert.ok(Object.isFrozen(got));
});

test("supports RSS link/guid fields and safe URL schemes", () => {
  const got = normalizeFeed([
    { guid: "a", link: "https://example.com/a" },
    { guid: "b", link: "javascript:alert(1)" },
    { guid: "c", link: "file:///tmp/a" },
    { guid: "d", link: "https://user:pass@example.com/private" }
  ]);
  assert.equal(got.length, 1);
  assert.equal(got[0].id, "a");
  assert.equal(got[0].url, "https://example.com/a");
});

test("bounds result count and field lengths", () => {
  const got = normalizeFeed([
    { id: "1", title: "x".repeat(600), summary: "y".repeat(6000) },
    { id: "2" }
  ], { maxItems: 1 });
  assert.equal(got.length, 1);
  assert.equal(got[0].title.length, 500);
  assert.equal(got[0].summary.length, 5000);
});

test("rejects invalid bounds and malformed dates", () => {
  assert.throws(() => normalizeFeed([], { maxItems: 0 }), RangeError);
  assert.throws(() => normalizeFeed([{ id: "x", date: "not-a-date" }]), RangeError);
  assert.throws(() => normalizeFeed([{ id: "x" }], { maxScannedItems: 0 }), RangeError);
});

test("caps scanned records, including duplicates and invalid entries", () => {
  const duplicates = Array.from({ length: 5 }, () => ({ id: "same" }));
  assert.throws(() => normalizeFeed(duplicates, { maxItems: 2, maxScannedItems: 3 }), /scan limit/);
});

test("mergeFeeds lazily consumes nested iterables and deduplicates", () => {
  let yielded = 0;
  function* first() {
    for (const id of ["a", "b", "c", "d"]) {
      yielded++;
      yield { id };
    }
  }
  function* second() { yield { id: "b" }; yield { id: "e" }; }
  const merged = mergeFeeds([first(), second()], { maxItems: 2 });
  assert.deepEqual(merged.map(x => x.id), ["a", "b"]);
  assert.ok(yielded < 4, "the flattened feed should stop near the requested result cap");
});

test("invalid dates reject by default or skip the item when asked", () => {
  const items = [{ id: "bad", date: "not-a-date" }, { id: "good", date: "2025-02-03" }];
  assert.throws(() => normalizeFeed(items), /invalid date: bad/);
  assert.deepEqual(normalizeFeed(items, { invalidDates: "skip" }).map(x => x.id), ["good"]);
  assert.throws(() => normalizeFeed(items, { invalidDates: "drop" }), TypeError);
  const skipped = mergeFeeds([[{ id: "bad", date: {} }], [{ id: "bad", date: "2024-01-01" }]], { invalidDates: "skip" });
  assert.deepEqual(skipped.map(x => x.date), ["2024-01-01T00:00:00.000Z"]);
});
