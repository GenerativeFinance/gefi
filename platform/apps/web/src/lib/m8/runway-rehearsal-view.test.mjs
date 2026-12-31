import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { text } from "../../../scripts/runway-rehearsal-example.mjs";
import { figureText, reasonText, rehearsal, REHEARSAL_CASES, rehearsalView, SUPPORTED } from "./runway-rehearsal-view.ts";

test("the page's copy is the one made from the shared cases", () => {
  assert.equal(readFileSync(new URL("./runway-rehearsal-example.json", import.meta.url), "utf8"), text(), "Run: node scripts/runway-rehearsal-example.mjs --write");
});

test("each cited figure exists, and its amount stands in the statement that cites it", () => {
  const view = rehearsalView(SUPPORTED);
  assert.equal(view.statements.length, 4);
  for (const { text: statement, cites } of view.statements) {
    assert.ok(cites.length > 0 && cites.every(Boolean), statement);
    for (const figure of cites) {
      const shown = figureText(figure).value.replaceAll(",", "").replace(/ complete months.*/, " months");
      assert.ok(statement.includes(shown), `${shown} is not in: ${statement}`);
    }
  }
  assert.deepEqual(rehearsal.figures.map((figure) => figureText(figure).basis), ["Assumption", "Assumption", "Assumption", "Assumption", "Assumption", "Forecast"]);
});

test("every other case withholds the answer and gives a reason and a next step", () => {
  assert.ok(rehearsal.cases.length >= 33);
  for (const { id, status } of rehearsal.cases) {
    const view = rehearsalView(id);
    assert.equal(view.status, status);
    assert.deepEqual(Object.keys(view).sort(), ["next", "reason", "status", "why"], id);
    assert.ok(reasonText(view.reason).known, view.reason);
  }
  assert.equal(new Set(REHEARSAL_CASES.map(({ id }) => id)).size, REHEARSAL_CASES.length);
  assert.equal(rehearsalView("no-such-case"), null);
});

test("each reason the application can give has its own words, and an unknown one still withholds", () => {
  const code = readFileSync(new URL("../../../../api/src/generative/runway-rehearsal.ts", import.meta.url), "utf8");
  const reasons = [...code.matchAll(/refuse\("([a-z_]+)"\)/g)].map(([, reason]) => reason);
  assert.ok(reasons.length > 12);
  for (const reason of reasons) assert.ok(reasonText(reason).known, reason);
  assert.deepEqual(reasonText("something_new"), { known: false, why: "The answer was withheld.", next: "Use the stored figures." });
});
