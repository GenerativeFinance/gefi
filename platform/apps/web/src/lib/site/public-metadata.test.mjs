import assert from "node:assert/strict";
import { test } from "node:test";
import { publicPageMetadata } from "./public-metadata.ts";
import { INVENTORY, findEntry } from "./inventory.ts";

test("public and social identities use the production origin and retain the page meaning", () => {
  const page = Object.freeze({ title: "Research specification", description: "Not runnable" });
  const metadata = publicPageMetadata("/explore/models", page);
  assert.equal(metadata.alternates.canonical, "https://gefi.io/explore/models");
  assert.equal(metadata.openGraph.url, metadata.alternates.canonical);
  assert.equal(metadata.metadataBase.origin, "https://gefi.io");
  assert.equal(metadata.title, page.title);
  assert.equal(metadata.description, page.description);
  assert.equal(metadata.openGraph.description, page.description);
  assert.deepEqual(page, { title: "Research specification", description: "Not runnable" });
});

test("rejects hosts, private query values, fragments and path normalization tricks", () => {
  for (const path of ["https://preview.example/a", "//preview.example/a", "/contact?email=person@example.test", "/privacy#terms", "/a/../contact", "/a/%2e%2e/contact", "/a\\contact", "/contact/", "", "/Contact", "/a\n"]) {
    assert.throws(() => publicPageMetadata(path, { title: "Page" }), /canonical pathname/, path);
  }
});

test("canonicalizes all current public template families without query parameters", () => {
  for (const path of ["/", "/explore/models", "/explore/models/cash-flow-runway", "/use-cases/forecast-cash-runway", "/privacy", "/resources", "/resources/methods/runway-calculation", "/pricing", "/about", "/contact", "/legal"]) {
    assert.equal(publicPageMetadata(path, { title: "Page" }).alternates.canonical, `https://gefi.io${path}`);
  }
});

test("every catalogue identity has a supported canonical path, including aliases", () => {
  for (const entry of INVENTORY) {
    const found = findEntry(entry.sourceSlug);
    assert.equal(found.slug, entry.slug);
    const url = publicPageMetadata(`/explore/models/${found.slug}`, { title: entry.name }).alternates.canonical;
    assert.equal(url, `https://gefi.io/explore/models/${entry.slug}`);
  }
  assert.equal(findEntry("does-not-exist"), undefined);
});

test("omitted descriptions remain unavailable rather than fabricated", () => {
  const metadata = publicPageMetadata("/about", { title: "About" });
  assert.equal(metadata.description, undefined);
  assert.equal(metadata.openGraph.description, undefined);
});
