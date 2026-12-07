import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { RESOURCE_GUIDES, findResourceGuide, searchResourceGuides } from "./resource-guides.ts";

const web = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path) => readFileSync(new URL(path, `file://${web}/`), "utf8");

test("published guides have unique canonical slugs and substantive sourced articles", () => {
  assert.equal(RESOURCE_GUIDES.length, 5);
  assert.equal(new Set(RESOURCE_GUIDES.map((g) => g.slug)).size, RESOURCE_GUIDES.length);
  for (const guide of RESOURCE_GUIDES) {
    assert.match(guide.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(guide.description.length > 50, guide.slug);
    assert.ok(guide.appliesTo.length > 25, guide.slug);
    assert.ok(guide.sections.length >= 4, guide.slug);
    assert.ok(guide.sections.some((s) => s.bullets || s.example), guide.slug);
    assert.ok(guide.sections.every((s) => s.heading && (s.paragraphs?.length || s.bullets?.length)), guide.slug);
    assert.ok(guide.sources.length >= 1, guide.slug);
    assert.ok(guide.sources.every((s) => s.name && /^https:\/\//.test(s.url)), guide.slug);
    assert.ok(guide.related.length >= 1 && guide.related.every((r) => r.href.startsWith("/")), guide.slug);
    assert.equal(findResourceGuide(guide.slug), guide);
  }
});

test("guide search is case-insensitive and searches article content", () => {
  assert.equal(searchResourceGuides("").length, 5);
  assert.deepEqual(searchResourceGuides("out of time").map((g) => g.slug), ["out-of-time-validation"]);
  assert.ok(searchResourceGuides("proof").some((g) => g.slug === "result-evidence-checklist"));
  assert.deepEqual(searchResourceGuides("no-such-financial-guide"), []);
});

test("public route and index provide working discoverability without announcing new executable models", () => {
  const index = read("src/app/(public)/resources/page.tsx");
  const route = read("src/app/(public)/resources/guides/[slug]/page.tsx");
  const search = read("src/components/m8/learning-library.tsx");
  assert.match(index, /RESOURCE_GUIDES\.map/);
  assert.match(route, /generateStaticParams/);
  assert.match(route, /findResourceGuide/);
  assert.match(route, /notFound\(\)/);
  assert.match(search, /searchResourceGuides\(query\)/);
  assert.match(index, /model availability|Model availability/i);
  assert.doesNotMatch(index, /Guide · in preparation/);
});

test("worked runway comparison delta is scenario minus baseline", () => {
  const baseline = 1196313, downside = -1446713;
  assert.equal(downside - baseline, -2643026);
  const comparison = findResourceGuide("scenario-comparisons");
  assert.ok(comparison.sections.some((s) => s.example?.includes("−2,643,026")));
});
