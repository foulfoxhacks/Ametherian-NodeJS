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
