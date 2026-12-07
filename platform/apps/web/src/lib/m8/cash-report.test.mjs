import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMinor } from "./report-format.ts";

test("declared currency scales zero through six preserve exact tiny and large signed amounts", () => {
  for (const [amount, scale, currency, expected] of [
    ["1234", 0, "JPY", "JPY 1,234"],
    ["-1", 1, "USD", "USD −0.1"],
    ["-1", 2, "USD", "USD −0.01"],
    ["1234", 3, "KWD", "KWD 1.234"],
    ["0", 4, "USD", "USD 0.0000"],
    ["1", 5, "USD", "USD 0.00001"],
    ["-9007199254740993", 6, "USD", "USD −9,007,199,254.740993"],
  ]) assert.equal(formatMinor(amount, scale, currency), expected);
});
