import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { USE_CASES, USE_CASE_GROUPS, findUseCase } from "./use-cases.ts";
import { findEntry } from "./inventory.ts";
import { publicPageMetadata } from "./public-metadata.ts";

const webDir = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path) => readFileSync(webDir + path, "utf8");

test("each use case has a unique canonical route, category and decision context", () => {
  assert.equal(new Set(USE_CASES.map((c) => c.slug)).size, USE_CASES.length);
  for (const item of USE_CASES) {
    assert.match(item.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(findUseCase(item.slug), item);
    assert.ok(USE_CASE_GROUPS.some((g) => g.label === item.category));
    assert.equal(publicPageMetadata("/use-cases/" + item.slug, { title: item.title }).alternates.canonical,
      "https://gefi.io/use-cases/" + item.slug);
    for (const prop of ["inputs", "outcomes", "steps", "limitations", "modelSlugs"])
      assert.ok(item[prop].length >= 1, item.slug + " missing " + prop);
    assert.ok(item.summary.length >= 60, item.slug + " needs a substantive summary");
    assert.ok(item.question.endsWith("?"));
  }
});

test("each model link resolves to a real public model; only runway points to a runnable model", () => {
  for (const item of USE_CASES) {
    assert.equal(new Set(item.modelSlugs).size, item.modelSlugs.length, item.slug);
    for (const slug of item.modelSlugs)
      assert.ok(findEntry(slug), item.slug + " links to unknown model " + slug);
  }
  assert.deepEqual(USE_CASES.filter((c) => c.modelSlugs.some((slug) => findEntry(slug)?.availability === "run"))
    .map((c) => c.slug), ["forecast-cash-runway"]);
});

test("navigation links to the directory while keeping the existing runnable route", () => {
  assert.match(read("src/components/site/site-header.tsx"), /href: "\/use-cases", label: "Use cases"/);
  assert.match(read("src/components/site/site-footer.tsx"), /href="\/use-cases">Use cases/);
  assert.match(read("src/app/(public)/use-cases/forecast-cash-runway/page.tsx"), /href="\/explore\/models\/cash-flow-runway#try"/);
});
