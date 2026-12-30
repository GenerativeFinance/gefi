/**
 * What a screen needs to know about one model version, read from its published declaration (#1542).
 *
 * Nothing here calculates a financial value. The inputs, refusals and result tables come from the declaration, so a screen
 * does not keep its own copy of them. Where a declaration does not state something, the contract says so and does not guess.
 */
export const MODEL_CONTRACT_VERSION = "gefi.model-contract.v1";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Schema = Record<string, unknown>;

/** The unit that a field's name states (`...Minor`, `...Ppm`, `...Bps`), or null: then see the contract's `units`. */
export type FieldUnit = "currency_minor" | "ppm" | "basis_points" | null;
/** In a table, a dotted name is a value inside a group of the row, such as "free.closingMinor". */
export type ResultField = { name: string; kind: "integer" | "decimal" | "fraction" | "text"; unit: FieldUnit };
/** One list of rows in the result. `[]` in the path marks a list. A table without an axis cannot be drawn as a line. */
export type ResultTable = { path: string; axis: { field: string; kind: "date" | "index" } | null; fields: ResultField[] };

export type ModelContract = {
  contractVersion: typeof MODEL_CONTRACT_VERSION;
  /** The id that the API uses for the version. Two declarations of one version share it. */
  modelVersionId: string; modelDefinitionId: string; experimentId: string;
  capability: string | null; permittedUse: string[]; limitations: string[];
  units: Json; horizon: Json; rounding: Json; missingValues: Json;
  dataRequirement: "none" | "snapshot" | "undeclared";
  inputSchema: Json;
  validation: { requiredFields: string[]; unknownFieldsRefused: boolean; refusalCodes: string[] | null; refusalNotes: Json };
  outputSchema: Json;
  result: { summary: ResultField[]; tables: ResultTable[] };
};

const object = (value: unknown): value is Schema => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): string[] => Array.isArray(value) ? value.filter(item => typeof item === "string")
  : typeof value === "string" ? [value] : [];
const json = (value: unknown): Json => value === undefined ? null : value as Json;
const MAX_DEPTH = 16;

/** Every alternative that a schema allows, with references followed and null left out. */
function alternatives(schema: unknown, definitions: Schema, depth = 0): Schema[] {
  if (!object(schema) || depth > MAX_DEPTH) return [];
  if (typeof schema.$ref === "string") {
    const name = /^#\/\$defs\/(.+)$/.exec(schema.$ref)?.[1];
    return name === undefined ? [] : alternatives(definitions[name], definitions, depth + 1);
  }
  const nested = [schema.oneOf, schema.anyOf, schema.allOf].flatMap(branch => Array.isArray(branch) ? branch : [])
    .flatMap(branch => alternatives(branch, definitions, depth + 1));
  const own = Object.hasOwn(schema, "const") ? schema.const !== null
    : schema.type !== "null" && ["type", "properties", "items", "enum"].some(key => Object.hasOwn(schema, key));
  return own ? [schema, ...nested] : nested;
}

const has = (schema: Schema, type: string) => schema.type === type || Array.isArray(schema.type) && schema.type.includes(type);
const matches = (schema: Schema, value: string) => {
  if (typeof schema.pattern !== "string") return false;
  try { return new RegExp(schema.pattern, "u").test(value); } catch { return false; }
};
const isDate = (schema: Schema) => has(schema, "string") && (schema.format === "date" || matches(schema, "2028-02-01") && !matches(schema, "1"));

function kindOf(schema: Schema): ResultField["kind"] | null {
  if (Object.hasOwn(schema, "const")) {
    // A branch that fixes an amount at "0" is still an amount.
    if (typeof schema.const === "number") return Number.isInteger(schema.const) ? "integer" : "decimal";
    if (typeof schema.const === "string") return /^-?[0-9]+$/.test(schema.const) ? "integer" : "text";
    return typeof schema.const === "boolean" ? "text" : null;
  }
  if (has(schema, "integer")) return "integer";
  if (has(schema, "number")) return "decimal";
  if (object(schema.properties)) {
    const { exact, value, ...rest } = schema.properties;
    // Some producers send an exact ratio together with its rounded number.
    const ratio = object(exact) && value !== undefined && !Object.keys(rest).length ? exact.properties : schema.properties;
    return object(ratio) && "numerator" in ratio && "denominator" in ratio ? "fraction" : null;
  }
  if (has(schema, "string")) {
    // Exact amounts travel as digit strings. A free-text field also accepts a letter; a date does not accept "1".
    if (!matches(schema, "1") || matches(schema, "a")) return "text";
    return matches(schema, "1.5") ? "decimal" : "integer";
  }
  return Array.isArray(schema.enum) || has(schema, "boolean") ? "text" : null;
}

const unitOf = (name: string): FieldUnit => name.endsWith("Minor") ? "currency_minor" : name.endsWith("Ppm") ? "ppm"
  : name.endsWith("Bps") ? "basis_points" : null;

/** The scalar fields of an object. A field whose alternatives disagree about being a number is text. */
function scalarFields(shapes: Schema[], definitions: Schema): ResultField[] {
  const kinds = new Map<string, Set<ResultField["kind"]>>();
  for (const shape of shapes) for (const [name, schema] of Object.entries(object(shape.properties) ? shape.properties : {})) {
    for (const alternative of alternatives(schema, definitions)) {
      const kind = kindOf(alternative);
      if (kind) kinds.set(name, (kinds.get(name) ?? new Set()).add(kind));
    }
  }
  return [...kinds].map(([name, found]) => {
    const [only] = found;
    const kind = found.size === 1 ? only! : "text";
    return { name, kind, unit: kind === "text" ? null : unitOf(name) };
  });
}

/** The single values of a row, then those of each group in it by dotted name: "free.closingMinor". A group's own lists stay lists. */
function rowFields(shapes: Schema[], definitions: Schema): ResultField[] {
  const own = scalarFields(shapes, definitions), groups = new Map<string, Schema[]>();
  for (const shape of shapes) for (const [name, schema] of Object.entries(object(shape.properties) ? shape.properties : {})) {
    const found = alternatives(schema, definitions).filter(item => object(item.properties) && kindOf(item) === null);
    if (found.length && !own.some(field => field.name === name)) groups.set(name, [...(groups.get(name) ?? []), ...found]);
  }
  return [...own, ...[...groups].flatMap(([group, found]) => scalarFields(found, definitions).map(field => ({ ...field, name: `${group}.${field.name}`,
    // "calledMinor.min" is an amount because its group is. "calledMinor.nonzeroCount" is a count.
    unit: field.unit ?? (field.kind === "text" || field.name.endsWith("Count") ? null : unitOf(group)) })))];
}

// Only names that the declarations use for the position of a row. Any other list is a table without an axis.
const DATE_AXES = ["endExclusive", "date"], INDEX_AXES = ["step", "periodIndex", "upToPeriod", "month", "pointIndex"];

function axisOf(shapes: Schema[], definitions: Schema): ResultTable["axis"] {
  // Rows with their own id are separate items (cash events, investments), of which several can share one date.
  if (shapes.some(shape => object(shape.properties) && "id" in shape.properties)) return null;
  const every = (field: string, test: (schema: Schema) => boolean) => shapes.every(shape => {
    const found = object(shape.properties) ? alternatives(shape.properties[field], definitions) : [];
    return found.length > 0 && found.every(test);
  });
  const date = DATE_AXES.find(field => every(field, isDate));
  if (date) return { field: date, kind: "date" };
  const index = INDEX_AXES.find(field => every(field, schema => has(schema, "integer")));
  return index ? { field: index, kind: "index" } : null;
}

function resultTables(schema: unknown, definitions: Schema): ResultTable[] {
  const rows = new Map<string, Schema[]>();
  const visit = (value: unknown, path: string, depth: number) => {
    if (depth > MAX_DEPTH) return;
    for (const shape of alternatives(value, definitions)) {
      if (object(shape.properties)) {
        for (const [name, child] of Object.entries(shape.properties)) visit(child, path ? `${path}.${name}` : name, depth + 1);
      }
      if (object(shape.items)) {
        const items = alternatives(shape.items, definitions).filter(item => object(item.properties) && kindOf(item) !== "fraction");
        if (items.length) rows.set(`${path}[]`, [...(rows.get(`${path}[]`) ?? []), ...items]);
        visit(shape.items, `${path}[]`, depth + 1);
      }
    }
  };
  visit(schema, "", 0);
  return [...rows].map(([path, shapes]) => ({ path, axis: axisOf(shapes, definitions), fields: rowFields(shapes, definitions) }));
}

/** Read the contract of one declared version. `companion` is the data need from an accountability record beside it. */
export function modelContract(declaration: unknown, companion?: "none" | "snapshot"): ModelContract {
  if (!object(declaration) || !object(declaration.inputSchema) || !object(declaration.outputSchema)) throw new Error("model_declaration_invalid");
  const { producer, modelDefinitionId, experimentId, inputSchema, outputSchema, errors, refusals } = declaration;
  const modelVersionId = object(producer) ? producer.modelVersionId : declaration.modelVersionId ?? declaration.version;
  if (typeof modelVersionId !== "string" || typeof modelDefinitionId !== "string" || typeof experimentId !== "string") {
    throw new Error("model_declaration_invalid");
  }
  const inline = object(declaration.dataRequirement) ? declaration.dataRequirement.kind : declaration.dataRequirement;
  const codes = Array.isArray(errors) ? list(errors) : object(errors)
    ? Object.entries(errors).filter(([key]) => key.endsWith("Codes")).flatMap(([, value]) => list(value)) : [];
  const definitions = object(outputSchema.$defs) ? outputSchema.$defs : {};
  return {
    contractVersion: MODEL_CONTRACT_VERSION, modelVersionId, modelDefinitionId, experimentId,
    capability: typeof declaration.capability === "string" ? declaration.capability : null,
    permittedUse: list(declaration.permittedUse), limitations: list(declaration.limitations),
    units: json(declaration.units), horizon: json(declaration.horizon), rounding: json(declaration.rounding), missingValues: json(declaration.missingValues),
    dataRequirement: inline === "none" || inline === "snapshot" ? inline : companion ?? "undeclared",
    inputSchema: json(inputSchema),
    validation: {
      requiredFields: list(inputSchema.required), unknownFieldsRefused: inputSchema.additionalProperties === false,
      refusalCodes: codes.length ? [...new Set(codes)].sort() : null, refusalNotes: json(refusals ?? (object(errors) ? errors.representation ?? errors.control : null)),
    },
    outputSchema: json(outputSchema),
    result: { summary: scalarFields(alternatives(outputSchema, definitions), definitions), tables: resultTables(outputSchema, definitions) },
  };
}

/** Every field name that the input schema of a version declares, at any depth. */
function declaredNames(schema: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(schema)) schema.forEach(part => declaredNames(part, found));
  else if (object(schema)) for (const [key, part] of Object.entries(schema)) {
    if (["const", "enum", "default", "examples"].includes(key)) continue;
    if (["properties", "$defs", "patternProperties"].includes(key) && object(part)) {
      if (key === "properties") Object.keys(part).forEach(name => found.add(name));
      Object.values(part).forEach(child => declaredNames(child, found));
    } else declaredNames(part, found);
  }
  return found;
}

/**
 * The place in the input that a model names when it refuses, such as "periods.2.revenueMinor", or null when it names none.
 * A model can also name a record by the id that a person typed. So the place ends before the first part that is neither a
 * field name of the published schema nor a row number, and no text from the input gets through. Some models name a row by
 * its kind ("bar.close"): that first part is left out.
 */
export function inputPlace(inputSchema: unknown, named: unknown): string | null {
  if (typeof named !== "string") return null;
  const parts = named.replace(/\[(\d+)\]/g, ".$1").split("."), names = declaredNames(inputSchema);
  if (!names.has(parts[0]!) && names.has(parts[1]!)) parts.shift();
  const end = parts.findIndex((part, index) => !(names.has(part) || index > 0 && /^\d{1,6}$/.test(part)));
  return parts.slice(0, end < 0 ? parts.length : end).join(".") || null;
}

const REFUSED = "The model refused the input at ";
/** The line that a stored run keeps about that place, among its limitations. `refusedPlace` reads it back. */
export const refusalNote = (place: string) => `${REFUSED}${place}.`;
export const refusedPlace = (limitations: readonly string[]): string | null =>
  limitations.find(line => line.startsWith(REFUSED) && line.endsWith("."))?.slice(REFUSED.length, -1) || null;

/**
 * `exact` is the published value; `plot` is only for drawing and can lose digits. Both are null when the model gave no value.
 * `x` is null for a row that the model left open-ended, such as the last repricing bucket: show it apart, do not drop it.
 */
export type SeriesPoint = { x: string | number | null; exact: string | null; plot: number | null };
export type Series = { group: string; field: string; unit: FieldUnit; points: SeriesPoint[] };

function exactValue(value: unknown): { exact: string | null; plot: number | null } {
  if (object(value)) {
    if (object(value.exact)) return exactValue(value.exact);
    const [top, bottom] = [value.numerator, value.denominator].map(part => typeof part === "number" ? String(part) : part);
    if (typeof top !== "string" || typeof bottom !== "string" || Number(bottom) === 0) return { exact: null, plot: null };
    const plot = Number(top) / Number(bottom);
    return { exact: `${top}/${bottom}`, plot: Number.isFinite(plot) ? plot : null };
  }
  if (typeof value !== "string" && typeof value !== "number" || value === "" || !Number.isFinite(Number(value))) return { exact: null, plot: null };
  return { exact: String(value), plot: Number(value) };
}

/** One field of a row. A dotted name reads a value inside a group of the row, such as "pnl.total". */
export const rowField = (row: Schema, name: string): unknown => name.split(".").reduce<unknown>((value, step) => object(value) ? value[step] : undefined, row);

/** The drawable series of one table in one stored result. Rows of separate parents stay in separate groups. */
export function resultSeries(table: ResultTable, output: unknown): Series[] {
  if (!table.axis) return [];
  const groups: { group: string; rows: Schema[] }[] = [];
  const walk = (value: unknown, steps: string[], group: string) => {
    const [step, ...rest] = steps;
    if (step === undefined || !object(value)) return;
    const isList = step.endsWith("[]"), name = isList ? step.slice(0, -2) : step, child = value[name];
    if (!isList) return walk(child, rest, group);
    if (!Array.isArray(child)) return;
    if (!rest.length) { groups.push({ group, rows: child.filter(object) }); return; }
    child.forEach((item, index) => walk(item, rest, `${group ? `${group}/` : ""}${name}[${index}]`));
  };
  walk(output, table.path.split("."), "");
  const { field: axis } = table.axis;
  return groups.flatMap(({ group, rows }) => table.fields.filter(field => field.kind !== "text" && field.name !== axis)
    .map(field => ({ group, field: field.name, unit: field.unit,
      points: rows.map(row => ({ x: typeof row[axis] === "string" || typeof row[axis] === "number" ? row[axis] : null, ...exactValue(rowField(row, field.name)) })) }))
    .filter(series => series.points.length > 0));
}

/** Every refusal of `POST .../model-registry/:versionId/runs`, with its status. The route and the contract share this list. */
export const MODEL_RUN_ERRORS = {
  invalid_valuation_request: 400,
  dataset_use_denied: 403,
  not_found: 404,
  idempotency_conflict: 409,
  dataset_input_mismatch: 409,
  dataset_after_valuation_date: 409,
  dataset_binding_required: 409,
  valuation_activation_unavailable: 409,
  model_version_suspended: 409,
  model_use_not_current: 409,
  valuation_version_unsupported: 409,
  valuation_version_binding_mismatch: 409,
  valuation_model_revision_changed: 409,
  valuation_scenario_binding_unavailable: 409,
  valuation_scenario_input_mismatch: 409,
  valuation_request_too_large: 413,
  valuation_runtime_unavailable: 503,
  valuation_integrity_unavailable: 503,
} as const;
/** What a stored run can end as. Only `passed` has a result to use; a refused calculation is stored with its reason. */
export const MODEL_RUN_STATUSES = ["passed", "inconclusive", "blocked", "failed"] as const;
