import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { render } from "../../../scripts/build-model-connections.mjs";

test("the table of model page connections is what the pages read today", async () => {
  assert.equal(readFileSync(new URL("../../../../../docs/model-page-connections.md", import.meta.url), "utf8"), await render(),
    "run node --import ./scripts/ts-extension-hook.mjs scripts/build-model-connections.mjs");
});
