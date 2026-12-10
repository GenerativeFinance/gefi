// Isolated local preview of the proposed field classification display states
// (platform/docs/sensitive-field-metadata.md). No app server, no network: the
// page is built from the real module's output with synthetic SYN-LOANS
// fixtures and loaded with setContent while every request is aborted.
//
//   node --import ./scripts/ts-extension-hook.mjs scripts/sensitive-record-preview-check.mjs
//
// Env: CHROMIUM_EXECUTABLE_PATH, WEB_TEST_EVIDENCE (screenshots; default /tmp/gefi-s05-sensitive-record).
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import {
  encodeFieldClassification,
  proposeFieldClassification,
  readFieldClassification,
} from "../src/lib/m8/sensitive-field-record.ts";

const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-s05-sensitive-record";
mkdirSync(output, { recursive: true });

const v1 = { datasetId: "SYN-LOANS", version: 1, fields: [
  { name: "borrower_ref", type: "string", unit: "id" },
  { name: "postcode", type: "string", unit: "area" },
  { name: "balance", type: "number", unit: "USD" },
] };
const v2 = { datasetId: "SYN-LOANS", version: 2, fields: [
  { name: "borrower_ref", type: "string", unit: "id" },
  { name: "region_code", type: "string", unit: "area" },
  { name: "balance", type: "number", unit: "USD" },
  { name: "opened_at", type: "timestamp", unit: "UTC" },
] };
const v1Text = encodeFieldClassification(await proposeFieldClassification(v1, [
  { name: "borrower_ref", category: "personal_identifier" },
  { name: "postcode", category: "precise_location" },
]));
const malformed = v1Text.replace('"precise_location"', '"secret"');
const cases = [
  ["Older version, nothing stored", v1, undefined, "not_recorded"],
  ["Empty proposal", v1, encodeFieldClassification(await proposeFieldClassification(v1, [])), "none_marked"],
  ["Matching proposal", v1, v1Text, "pending_review"],
  ["v1 record read against v2", v2, v1Text, "other_version"],
  ["v1 record, same number, rewritten schema", { ...v1, fields: v2.fields }, v1Text, "other_version"],
  ["Malformed marking (unknown category)", v1, malformed, "unreadable"],
  ["Not canonical JSON", v1, JSON.stringify(JSON.parse(v1Text), null, 2), "unreadable"],
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const views = [];
let body = "";
for (const [title, version, stored, expected] of cases) {
  const view = await readFieldClassification(version, stored);
  assert.equal(view.state, expected, title);
  views.push(view);
  const id = `case-${views.length}`;
  body += `<section aria-labelledby="${id}" data-state="${view.state}"><h2 id="${id}">${esc(title)} · ${esc(version.datasetId)} v${version.version}</h2>
<p><b>${esc(view.label)}</b></p><p>${esc(view.detail)}</p>`;
  if (view.state === "pending_review")
    body += `<table><caption>Proposed field sensitivity (pending review)</caption><thead><tr><th scope="col">Field</th><th scope="col">Type · unit</th><th scope="col">Category</th></tr></thead><tbody>${
      view.rows.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td>${esc(r.type)} · ${esc(r.unit)}</td><td>${r.category ? esc(r.category.replaceAll("_", " ")) : "Not marked"}</td></tr>`).join("")}</tbody></table>`;
  body += "</section>";
}
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Field classification preview (synthetic)</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;margin:1rem;max-width:60rem}section{border:1px solid #888;padding:.5rem 1rem;margin:.5rem 0;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%}th,td{border:1px solid #aaa;padding:.25rem;text-align:left}</style></head>
<body><main><h1>Field classification display states</h1><p>Synthetic fixtures only. Not an app page; nothing is stored or sent.</p>${body}</main></body></html>`;

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const results = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const requests = [];
    const errors = [];
    await page.route("**/*", (route) => { requests.push(route.request().url()); return route.abort(); });
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setContent(html);
    const region = (n) => page.getByRole("region", { name: new RegExp(n) });
    // Older version: absent is not "none marked".
    const older = region("Older version, nothing stored");
    await older.getByText("Sensitive fields: not recorded", { exact: true }).waitFor();
    await older.getByText(/does not mean that no field is sensitive/).waitFor();
    assert.equal(await older.getByText(/none marked/i).count(), 0);
    // Wrong version: no rows, names the version the record belongs to.
    const wrong = region("v1 record read against v2");
    await wrong.getByText("Sensitive fields: not recorded for this version", { exact: true }).waitFor();
    await wrong.getByText(/belongs to SYN-LOANS v1\. Markings do not carry forward; SYN-LOANS v2 needs its own proposal/).waitFor();
    assert.equal(await wrong.getByRole("table").count(), 0);
    await region("same number, rewritten schema").getByText(/with a different schema/).waitFor();
    // Malformed marking and non-canonical text fail closed.
    for (const name of ["Malformed marking", "Not canonical JSON"]) {
      const r = region(name);
      await r.getByText("Sensitive fields: record unreadable", { exact: true }).waitFor();
      assert.equal(await r.getByRole("table").count(), 0, name);
      assert.equal(await r.getByText(/precise location|personal identifier/i).count(), 0, name);
    }
    // Matching proposal: rows with header cells in schema order.
    const match = region("Matching proposal");
    const rowHeads = await match.getByRole("rowheader").allInnerTexts();
    assert.deepEqual(rowHeads, ["borrower_ref", "postcode", "balance"]);
    await match.getByRole("row", { name: /balance .* Not marked/ }).waitFor();
    assert.equal(await page.getByRole("region").count(), cases.length);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no horizontal overflow at ${width}`);
    assert.deepEqual(requests, [], "preview makes no requests");
    assert.deepEqual(errors, []);
    await page.screenshot({ path: `${output}/sensitive-record-${width}.png`, fullPage: true });
    results.push(width);
    await page.close();
  }
} finally {
  await browser.close();
}
writeFileSync(`${output}/sensitive-record-preview.json`, JSON.stringify({ widths: results, states: views.map((v) => v.state) }, null, 2));
console.log(JSON.stringify({ widths: results, cases: cases.length, states: views.map((v) => v.state), requests: 0, evidence: output }));
