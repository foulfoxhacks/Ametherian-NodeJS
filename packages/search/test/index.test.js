import test from "node:test";
import assert from "node:assert/strict";
import { createSearchIndex } from "../src/index.js";

test("indexes text and ranks title matches above body matches", () => {
  const search = createSearchIndex();
  search.add({ id: "body", text: "fox in the forest" });
  search.add({ id: "title", title: "Fox", text: "animal" });
  assert.equal(search.search("fox")[0].id, "title");
});

test("normalizes compatibility unicode and sorts ties deterministically", () => {
  const search = createSearchIndex();
  search.add({ id: "b", text: "ＦＯＸ" });
  search.add({ id: "a", text: "fox" });
  assert.deepEqual(search.search("fox").map(x => x.id), ["a", "b"]);
});

test("enforces document capacity, result limits and removal", () => {
  const search = createSearchIndex({ maxDocuments: 1 });
  search.add({ id: "a", text: "one" });
  assert.throws(() => search.add({ id: "b", text: "two" }), /full/);
  assert.throws(() => search.search("one", { limit: 0 }), /limit/);
  assert.equal(search.remove("a"), true);
  assert.equal(search.remove("a"), false);
});

test("clear removes all indexed documents and resets budgets", () => {
  const search = createSearchIndex({ maxTotalCharacters: 5, maxTotalTokens: 1 });
  search.add({ id: "a", text: "hello" });
  search.clear();
  assert.deepEqual(search.search("hello"), []);
  assert.doesNotThrow(() => search.add({ id: "b", text: "world" }));
});

test("bounds individual documents and aggregate indexed text", () => {
  const search = createSearchIndex({ maxDocumentLength: 5, maxTotalCharacters: 7 });
  search.add({ id: "a", text: "12345" });
  assert.throws(() => search.add({ id: "b", text: "123456" }), /document too large/);
  assert.throws(() => search.add({ id: "b", text: "123" }), /character budget/);
});

test("replacement and removal release character and token budgets", () => {
  const search = createSearchIndex({ maxTotalCharacters: 30, maxTotalTokens: 3 });
  search.add({ id: "a", text: "one two three" });
  search.add({ id: "a", text: "one" });
  search.add({ id: "b", text: "two" });
  assert.equal(search.remove("a"), true);
  assert.doesNotThrow(() => search.add({ id: "c", text: "three four" }));
});

test("bounds token counts before storing and scores using frequencies", () => {
  const search = createSearchIndex({ maxTokensPerDocument: 2 });
  assert.throws(() => search.add({ id: "many", text: "one two three" }), /token limit/);
  search.add({ id: "ok", text: "fox fox" });
  assert.equal(search.search("fox fox")[0].score, 4);
});

test("bounds query length and validates all resource limits", () => {
  const search = createSearchIndex({ maxQueryLength: 3 });
  assert.throws(() => search.search("long"), /query too large/);
  assert.throws(() => createSearchIndex({ maxTotalCharacters: 0 }), /bounds/);
  assert.throws(() => createSearchIndex({ maxTotalTokens: 0 }), /bounds/);
});
