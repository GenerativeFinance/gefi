import { test } from "node:test";
import assert from "node:assert/strict";
import {
  exampleHref,
  helpHref,
  originStatus,
  parseLearningOrigin,
  returnHref,
  runwayMethodHref,
} from "./learning-context.ts";

const LOCAL = "LOCAL-RUN-0b6f8a52-1c3d-4e5f-9a7b-1234567890ab";

test("an origin round-trips through help, example and return links with the same identity", () => {
  const origin = { run: LOCAL, compare: "RUN-2291", view: "scenarios", metric: "runway" };
  const help = new URL(helpHref(origin), "http://x");
  assert.equal(help.pathname, "/learn");
  assert.equal(help.searchParams.get("guide"), "runway");
  assert.deepEqual(parseLearningOrigin(help.searchParams), origin);
  // The worked example is RUN-2291 vs RUN-2292, and it carries the reader's origin for the way back.
  const example = new URL(exampleHref(origin), "http://x");
  assert.equal(example.pathname, "/models/builder");
  assert.equal(example.searchParams.get("run"), "RUN-2291");
  assert.equal(example.searchParams.get("compare"), "RUN-2292");
  assert.deepEqual(parseLearningOrigin(example.searchParams), origin);
  // Return opens the reader's own run and comparison on the page they left.
  assert.equal(returnHref(origin), `/scenarios?model=MDL-0007&source=demo&run=${LOCAL}&compare=RUN-2291`);
});

test("without an origin the example link carries no return context", () => {
  const example = new URL(exampleHref(), "http://x");
  assert.equal(parseLearningOrigin(example.searchParams), undefined);
});

test("malformed or unknown origin fields are ignored, not guessed", () => {
  assert.equal(parseLearningOrigin({ "from-run": "javascript:alert(1)", "from-view": "builder" }), undefined);
  assert.equal(parseLearningOrigin({ "from-run": "RUN-2291", "from-view": "admin" }), undefined);
  assert.deepEqual(
    parseLearningOrigin({ "from-run": LOCAL, "from-view": "builder", "from-compare": "x", metric: "irr" }),
    { run: LOCAL, view: "builder" },
  );
  // A comparison equal to the run is dropped.
  assert.deepEqual(parseLearningOrigin({ "from-run": "RUN-2292", "from-view": "reports", "from-compare": "RUN-2292" }), {
    run: "RUN-2292",
    view: "reports",
  });
});

test("an expired session run is reported as lost; a lost comparison is reported separately", () => {
  const origin = { run: LOCAL, compare: "RUN-2292", view: "builder" };
  assert.equal(originStatus(origin, ["RUN-2291", "RUN-2292", LOCAL]), "available");
  assert.equal(originStatus(origin, ["RUN-2291", "RUN-2292"]), "run_lost");
  assert.equal(originStatus({ ...origin, compare: "LOCAL-RUN-00000000-0000-0000-0000-000000000000" }, [LOCAL]), "comparison_lost");
});

test("the method link binds an exact demo model version and a named metric", () => {
  const identity = { modelId: "MDL-0007", modelVersion: "1.3" };
  assert.equal(runwayMethodHref(identity), "/resources/methods/runway-calculation#mdl-0007-v1-3");
  assert.equal(runwayMethodHref(identity, "runway"), "/resources/methods/runway-calculation#mdl-0007-v1-3-m2");
  assert.equal(runwayMethodHref({ ...identity, modelVersion: "1.2" }, "runway"), undefined);
  assert.equal(runwayMethodHref({ ...identity, modelId: "GF-M38" }, "runway"), undefined);
});
