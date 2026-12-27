import assert from "node:assert/strict";
import { test } from "node:test";
import { INVENTORY } from "./inventory.ts";
import { modelAnswers } from "./model-answers.ts";
import { MODEL_PARTS } from "./model-page-parts.ts";
import { loadModelPage } from "./model-page-view.ts";
import { ROLES, inOrder, roleOf } from "./model-roles.ts";

const movable = MODEL_PARTS.filter(({ fixed }) => !fixed);

test("there are seven choices, and an unknown or missing value is Everyone", () => {
  assert.deepEqual(ROLES.map(({ label }) => label), ["Everyone", "Investor", "Trader", "Institution", "Data scientist", "Engineer", "Lawyer"]);
  for (const value of [null, undefined, "", "banker", "Investor", "constructor", "__proto__"]) assert.equal(roleOf(value), ROLES[0]);
  for (const role of ROLES) { assert.equal(roleOf(role.id), role); assert.match(role.id, /^[a-z-]+$/); }
});

test("a role has key parts with one short reason each, limits is key for all six, and no fixed part is named", () => {
  const [everyone, ...six] = ROLES;
  assert.deepEqual([everyone.key, everyone.questions], [[], []]);
  for (const { id, key, focus, questions } of six) {
    assert.ok(key.some(([part]) => part === "limits"), id);
    assert.equal(new Set(key.map(([part]) => part)).size, key.length, id);
    for (const [part, reason] of key) {
      assert.ok(movable.some((item) => item.id === part), `${id}: ${part}`);
      assert.match(reason, /^[A-Z][^.]{10,90}\.(?: [A-Z][^.]{5,40}\.)?$/, `${id}: ${reason}`);
      assert.doesNotMatch(reason, /accurate|approved|ready|certified|best/i);
    }
    assert.match(focus, /\.$/);
    assert.ok(questions.length >= 3 && new Set(questions).size === questions.length, id);
  }
});

test("for all seven choices and all 92 models the parts, the questions and their words are the same, and only the order differs", async () => {
  assert.equal(INVENTORY.length, 92);
  for (const { sourceSlug } of INVENTORY) {
    const answers = modelAnswers(await loadModelPage(sourceSlug, "workspace"));
    for (const role of ROLES) {
      const parts = inOrder(movable, role.key.map(([id]) => id)), questions = inOrder(answers, role.questions);
      assert.deepEqual([...parts].sort((a, b) => movable.indexOf(a) - movable.indexOf(b)), movable, `${sourceSlug} ${role.id}`);
      assert.deepEqual(parts.slice(0, role.key.length).map(({ id }) => id), role.key.map(([id]) => id), `${sourceSlug} ${role.id}`);
      // The parts that are not key keep their standard order.
      const rest = parts.slice(role.key.length);
      assert.deepEqual(rest, movable.filter((part) => rest.includes(part)), role.id);
      // The same objects, so no word of an answer can differ.
      assert.equal(questions.length, answers.length);
      for (const answer of answers) assert.ok(questions.includes(answer), `${sourceSlug} ${role.id} ${answer.id}`);
      assert.deepEqual(questions.slice(0, role.questions.length).map(({ id }) => id), role.questions);
    }
  }
});
