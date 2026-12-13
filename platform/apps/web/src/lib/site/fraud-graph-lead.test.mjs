import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const leads = JSON.parse(readFileSync(new URL("./model-leads.json", import.meta.url), "utf8"));

// Evidence: services/quant-engine/declarations/fraud-graph-1.0.0.json and
// evaluation/GFM10-FRAUD-GRAPH.md. Final attempt 1 failed its primary criterion (the graph rule
// ranked fraud below payment amount); notComputed.servingLatency says no per-transaction serving
// latency is declared. Timing entries, including the per-transaction one proposed in #1193, run on
// declared synthetic graphs, so none of them is a production serving latency.
const RETIRED = /real-time|1\.2B|under 50 ms|from any region/i;

test("fraud-graph summary reports its failed registered study and no production latency", () => {
  const lead = leads["fraud-graph"];
  assert.match(lead, /failed its primary criterion/);
  assert.match(lead, /not a production serving latency/);
  assert.doesNotMatch(lead, RETIRED);
});

test("control: the retired fraud-graph summary is rejected", () => {
  assert.match(
    "Real-time transaction fraud scoring over a 1.2B-node entity graph, returning in under 50 ms from any region.",
    RETIRED,
  );
});
