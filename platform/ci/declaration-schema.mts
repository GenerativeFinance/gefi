/**
 * The JSON Schema 2020-12 subset `model-declaration.schema.json` uses (#1278), evaluated without a dependency: the
 * financial lane runs on a bare Python and the repository has no JavaScript JSON Schema validator. Supported keywords:
 * type, const, enum, pattern, minLength, minimum, minItems, items, required, properties, additionalProperties,
 * dependentRequired, oneOf and local `$ref` (`#/$defs/<name>`). Any other keyword in a schema is refused, so the subset
 * cannot silently ignore a constraint. `ci/tests/test_model_declaration_schema.py` validates the same files with the
 * pinned `jsonschema` 4.23.0 (python-ci-tests), so the two validators are checked against each other.
 */
type Schema = Record<string, unknown>;
const KEYWORDS = new Set(["$schema", "$id", "title", "description", "$defs", "type", "const", "enum", "pattern", "minLength", "minimum",
  "minItems", "items", "required", "properties", "additionalProperties", "dependentRequired", "oneOf", "$ref"]);

const typeOf = (value: unknown) => value === null ? "null" : Array.isArray(value) ? "array"
  : typeof value === "number" ? (Number.isInteger(value) ? "integer" : "number") : typeof value;
const matches = (value: unknown, type: string) => typeOf(value) === type || (type === "number" && typeOf(value) === "integer");
const escape = (key: string) => key.replace(/~/g, "~0").replace(/\//g, "~1");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The first violation as a JSON pointer into `value` (`""` is the document), or null when `value` is valid. */
export function firstViolation(root: Schema, schema: Schema, value: unknown, pointer = ""): string | null {
  for (const key of Object.keys(schema)) if (!KEYWORDS.has(key)) throw new Error(`declaration_schema_keyword_unsupported:${key}`);
  if (typeof schema.$ref === "string") {
    const name = schema.$ref.match(/^#\/\$defs\/([A-Za-z]+)$/)?.[1];
    const target = name ? (root.$defs as Record<string, Schema> | undefined)?.[name] : undefined;
    if (!target) throw new Error(`declaration_schema_ref_unresolved:${schema.$ref}`);
    return firstViolation(root, target, value, pointer);
  }
  if (Array.isArray(schema.oneOf)) {
    const valid = (schema.oneOf as Schema[]).filter(branch => firstViolation(root, branch, value, pointer) === null).length;
    if (valid !== 1) return pointer;
  }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type as string[] : [schema.type as string];
    if (!types.some(type => matches(value, type))) return pointer;
  }
  if ("const" in schema && !same(schema.const, value)) return pointer;
  if (Array.isArray(schema.enum) && !schema.enum.some(item => same(item, value))) return pointer;
  if (typeof value === "string") {
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(value)) return pointer;
    if (typeof schema.minLength === "number" && [...value].length < schema.minLength) return pointer;
  }
  if (typeof value === "number" && typeof schema.minimum === "number" && value < schema.minimum) return pointer;
  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) return pointer;
    if (schema.items && typeof schema.items === "object") {
      for (const [i, item] of value.entries()) {
        const found = firstViolation(root, schema.items as Schema, item, `${pointer}/${i}`);
        if (found !== null) return found;
      }
    }
  }
  if (typeOf(value) === "object") {
    const object = value as Record<string, unknown>;
    const properties = (schema.properties ?? {}) as Record<string, Schema>;
    for (const key of (schema.required ?? []) as string[]) if (!(key in object)) return `${pointer}/${escape(key)}`;
    for (const [key, needs] of Object.entries((schema.dependentRequired ?? {}) as Record<string, string[]>)) {
      if (key in object) for (const need of needs) if (!(need in object)) return `${pointer}/${escape(need)}`;
    }
    for (const [key, child] of Object.entries(object)) {
      const sub = properties[key];
      if (sub) {
        const found = firstViolation(root, sub, child, `${pointer}/${escape(key)}`);
        if (found !== null) return found;
      } else if (schema.additionalProperties === false) return `${pointer}/${escape(key)}`;
      else if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
        const found = firstViolation(root, schema.additionalProperties as Schema, child, `${pointer}/${escape(key)}`);
        if (found !== null) return found;
      }
    }
  }
  return null;
}
