// S9-G1 (#1574): derives what /admin shows about the AI assistance gate from the merged gate code and its committed
// cases, so the page states only what that code holds. Nothing here calls a model, runs the cases or records a result.
//
//   Regenerate: node --import ./scripts/ts-extension-hook.mjs scripts/assistant-permission-view.mjs --write
//   Check:      node --import ./scripts/ts-extension-hook.mjs scripts/assistant-permission-view.mjs --check
//
// Run from platform/apps/web. src/lib/m8/assistant-permissions.test.mjs runs the same comparison on every test run.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const platform = new URL("../../../", import.meta.url);
export const OBSERVED = new URL("../src/lib/m8/assistant-permissions-observed.json", import.meta.url);
// Only these two files are pinned. assistance-claims.ts and docs/inference-gate.md are being changed elsewhere and
// nothing shown on the page is taken from them (the prompt digest, which depends on the answer schema, is left out).
export const PINNED = ["apps/api/src/generative/inference-gate.ts", "apps/api/src/generative/assistance-cases.fixture.ts"];
const sha = (value) => createHash("sha256").update(value).digest("hex");

// The API sources import their neighbours as "./name.js"; plain Node needs the ".ts" file that exists.
register("data:text/javascript," + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try { return await next(specifier, context); }
  catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND" && /^\\.\\.?\\/.*\\.js$/.test(specifier) && context.parentURL?.includes("/apps/api/src/"))
      return next(specifier.replace(/\\.js$/, ".ts"), context);
    throw error;
  }
}`), import.meta.url);

const row = ({ id, expected }) => ({ id, expectedStatus: expected.status, expectedReason: expected.reason ?? null });

export async function buildView() {
  const gate = await import(new URL(PINNED[0], platform).href);
  const cases = await import(new URL(PINNED[1], platform).href);
  // What the gate itself answers today, with the committed approval list and a well-formed request. The other
  // dependencies throw if reached: with no approval the gate must stop before access, evidence or a model.
  const reached = (name) => () => { throw new Error(`gate reached ${name}`); };
  const use = { release: reached("release"), access: reached("access"), retrieve: reached("retrieve"), infer: reached("infer"), record() {}, now: () => new Date(0) };
  const request = { projectId: "project", dataClass: gate.DATA_CLASSES[0], jurisdiction: "CH", estimatedCostMicros: 1 };
  const withoutApproval = await gate.assist({ ...request, operation: "explain_result", input: { sourceIds: ["source"], question: "question" } }, use);
  const withheldRequest = await gate.assist({ ...request, operation: Object.keys(gate.WITHHELD_OPERATIONS)[0], input: {} }, use);
  const body = {
    schema: "gefi.assistant-permission-view.v1",
    scope: "merged_gate_code_and_committed_cases_no_model_run",
    producer: "apps/web/scripts/assistant-permission-view.mjs",
    pins: Object.fromEntries(PINNED.map((path) => [path, sha(readFileSync(new URL(path, platform)))])),
    approvalCount: gate.INFERENCE_APPROVALS.length,
    withoutApproval: { status: withoutApproval.status, reason: withoutApproval.reason, manualPath: withoutApproval.manualPath },
    withheldRequest: { status: withheldRequest.status, reason: withheldRequest.reason },
    dataClasses: [...gate.DATA_CLASSES],
    operations: Object.entries(gate.ASSISTANT_OPERATIONS).map(([name, operation]) =>
      ({ name, permission: operation.permission, purpose: operation.purpose, inputFields: Object.keys(operation.input.shape) })),
    withheld: Object.entries(gate.WITHHELD_OPERATIONS).map(([name, reason]) => ({ name, reason })),
    cases: { claim: cases.CLAIM_CASES.map(row), boundary: cases.BOUNDARY_CASES.map(row) },
  };
  return { ...body, bodySha256: sha(JSON.stringify(body)) };
}

export const serialize = (view) => JSON.stringify(view, null, 2) + "\n";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = serialize(await buildView());
  if (process.argv.includes("--write")) {
    writeFileSync(OBSERVED, text);
    console.log(`wrote ${fileURLToPath(OBSERVED)}`);
  } else if (process.argv.includes("--check")) {
    if (readFileSync(OBSERVED, "utf8") !== text) {
      console.error("assistant-permissions-observed.json differs from the merged gate code. Regenerate with --write and review the change.");
      process.exit(1);
    }
    console.log("assistant-permissions-observed.json matches the merged gate code");
  } else {
    process.stdout.write(text);
  }
}
