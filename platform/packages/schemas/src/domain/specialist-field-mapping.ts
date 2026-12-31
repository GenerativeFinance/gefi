import { canonical, digest } from "./common";
import { SpecialistRequest } from "./specialist-request";

/** Binds each argument of a runway explanation to one field of an admitted GF-M38 run (#2261).
 *
 * A caller names a field and states what it believes the field holds. The value is read from the admitted record, and any
 * difference refuses. The organization, the project and every limit come from the session, never from the request. The
 * rule and the reasons are explained in `ci/intelligence/specialists/field_mapping.py`; this is a separate implementation,
 * and both are held to `ci/intelligence/specialists/fixtures/field-mapping-v1.json`. No route, tool or model is connected. */
const MAPPING = "gefi.intel.field-mapping.v1", RECORD = "gefi.intel.admitted-run.v1", LINEAGE = "gefi.intel.field-lineage.v1";
const STATES = ["unverified", "simulated", "human_reviewed"] as const;
export type EvidenceState = (typeof STATES)[number];
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Tree = { [key: string]: Json };

type Rule = { path: string; unit: "minor" | "minor_per_month" | "months" | "date"; basis: "supplied" | "calculated" | "projected"; period: "start" | "first_month" | "horizon" | "named"; optional?: true };
const FIELDS: ReadonlyMap<string, Rule> = new Map<string, Rule>([
  ["opening_cash", { path: "input.cash.openingCashMinor", unit: "minor", basis: "supplied", period: "start" }],
  ["monthly_receipts", { path: "input.cash.monthlyReceiptsMinor", unit: "minor_per_month", basis: "supplied", period: "first_month" }],
  ["monthly_payments", { path: "input.cash.monthlyPaymentsMinor", unit: "minor_per_month", basis: "supplied", period: "horizon" }],
  ["net_burn", { path: "output.projection.currentNetBurnMinor", unit: "minor_per_month", basis: "calculated", period: "first_month" }],
  ["static_runway", { path: "output.projection.staticRunway", unit: "months", basis: "calculated", period: "start" }],
  ["closing_cash", { path: "output.projection.periods.closingMinor", unit: "minor", basis: "projected", period: "named", optional: true }],
  ["zero_cash_date", { path: "output.projection.zeroCashCrossing.date", unit: "date", basis: "projected", period: "horizon", optional: true }],
]);
const STATED = ["value", "scale", "unit", "currency", "basis", "period"] as const;
const RECORD_FIELDS = ["dataset", "engine_sha256", "input", "model", "organization", "output", "project", "purposes", "record_digest", "run", "schema", "state"];

/** What the signed-in person may use now. `revoked` is null when the list could not be read. */
export type MappingSession = {
  organization: string; project: string; models: readonly { model_id: string; version: string }[];
  states: readonly EvidenceState[]; maxAgeDays: number; revoked: readonly string[] | null; today: string;
};
export type AdmittedRun = {
  schema: string; organization: string; project: string; run: string; model: { model_id: string; version: string }; engine_sha256: string;
  dataset: { dataset_id: string; revision: string; sha256: string }; purposes: string[]; state: string; input: Tree; output: Tree; record_digest: string;
};
type Stated = { value: string; scale: number; unit: string; currency: string | null; basis: string; period: string };
export type MappedField = Stated & { name: string; path: string; lineage: string };
export type FieldMapping = {
  schema: typeof MAPPING; request_id: string; organization: string; project: string; run: string; model: AdmittedRun["model"]; engine_sha256: string;
  dataset: AdmittedRun["dataset"]; purpose: string; evidence_state: string; record_digest: string; arguments: MappedField[]; mapping_digest: string;
};

/** `message` is the stable reason. */
export class MappingRefusal extends Error {}
const refuse = (reason: string): never => { throw new MappingRefusal(reason); };

const TOKEN = /"(?:[^"\\]|\\.)*"|[{}[\],:]|-?\d[\d.eE+-]*/g;
/** `JSON.parse` keeps the last of two equal keys and rounds long numbers, so both are looked for in the text itself. */
function exactText(text: string): boolean {
  const open: (Set<string> | null)[] = [];
  const tokens = text.match(TOKEN) ?? [];
  return tokens.every((token, i) => {
    if (token === "{") open.push(new Set());
    else if (token === "[") open.push(null);
    else if (token === "}" || token === "]") open.pop();
    else if (token[0] === '"') {
      const keys = open.at(-1);
      if (!keys || tokens[i + 1] !== ":") return true;
      const key = JSON.parse(token) as string;
      return !keys.has(key) && Boolean(keys.add(key));
    } else if (token !== "," && token !== ":") return /^(?:0|-?[1-9]\d*)$/.test(token) && Number.isSafeInteger(Number(token));
    return true;
  });
}
function read(text: string): SpecialistRequest {
  let value: unknown;
  try {
    if (typeof text !== "string" || new TextEncoder().encode(text).length > 16_384 || /\p{Surrogate}/u.test(text)) return refuse("json_not_exact");
    value = JSON.parse(text);
  } catch { return refuse("json_not_exact"); }
  if (!exactText(text)) return refuse("json_not_exact");
  const parsed = SpecialistRequest.safeParse(value);
  return parsed.success ? parsed.data : refuse("request_invalid");
}

const isTree = (value: unknown): value is Tree => typeof value === "object" && value !== null && !Array.isArray(value);
const at = (value: Json | undefined, path: string): Json | undefined =>
  path.split(".").reduce<Json | undefined>((node, key) => isTree(node) && Object.hasOwn(node, key) ? node[key] : undefined, value);
const hasKeys = (value: object, keys: readonly string[]) => Object.keys(value).sort().join() === [...keys].sort().join();
const isMoney = (value: unknown): value is string => typeof value === "string" && /^(?:0|-?[1-9]\d{0,18})$/.test(value);
const isCount = (value: unknown): value is string => isMoney(value) && !value.startsWith("-");
const isDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

function stated(value: Record<string, unknown>): { run: string; fields: Map<string, Stated & { path: string }> } {
  const { run, fields } = value, found = new Map<string, Stated & { path: string }>();
  if (!hasKeys(value, ["run", "fields"]) || typeof run !== "string" || !Array.isArray(fields)) return refuse("arguments_invalid");
  for (const item of fields as unknown[]) {
    if (!isTree(item) || !hasKeys(item, ["name", "path", ...STATED]) || typeof item.scale !== "number"
      || !["name", "path", "value", "unit", "basis", "period"].every(key => typeof item[key] === "string")
      || item.currency !== null && typeof item.currency !== "string") return refuse("arguments_invalid");
    const name = item.name as string;
    if (!FIELDS.has(name)) return refuse("argument_unknown");
    if (found.has(name)) return refuse(`argument_repeated:${name}`);
    found.set(name, item as unknown as Stated & { path: string });
  }
  return { run, fields: found };
}

/** Whether a sealed record has the parts that the checks read. The amounts are checked one by one later. */
function shaped(record: AdmittedRun): boolean {
  const texts = (value: unknown, keys: string[]) => isTree(value) && hasKeys(value, keys) && Object.values(value).every(item => typeof item === "string");
  return texts(record.model, ["model_id", "version"]) && texts(record.dataset, ["dataset_id", "revision", "sha256"]) && Array.isArray(record.purposes) && isTree(record.input) && isTree(record.output);
}

/** The admitted record with its digest. For the server code that reads a stored run, not for a caller. */
export async function sealRun(body: Omit<AdmittedRun, "schema" | "record_digest">): Promise<AdmittedRun> {
  const record = { schema: RECORD, ...body };
  return { ...record, record_digest: await digest(RECORD, record) };
}

/** Whether `record` is a whole admitted record that nobody has changed since it was sealed. */
export async function isSealed(record: AdmittedRun): Promise<boolean> {
  const { record_digest: sealed, ...body } = record;
  return hasKeys(record, RECORD_FIELDS) && record.schema === RECORD && (STATES as readonly string[]).includes(record.state) && sealed === await digest(RECORD, body) && shaped(record);
}

async function admitted(request: SpecialistRequest, run: string, session: MappingSession, records: readonly AdmittedRun[]): Promise<AdmittedRun> {
  if (!session.models.some(model => model.model_id === request.model.model_id && model.version === request.model.version)) return refuse("model_version_not_entitled");
  if (session.revoked === null) return refuse("revocation_state_unavailable");
  const held = request.project !== session.project ? []
    : records.filter(record => record.organization === session.organization && record.project === session.project && record.run === run);
  const record = held[0];
  if (!record || held.length > 1) return refuse(record ? "record_ambiguous" : "record_not_available");
  if (!await isSealed(record)) return refuse("record_damaged");
  if (canonical(record.model) !== canonical(request.model)) return refuse("record_version_mismatch");
  const [dataset, ...more] = request.datasets;
  if (!dataset || more.length || (["dataset_id", "revision", "sha256"] as const).some(key => dataset[key] !== record.dataset[key])) return refuse("dataset_mismatch");
  if (!record.purposes.includes(dataset.use)) return refuse("purpose_not_permitted");
  if (session.revoked.includes(record.record_digest) || session.revoked.includes(record.dataset.sha256)) return refuse("evidence_revoked");
  if (!(session.states as readonly string[]).includes(record.state)) return refuse("evidence_state_not_accepted");
  const observed = record.input.sourceObservedOn, age = isDate(observed) ? (Date.parse(session.today) - Date.parse(observed)) / 86_400_000 : -1;
  return age >= 0 && age <= session.maxAgeDays ? record : refuse("evidence_stale");
}

function held(record: AdmittedRun, name: string, rule: Rule, asked: string): Stated {
  const projection = record.output.projection, months = at(projection, "periods");
  if (!Array.isArray(months) || !months.length || !months.every(month => isTree(month) && isDate(month.startDate) && isDate(month.endExclusive))) return refuse("record_damaged");
  const rows = months as Tree[], spans = rows.map(month => `${month.startDate as string}/${month.endExclusive as string}`);
  const start = String(at(projection, "startDate")), end = String(at(projection, "endExclusive"));
  const period = { start, first_month: spans[0]!, horizon: `${start}/${end}`, named: asked }[rule.period];
  let value: Json | undefined;
  if (rule.period === "named") {
    if (spans.filter(span => span === period).length !== 1) return refuse(`period_not_available:${name}`);
    value = rows[spans.indexOf(period)]![rule.path.split(".").at(-1)!];
  } else value = at({ input: record.input, output: record.output }, rule.path);
  if (rule.unit === "months") {
    const top = at(value, "numerator"), bottom = at(value, "denominator");
    value = at(value, "status") === "finite" && isCount(top) && isCount(bottom) && bottom !== "0" ? `${top}/${bottom}` : null;
  } else if (!(rule.unit === "date" ? isDate(value) : isMoney(value))) value = null;
  if (typeof value !== "string") return refuse(`value_absent:${name}`);
  const money = rule.unit === "minor" || rule.unit === "minor_per_month";
  return { value, scale: money ? at(record.input, "cash.minorDigits") as number : 0, unit: rule.unit, currency: money ? at(record.input, "cash.currency") as string : null, basis: rule.basis, period };
}

/** The mapping for one request, whatever the order of its fields. Throws `MappingRefusal`. */
export async function bindFields(text: string, session: MappingSession, records: readonly AdmittedRun[]): Promise<FieldMapping> {
  const request = read(text), { role, subrole, tool } = request.specialist;
  if (role !== "corporate-finance" || subrole !== null || tool !== "explain-runway") return refuse("operation_unsupported");
  if (request.model.model_id !== "model-startup-runway-tracker" || request.model.version !== "runway-1.0.0") return refuse("model_version_unsupported");
  const { run, fields } = stated(request.arguments), record = await admitted(request, run, session, records);
  const mapped: MappedField[] = [];
  for (const [name, rule] of FIELDS) {
    const claim = fields.get(name);
    if (!claim) { if (rule.optional) continue; return refuse(`argument_missing:${name}`); }
    if (claim.path !== rule.path) return refuse(`argument_mismatch:${name}:path`);
    const actual = held(record, name, rule, claim.period), wrong = STATED.find(key => claim[key] !== actual[key]);
    if (wrong) return refuse(`argument_mismatch:${name}:${wrong}`);
    mapped.push({ name, path: rule.path, ...actual, lineage: await digest(LINEAGE, { record_digest: record.record_digest, path: rule.path, period: actual.period }) });
  }
  const body = { schema: MAPPING, request_id: request.request_id, organization: session.organization, project: session.project, run, model: record.model, engine_sha256: record.engine_sha256,
    dataset: record.dataset, purpose: request.datasets[0]!.use, evidence_state: record.state, record_digest: record.record_digest, arguments: mapped } as const;
  return { ...body, mapping_digest: await digest(MAPPING, body) };
}

export type MappedRun<T> = { status: "completed"; reason: null; mapping: FieldMapping; result: T } | { status: "refused"; reason: string; mapping: null; result: null };
/** Binds, checks again with the access and the records of that moment, then calls `tool` once. */
export async function runMapped<T>(text: string, current: () => Promise<{ session: MappingSession; records: readonly AdmittedRun[] }>, tool: (mapping: FieldMapping) => Promise<T>): Promise<MappedRun<T>> {
  let mapping: FieldMapping;
  try {
    const before = await current(), first = await bindFields(text, before.session, before.records);
    const now = await current();
    mapping = await bindFields(text, now.session, now.records);
    if (mapping.mapping_digest !== first.mapping_digest) return refuse("evidence_changed");
  } catch (error) {
    if (error instanceof MappingRefusal) return { status: "refused", reason: error.message, mapping: null, result: null };
    throw error;
  }
  return { status: "completed", reason: null, mapping, result: await tool(mapping) };
}
