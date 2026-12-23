import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MODEL_DISPLAY_LABELS, STATUS_MAPPINGS } from "@gefi/schemas";
import { compare, loadPhrases, PHRASES_PATH, scanServed, scanText } from "../../../scripts/claims-scan.mjs";
import { CLAIM_EXCLUSIONS, CLAIMS, NO_EVIDENCE_PINNED, noEvidenceCount } from "./claims-register.ts";

// #1290: one phrase list, one register, and a check that fails on anything new.
const web = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const platform = join(web, "../..");
const { phrases: ALL } = JSON.parse(readFileSync(PHRASES_PATH, "utf8"));

test("every phrase and unless pattern compiles under JavaScript RegExp, with a documented shape", () => {
  const ids = new Set();
  for (const p of ALL) {
    assert.ok(/^[a-z0-9-]+$/.test(p.id) && !ids.has(p.id), `id ${p.id}`);
    ids.add(p.id);
    assert.ok(["served", "design", "both"].includes(p.scope), `${p.id} scope`);
    assert.ok(["", "i"].includes(p.flags), `${p.id} flags`);
    assert.ok(p.category && p.reason, `${p.id} category and reason`);
    new RegExp(p.pattern, p.flags);
    if (p.unless) new RegExp(p.unless, p.flags);
    for (const src of [p.pattern, p.unless ?? ""]) assert.doesNotMatch(src, /\(\?<[=!]|\(\?<[a-z]|\\p\{/i, `${p.id}: look-behind, named group or \\p{} breaks Python re`);
  }
});

test("the list carries every PDF category, the must-not-show list and the #1288 sweep tokens", () => {
  const categories = new Set(ALL.map((p) => p.category));
  for (const c of ["certification", "sla-uptime", "user-count", "performance", "differential-privacy", "perimeter", "audit", "real-time-live", "price", "must-not-show", "figure", "production"]) {
    assert.ok(categories.has(c), c);
  }
  const served = loadPhrases("served");
  const flagged = (text) => scanText(text, "x.json", served).map((h) => h.phrase);
  for (const token of ["12%", "$40", "40 ms", "99.9% uptime", "SOC 2", "ISO 27001", "certified", "live", "real-time", "verified", "federated", "production", "GA"]) {
    assert.notDeepEqual(flagged(`It is ${token} today.`), [], token);
  }
});

// Equivalent coverage for the guards kept unchanged: catalogue-claims.test.mjs (#1208) and market-leads.test.mjs (#1190).
test("each existing catalogue and market claim check has an equivalent entry", () => {
  const served = loadPhrases("served");
  const flagged = (text) => scanText(text, "x.json", served).map((h) => h.phrase);
  const retired = {
    "Scores claim photos, benchmarked against a federated insurer network.": "federation",
    "an out-of-sample chart that separates training fit from live performance.": "live",
    "a repricing-gap table and live behavioural-assumption toggles.": "live",
    "Real-time nowcast of US, UK, and EU GDP from high-frequency alternative data.": "realtime",
    "Nowcast GDP from high-frequency alternative data.": "alt-data-input",
    "Live cash and burn projecting a runway date.": "live",
    "redrawing live against exit value": "live",
    "a live-adjustable stress slider": "live-adjustable",
    "a live equity curve and live spread": "live",
    "benchmarked against federated crowding": "federation",
    "with a federated consensus score": "federation",
    "backtested over historical tick data": "historical-tick",
  };
  for (const [text, id] of Object.entries(retired)) assert.ok(flagged(text).includes(id), `${id}: ${text}`);
  for (const bounded of [
    "A federated PME benchmark is proposed but unavailable: no federated network exists.",
    "Its studies so far use synthetic markets, not live or historical prices.",
    "No live trading record exists.",
    "no real-time or alternative-data feed is connected.",
  ]) assert.deepEqual(flagged(bounded), [], bounded);
  for (const file of ["catalogue-claims.test.mjs", "market-leads.test.mjs"]) assert.ok(existsSync(join(web, "src/lib/site", file)), `${file} is kept`);
});

test("the register holds every current served-page match, and no stale text", () => {
  const { unregistered, stale } = compare(scanServed({ exclusions: CLAIM_EXCLUSIONS }), CLAIMS);
  const show = (rows) => rows.map((r) => `${r.file} [${r.phrase}] "${r.text}"`);
  assert.deepEqual(show(unregistered), [], "unregistered claim; add a row (node scripts/claims-scan.mjs --add-new) and give it evidence, owner and status");
  assert.deepEqual(show(stale), [], "a registered text is gone; remove or update its row");
});

test("the number of no-evidence exceptions does not rise", () => {
  assert.ok(noEvidenceCount() <= NO_EVIDENCE_PINNED, `${noEvidenceCount()} rows have evidence "none"; the pin is ${NO_EVIDENCE_PINNED}`);
});

test("every row names evidence, owner, a #1289 display status and a known phrase", () => {
  const labels = new Set([...STATUS_MAPPINGS.map((m) => m.label), ...MODEL_DISPLAY_LABELS]);
  const ids = new Set(ALL.map((p) => p.id));
  for (const r of CLAIMS) {
    const where = `${r.file} [${r.phrase}] "${r.text}"`;
    assert.ok(ids.has(r.phrase), `${where}: unknown phrase`);
    assert.ok(labels.has(r.status), `${where}: status ${r.status} is not a #1289 display label`);
    assert.ok(r.owner && Number.isInteger(r.issue) && r.count >= 1, where);
    assert.ok(r.evidence === "none" || /^https:\/\//.test(r.evidence) || existsSync(join(platform, r.evidence)), `${where}: evidence ${r.evidence}`);
  }
});

test("exclusions name an open lead PR and a line that still exists", () => {
  const leads = readFileSync(join(web, "src/lib/site/model-leads.json"), "utf8");
  for (const x of CLAIM_EXCLUSIONS) {
    assert.equal(x.file, "src/lib/site/model-leads.json", "only lead rewrites in open PRs are excluded");
    assert.ok([789].includes(x.pr), `PR #${x.pr} is listed in #1290 as a model-leads.json writer still open on 14 Dec 2026`);
    assert.ok(leads.includes(x.lineIncludes), `${x.lineIncludes} no longer in model-leads.json; remove the exclusion`);
  }
});

test("negative: a new uptime line on a public page fails with the phrase named", () => {
  const page = "src/app/(public)/privacy/page.tsx";
  const text = `${readFileSync(join(web, page), "utf8")}\n<p>GeFi runs at 99.9% uptime.</p>\n`;
  const { unregistered } = compare(scanServed({ exclusions: CLAIM_EXCLUSIONS, files: { [page]: text } }), CLAIMS);
  const phrases = unregistered.map((r) => r.phrase).sort();
  assert.deepEqual(phrases, ["percentage", "sla-uptime"]);
  assert.ok(unregistered.every((r) => r.text.includes("99.9% uptime")));
});
