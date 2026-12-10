import test from "node:test";
import assert from "node:assert/strict";
import { auditPageMetadata, buildPageMetadata, buildJsonLd } from "../src/index.js";

test("valid metadata produces canonical Open Graph fields", () => {
  const metadata = buildPageMetadata({ title: "Home", description: "A site", canonical: "https://example.com/a" });
  assert.equal(metadata.canonical, "https://example.com/a");
  assert.equal(metadata["og:type"], "website");
  assert.equal(metadata["og:locale"], "en");
});

test("audit reports missing fields and invalid schemes", () => {
  const codes = auditPageMetadata({ title: " ", description: "ok", canonical: "javascript:alert(1)" }).map(x => x.code);
  assert.ok(codes.includes("TITLE_MISSING"));
  assert.ok(codes.includes("CANONICAL_INVALID"));
});

test("long metadata is advisory while required invalid metadata throws", () => {
  assert.ok(auditPageMetadata({ title: "t".repeat(80), description: "d".repeat(170), canonical: "https://example.com" }).length >= 2);
  assert.throws(() => buildPageMetadata({ title: "", description: "d", canonical: "https://example.com" }), TypeError);
});

test("JSON-LD serializes structured data", () => {
  const value = { "@type": "WebSite", name: "Example" };
  assert.deepEqual(JSON.parse(buildJsonLd(value)), value);
});

test("JSON-LD escapes HTML script delimiters and rejects unserializable roots", () => {
  const json = buildJsonLd({ description: "</script><script>alert(1)</script>&" });
  assert.equal(json.includes("</script>"), false);
  assert.deepEqual(JSON.parse(json), { description: "</script><script>alert(1)</script>&" });
  assert.throws(() => buildJsonLd(undefined), /serializable/);
});

test("JSON-LD bounds depth, node count and output size", () => {
  let deep = {};
  for (let i = 0, cursor = deep; i < 100000; i++) cursor = cursor.next = {};
  assert.throws(() => buildJsonLd(deep), /nested too deeply/);
  assert.throws(() => buildJsonLd({ a: { b: 1 } }, { maxDepth: 1 }), /nested too deeply/);
  assert.doesNotThrow(() => buildJsonLd({ a: { b: 1 } }, { maxDepth: 2 }));
  assert.throws(() => buildJsonLd({ list: Array.from({ length: 20000 }, (_, i) => i) }), /too many nodes/);
  assert.throws(() => buildJsonLd({ text: "x".repeat(70000) }), /exceeds 65536 bytes/);
  assert.throws(() => buildJsonLd({ text: "<".repeat(20) }, { maxBytes: 100 }), /exceeds 100 bytes/);
  assert.throws(() => buildJsonLd({}, { maxBytes: 0 }), RangeError);
});

test("JSON-LD rejects cycles and BigInt as TypeError", () => {
  const cyclic = { "@type": "Thing" };
  cyclic.self = cyclic;
  assert.throws(() => buildJsonLd(cyclic), RangeError);
  assert.throws(() => buildJsonLd({ n: 1n }), TypeError);
});
