import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AbsentReason, EVIDENCE_ITEMS, Reproduction } from "@gefi/schemas/domain/evidence-bundle";
import { BOARD, DATA, build, fill, tables } from "../../../scripts/run-record-board.mjs";
import { RUN_RECORD_ITEMS } from "./run-record.ts";

const read = (path) => readFileSync(new URL(`../../../../../${path}`, import.meta.url), "utf8");
const data = await build();
const board = read(BOARD);

test("the committed board data and tables match their sources", () => {
  assert.deepEqual(JSON.parse(read(DATA)), JSON.parse(JSON.stringify(data)));
  assert.equal(board, fill(board, tables(data)));
});

test("each contract item maps to exactly one page item, in contract order", () => {
  assert.deepEqual(data.items.map((i) => i.bundleField), EVIDENCE_ITEMS.map((key) => `items.${key}`));
  assert.deepEqual(data.items.map((i) => i.pageItem), RUN_RECORD_ITEMS.map((i) => i.key));
  assert.deepEqual(Object.keys(data.absentReasons).sort(), [...AbsentReason.options].sort());
});

test("every record shows all twelve items, each with a value and source or a reason", () => {
  for (const record of data.records) {
    assert.deepEqual(Object.keys(record.items).sort(), [...EVIDENCE_ITEMS].sort(), record.key);
    for (const [key, item] of Object.entries(record.items)) {
      if (item.recorded) assert.ok(item.value && item.source, `${record.key} ${key}`);
      else assert.ok(item.text === "Not recorded for this run" && item.detail, `${record.key} ${key}`);
    }
  }
});

test("the study is bound to its study id and protocol digest and claims no run id, review or logs", () => {
  const study = data.records.find((r) => r.key === "GF-M32");
  assert.equal(study.identity.runId, null);
  assert.ok(study.identity.studyId);
  assert.match(study.identity.protocolSha256, /^[0-9a-f]{64}$/);
  assert.equal(study.items.review.recorded, false);
  assert.equal(study.items.logs.recorded, false);
  assert.doesNotMatch(`${study.scope} ${study.origin}`, /fictional|first-party/i);
});

test("the states the brief names are all listed, with unique ids", () => {
  const ids = data.states.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ["G11-S10.complete", "G11-S10.partial", "G11-S10.unsaved", "G11-S10.failed", "G11-S10.superseded", "G11-S10.stalereview",
    "G11-S10.noaccess", "G11-S10.signin", "G11-S10.unavailable", "G11-S10.loading", "G11-S14.mismatch", "G11-S14.rerun", "G11-S16.empty", "G11-S16.diff"])
    assert.ok(ids.includes(id), id);
  assert.deepEqual([...new Set([...board.matchAll(/`(G11-S\d+\.[a-z]+)`/g)].map((m) => m[1]))].filter((id) => !ids.includes(id)), []);
});

test("a state is called ready only when the run record page sets it, and a replay word outside the contract is not called a class", () => {
  const page = readFileSync(new URL("../../components/m8/run-record/run-record-view.tsx", import.meta.url), "utf8");
  for (const id of ["G11-S10.partial", "G11-S10.stalereview", "G11-S14.replay", "G11-S16.diff"]) {
    assert.match(data.states.find((s) => s.id === id).support, /^ready/, id);
    assert.ok(page.includes(`"${id}"`), id);
  }
  assert.match(data.states.find((s) => s.id === "G11-S10.superseded").support, /^blocked: /);
  const word = data.records.find((r) => r.key === "GF-M32").items.reproduction.value.match(/"(\w+)"/)[1];
  assert.equal(Reproduction.shape.replayClass.safeParse(word).success, false);
  assert.doesNotMatch(board, /replay class: /);
});
