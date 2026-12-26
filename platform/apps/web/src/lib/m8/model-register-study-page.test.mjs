// #1549: a model's register record links to the page on this site that reads its registered study, where one exists.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { MODEL_EVIDENCE_REGISTER } from "../site/model-evidence.ts";
import { STUDY_PAGES, STUDY_SUMMARIES, registerRecordFor, studyPageFor } from "./model-register-record.ts";
import { rankingBacktest } from "./retained-ranking-backtest.ts";

const web = new URL("../../../", import.meta.url);
const studies = MODEL_EVIDENCE_REGISTER.models.flatMap((model) => model.registeredStudies.map((study) => ({ slug: model.slug, ...study })));

test("every study page is a route that exists and a study the register holds", () => {
  for (const [studyId, href] of Object.entries(STUDY_PAGES)) {
    assert.match(href, /^\/evaluation\/[a-z-]+$/);
    assert.ok(existsSync(new URL(`src/app/(workspace)${href}/page.tsx`, web)), `${href} has a page`);
    assert.equal(studies.filter((study) => study.studyId === studyId).length, 1, `${studyId} is registered once`);
  }
});

test("the ranking backtest page reads the exact study the GF-M67 record names", () => {
  const study = studies.find((item) => item.studyId === "gfm67-ranking-walk-forward");
  assert.equal(STUDY_PAGES[study.studyId], "/evaluation/ranking-backtest");
  assert.equal(study.experimentId, rankingBacktest.experiment);
  assert.equal(study.protocolSha256, rankingBacktest.protocolSha256);
  assert.equal(rankingBacktest.protocol, `${study.studyId}-v1`);
  const record = registerRecordFor(study.slug);
  assert.equal(record.evidence.experimentId, rankingBacktest.model);
  const linked = record.evidence.items.map((item) => studyPageFor(item)).filter(Boolean);
  assert.deepEqual(linked, [{ studyId: "gfm67-ranking-walk-forward", href: "/evaluation/ranking-backtest" }]);
});

test("the record quotes the study's own figures and keeps its limit", () => {
  assert.deepEqual(Object.keys(STUDY_SUMMARIES), Object.keys(STUDY_PAGES));
  assert.equal(STUDY_SUMMARIES["gfm67-ranking-walk-forward"],
    "12 of 12 windows scored on 40 synthetic firms. Paired net advantage 116.9 bp, 95% interval 20.0 to 234.2 bp. Market performance was unmeasured.");
});

test("no other record gets a study link, and only registered studies can have one", () => {
  const linked = MODEL_EVIDENCE_REGISTER.models.flatMap((model) =>
    registerRecordFor(model.slug).evidence.items.filter((item) => studyPageFor(item)).map((item) => `${model.slug}:${item.id}`));
  assert.deepEqual(linked, ["multifactor-ranking-engine:gfm67-ranking-walk-forward · GF-M67-WF"]);
  assert.equal(studyPageFor({ kind: "reference_study", id: "gfm67-ranking-walk-forward" }), null);
  assert.equal(studyPageFor({ kind: "experiment", id: "gfm67-ranking-walk-forward · protocol v1" }), null);
  for (const id of ["__proto__", "constructor · X", "gfm67-ranking-walk-forward-v2 · GF-M67-WF", ""]) assert.equal(studyPageFor({ kind: "registered_study", id }), null, id);
});

test("the record prints the link as a 44 px target whose name starts with its visible words", () => {
  const part = readFileSync(new URL("src/components/m8/model-register-record.tsx", web), "utf8");
  assert.match(part, /<Link href=\{study\.href\} style=\{TARGET\} aria-label=\{`Open study \$\{study\.studyId\} on this site`\} data-study-page>Open study<\/Link>/);
  assert.match(part, /const TARGET = \{ display: "inline-flex", alignItems: "center", minHeight: 44 \}/);
});
