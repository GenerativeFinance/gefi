// The browser's check of a report's saved files (#1551): made by the owner's own rules, then changed in every way a file can be.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderPackage } from "@gefi/schemas/domain/reviewed-reports";
import { checkFiles, savedName, setDigest } from "./report-files.ts";

const projection = (label = "REVIEWED") => ({ label, blocked: [], definition: { id: "r1", templateRevision: "t1", institutionId: "i1", audience: "board", entityId: "e1", periodFrom: "2026-01-01", periodTo: "2026-06-30", cutoff: "2026-01-05T00:00:00Z", currency: "USD", minorDigits: 2, sections: [{ id: "s1", title: "Cash", figureIds: ["opening"], showTotal: false }] },
  sections: [{ id: "s1", title: "Cash", rows: [{ figureId: "opening", label: "Opening cash", minor: "1000000", omission: null, sourceField: "f", formula: "stored value", runDigest: "a".repeat(64), caveats: [] }], withheld: 0, total: null, totalStatus: "not_shown" }] });
const made = await renderPackage(projection()), swap = (path, bytes) => made.files.map(file => file.path === path ? { path, bytes } : file), text = value => new TextEncoder().encode(value);
const problems = async (files, digest = made.manifestDigest) => { const result = await checkFiles(files, digest); assert.equal(result.ok, false); return result.problems; };

test("unchanged files are accepted, and say what they are", async () => {
  assert.equal(await setDigest(made.files), made.manifestDigest);
  assert.deepEqual(await checkFiles(made.files, ` ${made.manifestDigest.toUpperCase()} `), { ok: true, reviewed: true, audience: "board", from: "2026-01-01", to: "2026-06-30", copy: false });
  const draft = await renderPackage(projection("DRAFT"), "someone");
  assert.deepEqual([(await checkFiles(draft.files, draft.manifestDigest)).reviewed, (await checkFiles(draft.files, draft.manifestDigest)).copy], [false, true]);
});

test("a changed, missing, extra or foreign file is named in words", async () => {
  for (const { path } of made.files.filter(file => file.path !== "manifest.json")) {
    assert.deepEqual(await problems(swap(path, text("x"))), [`This file was changed: ${path}.`]);
    assert.deepEqual(await problems(made.files.filter(file => file.path !== path)), [`This file is missing: ${path}.`]);
  }
  assert.match((await problems(swap("manifest.json", text("{}"))))[0], /^manifest\.json was changed/);
  assert.match((await problems(made.files, "0".repeat(64)))[0], /another report or version/);
  assert.match((await problems(made.files.slice(0, 3)))[0], /^manifest\.json is missing/);
  assert.deepEqual(await problems([...made.files, { path: "extra.txt", bytes: text("") }]), ["This file does not belong to the report: extra.txt."]);
  assert.match((await problems([...made.files, made.files[0]]))[0], /chosen twice/);
  const other = [{ path: "manifest.json", bytes: text("not json") }];
  assert.deepEqual(await problems(other, await setDigest(other)), ["These are not the files of a GeFi report."]);
});

test("a name that the browser numbered is read as the original name", () => {
  for (const name of ["report (1).html", "report(12).html", "report.html", "not-released-report.html", "not-released-report (1).html"]) assert.equal(savedName(name), "report.html");
  assert.equal(savedName("notes (draft).txt"), "notes (draft).txt");
});
