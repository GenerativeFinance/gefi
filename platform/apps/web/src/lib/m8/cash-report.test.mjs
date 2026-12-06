import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMinor } from "./authorized-cash.ts";

test("declared currency scales zero through six preserve exact tiny and large signed amounts", () => {
  for (const [amount, scale, currency, expected] of [
    ["1234", 0, "JPY", "1,234 JPY"],
    ["-1", 1, "USD", "-0.1 USD"],
    ["-1", 2, "USD", "-0.01 USD"],
    ["1234", 3, "KWD", "1.234 KWD"],
    ["0", 4, "USD", "0.0000 USD"],
    ["1", 5, "USD", "0.00001 USD"],
    ["-9007199254740993", 6, "USD", "-9,007,199,254.740993 USD"],
  ]) assert.equal(formatMinor(amount, scale, currency), expected);
});
