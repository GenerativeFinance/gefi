import { z } from "zod";
import { bytesDigest, canonical } from "@gefi/schemas/domain/common";

// z.fromJSONSchema currently interprets an array-valued `const` as alternatives.
// Preserve its JSON Schema meaning as a fixed tuple before converting. All
// contract bytes remain independently pinned by valuation-producer.ts.
function constantArrays(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(constantArrays);
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    if (Array.isArray(object.const)) return { type: "array", prefixItems: object.const.map(item => ({ const: item })),
      items: false, minItems: object.const.length, maxItems: object.const.length };
    return Object.fromEntries(Object.entries(object).map(([key, item]) => [key, constantArrays(item)]));
  }
  return value;
}

export function fundCashContract(declaration: { inputSchema: object; outputSchema: object }) {
  const input = z.fromJSONSchema(constantArrays(declaration.inputSchema) as Parameters<typeof z.fromJSONSchema>[0]);
  const output = z.fromJSONSchema(constantArrays(declaration.outputSchema) as Parameters<typeof z.fromJSONSchema>[0]);
  return {
    input(value: unknown) { input.parse(value); },
    async output(value: unknown, submitted: Record<string, unknown>) {
      const parsed = output.parse(value) as Record<string, unknown>;
      if (canonical(parsed) !== canonical(value) || parsed.configurationSha256 !== await bytesDigest(Buffer.from(canonical(submitted)))) {
        throw new Error("fund_output_configuration_mismatch");
      }
    },
  };
}
