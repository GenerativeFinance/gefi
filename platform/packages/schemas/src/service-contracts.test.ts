import { describe, expect, it } from "vitest";
import fixtures from "../../../contracts/v1/fixtures.json";
import golden from "../../../contracts/v1/golden.json";
import {
  ServiceSchemas,
  canonicalStatementBytes,
  canonicalStatementDigest,
  roundEvenI64,
  quantizeFzknum,
} from "./service-contracts";

describe("shared service contracts v1", () => {
  for (const f of fixtures)
    it(f.name, () => {
      const schema = ServiceSchemas[f.schema as keyof typeof ServiceSchemas];
      const result = schema.safeParse(f.value);
      expect(result.success).toBe(f.valid);
      if (result.success)
        expect(schema.parse(JSON.parse(JSON.stringify(result.data)))).toEqual(
          f.value,
        );
    });
  for (const v of golden.statements)
    it(`canonical ${v.sha256}`, async () => {
      expect(
        Array.from(canonicalStatementBytes(v.statement), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join(""),
      ).toBe(v.bytesHex);
      expect(await canonicalStatementDigest(v.statement)).toBe(v.sha256);
    });
  for (const v of golden.rounding)
    it(`RNE(${v.numerator}/${v.denominator})`, () =>
      expect(roundEvenI64(v.numerator, v.denominator)).toBe(v.result));
  for (const v of golden.roundingRejected)
    it(`reject RNE(${v.numerator}/${v.denominator})`, () =>
      expect(() => roundEvenI64(v.numerator, v.denominator)).toThrow());
  for (const v of golden.quantization)
    it(`quantize(${v.numerator}/${v.denominator})`, () =>
      expect(quantizeFzknum(v.numerator, v.denominator)).toBe(v.result));
  for (const v of golden.quantizationRejected)
    it(`reject quantize(${v.numerator}/${v.denominator})`, () =>
      expect(() => quantizeFzknum(v.numerator, v.denominator)).toThrow());
});
