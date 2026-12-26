import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { loadPhrases, scanText } from "../../../scripts/claims-scan.mjs";
import { INVENTORY } from "./inventory.ts";
import { EXAMPLE_LABEL, EXAMPLE_NOTE, EXAMPLE_STATES, exampleLinks, modelAnswers } from "./model-answers.ts";
import { EXAMPLE_MODELS, exampleQuestionFor, readExampleQuestions } from "./model-example-questions.ts";
import { MODEL_PARTS, partAnchor, viewAnchor } from "./model-page-parts.ts";
import { loadModelPage } from "./model-page-view.ts";

const file = JSON.parse(readFileSync(new URL("./model-example-questions.json", import.meta.url), "utf8"));
const pages = [];
for (const address of ["public", "workspace"]) for (const { sourceSlug } of INVENTORY) pages.push(await loadModelPage(sourceSlug, address));

/** Whether a part of a page holds something of the record, and not only the sentence that it is missing. */
const STORED = {
  now: () => true,
  method: ({ record }) => record.method.state !== "absent",
  inputs: ({ record }) => record.inputs.state !== "absent",
  outputs: ({ record }) => record.outputs.state !== "absent" || record.example.state !== "absent",
  charts: ({ views }) => views.length > 0,
  measured: ({ measured }) => [measured.accuracy, measured.portfolio, measured.speed].some(({ measures }) => measures.length > 0),
  tests: ({ measured }) => measured.tests.length > 0,
  limits: ({ record }) => record.limits.state !== "absent",
  // This part lists the files behind the page.
  technical: ({ record }) => record.sources.length > 0,
};

test("each of the 92 models has one example question of its own", () => {
  assert.equal(EXAMPLE_MODELS.length, 92);
  assert.deepEqual([...EXAMPLE_MODELS], [...new Set(pages.map(({ record }) => record.id))].sort());
  assert.equal(new Set(EXAMPLE_MODELS.map((id) => exampleQuestionFor(id).question)).size, 92);
  for (const { record, asked } of pages) assert.deepEqual(asked, file[record.id], record.id);
  assert.throws(() => exampleQuestionFor("GF-M93"), /model_example_question_missing:GF-M93/);
});

test("an answer has no figure, and its parts and chart views exist for the same model", () => {
  const states = { answered: 0, partly: 0, not_yet: 0 };
  for (const page of pages) {
    const { record, asked, views, address } = page, at = `${record.id} ${address}`;
    states[asked.state] += 1;
    assert.doesNotMatch(asked.says, /\d/, at);
    for (const id of asked.parts) assert.ok(Object.hasOwn(STORED, id) && MODEL_PARTS.some((part) => part.id === id), `${at}: ${id}`);
    for (const id of asked.views) assert.ok(views.some((view) => view.id === id && view.rows.length > 0), `${at}: ${id}`);
    if (asked.state === "answered") assert.ok(asked.views.length > 0 || asked.parts.some((id) => STORED[id](page)), `${at}: something stored`);
    // Every part and every view has one link. A linked view stands inside "Charts", so that part is not linked beside it.
    const links = exampleLinks(page).map(({ href }) => href);
    assert.deepEqual(links.toSorted(), [...asked.parts.filter((id) => id !== "charts" || asked.views.length === 0).map((id) => `#${partAnchor(id)}`), ...asked.views.map((id) => `#${viewAnchor(id)}`)].sort(), at);
    assert.ok(links.length > 0, at);
  }
  assert.ok(Object.values(states).every((count) => count > 0));
});

test("no question or answer makes a claim that the claims scan forbids, and none speaks of a run or an approval", () => {
  const phrases = loadPhrases("served"), forbidden = /\b(?:approved|certified|guarantee[ds]?|trusted|proven|recommended|best (?:model|method|choice)|coming soon|will be (?:added|available)|run it|try it|you can run)\b/i;
  for (const id of EXAMPLE_MODELS) {
    const { question, says } = exampleQuestionFor(id);
    assert.deepEqual([question, says].flatMap((text) => scanText(text, id, phrases)), [], id);
    assert.doesNotMatch(`${question} ${says}`, forbidden, id);
  }
  assert.match("This model is approved.", forbidden);
});

test("the label names GeFi, the note says that no AI answers, and the state is said in words", () => {
  assert.equal(EXAMPLE_LABEL, "Example question, written by GeFi");
  assert.equal(EXAMPLE_NOTE, "This question is an example that shows what the model is meant for, and no AI answers it.");
  assert.deepEqual(EXAMPLE_STATES, { answered: "The record answers this", partly: "The record answers a part of this", not_yet: "The record does not answer this yet" });
  // It is no tenth fixed question.
  for (const page of pages) assert.ok(modelAnswers(page).length === 9 && modelAnswers(page).every(({ question }) => question !== page.asked.question), page.record.id);
});

test("a wrong entry stops the page", () => {
  const good = file["GF-M02"], broken = (change, model = "GF-M02") => () => readExampleQuestions({ [model]: { ...good, ...change } });
  assert.equal(readExampleQuestions({ "GF-M02": good }).size, 1);
  for (const [change, code] of [
    [{ question: "No question." }, "question"], [{ state: "yes" }, "state"], [{ says: "It rose by 3." }, "says"], [{ says: "" }, "says"], [{ says: "no capital." }, "says"],
    [{ parts: ["pictures"] }, "parts"], [{ parts: [] }, "parts"], [{ parts: ["charts", "charts"] }, "parts"], [{ views: "all" }, "views"], [{ why: "x" }, "fields"],
  ]) assert.throws(broken(change), new RegExp(`model_example_question_${code}:GF-M02`), JSON.stringify(change));
  assert.throws(broken({}, "GF-2"), /model_example_question_model:GF-2/);
  assert.throws(() => readExampleQuestions([]), /model_example_questions_shape/);
});

test("the questions of all models stay on the server", () => {
  const folder = new URL("../../components/site/model-page/", import.meta.url);
  for (const name of readdirSync(folder).filter((item) => item.endsWith(".tsx"))) {
    const text = readFileSync(new URL(name, folder), "utf8");
    for (const [line] of text.matchAll(/^.*model-example-questions.*$/gm)) assert.match(line, /^import type /, name);
  }
});
