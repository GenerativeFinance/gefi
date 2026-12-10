import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { buildStudy } from "../../../scripts/build-gfm64-research.mjs";
import { selectOptionsStudy } from "./gfm64-research.ts";

const readWorkspace = (_revision, path) => readFileSync(new URL("../../../../../../" + path, import.meta.url));

test("each recorded result has its own experiment, measured quantity and immutable source", () => {
  const calibration = selectOptionsStudy("calibration").record;
  const hedge = selectOptionsStudy("paper-hedge").record;
  assert.equal(calibration.experimentId, "GF-M64");
  assert.equal(hedge.experimentId, "GF-M64-HEDGE");
  assert.equal(calibration.status, "passed");
  assert.equal(hedge.status, "passed");
  assert.match(calibration.description, /135 calibration, 75 held out, 30 excluded/);
  assert.match(calibration.observations[0].value, / USD per underlying unit$/);
  assert.match(hedge.observations[0].value, / USD$/);
  assert.notEqual(calibration.artifacts[2].sha256, hedge.artifacts[2].sha256);
  assert.match(calibration.artifacts[0].href, /7157b6512cd4d92386e05b7f19c70afb8957f13d/);
  assert.deepEqual(hedge, buildStudy("paper-hedge", readWorkspace));
});

test("artifact generation rejects a substitute attempt even if its status is passed", () => {
  assert.throws(() => buildStudy("paper-hedge", (revision, path) => {
    const bytes = readWorkspace(revision, path);
    return path.endsWith("final-attempt-1.json") ? Buffer.concat([bytes, Buffer.from("\n")]) : bytes;
  }), /unexpected attempt bytes/);
});

test("combined, missing and ambiguous requests never inherit a recorded result", () => {
  assert.deepEqual(selectOptionsStudy("combined"), { status: "unsupported" });
  assert.deepEqual(selectOptionsStudy(["calibration", "paper-hedge"]), { status: "unsupported" });
  assert.deepEqual(selectOptionsStudy("paper-hedge", "2"), { status: "unavailable" });
  assert.deepEqual(selectOptionsStudy("calibration", "1", {}), { status: "unavailable" });
  assert.deepEqual(selectOptionsStudy("calibration", ["1", "1"]), { status: "unavailable" });
  assert.deepEqual(selectOptionsStudy(undefined), { status: "index" });
});
