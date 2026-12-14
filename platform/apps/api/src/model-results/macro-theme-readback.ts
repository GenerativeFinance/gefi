import { z } from "zod";
import { bytesDigest, canonical, digest, immutable, Scope, Digest, Id, type Scope as ProjectScope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, verifyManifest, type RunManifest } from "@gefi/schemas/domain/manifests";

const format = "gfm55-theme-exposure-v1";
export const MACRO_THEME_ROLE = "macro_theme_exposure";
export const MACRO_PRODUCER_SHA256 = "f4adf1c63eceac99c4d5df0791f0d01d0dee26ab672cd51fec38b8e9fdb35fcb";
const name = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const decimal = z.string().regex(/^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?$/);
const date = z.iso.date();
const definitionSchema = z.object({ id: Id, version: Id, effectiveFrom: date, effectiveThrough: date,
  themes: z.array(name).min(1).max(50), constituents: z.array(z.object({ id: Id, assetId: name,
    issuerId: name.nullable(), countryId: name.nullable(), weight: decimal,
    loadings: z.record(name, decimal).nullable() }).strict()).min(1).max(500) }).strict();
const inputSchema = z.object({
  series: z.array(z.object({ id: name, theme: name, sign: z.union([z.literal(1), z.literal(-1)]), scale: decimal }).strict()).min(1).max(50),
  releases: z.array(z.object({ series: name, period: z.string().max(128), value: decimal, publishedOn: date }).strict()).max(5000),
  consensus: z.array(z.object({ series: name, period: z.string().max(128), value: decimal, snapshotOn: date }).strict()).max(5000),
  assets: z.array(z.object({ id: name, exposures: z.record(name, decimal) }).strict()).min(1).max(50),
  events: z.array(z.object({ id: name, signalOn: date, tradeOn: date, forwardReturns: z.record(name, decimal) }).strict()).length(1),
  policy: z.object({ positionScale: decimal, maxGrossPosition: decimal }).passthrough(),
  requestedAssurance: z.literal("none"),
}).passthrough();
const nativeSchema = z.object({ model: z.literal("GF-M55"), modelVersion: z.literal("macro-signal-1.0.0"),
  computationStatus: z.literal("computed_provisional"), configurationSha256: Digest,
  events: z.array(z.object({ id: name, signalOn: date, tradeOn: date,
    inputsUsed: z.array(z.object({ series: name, period: z.string(), firstPublishedOn: date,
      firstReleaseValue: z.number().finite(), consensus: z.number().finite(), standardisedSurprise: z.number().finite() }).passthrough()).max(50),
    themeScores: z.record(name, z.number().finite()), positions: z.record(name, z.number().finite()),
    grossExposure: z.number().finite(), netExposure: z.number().finite(), grossScaleFactor: z.number().finite() }).passthrough()).length(1),
}).passthrough();
const parametersSchema = z.object({ scope: z.literal("synthetic_macro_theme_exposure_readback"), input: inputSchema, definition: definitionSchema }).strict();
const envelopeSchema = z.object({ runId: Id, attemptId: Id, manifestId: Digest, modelVersionId: Id,
  output: z.object({ format: z.literal(format), scope: z.literal("synthetic_macro_theme_exposure_readback"),
    configurationSha256: Digest, nativeOutput: nativeSchema, projection: z.json() }).strict() }).strict();
const selectionSchema = z.object({ scope: Scope, resultId: Id, definitionId: Id, definitionVersion: Id,
  definitionSha256: Digest, signalOn: date }).strict();
export type MacroThemeSelection = z.infer<typeof selectionSchema>;
export type MacroThemeReadPorts = {
  // Server-composed ports over CURRENT authorized evidence/run/artifact reads.
  // No HTTP caller may supply these callbacks or establish authorization here.
  getResult(scope: ProjectScope, id: string): Promise<unknown>;
  getRun(scope: ProjectScope, runId: string): Promise<{ manifest: RunManifest; attempts: Attempt[] }>;
  retrieveArtifact(scope: ProjectScope, resultId: string, role: string): Promise<{ receipt: OutputReceipt; bytes: Uint8Array }>;
};
const fail = (code: string): never => { throw new Error(`macro_theme_${code}`); };
const hash = (v: unknown) => bytesDigest(new TextEncoder().encode(canonical(v)));
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
type Rational = { n: bigint; d: bigint };
const gcd = (a: bigint, b: bigint): bigint => b ? gcd(b, a % b) : a < 0n ? -a : a;
function fraction(n: bigint, d = 1n): Rational {
  if (!d) fail("zero_denominator"); if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d); return { n: n / g, d: d / g };
}
function r(v: string): Rational {
  if (v.includes("/")) { const [n, d] = v.split("/"); return fraction(BigInt(n!), BigInt(d!)); }
  const negative = v.startsWith("-"), [w, f = ""] = (negative ? v.slice(1) : v).split(".");
  return fraction(BigInt(w! + f) * (negative ? -1n : 1n), 10n ** BigInt(f.length));
}
const add = (a: Rational, b: Rational) => fraction(a.n * b.d + b.n * a.d, a.d * b.d);
const mul = (a: Rational, b: Rational) => fraction(a.n * b.n, a.d * b.d);
const div = (a: Rational, b: Rational) => fraction(a.n * b.d, a.d * b.n);
const abs = (a: Rational) => fraction(a.n < 0n ? -a.n : a.n, a.d);
const sum = (xs: Rational[]) => xs.reduce(add, r("0"));
const str = (a: Rational) => a.d === 1n ? a.n.toString() : `${a.n}/${a.d}`;
const num = (a: Rational) => { const v = Number(a.n) / Number(a.d); if (!Number.isFinite(v) || (v === 0 && a.n !== 0n)) fail("metric_range"); return v; };
const near = (a: number, b: Rational) => Math.abs(a - num(b)) <= 1e-12;

/** Exact aggregation of declared positions/loadings. Selected release identities
 * are matched to source values; first/latest vintage selection stays upstream. */
async function projection(c: z.infer<typeof inputSchema>, native: z.infer<typeof nativeSchema>, definition: z.infer<typeof definitionSchema>) {
  const event = c.events[0]!, row = native.events[0]!;
  if (Object.entries(event).some(([k, v]) => ["id", "signalOn", "tradeOn"].includes(k) && row[k] !== v)) fail("event_identity");
  const themes = [...new Set(c.series.map(s => s.theme))].sort();
  if (definition.effectiveFrom > row.signalOn || definition.effectiveThrough < row.signalOn) fail("definition_not_effective");
  if (!same(themes, definition.themes) || new Set(c.series.map(s => s.id)).size !== c.series.length
    || new Set(c.assets.map(a => a.id)).size !== c.assets.length) fail("definition_identity");
  const selected = new Set<string>(), components = new Map<string, Rational[]>();
  for (const u of row.inputsUsed) {
    const s = c.series.find(s => s.id === u.series);
    if (!s || selected.has(u.series)) fail("selected_source_identity"); selected.add(u.series);
    const releases = c.releases.filter(v => v.series === u.series && v.period === u.period && v.publishedOn === u.firstPublishedOn);
    const consensus = c.consensus.filter(v => v.series === u.series && v.period === u.period);
    if (releases.length !== 1 || consensus.length !== 1 || u.firstPublishedOn > row.signalOn) fail("selected_source_binding");
    const release = releases[0]!, k = consensus[0]!;
    if (k.snapshotOn >= release.publishedOn || !near(u.firstReleaseValue, r(release.value)) || !near(u.consensus, r(k.value))) fail("selected_source_value");
    const z = div(add(r(release.value), mul(r("-1"), r(k.value))), r(s!.scale));
    if (!near(u.standardisedSurprise, z)) fail("selected_surprise");
    components.set(s!.theme, [...(components.get(s!.theme) ?? []), mul(r(String(s!.sign)), z)]);
  }
  const scores = Object.fromEntries(themes.map(t => { const vs = components.get(t) ?? []; return [t, vs.length ? div(sum(vs), r(String(vs.length))) : r("0")]; }));
  if (!same(Object.keys(row.themeScores).sort(), themes) || themes.some(t => !near(row.themeScores[t]!, scores[t]!))) fail("theme_score");
  const raw = c.assets.map(a => [a.id, mul(r(c.policy.positionScale), sum(themes.map(t => mul(r(a.exposures[t] ?? "0"), scores[t]!))))] as const);
  const grossRaw = sum(raw.map(([, v]) => abs(v))), cap = r(c.policy.maxGrossPosition);
  const scale = grossRaw.n && grossRaw.n * cap.d > cap.n * grossRaw.d ? div(cap, grossRaw) : r("1");
  const positions = Object.fromEntries(raw.map(([a, v]) => [a, mul(scale, v)]));
  if (!same(Object.keys(row.positions).sort(), Object.keys(positions).sort()) || Object.entries(positions).some(([a, v]) => !near(row.positions[a]!, v))) fail("native_position");
  const gross = sum(Object.values(positions).map(abs)), net = sum(Object.values(positions));
  if (!near(row.grossExposure, gross) || !near(row.netExposure, net) || !near(row.grossScaleFactor, scale)) fail("native_totals");
  const members = definition.constituents;
  if (new Set(members.map(m => m.id)).size !== members.length) fail("constituent_identity");
  for (const m of members) {
    const weight = r(m.weight);
    if (!Object.hasOwn(positions, m.assetId) || weight.n < 0n || weight.n > weight.d) fail("constituent_weight");
    if (m.loadings && (!same(Object.keys(m.loadings).sort(), themes) || Object.values(m.loadings).some(v => num(abs(r(v))) > 100))) fail("constituent_loading");
  }
  for (const a of c.assets) {
    const rows = members.filter(m => m.assetId === a.id);
    if (str(sum(rows.map(m => r(m.weight)))) !== "1") fail("constituent_weights_must_sum_to_one");
    if (rows.every(m => m.loadings !== null) && themes.some(t => str(sum(rows.map(m => mul(r(m.weight), r(m.loadings![t]!))))) !== str(r(a.exposures[t] ?? "0")))) fail("constituent_loading_mismatch");
  }
  const contributions = members.map(m => { const capital = mul(positions[m.assetId]!, r(m.weight)); return { ...m,
    netCapital: str(capital), grossCapital: str(abs(capital)), themes: Object.fromEntries(themes.map(t =>
      [t, m.loadings ? str(mul(capital, r(m.loadings[t]!))) : capital.n ? null : "0"])) }; });
  const unresolved = sum(contributions.filter(v => v.issuerId === null || v.countryId === null || v.loadings === null).map(v => r(v.grossCapital)));
  const totals = Object.fromEntries(themes.map(t => { const values = contributions.map(v => v.themes[t]); const known = str(sum(values.filter(v => v !== null).map(v => r(v!))));
    return [t, { knownPartial: known, full: values.some(v => v === null) ? null : known }]; }));
  function groups(key: "issuerId" | "countryId") {
    const ids = [...new Set(contributions.map(v => v[key]).filter(v => v !== null))].sort();
    const unknown = contributions.filter(v => v[key] === null);
    return { status: unknown.some(v => r(v.grossCapital).n !== 0n) ? "partial" : "complete",
      knownGroups: Object.fromEntries(ids.map(id => { const rows = contributions.filter(v => v[key] === id); return [id, {
        netCapitalKnown: str(sum(rows.map(v => r(v.netCapital)))), grossCapitalKnown: str(sum(rows.map(v => r(v.grossCapital)))),
        themeKnownPartial: Object.fromEntries(themes.map(t => [t, str(sum(rows.map(v => v.themes[t]).filter(v => v !== null).map(v => r(v!))))])) }]; })),
      unresolvedNetCapital: str(sum(unknown.map(v => r(v.netCapital)))), unresolvedGrossCapital: str(sum(unknown.map(v => r(v.grossCapital)))) };
  }
  const nativeThemes = Object.fromEntries(themes.map(t => {
    const exposure = sum(c.assets.map(a => mul(positions[a.id]!, r(a.exposures[t] ?? "0"))));
    return [t, str(exposure)];
  }));
  return { definitionId: definition.id, definitionVersion: definition.version, definitionSha256: await hash(definition),
    effectiveFrom: definition.effectiveFrom, effectiveThrough: definition.effectiveThrough,
    eventId: row.id, signalOn: row.signalOn, tradeOn: row.tradeOn,
    positions: Object.fromEntries(Object.entries(positions).map(([a, v]) => [a, str(v)])), gross: str(gross), net: str(net),
    nativeThemes,
    themes: totals, constituents: contributions, issuers: groups("issuerId"), countries: groups("countryId"),
    unresolvedActiveGross: str(unresolved), resolvedActiveGross: str(add(gross, mul(r("-1"), unresolved))),
    resolvedGrossFraction: gross.n ? str(div(add(gross, mul(r("-1"), unresolved)), gross)) : null,
    availability: unresolved.n ? "partial" : gross.n ? "complete" : "no_active_exposure" };
}
type Projection = Awaited<ReturnType<typeof projection>>;
function metrics(p: Projection) {
  const out: ExperimentResult["metrics"] = [];
  const add = (id: string, value: string | null, unit: string) => { out.push({ id, value: value === null ? null : num(r(value)), unit, denominator: 1, interval: null }); };
  for (const [key, id] of [["gross", "gross-capital"], ["net", "net-capital"], ["unresolvedActiveGross", "unresolved-active-gross"]] as const) add(id, p[key], "fraction_of_capital");
  add("full-lookthrough-ready", r(p.unresolvedActiveGross).n ? null : "1", "indicator");
  for (const t of Object.keys(p.themes).sort()) {
    for (const [label, value] of Object.entries(p.themes[t]!)) add(`theme-${t}-${label}`, value, "capital_x_theme_loading");
    add("native-asset-map-" + t, p.nativeThemes[t]!, "capital_x_theme_loading");
  }
  for (const dim of ["issuers", "countries"] as const) for (const [id, g] of Object.entries(p[dim].knownGroups)) {
    add(`${dim}-${id}-known-net`, g.netCapitalKnown, "fraction_of_capital");
    for (const [t, v] of Object.entries(g.themeKnownPartial)) add(`${dim}-${id}-known-${t}`, v, "capital_x_theme_loading");
  }
  return out;
}

/** No new route/admission/registry. Read ALREADY admitted synthetic evidence. */
export async function readMacroThemeExposure(ports: MacroThemeReadPorts, raw: MacroThemeSelection) {
  const selection = selectionSchema.parse(raw), result = ExperimentResult.parse(await ports.getResult(selection.scope, selection.resultId));
  if (result.id !== selection.resultId || !same(result.scope, selection.scope)) fail("result_identity");
  const run = await ports.getRun(selection.scope, result.wire.runId), manifest = await verifyManifest(run.manifest), b = manifest.body;
  const attempt = run.attempts.map(v => Attempt.parse(v)).find(v => v.id === result.attemptId);
  if (!attempt || attempt.runId !== result.wire.runId || attempt.manifestId !== manifest.manifestId || attempt.parentAttemptId !== result.parentAttemptId
    || result.manifestId !== manifest.manifestId || !same(b.scope, selection.scope)) fail("lineage");
  if (b.modelDefinitionId !== "model-global-macro-signal-engine" || b.modelVersionId !== "macro-signal-1_0_0"
    || b.numericalSemanticsId !== format || b.engine.sha256 !== MACRO_PRODUCER_SHA256
    || b.engine.mediaType !== "text/x-python" || b.requestedAssurance !== "none") fail("model_identity");
  if (result.environmentDigest !== b.environmentDigest || result.wire.sourceRevision !== b.sourceRevision
    || result.configurationDigest !== await digest("configuration", b.parameters) || !same(result.dataVersions, b.datasets.map(v => v.snapshotId))) fail("provenance");
  const params = parametersSchema.parse(b.parameters), d = params.definition;
  if (d.id !== selection.definitionId || d.version !== selection.definitionVersion || await hash(d) !== selection.definitionSha256
    || params.input.events[0]!.signalOn !== selection.signalOn) fail("selected_definition");
  const { receipt: rawReceipt, bytes } = await ports.retrieveArtifact(selection.scope, result.id, MACRO_THEME_ROLE), receipt = OutputReceipt.parse(rawReceipt);
  if (!same(receipt.scope, selection.scope) || receipt.manifestId !== manifest.manifestId || receipt.attemptId !== result.attemptId
    || receipt.runId !== result.wire.runId || receipt.modelVersionId !== b.modelVersionId
    || !result.artifacts.some(v => v.role === MACRO_THEME_ROLE && v.receiptId === receipt.id)) fail("receipt_binding");
  if (bytes.byteLength > Math.min(b.ceilings.artifactBytes, 1048576) || bytes.byteLength !== receipt.artifact.bytes
    || await bytesDigest(bytes) !== receipt.artifact.sha256 || receipt.artifact.mediaType !== "application/json") fail("artifact_bytes");
  const wire = envelopeSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  if (wire.runId !== attempt!.runId || wire.attemptId !== attempt!.id || wire.manifestId !== manifest.manifestId || wire.modelVersionId !== b.modelVersionId
    || wire.output.configurationSha256 !== await hash(params.input) || wire.output.nativeOutput.configurationSha256 !== wire.output.configurationSha256) fail("artifact_binding");
  const p = await projection(params.input, wire.output.nativeOutput, d);
  if (!same(p, wire.output.projection)) fail("projection_totals");
  if (!same(result.metrics, metrics(p))) fail("reported_metrics");
  const status = p.availability === "partial" ? "inconclusive" : "passed";
  if (result.wire.status !== status || result.states.computation !== status) fail("availability_status");
  if (!same(await ports.getResult(selection.scope, result.id), result)) fail("result_changed");
  return immutable({ resultId: result.id, runId: attempt!.runId, attemptId: attempt!.id, manifestId: manifest.manifestId,
    receiptId: receipt.id, artifactSha256: receipt.artifact.sha256, modelVersion: wire.output.nativeOutput.modelVersion,
    configurationSha256: wire.output.configurationSha256, projection: p, scope: wire.output.scope });
}
