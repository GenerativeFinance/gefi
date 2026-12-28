import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import raw from "./data-source-register-observed.json" with { type: "json" };
import { buildRegisterView, OUTPUT, serializeRegisterView } from "../../../scripts/data-source-register-view.mjs";
import { REGISTER_UNAVAILABLE_ACTIONS, decodeDataSourceRegister, readDataSourceRegister, registerDay } from "./data-source-register-view.ts";

const PLATFORM = new URL("../../../../../", import.meta.url);
const sha = (value) => createHash("sha256").update(value).digest("hex");
const REGENERATE =
  "The committed register view no longer matches platform/data-sources/. A register entry or its schema changed. " +
  "Review what /data/rights will now say, then regenerate from platform/apps/web with: " +
  "node --import ./scripts/ts-extension-hook.mjs scripts/data-source-register-view.mjs";
const changed = (change) => { const copy = structuredClone(raw); change(copy); return copy; };
const entryOf = (report, id) => report.entries.find((entry) => entry.id === id);

test("the committed view is exactly what the register files give today", async () => {
  const rebuilt = serializeRegisterView(await buildRegisterView());
  assert.equal(readFileSync(OUTPUT, "utf8"), rebuilt, REGENERATE);
});

test("each row names its register file and that file's digest", () => {
  for (const { path, sha256 } of [raw.schema, ...raw.entries.map((entry) => entry.file)]) {
    assert.equal(sha(readFileSync(new URL(path, PLATFORM))), sha256, `${path}. ${REGENERATE}`);
  }
  assert.equal(raw.gitRevision, undefined, "no git revision: it would change on every commit");
});

test("the generator validates through the register schema and refuses a bad entry", async () => {
  const dir = mkdtempSync(join(tmpdir(), "register-view-"));
  try {
    cpSync(new URL("data-sources/", PLATFORM), dir, { recursive: true });
    assert.equal(serializeRegisterView(await buildRegisterView(pathToFileURL(dir + "/"))), readFileSync(OUTPUT, "utf8"), "an unchanged copy gives the same view");
    const file = join(dir, "ecb-yield-curve-aaa-svensson.json");
    const entry = JSON.parse(readFileSync(file, "utf8"));
    // A public source that lists a use without an approved legal review is not a valid register entry.
    writeFileSync(file, JSON.stringify({ ...entry, permittedUses: ["evaluation"], permittedOutputs: ["aggregate_metrics"], usesBasis: "legal_review" }));
    await assert.rejects(buildRegisterView(pathToFileURL(dir + "/")), /approved legal review/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("six sources are read, none reviewed, every owner decision answered, none withdrawn", () => {
  const view = decodeDataSourceRegister(raw);
  assert.deepEqual(view.rows.map((row) => row.id), [
    "ecb-yield-curve-aaa-svensson", "eng28-synthetic-cashflow-generator", "noaa-marinecadastre-ais",
    "operator-cash-fixture", "tenant-supplied", "usda-fgis-grain-inspections",
  ]);
  assert.deepEqual(view.summary, { total: 6, notReviewed: 6, permitNothing: 3, unanswered: 0 });
  for (const row of view.rows) {
    assert.equal(row.review, "Not reviewed");
    assert.equal(row.decision, "Owner decision: recorded as answered");
    assert.equal(row.decisionIssue, 1257);
    assert.equal(row.withdrawal, "Not withdrawn");
    assert.equal(row.redistribution, "Redistribution not allowed");
    assert.equal(row.anchor, "source-" + row.id);
  }
});

test("the name and terms of a repository source read without file names, and the recorded reference is kept word for word", () => {
  const { rows } = decodeDataSourceRegister(raw);
  const terms = Object.fromEntries(rows.map((row) => [row.id, row.terms]));
  assert.equal(rows.find((row) => row.id === "operator-cash-fixture").name, "Operator cash fixture");
  assert.equal(terms["eng28-synthetic-cashflow-generator"].reference, "Repository-authored generator; GeFi proprietary licence.");
  assert.equal(terms["operator-cash-fixture"].reference, "Repository-authored fictional figures; GeFi proprietary licence.");
  assert.equal(terms["tenant-supplied"].reference, terms["tenant-supplied"].recordedReference);
  for (const entry of raw.entries) assert.equal(terms[entry.id].recordedReference, entry.terms.reference);
});

test("a public source that is not reviewed reads 'Permits nothing'", () => {
  const view = decodeDataSourceRegister(raw);
  const publicRows = view.rows.filter((row) => row.kind === "public");
  assert.equal(publicRows.length, 3);
  for (const row of publicRows) {
    assert.equal(row.permits.headline, "Permits nothing");
    assert.match(row.permits.basis, /until a legal review is recorded as approved/);
    assert.deepEqual([row.permits.uses, row.permits.outputs], [[], []]);
    assert.match(row.terms.url, /^https:\/\//);
    assert.equal(row.terms.reference, null);
  }
  // Seeded: a public, unreviewed entry with any other name still reads the same.
  const seeded = decodeDataSourceRegister(changed((report) => {
    const entry = entryOf(report, "noaa-marinecadastre-ais");
    entry.id = "seeded-public-source"; entry.name = "Seeded public source"; entry.file.path = "data-sources/seeded-public-source.json";
  }));
  assert.equal(seeded.rows.find((row) => row.id === "seeded-public-source").permits.headline, "Permits nothing");
});

test("'Permits nothing' is not said of the repository's own or tenant-supplied entries", () => {
  const rows = Object.fromEntries(decodeDataSourceRegister(raw).rows.map((row) => [row.id, row]));
  for (const id of ["eng28-synthetic-cashflow-generator", "operator-cash-fixture"]) {
    assert.equal(rows[id].permits.basis, "Written by this repository, synthetic; not a legal review.");
    assert.notEqual(rows[id].permits.headline, "Permits nothing");
    assert.equal(rows[id].terms.url, null);
  }
  assert.deepEqual(rows["eng28-synthetic-cashflow-generator"].permits.uses, ["Training", "Evaluation"]);
  assert.deepEqual(rows["operator-cash-fixture"].permits.outputs, ["Derived artifact", "Aggregate metrics"]);
  assert.equal(rows["tenant-supplied"].permits.basis, "Upper limit; each dataset's own policy grants within it; not a customer agreement.");
  assert.deepEqual(rows["tenant-supplied"].permits.outputs, ["Derived artifact", "Aggregate metrics", "Commitment"]);
});

test("an extra or a missing key is refused, and the page shows nothing", () => {
  const cases = [
    changed((report) => { report.gitRevision = "0".repeat(40); }),
    changed((report) => { report.entries[0].licensed = true; }),
    changed((report) => { report.entries[0].terms.text = "copied terms"; }),
    changed((report) => { delete report.entries[0].legalReview; }),
    changed((report) => { delete report.entries[0].decision.status; }),
    changed((report) => { delete report.schema; }),
    changed((report) => { report.entries = []; }),
    changed((report) => { report.schemaVersion = "gefi.data-source-register-view.v2"; }),
  ];
  for (const report of cases) {
    assert.throws(() => decodeDataSourceRegister(report));
    const read = readDataSourceRegister(report);
    assert.equal(read.kind, "unavailable");
    assert.match(read.message, /no source is listed/);
    assert.equal(read.view, undefined);
  }
  assert.equal(readDataSourceRegister().kind, "available");
});

test("a view that shows more than an entry may is refused", () => {
  const ecb = (report) => entryOf(report, "ecb-yield-curve-aaa-svensson");
  const refused = [
    [(report) => { Object.assign(ecb(report), { permittedUses: ["evaluation"], permittedOutputs: ["aggregate_metrics"], usesBasis: "legal_review" }); }, /without an approved legal review/],
    [(report) => { ecb(report).legalReview.status = "approved"; }, /legal review status, reference and date/],
    [(report) => { ecb(report).usesBasis = "legal_review"; }, /basis and the listed rights/],
    [(report) => { ecb(report).terms.textSha256Missing = null; }, /terms text digest/],
    [(report) => { ecb(report).terms.url = null; }, /no terms page or reference/],
    [(report) => { ecb(report).file.path = "data-sources/another.json"; }, /not the one named after the source/],
    [(report) => { entryOf(report, "tenant-supplied").permittedOutputs.push("raw_records"); }, /redistribution/],
    [(report) => { entryOf(report, "operator-cash-fixture").usesBasis = "tenant_policy"; }, /another basis/],
    [(report) => { report.entries.push(structuredClone(report.entries[0])); }, /appears twice/],
  ];
  for (const [change, why] of refused) assert.throws(() => decodeDataSourceRegister(changed(change)), why);
  assert.throws(() => decodeDataSourceRegister(changed((report) => { ecb(report).terms.url = "http://example.invalid/terms"; })));
});

test("a recorded review, answer or withdrawal is reported as recorded, not as a claim of this page", () => {
  const view = decodeDataSourceRegister(changed((report) => {
    const entry = entryOf(report, "usda-fgis-grain-inspections");
    entry.legalReview = { status: "refused", reference: "decision-register row 9", reviewedAt: "2027-02-03" };
    entry.decision.status = "default_applied_not_decided";
    entry.withdrawnAt = "2027-02-04T00:00:00Z";
  }));
  const row = view.rows.find((item) => item.id === "usda-fgis-grain-inspections");
  assert.equal(row.review, "Recorded as refused on 3 Feb 2027 (decision-register row 9)");
  assert.equal(row.decision, "Owner decision: default applied, not decided");
  assert.equal(row.withdrawal, "Withdrawal recorded for 2027-02-04T00:00:00Z");
  assert.deepEqual([row.permits.headline, row.permits.basis], ["Permits nothing", "The legal review is recorded as refused."]);
  assert.deepEqual(view.summary, { total: 6, notReviewed: 5, permitNothing: 3, unanswered: 1 });
});

test("dates read as written and no control is offered", () => {
  assert.equal(registerDay("2026-12-14"), "14 Dec 2026");
  assert.equal(decodeDataSourceRegister(raw).rows[0].terms.date, "14 Dec 2026");
  assert.ok(REGISTER_UNAVAILABLE_ACTIONS.length >= 3);
  for (const item of REGISTER_UNAVAILABLE_ACTIONS) assert.ok(item.reason.length > 10);
  const component = readFileSync(new URL("../../components/m8/data-source-register-view.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(component, /<button|<form|<input|<Form|onClick|"use client"/);
});
