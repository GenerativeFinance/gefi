/**
 * Writes src/lib/m8/runway-rehearsal-example.json: what the recorded runway page shows of the shared rehearsal cases (#2266, #2267).
 * The cases stay in ci/, which is not part of the web image, so the page needs its own copy. runway-rehearsal-view.test.mjs compares both.
 *   node scripts/runway-rehearsal-example.mjs --write
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SOURCE = "platform/ci/intelligence/specialists/fixtures/runway-rehearsal-v1.json";
const FILE = new URL("../src/lib/m8/runway-rehearsal-example.json", import.meta.url);
const BASIS = { supplied: "scenario", calculated: "scenario", projected: "forecast" };
// The name of a fact in the answer, as `factsOf` in apps/api/src/generative/runway-rehearsal.ts gives it.
const factOf = (field) => field.unit === "months" ? "completed_runway_months" : field.name;
const figureId = (source, fact) => `${source}-${fact}`;
const cited = (claim) => (claim.kind === "value" ? [claim.cite] : claim.kind === "comparison" ? [claim.left, claim.right] : claim.cites).map(({ sourceId, factId }) => figureId(sourceId, factId));

export function example() {
  const bytes = readFileSync(new URL(`../../../../${SOURCE}`, import.meta.url)), shared = JSON.parse(bytes), request = JSON.parse(shared.trace.request);
  return {
    source: SOURCE, sha256: createHash("sha256").update(bytes).digest("hex"), model: request.model.model_id, version: request.model.version, run: request.arguments.run,
    dataset: { id: request.datasets[0].dataset_id, revision: request.datasets[0].revision, sha256: request.datasets[0].sha256 },
    evidenceDigest: shared.trace.digests.evidence, resultDigest: shared.expected.result_digest,
    figures: request.arguments.fields.map((field) => ({ id: figureId(field.period.replace("/", "_"), factOf(field)), name: field.name, value: field.value, scale: field.scale,
      unit: field.unit, currency: field.currency, basis: BASIS[field.basis], period: field.period, path: field.path })),
    statements: shared.expected.statements.map((text, index) => ({ text, cites: [...new Set(cited(shared.trace.answer.claims[index]))] })),
    cases: shared.cases.map(({ name, status, reason }) => ({ id: name.replaceAll(" ", "-"), name, status, reason })),
  };
}
export const text = () => JSON.stringify(example(), null, 1) + "\n";
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write")) writeFileSync(FILE, text());
  else if (readFileSync(FILE, "utf8") !== text()) { console.error("runway-rehearsal-example.json is out of date: run with --write"); process.exitCode = 1; }
}
