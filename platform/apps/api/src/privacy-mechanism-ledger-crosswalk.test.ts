import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACCOUNTANT_VERSION, GaussianPolicyRecord } from "./privacy-ledger.js";

// #64 crosswalk: every parameter the declared mechanism and its accountant read must map to a field the durable
// ledger freezes, with the same literal or bound. The ledger stores the policy record that the pinned accountant
// re-parses; a field or bound that exists on only one side would let the ledger book a release under a mechanism the
// accountant never composed, or silently drop a declared parameter. This reads the Python sources as text, so it
// runs in the ordinary API suite without the pinned accountant interpreter. It claims nothing about the mechanism's
// privacy: the accounting stays `conditional_accounting_only` and production release stays blocked.
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const accountant = read("services/privacy-accountant/gefi_privacy_accountant/__init__.py");
const adapter = read("apps/api/scripts/accountant-reference.py");
const mechanism = read("services/privacy-accountant/mechanism/mechanism.py");
const ledgerSource = read("apps/api/src/privacy-ledger.ts");

function pythonBlock(source: string, header: string) {
  const start = source.indexOf(header);
  expect(start, `${header} is declared`).toBeGreaterThanOrEqual(0);
  const rest = source.slice(start + header.length);
  const end = rest.search(/\n(?:@|class |def )/);
  return end === -1 ? rest : rest.slice(0, end);
}
const dataclassFields = (source: string, name: string) =>
  [...pythonBlock(source, `class ${name}:`).matchAll(/^ {4}([a-z_]+): /gm)].map((m) => m[1]).sort();
function constant(source: string, name: string) {
  const match = source.match(new RegExp(`^${name} = (.+)$`, "m"));
  expect(match, `${name} is declared`).not.toBeNull();
  const raw = match![1].trim();
  return /^["']/.test(raw) ? raw.slice(1, -1) : Number(raw.replaceAll("_", ""));
}
const literalSet = (text: string) => [...text.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort();
function tsObjectKeys(source: string, opening: string) {
  const start = source.indexOf(opening);
  expect(start, `${opening} is declared`).toBeGreaterThanOrEqual(0);
  let depth = 0, end = start + opening.length - 1;
  for (; end < source.length; end++) {
    if (source[end] === "{" || source[end] === "(") depth++;
    if (source[end] === "}" || source[end] === ")") depth--;
    if (depth === 0) break;
  }
  const body = source.slice(start + opening.length, end);
  // Top-level keys only: nested objects are skipped by tracking depth.
  const keys: string[] = []; let level = 0, token = "";
  for (const ch of body) {
    if ("({[".includes(ch)) level++;
    else if (")}]".includes(ch)) level--;
    if (level === 0 && ch === ":" && /^[a-z_]+$/.test(token.trim())) keys.push(token.trim());
    token = level === 0 && ",;:".includes(ch) ? "" : level === 0 ? token + ch : token;
  }
  return keys.sort();
}
const policy = {
  clip_norm: 1, noise_multiplier: 2, dimensions: 2, roster_size: 3, query: "mean",
  profile: "gefi.central-gaussian.zero-out.v1", adjacency: "zero_out_one_participant_slot", sampling_rate: 1,
};

describe("declared privacy mechanism to durable ledger crosswalk (#64)", () => {
  it("freezes exactly the parameters the accountant's GaussianPolicy declares, under the same profile and accountant", () => {
    expect(Object.keys(GaussianPolicyRecord.shape).sort()).toEqual(dataclassFields(accountant, "GaussianPolicy"));
    expect(Object.keys(policy).sort()).toEqual(Object.keys(GaussianPolicyRecord.shape).sort());
    expect(GaussianPolicyRecord.shape.profile.value).toBe(constant(accountant, "PROFILE"));
    expect(accountant).toContain(`adjacency: str = "${GaussianPolicyRecord.shape.adjacency.value}"`);
    expect(GaussianPolicyRecord.shape.query.options.slice().sort())
      .toEqual(literalSet(accountant.match(/query: Literal\[([^\]]+)\]/)![1]));
    // No amplification by subsampling is declared on either side.
    expect(GaussianPolicyRecord.shape.sampling_rate.value).toBe(1);
    expect(accountant).toContain('_number("sampling_rate", self.sampling_rate, 1.0, 1.0)');
    expect(ACCOUNTANT_VERSION).toBe(constant(accountant, "ACCOUNTANT"));
  });

  it("accepts and refuses each numeric parameter at the accountant's own bounds", () => {
    const post = pythonBlock(accountant, "    def __post_init__(self):");
    const bounds = new Map<string, [number, number, boolean]>();
    for (const m of post.matchAll(/_(number|integer)\("([a-z_]+)", self\.\2, ([^,]+), ([^)]+)\)/g)) {
      const value = (raw: string) => Number(/^[A-Z_]+$/.test(raw.trim()) ? constant(accountant, raw.trim()) : raw.trim());
      bounds.set(m[2], [value(m[3]), value(m[4]), m[1] === "integer"]);
    }
    expect([...bounds.keys()].sort()).toEqual(["clip_norm", "dimensions", "noise_multiplier", "roster_size", "sampling_rate"]);
    expect(bounds.get("dimensions")![1]).toBe(constant(accountant, "MAX_DIMENSIONS"));
    expect(bounds.get("roster_size")![1]).toBe(constant(accountant, "MAX_COHORT"));
    for (const [field, [low, high, integer]] of bounds) {
      expect(GaussianPolicyRecord.safeParse({ ...policy, [field]: low }).success, `${field} at ${low}`).toBe(true);
      expect(GaussianPolicyRecord.safeParse({ ...policy, [field]: high }).success, `${field} at ${high}`).toBe(true);
      const below = integer ? low - 1 : low === 0 ? -Number.MIN_VALUE : low * (1 - 1e-9);
      const above = integer ? high + 1 : high * (1 + 1e-9);
      expect(GaussianPolicyRecord.safeParse({ ...policy, [field]: below }).success, `${field} below ${low}`).toBe(false);
      expect(GaussianPolicyRecord.safeParse({ ...policy, [field]: above }).success, `${field} above ${high}`).toBe(false);
      if (integer) expect(GaussianPolicyRecord.safeParse({ ...policy, [field]: low + 0.5 }).success, `${field} fractional`).toBe(false);
      for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, true, "1"])
        expect(GaussianPolicyRecord.safeParse({ ...policy, [field]: bad }).success, `${field} = ${String(bad)}`).toBe(false);
    }
  });

  it("refuses an undeclared parameter, another profile or replacement adjacency instead of booking it", () => {
    expect(GaussianPolicyRecord.safeParse(policy).success).toBe(true);
    for (const changed of [
      { ...policy, epsilon: 1 },
      { ...policy, profile: constant(mechanism, "VERSION") },
      { ...policy, adjacency: "replace_one_participant" },
      { ...policy, query: "median" },
    ]) expect(GaussianPolicyRecord.safeParse(changed).success, JSON.stringify(changed)).toBe(false);
  });

  it("sends the accountant exactly the exposure and request fields its adapter accepts, and reads back exactly its result", () => {
    const exposureKeys = tsObjectKeys(ledgerSource, "export type GaussianExposure={");
    expect(exposureKeys).toEqual(dataclassFields(accountant, "Exposure"));
    expect(exposureKeys).toEqual(literalSet(adapter.match(/if set\(item\) != \{([^}]+)\}/)![1]));
    expect(literalSet(adapter.match(/if set\(request\) != \{([^}]+)\}/)![1])).toEqual(["delta", "exposures", "protected_scope_id"]);
    expect(ledgerSource).toContain("JSON.stringify({protected_scope_id:scopeId,exposures,delta})");
    expect(tsObjectKeys(ledgerSource, "const resultSchema=z.object({")).toEqual(dataclassFields(accountant, "AccountingResult"));
    expect(accountant).toContain('assurance: str = "conditional_accounting_only"');
    expect(ledgerSource).toContain("assurance:z.literal('conditional_accounting_only')");
  });

  it("keeps the executed discrete mechanism on the accountant's policy type and inside the ledger's bounds", () => {
    expect(mechanism).toMatch(/^from gefi_privacy_accountant import [^\n]*\bGaussianPolicy\b/m);
    expect(mechanism).toContain("if type(policy) is not GaussianPolicy:");
    expect(mechanism).toContain("'policy': asdict(policy)");
    // The mechanism's own limits are narrower than the ledger's, so any policy it can run is one the ledger can freeze.
    expect(constant(mechanism, "MAX_DIMENSIONS") as number).toBeLessThanOrEqual(constant(accountant, "MAX_DIMENSIONS") as number);
    expect(constant(mechanism, "MAX_SLOTS") as number).toBeLessThanOrEqual(constant(accountant, "MAX_COHORT") as number);
    // Its own version names the discrete component; it is not a ledger profile and is refused above.
    expect(constant(mechanism, "VERSION")).not.toBe(constant(accountant, "PROFILE"));
  });
});
