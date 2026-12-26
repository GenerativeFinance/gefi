// My workspace (#1256): the calculator's hand-off of one result to the save step, kept in this tab only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { baselineDraft } from "../m8/model-workspace.ts";
import { calculateRunwayForm } from "./runway-inputs.ts";
import { restoreHandedOver } from "./runway-keep.ts";
import {
  HANDOFF_FORMAT, HANDOFF_KEY, draftFromRun, handOffRun, parseHandoff, readHandoff, removeHandoff, returningDraft, writeHandoff,
} from "./runway-handoff.ts";

const run = (growth) => {
  const r = calculateRunwayForm({ ...baselineDraft(), "A-03": growth }, 3);
  assert.ok(r.ok);
  return r.run;
};
const NOW = new Date("2026-12-25T09:00:00.000Z");
function storage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
  };
}
const refusing = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };

test("the draft of the 4% result holds the six inputs as fractions and what the tab calculated", () => {
  const source = run("4");
  const draft = draftFromRun(source, NOW);
  assert.deepEqual(draft.inputs, { "A-01": 5_400_000, "A-02": 180_000, "A-03": 0.04, "A-04": 0.72, "A-05": 400_000, "A-06": 0.01 });
  assert.deepEqual([draft.tab.runwayMonths, draft.tab.firstNegativeLabel, Math.round(draft.tab.closingCash)], [22, "Nov 2028", -324_280]);
  assert.equal(draft.localRunId, source.id);
  assert.equal(draft.engine, "example-runway-1");
  assert.equal(draft.writtenAt, "2026-12-25T09:00:00.000Z");
  // Only the listed fields: no name, no note, no period table.
  assert.deepEqual(Object.keys(draft).sort(), ["engine", "format", "inputs", "localRunId", "tab", "writtenAt"]);
});

test("a result with no month-end below zero is handed over as 24+, not as 24", () => {
  const draft = draftFromRun(run("6"), NOW);
  assert.deepEqual([draft.tab.runwayMonths, draft.tab.firstNegativeLabel, Math.round(draft.tab.closingCash)], [null, null, 1_196_313]);
});

test("write, read and remove in this tab's storage", () => {
  const store = storage();
  assert.deepEqual(readHandoff(store), { kind: "none" });
  const draft = draftFromRun(run("4"), NOW);
  assert.equal(writeHandoff(store, draft), true);
  assert.deepEqual([...store.items.keys()], [HANDOFF_KEY]);
  assert.deepEqual(readHandoff(store), { kind: "draft", draft });
  assert.equal(removeHandoff(store), true);
  assert.deepEqual(readHandoff(store), { kind: "none" });
});

test("a later hand-off replaces the earlier one; there is one pending draft", () => {
  const store = storage();
  writeHandoff(store, draftFromRun(run("4"), NOW));
  writeHandoff(store, draftFromRun(run("5"), NOW));
  const read = readHandoff(store);
  assert.equal(read.draft.inputs["A-03"], 0.05);
  assert.equal(store.items.size, 1);
});

test("a browser that refuses storage reports failure and unreadable, never an empty or a written draft", () => {
  const draft = draftFromRun(run("4"), NOW);
  assert.equal(writeHandoff(refusing, draft), false);
  assert.equal(writeHandoff(null, draft), false);
  assert.deepEqual(readHandoff(refusing), { kind: "unreadable" });
  assert.deepEqual(readHandoff(null), { kind: "unreadable" });
  assert.equal(removeHandoff(refusing), false);
  assert.equal(removeHandoff(null), false);
  // A storage that accepts the write but does not hold it is a failed write.
  assert.equal(writeHandoff({ setItem() {}, getItem: () => null }, draft), false);
});

test("anything that is not a whole draft inside the limits is unreadable", () => {
  const good = draftFromRun(run("4"), NOW);
  const text = (change) => JSON.stringify(change(structuredClone(good)));
  assert.equal(parseHandoff(JSON.stringify(good)).kind, "draft");
  assert.equal(parseHandoff("{").kind, "unreadable");
  assert.equal(parseHandoff("null").kind, "unreadable");
  assert.equal(parseHandoff(text((d) => ({ ...d, format: "gefi.other.v1" }))).kind, "unreadable");
  assert.equal(parseHandoff(text((d) => ({ ...d, engine: "runway-1.0.0" }))).kind, "unreadable");
  assert.equal(parseHandoff(text((d) => { d.inputs["A-03"] = 4; return d; })).kind, "unreadable", "4 is 400% a month");
  assert.equal(parseHandoff(text((d) => { d.inputs["A-01"] = -1; return d; })).kind, "unreadable");
  assert.equal(parseHandoff(text((d) => { d.inputs["A-04"] = "0.72"; return d; })).kind, "unreadable", "text is not coerced");
  assert.equal(parseHandoff(text((d) => { delete d.inputs["A-06"]; return d; })).kind, "unreadable");
  assert.equal(parseHandoff(text((d) => { d.inputs.note = 1; return d; })).kind, "unreadable", "no seventh field");
  assert.equal(parseHandoff(text((d) => { d.tab.runwayMonths = 24; return d; })).kind, "unreadable");
  assert.equal(parseHandoff(text((d) => { d.tab.firstNegativeLabel = null; return d; })).kind, "unreadable", "22 months needs its month");
  assert.equal(parseHandoff(text((d) => { d.tab.closingCash = null; return d; })).kind, "unreadable");
  assert.equal(parseHandoff(text((d) => ({ ...d, localRunId: "<b>" }))).kind, "unreadable");
  assert.equal(parseHandoff(text((d) => ({ ...d, writtenAt: "yesterday" }))).kind, "unreadable");
  assert.equal(good.format, HANDOFF_FORMAT);
});

test("a result that does not hold six inputs inside their limits is not handed over", () => {
  const source = run("4");
  assert.equal(draftFromRun({ ...source, assumptions: source.assumptions.slice(0, 5) }, NOW), null);
  assert.equal(draftFromRun({ ...source, assumptions: source.assumptions.map((a) => a.id === "A-03" ? { ...a, value: 2 } : a) }, NOW), null);
  assert.equal(draftFromRun({ ...source, periods: source.periods.slice(0, 12) }, NOW), null);
});

test("the calculator page cannot reach the owner API through the hand-off", () => {
  const handoff = readFileSync(new URL("./runway-handoff.ts", import.meta.url), "utf8");
  assert.doesNotMatch(handoff, /^\s*(import|export)\b[^;]*\bfrom\b/m, "the hand-off module imports nothing");
  assert.doesNotMatch(handoff, /["'`]\/api\//, "no request address");
  assert.doesNotMatch(handoff, /\bfetch\s*\(/, "no request");
  const card = readFileSync(new URL("../../components/site/runway-try.tsx", import.meta.url), "utf8");
  assert.match(card, /from "@\/lib\/site\/runway-handoff"/);
  assert.doesNotMatch(card, /lib\/m8\/personal-workspace|components\/m8\/personal/, "the calculator imports only the hand-off module");
  assert.doesNotMatch(card, /["'`]\/api\/control/);
});

test("a result that cannot be handed over does not leave an earlier draft standing in for it", () => {
  const store = storage();
  assert.equal(handOffRun(run("4"), store), true);
  assert.equal(readHandoff(store).draft.inputs["A-03"], 0.04);
  // The next result is not one the save step accepts: the 4% draft must not be shown as the calculation just chosen.
  const broken = { ...run("5"), periods: run("5").periods.slice(0, 12) };
  assert.equal(handOffRun(broken, store), false);
  assert.deepEqual(readHandoff(store), { kind: "none" });
  // A storage that stops accepting writes: the earlier draft is removed, not kept.
  assert.equal(handOffRun(run("4"), store), true);
  const full = { ...store, setItem() { throw new Error("quota"); } };
  assert.equal(handOffRun(run("5"), full), false);
  assert.deepEqual(readHandoff(store), { kind: "none" });
  assert.equal(handOffRun(run("5"), null), false);
});

test("the calculator gets back the result its address names, and no other", () => {
  const store = storage();
  const four = run("4");
  assert.equal(returningDraft(four.id, store), null, "nothing was handed over");
  handOffRun(four, store);
  assert.equal(returningDraft("LOCAL-RUN-another", store), null, "another result is not shown under this address");
  for (let i = 0; i < 2; i++) assert.equal(returningDraft(four.id, store).inputs["A-03"], 0.04, "each time the address names it");
  removeHandoff(store);
  assert.equal(returningDraft(four.id, store), null, "a saved or removed draft is gone");
  assert.equal(store.items.size, 0, "nothing is left in the tab");
  assert.equal(returningDraft(four.id, refusing), null);
  assert.equal(returningDraft(four.id, null), null);
});

test("a handed-over result comes back with its inputs, its figures and its own ID", () => {
  for (const growth of ["4", "6", "2.75", "-3"]) {
    const source = run(growth);
    const again = restoreHandedOver(draftFromRun(source, NOW));
    assert.deepEqual(again.values, { ...baselineDraft(), "A-03": growth });
    assert.equal(again.run.id, source.id);
    assert.deepEqual(again.run.periods, source.periods);
  }
  assert.equal(draftFromRun(restoreHandedOver(draftFromRun(run("4"), NOW)).run, NOW).tab.runwayMonths, 22);
  assert.equal(draftFromRun(restoreHandedOver(draftFromRun(run("6"), NOW)).run, NOW).tab.runwayMonths, null);
});

test("a draft whose figures do not come out of its inputs is not shown as a result", () => {
  const good = draftFromRun(run("4"), NOW);
  assert.ok(restoreHandedOver(good));
  assert.equal(restoreHandedOver({ ...good, inputs: { ...good.inputs, "A-03": 0.05 } }), null);
  assert.equal(restoreHandedOver({ ...good, tab: { ...good.tab, runwayMonths: 21 } }), null);
  assert.equal(restoreHandedOver({ ...good, tab: { ...good.tab, firstNegativeLabel: "Dec 2028" } }), null);
  assert.equal(restoreHandedOver({ ...good, tab: { ...good.tab, closingCash: good.tab.closingCash + 1 } }), null);
});
