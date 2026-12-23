// Preloaded with `node --import` by run-journeys.mjs. Counts the node:assert calls a browser check makes, without
// changing the check, and writes a JSON record to $GEFI_ASSERTION_COUNT_FILE when the process exits:
//
//   { "passed": n, "failed": n, "forced": "assertion #1 (assert.match)" | null }
//
// `passed` counts only assertions that completed without throwing (for assert.rejects/doesNotReject, once the
// returned promise settles successfully). `failed` counts every assertion that threw, including one the check caught
// itself, so a caught failure is visible instead of being counted towards a pass. A check that exits 0 having passed
// nothing is then visible as zero assertions instead of a pass. A bare `assert(x)` call (the default export called as
// a function) is not counted: counts are a lower bound.
//
// With GEFI_FORCE_FAILURE=1 (the deliberate-failure control) the first assertion throws, naming itself, and `forced`
// records which one, so a runner can prove the control was exercised rather than inferring it from a non-zero exit.
import assert from "node:assert";
import { writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";

const record = { passed: 0, failed: 0, forced: null };
let calls = 0;
const forced = process.env.GEFI_FORCE_FAILURE === "1";
const SKIP = new Set(["AssertionError", "CallTracker", "strict"]);

// assert.ok-style failures describe the failing expression by reading their caller's source line, which is this
// wrapper. The original expression text is not recoverable here, so the message says that it was reconstructed.
function relabel(error) {
  if (error?.code === "ERR_ASSERTION" && error.generatedMessage && /original\.apply/.test(error.message)) {
    const caller = (new Error().stack ?? "").split("\n").slice(3).find((line) => !line.includes("count-assertions.mjs"));
    const message = `The expression evaluated to a falsy value ${caller ? caller.trim() : ""} `
      + "[message reconstructed by count-assertions.mjs: the original expression text is not available through the counting wrapper]";
    if (typeof error.stack === "string") error.stack = error.stack.replace(error.message, message);
    error.message = message;
  }
  return error;
}

const wrap = (target) => {
  for (const name of Object.keys(target)) {
    const original = target[name];
    if (typeof original !== "function" || SKIP.has(name)) continue;
    target[name] = function counted(...args) {
      calls++;
      if (forced && record.forced === null) {
        record.forced = `assertion #${calls} (assert.${name})`;
        record.failed++;
        throw new assert.AssertionError({ message: `deliberate-failure control: ${record.forced} forced to fail` });
      }
      let result;
      try {
        result = original.apply(this, args);
      } catch (error) {
        record.failed++;
        throw relabel(error);
      }
      if (result && typeof result.then === "function") {
        return result.then((value) => { record.passed++; return value; }, (error) => { record.failed++; throw error; });
      }
      record.passed++;
      return result;
    };
  }
};
// `assert` and `assert.strict` are distinct objects; `node:assert/strict` exports the latter.
wrap(assert);
wrap(assert.strict);
syncBuiltinESMExports();
process.on("exit", () => {
  if (process.env.GEFI_ASSERTION_COUNT_FILE) writeFileSync(process.env.GEFI_ASSERTION_COUNT_FILE, JSON.stringify(record));
});
