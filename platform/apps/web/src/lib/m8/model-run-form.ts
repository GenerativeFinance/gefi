/**
 * The input form of one model version, built from the input schema of its served contract (#1542).
 *
 * The form keeps what the person typed as text and turns it into the exact JSON the API takes. Amounts stay digit strings,
 * so nothing is rounded. `schemaProblems` checks the result against the whole schema, conditions included. The model still
 * applies its own financial rules and can refuse an input that passes here.
 */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Schema = Record<string, unknown>;

export type FormNode =
  | { kind: "object"; fields: { name: string; node: FormNode; required: boolean }[] }
  /** With `names`, the rows stand for an object whose field names the person chooses, such as one weight for each asset. Each row holds a `name` and a `value`. */
  | { kind: "list"; item: FormNode; min: number; max: number | null; names?: { pattern: string | null } }
  | { kind: "choice"; options: { label: string; node: FormNode }[] }
  | { kind: "fixed"; value: Json }
  | { kind: "enum"; values: (string | number | null)[] }
  | { kind: "boolean" }
  | { kind: "number"; integer: boolean }
  /** `decimal` is there when an amount may have decimals, `shape` when a text is a moment or a time of day, and `long` when a text may have many lines. */
  | { kind: "text"; format: "amount" | "date" | "text"; decimal?: true; shape?: string; long?: true }
  /** A shape this form cannot draw. It is typed as JSON, and still checked. */
  | { kind: "json" };

/** What the person has entered. A scalar is the typed text; an omitted optional field has no entry. */
export type Draft = string | { fields: Record<string, Draft> } | { items: Draft[] } | { option: number; value: Draft };
export type Problem = { path: string; text: string };

const isObject = (value: unknown): value is Schema => typeof value === "object" && value !== null && !Array.isArray(value);
const MAX_DEPTH = 24;
/** The schema that a list was drawn from, so that its rows can be checked while the rest of the form is still empty. */
const listSchemas = new WeakMap<object, { schema: Schema; defs: Schema }>();

/** The definitions that a schema's references point to. */
export const definitionsOf = (schema: unknown): Schema => isObject(schema) && isObject(schema.$defs) ? schema.$defs : {};

function follow(schema: unknown, defs: Schema, depth = 0): Schema {
  if (!isObject(schema) || depth > MAX_DEPTH) throw new Error("schema_unsupported");
  if (typeof schema.$ref !== "string") return schema;
  const name = /^#\/\$defs\/(.+)$/.exec(schema.$ref)?.[1];
  if (name === undefined || !Object.hasOwn(defs, name)) throw new Error("schema_unsupported");
  return follow(defs[name], defs, depth + 1);
}

/** One schema that states what both state. The narrower part wins, so a fixed amount replaces the general one. */
function narrowed(base: Schema, extra: Schema, defs: Schema): Schema {
  const left = follow(base, defs), right = follow(extra, defs);
  if (Object.hasOwn(right, "const")) return right;
  const result: Schema = { ...left, ...right };
  if (isObject(left.properties) && isObject(right.properties)) {
    const [from, more] = [left.properties, right.properties];
    result.properties = Object.fromEntries([...new Set([...Object.keys(from), ...Object.keys(more)])].map(key => [key,
      key in from && key in more ? narrowed(from[key] as Schema, more[key] as Schema, defs) : from[key] ?? more[key]]));
  }
  if (isObject(left.items) && isObject(right.items)) result.items = narrowed(left.items, right.items, defs);
  return result;
}

/** The schema with its references followed and its unconditional `allOf` parts joined in. Conditions are only checked. */
function flat(schema: unknown, defs: Schema): Schema {
  const own = follow(schema, defs);
  if (!Array.isArray(own.allOf)) return own;
  const { allOf, ...rest } = own;
  return (allOf as unknown[]).filter(isObject).filter(part => !("if" in part))
    .reduce<Schema>((result, part) => narrowed(result, flat(part, defs), defs), rest);
}

const accepts = (pattern: unknown, value: string) => {
  if (typeof pattern !== "string") return false;
  try { return new RegExp(pattern, "u").test(value); } catch { return false; }
};

/** Whether a text may hold letters. Some fields take capital letters only. */
const letters = (pattern: unknown) => accepts(pattern, "a") || accepts(pattern, "A");

/** How a moment or a time of day is written, when the pattern takes only that. */
const timeShape = (pattern: unknown) => accepts(pattern, "a") ? null : accepts(pattern, "2028-02-01T09:30:00Z") ? "YYYY-MM-DDTHH:MM:SSZ" : accepts(pattern, "09:30") ? "HH:MM" : null;

function labelOf(node: FormNode): string {
  if (node.kind === "fixed") return node.value === null ? "Not supplied" : humanize(String(node.value));
  if (node.kind === "object") {
    const kind = node.fields.find(field => field.node.kind === "fixed" && typeof field.node.value === "string");
    if (kind?.node.kind === "fixed") return humanize(String(kind.node.value));
    return "Supplied";
  }
  return node.kind === "list" ? "A list of values" : node.kind === "enum" ? "One of the listed values" : "Supplied";
}

/** What the conditions of an object allow for one field that the object itself leaves open. */
function conditional(owner: Schema, name: string): Schema[] {
  const parts = [owner.then, owner.else, ...[owner.oneOf, owner.anyOf, owner.allOf].filter(Array.isArray).flat()].filter(isObject);
  const found = parts.flatMap(part => [...(isObject(part.properties) && isObject(part.properties[name]) ? [part.properties[name]] : []), ...conditional(part, name)]);
  return found.filter((item, index) => found.findIndex(other => JSON.stringify(other) === JSON.stringify(item)) === index);
}

/** The field's own schema, or the forms that the conditions name for it. Which of them fits is checked with the whole input. */
function fieldSchema(owner: Schema, name: string, child: unknown): unknown {
  if (!isObject(child) || Object.keys(child).length) return child;
  const allowed = conditional(owner, name);
  if (allowed.length < 2) return allowed[0] ?? child;
  return allowed.every(item => Object.hasOwn(item, "const")) ? { enum: allowed.map(item => item.const) } : { anyOf: allowed };
}

/** The one schema that every value of a table shares, and the pattern of its names. Null when the object is not such a table. */
function tableOf(own: Schema): { values: Schema; pattern: string | null } | null {
  if (own.type !== "object" || own.properties !== undefined || own.required !== undefined) return null;
  const named = isObject(own.patternProperties) ? Object.entries(own.patternProperties) : [];
  if (named.length === 1 && own.additionalProperties === false && own.propertyNames === undefined && isObject(named[0]![1])) return { values: named[0]![1], pattern: named[0]![0] };
  if (named.length || !isObject(own.additionalProperties)) return null;
  const names = isObject(own.propertyNames) ? own.propertyNames.pattern : undefined;
  return { values: own.additionalProperties, pattern: typeof names === "string" ? names : null };
}

export function formNode(schema: unknown, defs: Schema = definitionsOf(schema), depth = 0): FormNode {
  if (depth > MAX_DEPTH) return { kind: "json" };
  let own: Schema;
  try { own = flat(schema, defs); } catch { return { kind: "json" }; }
  if (Object.hasOwn(own, "const")) return { kind: "fixed", value: own.const as Json };
  // A field of more than one type, such as a text or nothing, is a choice between them.
  if (Array.isArray(own.type)) return formNode({ anyOf: own.type.map(type => ({ ...own, type })) }, defs, depth + 1);
  if (Array.isArray(own.enum)) {
    return own.enum.every(value => value === null || typeof value === "string" || typeof value === "number") ? { kind: "enum", values: own.enum } : { kind: "json" };
  }
  const branches = [own.oneOf, own.anyOf].find(Array.isArray);
  if (branches) {
    if (isObject(own.properties)) return { kind: "json" };
    const options = branches.map(branch => formNode(branch, defs, depth + 1)).map(node => ({ label: labelOf(node), node }));
    return { kind: "choice", options: options.map((option, index) =>
      options.findIndex(other => other.label === option.label) === index ? option : { ...option, label: `${option.label} (${index + 1})` }) };
  }
  if (own.type === "null") return { kind: "fixed", value: null };
  if (isObject(own.properties)) {
    const required = new Set(Array.isArray(own.required) ? own.required : []);
    return { kind: "object", fields: Object.entries(own.properties)
      .map(([name, child]) => ({ name, node: formNode(fieldSchema(own, name, child), defs, depth + 1), required: required.has(name) })) };
  }
  const table = tableOf(own);
  const list = (node: Extract<FormNode, { kind: "list" }>) => { listSchemas.set(node, { schema: own, defs }); return node; };
  if (table) return list({ kind: "list", names: { pattern: table.pattern }, min: typeof own.minProperties === "number" ? own.minProperties : 0,
    max: typeof own.maxProperties === "number" ? own.maxProperties : null,
    item: { kind: "object", fields: [{ name: "name", node: { kind: "text", format: "text" }, required: true }, { name: "value", node: formNode(table.values, defs, depth + 1), required: true }] } });
  if (own.type === "array" && isObject(own.items)) {
    return list({ kind: "list", item: formNode(own.items, defs, depth + 1), min: typeof own.minItems === "number" ? own.minItems : 0,
      max: typeof own.maxItems === "number" ? own.maxItems : null });
  }
  if (own.type === "boolean") return { kind: "boolean" };
  if (own.type === "integer" || own.type === "number") return { kind: "number", integer: own.type === "integer" };
  if (own.type === "string") {
    // Only a text without a pattern keeps its line breaks. Its length says whether it is a passage or a name.
    if (own.pattern === undefined && typeof own.maxLength === "number" && own.maxLength > 1000) return { kind: "text", format: "text", long: true };
    const date = own.format === "date" || accepts(own.pattern, "2028-02-01") && !accepts(own.pattern, "1") && !accepts(own.pattern, "a");
    if (date) return { kind: "text", format: "date" };
    if (!accepts(own.pattern, "1") || letters(own.pattern)) {
      const shape = timeShape(own.pattern);
      return { kind: "text", format: "text", ...(shape && { shape }) };
    }
    return { kind: "text", format: "amount", ...(accepts(own.pattern, "1.5") && { decimal: true as const }) };
  }
  return { kind: "json" };
}

/** An empty form. Lists start with the fewest rows they can have, and a fixed value is already there. */
export function emptyDraft(node: FormNode): Draft {
  if (node.kind === "object") return { fields: Object.fromEntries(node.fields.filter(field => field.required).map(field => [field.name, emptyDraft(field.node)])) };
  if (node.kind === "list") return { items: Array.from({ length: node.min }, () => emptyDraft(node.item)) };
  if (node.kind === "choice") return { option: -1, value: "" };
  return "";
}

/** The entries that stand for one stored input. A value that the form's shape has no place for is refused, never dropped. */
export function draftOf(node: FormNode, value: Json): Draft {
  if (node.kind === "object") {
    if (!isObject(value)) throw new Error("input_shape_mismatch");
    if (Object.keys(value).some(key => !node.fields.some(field => field.name === key))) throw new Error("input_shape_mismatch");
    return { fields: Object.fromEntries(node.fields.flatMap(({ name, node: child, required }) =>
      Object.hasOwn(value, name) ? [[name, draftOf(child, value[name] as Json)]] : required ? [[name, emptyDraft(child)]] : [])) };
  }
  if (node.kind === "list" && node.names) {
    if (!isObject(value)) throw new Error("input_shape_mismatch");
    return { items: Object.entries(value).map(([name, item]) => draftOf(node.item, { name, value: item as Json })) };
  }
  if (node.kind === "list") {
    if (!Array.isArray(value)) throw new Error("input_shape_mismatch");
    return { items: value.map(item => draftOf(node.item, item)) };
  }
  if (node.kind === "choice") {
    let loose: Draft | null = null;
    for (const [option, { node: child }] of node.options.entries()) {
      try {
        const draft = draftOf(child, value), read = valueOf(child, draft);
        if (!read.problems.length) return { option, value: draft };
        loose ??= { option, value: draft };
      } catch { /* not this alternative */ }
    }
    if (loose) return loose;
    throw new Error("input_shape_mismatch");
  }
  if (node.kind === "json") return JSON.stringify(value, null, 1);
  if (node.kind === "fixed") {
    if (JSON.stringify(value) !== JSON.stringify(node.value)) throw new Error("input_shape_mismatch");
    return "";
  }
  if (node.kind === "boolean" ? typeof value !== "boolean" : node.kind === "number" ? typeof value !== "number"
    : node.kind === "enum" ? !node.values.some(item => item === value) : typeof value !== "string") throw new Error("input_shape_mismatch");
  return String(value);
}

const join = (path: string, part: string | number) => path === "" ? String(part) : `${path}.${part}`;

/** The JSON value that the entries stand for, and each entry that cannot be read. */
export function valueOf(node: FormNode, draft: Draft | undefined, path = ""): { value: Json; problems: Problem[] } {
  const problem = (text: string) => ({ value: null, problems: [{ path, text }] });
  if (node.kind === "fixed") return { value: node.value, problems: [] };
  if (node.kind === "object") {
    const fields = isObject(draft) && "fields" in draft ? draft.fields as Record<string, Draft> : {};
    const read = node.fields.filter(field => field.required || fields[field.name] !== undefined)
      .map(field => [field.name, valueOf(field.node, fields[field.name], join(path, field.name))] as const);
    return { value: Object.fromEntries(read.map(([name, result]) => [name, result.value])), problems: read.flatMap(([, result]) => result.problems) };
  }
  if (node.kind === "list") {
    const items = isObject(draft) && "items" in draft ? draft.items as Draft[] : [];
    const read = items.map((item, index) => valueOf(node.item, item, join(path, index)));
    if (node.names) {
      const rows = read.map(result => result.value as { name: Json; value: Json }), pattern = node.names.pattern, seen = new Set<Json>();
      const names = rows.flatMap(({ name }, index) => {
        if (typeof name !== "string") return [];
        const text = seen.has(name) ? "Do not repeat a name." : pattern !== null && !new RegExp(pattern, "u").test(name) ? patternText(pattern) : null;
        seen.add(name);
        return text === null ? [] : [{ path: join(join(path, index), "name"), text }];
      });
      return { value: Object.fromEntries(rows.map(row => [String(row.name), row.value])), problems: [...read.flatMap(result => result.problems), ...names] };
    }
    return { value: read.map(result => result.value), problems: read.flatMap(result => result.problems) };
  }
  if (node.kind === "choice") {
    const chosen = isObject(draft) && "option" in draft ? draft as { option: number; value: Draft } : null;
    const option = chosen && node.options[chosen.option];
    return option ? valueOf(option.node, chosen.value, path) : problem("Choose one.");
  }
  const text = typeof draft === "string" ? draft.trim() : "";
  if (text === "") return problem("Enter a value.");
  if (node.kind === "json") {
    try { return { value: JSON.parse(text) as Json, problems: [] }; } catch { return problem("This is not valid JSON."); }
  }
  if (node.kind === "boolean") return text === "true" || text === "false" ? { value: text === "true", problems: [] } : problem("Choose yes or no.");
  if (node.kind === "enum") {
    const value = node.values.find(item => String(item) === text);
    return value === undefined ? problem("Choose one.") : { value, problems: [] };
  }
  if (node.kind === "number") {
    if (!(node.integer ? /^-?\d+$/ : /^-?\d+(\.\d+)?$/).test(text)) {
      return problem(node.integer ? "Enter a whole number, without separators." : "Enter a number, with a point for decimals.");
    }
    const value = Number(text);
    return node.integer && !Number.isSafeInteger(value) ? problem("This number is too large to be exact.") : { value: value === 0 ? 0 : value, problems: [] };
  }
  if (node.format === "amount" && !/^-?\d+(\.\d+)?$/.test(text)) return problem("Enter digits only, without separators or a currency sign.");
  if (node.format === "date" && !isDay(text)) return problem("Enter a date as YYYY-MM-DD.");
  // The places in a result count from the first sign of a passage, so a passage is kept as it was entered.
  return { value: node.kind === "text" && node.long ? draft as string : text, problems: [] };
}

function isDay(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === text;
}

const KNOWN = new Set(["$schema", "$comment", "$defs", "$ref", "type", "const", "enum", "properties", "required", "additionalProperties", "items", "minItems", "maxItems",
  "uniqueItems", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "pattern", "format", "oneOf", "anyOf", "allOf", "not",
  "if", "then", "else", "title", "description", "default", "propertyNames", "patternProperties", "minProperties", "maxProperties"]);
const same = (a: unknown, b: unknown) => sorted(a) === sorted(b);
const sorted = (value: unknown): string => JSON.stringify(value, (_, item) => isObject(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : 1)) : item);
const isType = (value: unknown, type: string) => type === "null" ? value === null : type === "array" ? Array.isArray(value)
  : type === "object" ? isObject(value) : type === "integer" ? Number.isInteger(value) : typeof value === type;

/** Each place where a value breaks the schema. A rule this check does not know is an error, so that it is never skipped in silence. */
export function schemaProblems(schema: unknown, value: unknown, defs: Schema = definitionsOf(schema), path = "", depth = 0): Problem[] {
  if (schema === true) return [];
  if (schema === false) return [{ path, text: "This field is not allowed here." }];
  if (!isObject(schema) || depth > MAX_DEPTH * 2) throw new Error("schema_unsupported");
  if (Object.keys(schema).some(key => !KNOWN.has(key))) throw new Error("schema_unsupported");
  const found: Problem[] = [], add = (text: string, at = path) => { found.push({ path: at, text }); };
  const check = (part: unknown, at = path, item: unknown = value) => schemaProblems(part, item, defs, at, depth + 1);
  if (typeof schema.$ref === "string") found.push(...check(follow(schema, defs)));
  if (schema.type !== undefined && ![schema.type].flat().some(type => isType(value, String(type)))) {
    add("This has the wrong type.");
    return found;
  }
  if ("const" in schema && !same(schema.const, value)) add(schema.const === null ? "Leave this out with the other choices made here." : `This must be ${String(schema.const)} with the other choices made here.`);
  if (Array.isArray(schema.enum) && !schema.enum.some(item => same(item, value))) add(`Use one of: ${schema.enum.join(", ")}.`);
  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) add(`Use ${schema.minimum} or more.`);
    if (typeof schema.maximum === "number" && value > schema.maximum) add(`Use ${schema.maximum} or less.`);
    if (typeof schema.exclusiveMinimum === "number" && value <= schema.exclusiveMinimum) add(`Use more than ${schema.exclusiveMinimum}.`);
    if (typeof schema.exclusiveMaximum === "number" && value >= schema.exclusiveMaximum) add(`Use less than ${schema.exclusiveMaximum}.`);
  }
  if (typeof value === "string") {
    if (typeof schema.minLength === "number" && [...value].length < schema.minLength) add(`Use at least ${schema.minLength} characters.`);
    if (typeof schema.maxLength === "number" && [...value].length > schema.maxLength) add(`Use at most ${schema.maxLength} characters.`);
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(value)) add(patternText(schema.pattern));
    if (schema.format === "date" && !isDay(value)) add("Enter a date as YYYY-MM-DD.");
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) add(`Add at least ${schema.minItems}.`);
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) add(`Use at most ${schema.maxItems}.`);
    if (schema.uniqueItems === true && new Set(value.map(sorted)).size !== value.length) add("Do not repeat a value.");
    if (schema.items !== undefined) value.forEach((item, index) => found.push(...check(schema.items, join(path, index), item)));
  }
  if (isObject(value)) {
    const count = Object.keys(value).length;
    if (typeof schema.minProperties === "number" && count < schema.minProperties) add(`Add at least ${schema.minProperties}.`);
    if (typeof schema.maxProperties === "number" && count > schema.maxProperties) add(`Use at most ${schema.maxProperties}.`);
    const properties = isObject(schema.properties) ? schema.properties : {};
    for (const name of Array.isArray(schema.required) ? schema.required.map(String) : []) if (!Object.hasOwn(value, name)) add("This field is required.", join(path, name));
    for (const [name, item] of Object.entries(value)) {
      const matching = Object.entries(isObject(schema.patternProperties) ? schema.patternProperties : {}).filter(([pattern]) => new RegExp(pattern, "u").test(name));
      if (schema.propertyNames !== undefined) found.push(...check(schema.propertyNames, join(path, name), name));
      if (Object.hasOwn(properties, name)) found.push(...check(properties[name], join(path, name), item));
      for (const [, part] of matching) found.push(...check(part, join(path, name), item));
      if (!Object.hasOwn(properties, name) && !matching.length && schema.additionalProperties !== undefined) found.push(...check(schema.additionalProperties, join(path, name), item));
    }
  }
  if (Array.isArray(schema.allOf)) for (const part of schema.allOf) found.push(...check(part));
  for (const [key, one] of [["oneOf", true], ["anyOf", false]] as const) {
    if (!Array.isArray(schema[key])) continue;
    const results = schema[key].map(part => check(part)), passed = results.filter(result => !result.length).length;
    if (passed === 0) found.push(...results.reduce((best, result) => result.length < best.length ? result : best));
    else if (one && passed > 1) add("This fits more than one of the allowed forms.");
  }
  if (schema.not !== undefined && !check(schema.not).length) add("This combination is not allowed.");
  if (schema.if !== undefined) {
    const branch = check(schema.if).length ? schema.else : schema.then;
    if (branch !== undefined) found.push(...check(branch));
  }
  return found.filter((item, index) => found.findIndex(other => other.path === item.path && other.text === item.text) === index);
}

function patternText(pattern: string) {
  if (accepts(pattern, "USD") && !accepts(pattern, "usd") && !accepts(pattern, "A B")) {
    if (accepts(pattern, "A1")) return "Use only capital letters and digits, without spaces.";
    if (!accepts(pattern, "1")) return accepts(pattern, "US") ? "Use only capital letters, without spaces." : "Use a three-letter currency code, such as USD.";
  }
  if (accepts(pattern, "1") && !letters(pattern)) return accepts(pattern, "-1") ? "Use a whole number without leading zeros." : "Use zero or a positive number without leading zeros or a sign.";
  const shape = timeShape(pattern);
  if (shape) return shape === "HH:MM" ? "Enter a time of day as HH:MM, such as 09:30." : "Enter a moment in UTC as YYYY-MM-DDTHH:MM:SSZ, such as 2028-02-01T09:30:00Z.";
  if (accepts(pattern, "a-b_1.c:d") && !accepts(pattern, "a b") && !accepts(pattern, "a/b")) return "Use only letters, digits and the signs - _ . : without spaces.";
  return `Use the form ${pattern}.`;
}

const NONE = /^(none|null)$/i;
const simple = (node: FormNode) => ["text", "number", "boolean", "enum"].includes(node.kind);
/** Whether the values of a list can be written one per line: single values, or single values that may be missing. */
export const isColumn = (item: FormNode): boolean => simple(item)
  || item.kind === "choice" && item.options.filter(option => simple(option.node)).length === 1 && item.options.every(option => simple(option.node) || option.node.kind === "fixed" && option.node.value === null);

/** The entries of such a list as text, one per line. A missing value reads "none". */
export const columnText = (item: FormNode, entries: Draft[]): string => entries.map(entry => {
  if (item.kind !== "choice") return typeof entry === "string" ? entry : "";
  const chosen = entry as { option: number; value: Draft };
  return item.options[chosen.option]?.node.kind === "fixed" ? "none" : typeof chosen.value === "string" ? chosen.value : "";
}).join("\n");

/** The entries for a pasted column or row of a spreadsheet. A line that could be read in two ways is refused with its number, never guessed. */
export function readColumn(list: Extract<FormNode, { kind: "list" }>, text: string): { items: Draft[] } | { error: string } {
  const lines = text.replace(/\s+$/, "").split(/\r\n|\n|\r|\t/).map(line => line.trim());
  if (lines.length === 1 && lines[0] === "") return { error: "There is nothing to read." };
  if (list.max !== null && lines.length > list.max) return { error: `These are ${lines.length} values. Use at most ${list.max}.` };
  const missing = list.item.kind === "choice" ? list.item.options.findIndex(option => option.node.kind === "fixed") : -1;
  const single = list.item.kind === "choice" ? list.item.options.findIndex(option => simple(option.node)) : -1;
  const node = list.item.kind === "choice" ? list.item.options[single]!.node : list.item, items: Draft[] = [];
  for (const [index, line] of lines.entries()) {
    const at = `Value ${index + 1}`;
    if (line === "") return { error: `${at} is empty. ${missing < 0 ? "Every value is needed." : 'Write "none" where there is no value.'}` };
    if (missing >= 0 && NONE.test(line)) { items.push({ option: missing, value: "" }); continue; }
    if (line.includes(",") && (node.kind === "number" || node.kind === "text" && node.format === "amount")) {
      return { error: `${at} has a comma. Write one value per line, with a point for decimals and no other separators.` };
    }
    const entry = node.kind === "boolean" ? ({ yes: "true", no: "false" } as Record<string, string>)[line.toLowerCase()] ?? line.toLowerCase() : line;
    const [problem] = valueOf(node, entry).problems;
    if (problem) return { error: `${at} is "${line.slice(0, 40)}". ${problem.text}` };
    items.push(single < 0 ? entry : { option: single, value: entry });
  }
  return { items };
}

/** The place in the form that holds a place of the input. They differ in a table, whose rows the form counts and the input names. A name may hold points. */
export function placeIn(node: FormNode, draft: Draft | undefined, path: string): string {
  if (path === "") return "";
  if (node.kind === "choice") {
    const chosen = isObject(draft) && "option" in draft ? draft as { option: number; value: Draft } : null, option = chosen && node.options[chosen.option];
    return option ? placeIn(option.node, chosen.value, path) : path;
  }
  const inside = (part: string | number, child: FormNode | undefined, entry: Draft | undefined, rest: string) => join(String(part), child ? placeIn(child, entry, rest) : rest).replace(/\.$/, "");
  if (node.kind === "list" && node.names) {
    const items = isObject(draft) && "items" in draft ? draft.items as { fields: Record<string, Draft> }[] : [], value = node.item.kind === "object" ? node.item.fields[1]!.node : undefined;
    const names = items.map(item => String(item.fields?.name ?? "").trim());
    const index = names.reduce((best, name, at) => (path === name || path.startsWith(`${name}.`)) && name.length > (names[best]?.length ?? -1) ? at : best, -1);
    return index < 0 ? path : inside(`${index}.value`, value, items[index]!.fields.value, path.slice(names[index]!.length + 1));
  }
  const [part, ...rest] = path.split("."), inner = rest.join(".");
  if (node.kind === "object") return inside(part!, node.fields.find(field => field.name === part)?.node, isObject(draft) && "fields" in draft ? (draft.fields as Record<string, Draft>)[part!] : undefined, inner);
  if (node.kind === "list") return inside(part!, node.item, isObject(draft) && "items" in draft ? (draft.items as Draft[])[Number(part)] : undefined, inner);
  return path;
}

/** What has to be corrected in one list, with paths inside it. Rules that join it to other inputs are checked with the whole input. */
export function listProblems(list: Extract<FormNode, { kind: "list" }>, draft: Draft): Problem[] {
  const from = listSchemas.get(list), { value, problems } = valueOf(list, draft);
  if (!from) throw new Error("schema_unsupported");
  return problems.length ? problems : schemaProblems(from.schema, value, from.defs).map(item => ({ ...item, path: placeIn(list, draft, item.path) }));
}

/** The input to send, or what has to be corrected first. */
export function readForm(schema: unknown, node: FormNode, draft: Draft): { input: Record<string, Json>; problems: [] } | { input: null; problems: Problem[] } {
  const { value, problems } = valueOf(node, draft);
  const found = problems.length ? problems : schemaProblems(schema, value).map(item => ({ ...item, path: placeIn(node, draft, item.path) }));
  return found.length || !isObject(value) ? { input: null, problems: found.length ? found : [{ path: "", text: "The input must be an object." }] }
    : { input: value as Record<string, Json>, problems: [] };
}

/** The entry at a path of field names and row numbers. */
export function draftAt(draft: Draft | undefined, path: string): Draft | undefined {
  let current = draft;
  for (const part of path === "" ? [] : path.split(".")) {
    while (isObject(current) && "option" in current) current = (current as { value: Draft }).value;
    if (!isObject(current)) return undefined;
    current = "fields" in current ? (current.fields as Record<string, Draft>)[part] : "items" in current ? (current.items as Draft[])[Number(part)] : undefined;
  }
  return current;
}

/**
 * Where an input holds the place that a model named when it refused. A full path gives the nearest entry that exists. Some
 * models name a field without its row: then every entry of that name is listed, and only a single one is certain.
 */
export function namedEntries(input: Json, place: string): string[] {
  const at = (path: string[]) => path.reduce<Json | undefined>((value, part) => value !== null && typeof value === "object" && Object.hasOwn(value, part) ? (value as Record<string, Json>)[part] : undefined, input);
  const parts = place.split("."), found: string[] = [];
  for (let end = parts.length; end; end--) if (at(parts.slice(0, end)) !== undefined) return [parts.slice(0, end).join(".")];
  const visit = (value: Json, path: string) => {
    if (value === null || typeof value !== "object") return;
    for (const [name, child] of Object.entries(value)) {
      const own = join(path, name);
      if (own.endsWith(`.${place}`)) found.push(own);
      visit(child as Json, own);
    }
  };
  visit(input, "");
  return found;
}

/** The same entries with one of them replaced, or removed when `next` is undefined. */
export function withDraft(draft: Draft, path: string, next: Draft | undefined): Draft {
  if (path === "") return next ?? "";
  const [part, ...rest] = path.split("."), inner = rest.join(".");
  if (!isObject(draft)) return draft;
  if ("option" in draft) return { ...draft as { option: number; value: Draft }, value: withDraft((draft as { value: Draft }).value, path, next) };
  if ("fields" in draft) {
    const fields = { ...draft.fields as Record<string, Draft> };
    if (!rest.length && next === undefined) delete fields[part!];
    else if (!rest.length) fields[part!] = next!;
    else if (fields[part!] !== undefined) fields[part!] = withDraft(fields[part!]!, inner, next);
    return { fields };
  }
  const items = [...draft.items as Draft[]], index = Number(part);
  if (!rest.length && next === undefined) items.splice(index, 1);
  else if (!rest.length) items[index] = next!;
  else if (items[index] !== undefined) items[index] = withDraft(items[index]!, inner, next);
  return { items };
}

/** Short forms that finance writes in capitals. A model's field names hold them in lower case. */
const CAPITALS = new Set(["irr", "npv", "dscr", "llcr", "cfads", "nav", "fx", "moic", "tvpi", "dpi", "rvpi", "ebitda", "ebit", "eve", "nii", "nmd", "ecl", "rwa", "var", "dv01", "ipo", "id", "lp", "gp", "roe", "roic", "wacc", "pd", "lgd", "ead", "twap", "vwap", "adf", "adv", "ioc"]);
const WRITTEN: Record<string, string> = { ids: "IDs", pnl: "P&L" };
/** "openingCashMinor" reads "Opening cash". The unit is shown beside the field, from `unitText`. */
export function humanize(name: string): string {
  const words = name.replace(/(Minor|Ppm|Bps)(?=$|[A-Z])/g, "").replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim();
  if (!words) return name;
  const lower = words.split(" ").map(word => /^[A-Z0-9]{2,}$/.test(word) ? word : (Object.hasOwn(WRITTEN, word.toLowerCase()) ? WRITTEN[word.toLowerCase()] : CAPITALS.has(word.toLowerCase()) ? word.toUpperCase() : word.toLowerCase()))
    .join(" ").replace(/\bexclusive$/, "(not included)");
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export const unitText = (name: string) => /Minor(?=$|[A-Z])/.test(name) ? "minor units" : /Ppm(?=$|[A-Z])/.test(name) ? "parts per million"
  : /Bps(?=$|[A-Z])/.test(name) || name === "bps" ? "basis points" : null;

/** The money that every amount of a value is in, or null when it states none or more than one: then no amount gets a currency. */
export function moneyOf(value: unknown): { currency: string; minorDigits: number } | null {
  const found = new Map<string, { currency: string; minorDigits: number }>(), codes = new Set<string>();
  const visit = (item: unknown, depth: number) => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(item)) return item.forEach(child => visit(child, depth + 1));
    if (!isObject(item)) return;
    const { currency, minorDigits } = item;
    if (typeof currency === "string" && typeof minorDigits === "number" && Number.isInteger(minorDigits) && minorDigits >= 0 && minorDigits <= 18) {
      found.set(`${currency}:${minorDigits}`, { currency, minorDigits });
    }
    for (const [name, child] of Object.entries(item)) {
      if (/currency$/i.test(name) && typeof child === "string" && /^[A-Z]{3}$/.test(child)) codes.add(child);
      visit(child, depth + 1);
    }
  };
  visit(value, 0);
  return found.size === 1 && codes.size === 1 ? [...found.values()][0]! : null;
}

type Place = { path: string; name: string; node: FormNode; entry: string };
/** Every single value that the form holds, in its order, with the field it stands in. */
export function filledPlaces(node: FormNode, draft: Draft | undefined, limit = 200): Place[] {
  const found: Place[] = [];
  const visit = (current: FormNode, entry: Draft | undefined, at: string, name: string) => {
    if (found.length >= limit || entry === undefined) return;
    if (current.kind === "object" && isObject(entry) && "fields" in entry) for (const field of current.fields) visit(field.node, (entry.fields as Record<string, Draft>)[field.name], join(at, field.name), field.name);
    else if (current.kind === "list" && isObject(entry) && "items" in entry) (entry.items as Draft[]).forEach((item, index) => visit(current.item, item, join(at, index), name));
    else if (current.kind === "choice" && isObject(entry) && "option" in entry) {
      const chosen = entry as { option: number; value: Draft }, option = current.options[chosen.option];
      if (option) visit(option.node, chosen.value, at, name);
    } else if (current.kind !== "fixed" && current.kind !== "json" && typeof entry === "string" && entry.trim() !== "" && name !== "minorDigits") found.push({ path: at, name, node: current, entry });
  };
  visit(node, draft, "", "");
  return found;
}

/** Every number in the form that a sensitivity can change. `decimal` says whether the field takes decimals. */
export const changeable = (node: FormNode, draft: Draft | undefined) => filledPlaces(node, draft, 1000)
  .filter(({ node: field, entry }) => (field.kind === "number" || field.kind === "text" && field.format === "amount") && /^-?\d+(\.\d+)?$/.test(entry.trim()))
  .map(({ path, node: field }) => ({ path, decimal: field.kind === "number" ? !field.integer : "decimal" in field })).slice(0, 200);

/**
 * A number changed by whole percent. With decimals the new value is exact. Without them the remainder is dropped toward
 * zero, and the caller shows the value used.
 */
export function shifted(text: string, percent: number, decimal = false): string {
  const [, sign, whole, part = ""] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text.trim()) ?? [];
  if (whole === undefined || part && !decimal || !Number.isInteger(percent)) throw new Error("not_a_number_to_change");
  const product = BigInt(whole + part) * BigInt(100 + percent);
  if (!decimal) { const value = product / 100n; return value === 0n ? "0" : `${sign}${value}`; }
  const digits = product.toString().padStart(part.length + 3, "0"), cut = digits.length - part.length - 2;
  const rest = digits.slice(cut).replace(/0+$/, "");
  return product === 0n ? "0" : `${sign}${digits.slice(0, cut)}${rest && `.${rest}`}`;
}

/** Each single value that differs between two inputs. */
export function inputChanges(before: Json | undefined, after: Json | undefined, path = ""): { path: string; before: Json | undefined; after: Json | undefined }[] {
  if (same(before, after)) return [];
  const pair = isObject(before) && isObject(after) || Array.isArray(before) && Array.isArray(after);
  if (!pair) return [{ path, before, after }];
  const left = before as Record<string, Json>, right = after as Record<string, Json>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap(key => inputChanges(left[key], right[key], join(path, key)));
}
