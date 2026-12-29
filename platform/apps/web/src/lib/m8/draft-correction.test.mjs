import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { changesText, checkCorrection, correctionUncertain, draftChoices, draftPlan, savedChoice } from "./draft-correction.ts";
import { DocumentError } from "./grounded-document.ts";

// Synthetic captures of the document service (#833). They are test inputs only.
const captures = JSON.parse(readFileSync(new URL("../../../scripts/fixtures/gfm77-memo-revision-readback.json", import.meta.url), "utf8"));
const memo = captures.before, without = (list, key) => list.filter((item) => item !== key);
const keyOf = (c) => `${c.sourceId}/${c.factId}`;

test("the form offers every figure and quote of the document's sources and keeps the critical and missing ones", () => {
  const { facts, quotes } = draftChoices(memo);
  assert.deepEqual(facts.filter((f) => !f.kept).map((f) => f.key), ["financials/debt", "financials/ebitda", "financials/residual"]);
  assert.deepEqual(facts.filter((f) => f.kept).map((f) => f.kept), ["critical", "critical", "critical"]);
  assert.deepEqual(quotes.map((q) => q.key), ["deal-file/deal-page-1"]);
  const page = draftChoices({ ...captures.missing, sources: captures.missing.sources.map((s) => ({ ...s, payload: { ...s.payload, facts: s.payload.facts.map((f) => ({ ...f, severity: "normal" })) } })) });
  assert.equal(page.facts.find((f) => f.fact.value === null).kept, "missing");
});

test("a scenario narrative offers no quotes, because the service refuses them", () =>
  assert.deepEqual(draftChoices({ ...memo, capability: "scenario-narrative-engine" }).quotes, []));

test("the request keeps the saved order, adds new figures after it and copies unit and currency from the source", () => {
  const saved = savedChoice(memo), result = draftPlan(memo, { facts: [...without(saved.facts, "financials/debt"), "financials/residual"], quotes: [] });
  assert.deepEqual(result.plan.citations.map(keyOf), [...without(saved.facts, "financials/debt"), "financials/residual"]);
  assert.deepEqual(result.plan.citations.at(-1), { sourceId: "financials", factId: "residual", unit: "USD", currency: "USD" });
  assert.deepEqual(result.plan.quotes, []);
  assert.equal(changesText(memo, { facts: [...without(saved.facts, "financials/debt"), "financials/residual"], quotes: [] }), "Added: 1 figure. Removed: 1 figure and 1 quote.");
});

test("an unchanged, empty or too long choice sends nothing", () => {
  const saved = savedChoice(memo);
  assert.match(draftPlan(memo, saved).problem, /^Nothing has changed yet/);
  assert.equal(changesText(memo, saved), "No change yet.");
  assert.match(draftPlan(memo, { facts: [], quotes: saved.quotes }).problem, /^Keep at least one figure/);
  const [financials] = memo.sources.filter((s) => s.sourceId === "financials"), many = Array.from({ length: 256 }, (_, n) => ({ ...financials.payload.facts[0], id: `a-figure-with-a-long-name-${n}` }));
  const long = { ...memo, sources: [{ ...financials, payload: { ...financials.payload, facts: many } }] };
  assert.match(draftPlan(long, { facts: many.map((f) => `financials/${f.id}`), quotes: [] }).problem, /Choose fewer figures or quotes/);
});

test("a long list leaves out only what the service adds itself, never a figure that a replacement paragraph cites", () => {
  const source = memo.sources.find((s) => s.sourceId === "risk"), critical = Array.from({ length: 250 }, (_, n) => ({ ...source.payload.facts[0], id: `critical-finding-number-${n}` }));
  const plain = { ...critical[0], id: "plain", severity: "normal" }, cited = critical[7];
  const long = { ...memo, sources: [{ ...source, payload: { ...source.payload, facts: [...critical, plain] } }], draft: { ...memo.draft, facts: [], quotes: [] },
    specific: { redlines: [{ replacement: [{ citation: { sourceId: "risk", factId: cited.id, unit: cited.unit, currency: cited.currency } }] }] } };
  assert.deepEqual(draftPlan(long, { facts: [...critical, plain].map((f) => `risk/${f.id}`), quotes: [] }).plan.citations.map(keyOf), [`risk/${cited.id}`, "risk/plain"]);
});

test("a figure that a replacement paragraph cites stays, even when it is not critical", () => {
  const specific = { redlines: [{ replacement: [{ citation: { sourceId: "financials", factId: "debt" } }] }] };
  assert.equal(draftChoices({ ...memo, specific }).facts.find((f) => f.key === "financials/debt").kept, "replacement");
});

test("only a revision of this document with exactly the chosen entries is accepted", () => {
  const saved = savedChoice(memo), chosen = { facts: without(saved.facts, "financials/debt"), quotes: [] };
  const next = { ...memo, id: captures.after.id, digest: "b".repeat(64), parentDraftId: memo.id, draft: { ...memo.draft, quotes: [], facts: memo.draft.facts.filter((f) => f.id !== "debt") } };
  checkCorrection({ digest: next.digest }, next, memo, chosen);
  for (const wrong of [{ id: memo.id }, { digest: "c".repeat(64) }, { parentDraftId: null }, { capability: "disclosure-drafter" }, { context: { ...memo.context, units: [] } }, { draft: memo.draft }])
    assert.throws(() => checkCorrection({ digest: next.digest }, { ...next, ...wrong }, memo, chosen), { code: "document_correction_mismatch" });
});

test("only a lost or unreadable answer leaves the save in doubt", () => {
  for (const status of [0, 502, 504]) assert.equal(correctionUncertain(new DocumentError(status, "x")), true);
  for (const status of [400, 401, 403, 409, 413, 503]) assert.equal(correctionUncertain(new DocumentError(status, "x")), false);
  assert.equal(correctionUncertain(new TypeError("cut off")), true);
});
