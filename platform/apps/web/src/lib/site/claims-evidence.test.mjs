import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CREDIT_RESULT, CREDIT_ROWS, PORTFOLIO_RESULT, RUNWAY_SOURCE, creditRow, figuresFor, portfolioFigures } from "./claims-evidence.ts";
import { CLAIMS } from "./claims-register.ts";
import { loadPhrases } from "../../../scripts/claims-scan.mjs";

const web = new URL("../../../", import.meta.url);
const platform = new URL("../../", web);
const load = (path) => JSON.parse(readFileSync(new URL(path, platform), "utf8"));
const page = (path) => readFileSync(new URL(path, web), "utf8");
const patterns = new Map(loadPhrases("served").map((p) => [p.id, p.re]));

/** The figure at the row's centre (30 characters of context each side), with a preceding minus kept. */
function figureOf(row) {
  const matches = [...row.text.matchAll(patterns.get(row.phrase))];
  const middle = (m) => Math.abs(m.index + m[0].length / 2 - row.text.length / 2);
  const m = matches.sort((a, b) => middle(a) - middle(b))[0];
  return (row.text[m.index - 1] === "−" && row.phrase === "price" ? "−" : "") + m[0];
}
const unsupported = (rows) => rows.filter((r) => r.evidence !== "none").filter((r) => !figuresFor(r.evidence, load)?.has(figureOf(r)));

test("every evidence-linked row prints a figure its source produces", () => {
  assert.deepEqual(unsupported(CLAIMS).map((r) => `${r.file} "${r.text}"`), []);
  for (const source of [CREDIT_RESULT, PORTFOLIO_RESULT, RUNWAY_SOURCE]) assert.ok(CLAIMS.some((r) => r.evidence === source), source);
});

test("negative: a changed figure or an unknown source is refused", () => {
  const row = CLAIMS.find((r) => r.evidence === PORTFOLIO_RESULT && figureOf(r) === "16.02%");
  assert.equal(unsupported([{ ...row, text: row.text.replace("16.02%", "18.02%") }]).length, 1);
  assert.equal(unsupported([{ ...row, evidence: "README.md" }]).length, 1);
});

test("each Credit Oracle table row matches its own population in the recorded result", () => {
  const text = page("src/app/(public)/resources/methods/credit-oracle/page.tsx").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const result = load(CREDIT_RESULT);
  for (const [label, key] of CREDIT_ROWS) {
    const { loans, predicted, observed } = creditRow(result, key);
    assert.ok(text.includes(`${label} ${loans} ${predicted} ${observed}`), `${label}: ${loans} ${predicted} ${observed}`);
  }
});

test("each Portfolio Optimiser sentence matches its own metric in the recorded result", () => {
  const text = page("src/app/(public)/resources/methods/portfolio-optimiser/page.tsx").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const f = portfolioFigures(load(PORTFOLIO_RESULT));
  for (const sentence of [
    `Mean variance reduction: ${f.reduction}; 95% interval: ${f.lower}–${f.upper}.`,
    `${f.volatility} for the optimiser and ${f.equalWeight} for equal weight.`,
    `Mean maximum asset weight: ${f.maxWeight}; mean one-way turnover per rebalance: ${f.turnover}.`,
  ]) assert.ok(text.includes(sentence), sentence);
});

test("the Dec 2028 difference stays without evidence while its rounding method is undecided (#99, #108)", () => {
  const rows = CLAIMS.filter((r) => figureOf(r) === "−$2,643,026");
  assert.equal(rows.length, 4);
  assert.ok(rows.every((r) => r.evidence === "none"));
  assert.equal(unsupported([{ ...rows[0], evidence: RUNWAY_SOURCE }]).length, 1);
});
