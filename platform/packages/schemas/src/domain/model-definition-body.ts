// #1542: what a saved model definition says. Typed inputs, a closed set of operations over them, and the constraints the
// result must meet. There is nowhere to put code, a script, a file or a network address.
import { z } from "zod";
import { bytesDigest, canonical, digest, Digest, Id } from "./common";

const Decimal = z.string().regex(/^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?$/).refine(value => !/^-0(?:\.0+)?$/.test(value), "negative zero");
const Label = z.string().trim().min(1).max(200);
/** Money is counted in whole minor units of one currency; a rate is a plain ratio, so 5% is 0.05. */
export const Unit = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("money"), currency: z.string().regex(/^[A-Z]{3}$/), minorDigits: z.number().int().min(0).max(6) }),
  z.strictObject({ kind: z.literal("rate") }),
]);
export type Unit = z.infer<typeof Unit>;
const Source = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("caller_supplied") }), z.strictObject({ kind: z.literal("assumption"), reason: Label }),
  z.strictObject({ kind: z.literal("dataset_snapshot"), snapshotId: Id, field: Id }),
]);
const Uncertainty = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("exact") }), z.strictObject({ kind: z.literal("estimate"), note: Label }), z.strictObject({ kind: z.literal("range"), low: Decimal, high: Decimal }),
]);
const Input = z.strictObject({ id: Id, label: Label, unit: Unit, sign: z.enum(["nonnegative", "nonpositive", "any"]), timing: z.enum(["instant", "period_flow", "period_end"]),
  minimum: Decimal, maximum: Decimal, uncertainty: Uncertainty, source: Source });
export const Operation = z.enum(["add", "subtract", "minimum", "maximum", "scale", "ratio"]);
const Formula = z.strictObject({ id: Id, label: Label, operation: Operation, arguments: z.array(Id).min(2).max(32) });
const Constraint = z.strictObject({ id: Id, label: Label, left: Id, relation: z.enum(["at_least", "at_most", "equal"]), right: Id });

const Shape = z.strictObject({
  schemaVersion: z.literal("gefi.model-definition-body.v1"), name: Label, notes: z.array(z.string().trim().min(1).max(1000)).max(32),
  templateId: Id, inputs: z.array(Input).min(1).max(128), formulas: z.array(Formula).min(1).max(256), constraints: z.array(Constraint).max(64),
  outputs: z.array(Id).min(1).max(64), dependencies: z.array(z.strictObject({ id: Id, version: z.string().min(1).max(64), sha256: Digest })).max(32),
});
type Shape = z.infer<typeof Shape>;

type Fraction = { n: bigint; d: bigint };
const fraction = (value: string): Fraction => { const [whole, part = ""] = value.split("."); return { n: BigInt(whole + part), d: 10n ** BigInt(part.length) }; };
const compare = (a: Fraction, b: Fraction) => { const left = a.n * b.d, right = b.n * a.d; return left < right ? -1 : left > right ? 1 : 0; };
const lower = (a: string, b: string) => compare(fraction(a), fraction(b)) < 0;
const same = (a: Unit, b: Unit) => canonical(a) === canonical(b);

/** The unit of every value, or the first reason the graph is not well formed. A formula may use inputs and earlier formulas only. */
function units(body: Shape): Map<string, Unit> | string {
  const known = new Map<string, Unit>();
  for (const input of body.inputs) {
    if (known.has(input.id)) return `duplicate id: ${input.id}`;
    known.set(input.id, input.unit);
    if (lower(input.maximum, input.minimum) || input.sign === "nonnegative" && lower(input.minimum, "0") || input.sign === "nonpositive" && lower("0", input.maximum)) return `range contradicts sign: ${input.id}`;
    if (input.unit.kind === "money" && [input.minimum, input.maximum].some(value => value.includes("."))) return `money is counted in whole minor units: ${input.id}`;
    if (input.uncertainty.kind === "range" && (lower(input.uncertainty.high, input.uncertainty.low) || lower(input.uncertainty.low, input.minimum) || lower(input.maximum, input.uncertainty.high))) return `uncertainty outside range: ${input.id}`;
  }
  for (const formula of body.formulas) {
    if (known.has(formula.id)) return `duplicate id: ${formula.id}`;
    const given = formula.arguments.map(id => known.get(id));
    if (given.some(unit => unit === undefined)) return `uses an unknown or later value: ${formula.id}`;
    const [first, second] = given as [Unit, Unit];
    if (formula.operation === "scale") {
      if (given.length !== 2 || second.kind !== "rate") return `scale needs a value and a rate: ${formula.id}`;
      known.set(formula.id, first);
    } else if (formula.operation === "ratio") {
      if (given.length !== 2 || !same(first, second)) return `ratio needs two values in one unit: ${formula.id}`;
      known.set(formula.id, { kind: "rate" });
    } else {
      if (!given.every(unit => same(unit!, first)) || formula.operation === "subtract" && given.length !== 2) return `mixes units: ${formula.id}`;
      known.set(formula.id, first);
    }
  }
  for (const constraint of body.constraints) {
    const left = known.get(constraint.left), right = known.get(constraint.right);
    if (!left || !right || !same(left, right)) return `compares different units: ${constraint.id}`;
  }
  if (new Set(body.constraints.map(row => row.id)).size !== body.constraints.length) return "duplicate constraint";
  if (body.outputs.some(id => !known.has(id)) || new Set(body.outputs).size !== body.outputs.length) return "unknown or repeated output";
  if (new Set(body.dependencies.map(row => row.id)).size !== body.dependencies.length) return "duplicate dependency";
  return known;
}
export const ModelDefinitionBody = Shape.superRefine((body, context) => { const result = units(body); if (typeof result === "string") context.addIssue({ code: "custom", message: result }); });
export type ModelDefinitionBody = z.infer<typeof ModelDefinitionBody>;

/** Everything but the notes. A label is material: a reader who sees "Revenue" relies on it as much as on the number. */
export function materialPart(body: ModelDefinitionBody) { const { notes: _notes, ...rest } = body; return rest; }
export const bodyDigest = (body: ModelDefinitionBody) => digest("model-definition-body", body);
export const materialDigest = (body: ModelDefinitionBody) => digest("model-definition-material", materialPart(body));

/** The digest a pinned Python model takes of its own input: SHA-256 of sorted, compact JSON, as in `venture_sensitivity.input_digest`. */
export const calculationInputDigest = (input: unknown) => bytesDigest(new TextEncoder().encode(canonical(input)));

/** What differs between two definitions, one line per input, formula, constraint, dependency or setting. */
export function definitionChanges(from: ModelDefinitionBody, to: ModelDefinitionBody) {
  const changes: { path: string; kind: "added" | "removed" | "changed"; material: boolean }[] = [];
  const note = (path: string, before: unknown, after: unknown, material = true) => {
    if (before === undefined || after === undefined) { if (before !== after) changes.push({ path, kind: before === undefined ? "added" : "removed", material }); }
    else if (canonical(before) !== canonical(after)) changes.push({ path, kind: "changed", material });
  };
  const [a, b] = [materialPart(from), materialPart(to)];
  for (const key of ["inputs", "formulas", "constraints", "dependencies"] as const) {
    const rows = [a[key], b[key]].map(list => new Map((list as { id: string }[]).map(row => [row.id, row])));
    for (const id of new Set([...rows[0]!.keys(), ...rows[1]!.keys()])) note(`${key}.${id}`, rows[0]!.get(id), rows[1]!.get(id));
    note(`${key} order`, [...rows[0]!.keys()].filter(id => rows[1]!.has(id)), [...rows[1]!.keys()].filter(id => rows[0]!.has(id)));
  }
  for (const key of ["name", "templateId", "outputs"] as const) note(key, a[key], b[key]);
  note("notes", from.notes, to.notes, false);
  return changes;
}

export type Evaluation = { status: "computed"; outputs: Record<string, string>; constraints: { id: string; holds: boolean }[] } | { status: "refused"; reason: string; at: string };
/** Exact arithmetic on the approved operations. Money is rounded half to even once, on output; a rate is shown to 12 places. */
export function evaluateDefinition(body: ModelDefinitionBody, values: Readonly<Record<string, string>>): Evaluation {
  const known = new Map<string, Fraction>(), refused = (reason: string, at: string): Evaluation => ({ status: "refused", reason, at });
  const extra = Object.keys(values).find(id => !body.inputs.some(input => input.id === id));
  if (extra !== undefined) return refused("unknown_input", extra);
  for (const input of body.inputs) {
    const raw = Object.hasOwn(values, input.id) ? values[input.id] : undefined;
    if (raw === undefined) return refused("input_missing", input.id);
    if (!Decimal.safeParse(raw).success || input.unit.kind === "money" && raw.includes(".")) return refused("input_malformed", input.id);
    if (lower(raw, input.minimum) || lower(input.maximum, raw)) return refused("input_out_of_range", input.id);
    known.set(input.id, fraction(raw));
  }
  for (const formula of body.formulas) {
    const given = formula.arguments.map(id => known.get(id)!), [first, second] = given as [Fraction, Fraction];
    const add = (a: Fraction, b: Fraction) => ({ n: a.n * b.d + b.n * a.d, d: a.d * b.d });
    let result: Fraction;
    if (formula.operation === "add") result = given.reduce(add);
    else if (formula.operation === "subtract") result = add(first, { n: -second.n, d: second.d });
    else if (formula.operation === "scale") result = { n: first.n * second.n, d: first.d * second.d };
    else if (formula.operation === "ratio") {
      if (second.n === 0n) return refused("division_by_zero", formula.id);
      const sign = second.n < 0n ? -1n : 1n;
      result = { n: sign * first.n * second.d, d: sign * first.d * second.n };
    } else result = given.reduce((a, b) => (compare(a, b) < 0) === (formula.operation === "minimum") ? a : b);
    known.set(formula.id, result);
  }
  const unitOf = units(body) as Map<string, Unit>;
  const shown = (id: string) => {
    const { n, d } = known.get(id)!, places = unitOf.get(id)!.kind === "money" ? 0 : 12, top = (n < 0n ? -n : n) * 10n ** BigInt(places);
    let q = top / d; const twice = 2n * (top % d);
    if (twice > d || twice === d && q % 2n === 1n) q += 1n;
    const digits = q.toString().padStart(places + 1, "0"), text = places ? `${digits.slice(0, -places)}.${digits.slice(-places)}`.replace(/\.?0+$/, "") : digits;
    return n < 0n && q !== 0n ? `-${text}` : text;
  };
  return { status: "computed", outputs: Object.fromEntries(body.outputs.map(id => [id, shown(id)])), constraints: body.constraints.map(row => {
    const order = compare(known.get(row.left)!, known.get(row.right)!);
    return { id: row.id, holds: row.relation === "equal" ? order === 0 : row.relation === "at_least" ? order >= 0 : order <= 0 };
  }) };
}

const Values = z.record(Id, z.string().max(64));
/** A definition with the inputs it ran on and what came out, sealed so that a later reader can recompute it. */
export async function definitionPackage(body: ModelDefinitionBody, values: Record<string, string>) {
  const content = { schemaVersion: "gefi.model-definition-package.v1" as const, body: ModelDefinitionBody.parse(body), values: Values.parse(values), result: evaluateDefinition(body, values) };
  return { ...content, packageSha256: await digest("model-definition-package", content) };
}
export type DefinitionPackage = Awaited<ReturnType<typeof definitionPackage>>;

/**
 * Recompute a package, then run the candidate definition on the same inputs. An approval of the packaged definition
 * reaches the candidate only if the package reproduces, nothing material changed and every dependency is exactly the
 * packaged one. Outputs whose unit changed are shown side by side but never as a difference.
 */
export async function replayDefinition(packed: DefinitionPackage, candidate: unknown, available: readonly { id: string; version: string; sha256: string }[]) {
  const { packageSha256, ...content } = packed, body = ModelDefinitionBody.parse(content.body), next = ModelDefinitionBody.parse(candidate);
  if (await digest("model-definition-package", content) !== packageSha256) return { status: "refused" as const, reason: "package_altered" as const };
  if (canonical(evaluateDefinition(body, content.values)) !== canonical(content.result)) return { status: "refused" as const, reason: "not_reproduced" as const };
  const changes = definitionChanges(body, next), blockers = changes.filter(change => change.material).map(change => `${change.kind}: ${change.path}`);
  for (const wanted of [...body.dependencies, ...next.dependencies.filter(row => !body.dependencies.some(old => canonical(old) === canonical(row)))]) {
    if (!available.some(row => canonical(row) === canonical(wanted))) blockers.push(`incompatible dependency: ${wanted.id}@${wanted.version}`);
  }
  const result = evaluateDefinition(next, content.values), [before, after] = [units(body), units(next)] as [Map<string, Unit>, Map<string, Unit>];
  const value = (of: Evaluation, id: string) => of.status === "computed" && Object.hasOwn(of.outputs, id) ? of.outputs[id]! : null;
  return { status: "replayed" as const, approvalCarries: blockers.length === 0, blockers, changes, result, comparison: [...new Set([...body.outputs, ...next.outputs])].map(id => {
    const [old, now] = [value(content.result, id), value(result, id)], comparable = old !== null && now !== null && same(before.get(id)!, after.get(id)!);
    return { id, packaged: old, candidate: now, comparable, equal: comparable ? old === now : null };
  }) };
}
