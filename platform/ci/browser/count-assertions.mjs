// Preloaded with `node --import` by run-journeys.mjs. Counts every node:assert call a browser check makes, without
// changing the check, and writes the count to $GEFI_ASSERTION_COUNT_FILE when the process exits. A check that exits 0
// having asserted nothing is then visible as zero assertions instead of a pass.
//
// With GEFI_FORCE_FAILURE=1 (the deliberate-failure control) the first assertion throws, naming itself, so a runner
// can prove that a failing assertion fails the journey and is reported by name.
import assert from "node:assert";
import { writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";

let count = 0;
const forced = process.env.GEFI_FORCE_FAILURE === "1";
const wrap = (target) => {
  for (const name of Object.keys(target)) {
    const original = target[name];
    if (typeof original !== "function" || name === "AssertionError" || name === "CallTracker" || name === "strict") continue;
    target[name] = function counted(...args) {
      count++;
      if (forced) throw new assert.AssertionError({ message: `deliberate-failure control: assertion #${count} (assert.${name}) forced to fail` });
      try {
        return original.apply(this, args);
      } catch (error) {
        // assert.ok and assert() describe the failing expression by reading their caller's source line, which is now
        // this wrapper. Point the message at the check's own line instead.
        if (error?.code === "ERR_ASSERTION" && error.generatedMessage && /original\.apply/.test(error.message)) {
          const caller = (new Error().stack ?? "").split("\n").slice(2).find((line) => !line.includes("count-assertions.mjs"));
          const message = `The expression evaluated to a falsy value ${caller ? caller.trim() : ""}`.trim();
          if (typeof error.stack === "string") error.stack = error.stack.replace(error.message, message);
          error.message = message;
        }
        throw error;
      }
    };
  }
};
// `assert` and `assert.strict` are distinct objects; `node:assert/strict` exports the latter.
const plain = assert;
wrap(plain);
wrap(assert.strict);
syncBuiltinESMExports();
process.on("exit", () => {
  if (process.env.GEFI_ASSERTION_COUNT_FILE) writeFileSync(process.env.GEFI_ASSERTION_COUNT_FILE, String(count));
});
