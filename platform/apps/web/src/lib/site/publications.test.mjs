import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { guidePassages } from "./model-guides.ts";
import { guideEntry } from "./model-guide-index.ts";
import { searchGuides } from "./guide-search.ts";
import { figureText, withFigures } from "./publication-figures.ts";
import { STUDIES, findStudy, publicationPassages, publishedRevision, readRegistry, revisionContent, standing, studiesFor } from "./publications.ts";

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const real = load("publications.json"), drill = load("publications-drill.json"), rehearsed = readRegistry(drill);
const digest = (row) => createHash("sha256").update(revisionContent(row)).digest("hex");
const changed = (change) => { const copy = structuredClone(drill); change(copy.studies); return () => readRegistry(copy); };

test("nothing is published without a reviewer, so the first study is a draft that nothing links to", () => {
  assert.deepEqual(STUDIES.map((study) => [study.id, publishedRevision(study), standing(study, 1)]), [["simple-runway-shortfall", null, "draft"]]);
  assert.deepEqual(publicationPassages(), []);
  assert.deepEqual(studiesFor("runway-1_0_0"), []);
  const copy = structuredClone(real), row = copy.studies[0].revisions[0];
  copy.studies[0].events = [{ kind: "published", revision: 1, on: "2026-12-24", by: "x", contentSha256: digest(row) }];
  assert.throws(() => readRegistry(copy), /published_without_review_record/);
});

test("every revision reads its figures from its pinned source and names a version that has a guide", () => {
  for (const { revisions } of [...STUDIES, ...rehearsed]) for (const row of revisions) {
    const bytes = readFileSync(new URL(`../../../../../${row.source.file}`, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), row.source.sha256);
    assert.equal(JSON.parse(bytes).sourceRevision, row.codeRevision);
    for (const figure of row.figures) assert.ok(figureText(row, figure.id));
    for (const text of row.findings) assert.doesNotMatch(withFigures(row, text), /[{}]/);
    assert.equal(guideEntry(row.model.versionId)?.catalogueId, row.model.catalogueId);
  }
});

test("a published edition cannot be edited without the digest changing", () => {
  for (const study of [...STUDIES, ...rehearsed]) for (const event of study.events)
    if (event.kind !== "withdrawn") assert.equal(digest(study.revisions[event.revision - 1]), event.contentSha256, `${study.id} r${event.revision} was edited after publication: add a revision and a corrected event`);
});

test("editorial rules refuse a broken record", () => {
  assert.throws(changed(([a]) => { a.revisions[0].findings = ["It was 42 months."]; }), /number_without_figure/);
  assert.throws(changed(([a]) => { a.revisions[0].findings = ["It was {nothing}."]; }), /figure_unknown/);
  assert.throws(changed(([a]) => { a.revisions[1].reviewer = a.revisions[1].author; }), /review_not_valid/);
  assert.throws(changed(([a]) => { a.revisions[1].reviewedOn = "2026-12-20"; }), /review_not_valid/);
  assert.throws(changed(([a]) => { a.events.reverse(); }), /event_order|event_revision/);
  assert.throws(changed(([, b]) => { b.events.push({ ...b.events[0], on: "2026-12-20" }); }), /withdrawal_out_of_place|event_revision/);
  assert.throws(changed(([a, b]) => { b.id = a.id; }), /publication_id_repeated/);
  assert.throws(changed(([a]) => { a.events.pop(); a.revisions.push({ ...a.revisions[1], revision: 3 }); }), /more_than_one_draft/);
});

test("the drill: a correction and a withdrawal reach every edition, the guide and the search", () => {
  const corrected = findStudy("drill-corrected", rehearsed), withdrawn = findStudy("drill-withdrawn", rehearsed), draft = findStudy("drill-draft", rehearsed);
  assert.deepEqual([standing(corrected, 1), standing(corrected, 2), standing(withdrawn, 1), standing(draft, 1)], ["corrected", "current", "withdrawn", "draft"]);
  // The guide keeps a withdrawn study, with its status, for readers who met it before. It never shows the draft.
  assert.deepEqual(studiesFor("runway-1_0_0", rehearsed).map((study) => study.id), ["drill-corrected", "drill-withdrawn"]);
  const passages = [...publicationPassages(rehearsed), ...guidePassages()];
  assert.deepEqual(passages.filter((hit) => hit.title.startsWith("Study")).map((hit) => hit.href), ["/publications/drill-corrected"]);
  assert.doesNotMatch(JSON.stringify(passages), /withdrawn|secretdraftword|drill-draft/i);
  assert.match(passages[0].where, /corrected, revision 2/);
  assert.deepEqual(searchGuides("secretdraftword", passages), []);
});

test("cash turns negative, and other words for it, finds the study and the guide", () => {
  const passages = [...publicationPassages(rehearsed), ...guidePassages()];
  for (const query of ["cash turns negative", "when did cash first turn negative", "cash runs out", "cash shortfall", "first shortfall"]) {
    const hits = searchGuides(query, passages).map((hit) => hit.href);
    assert.ok(hits.includes("/publications/drill-corrected"), query);
    assert.ok(hits.some((href) => href.startsWith("/resources/model-guides/runway-1-0-0#outputs")), query);
  }
});
