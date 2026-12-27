// Writes src/lib/m8/model-assistant-context.json: per model, what each declared version records about its inputs, scope and
// limits. Copied from services/quant-engine/declarations, never rewritten. `--check` fails when the committed file is stale.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const source = new URL("../../../services/quant-engine/declarations/", import.meta.url), target = new URL("../src/lib/m8/model-assistant-context.json", import.meta.url);
/** Declarations write these as a sentence, a list or a keyed object. All become lines of [label or null, text]. */
export function lines(value, label = null) {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value.flatMap((entry) => lines(entry, label));
  if (typeof value === "object") return Object.entries(value).flatMap(([key, entry]) => lines(entry, label ? `${label} · ${key}` : key));
  return [[label, String(value)]];
}
export function buildContext() {
  const models = {};
  for (const file of readdirSync(source).filter((name) => name.endsWith(".json") && !name.endsWith("-example.json")).sort()) {
    // Some declarations keep units, period and missing values under `semantics`, and the version beside the producer.
    const bytes = readFileSync(new URL(file, source)), declared = JSON.parse(bytes), row = { ...declared.semantics, ...declared }, required = new Set(row.inputSchema?.required ?? []);
    (models[row.modelDefinitionId] ??= []).push({ version: row.producer.version ?? row.modelVersion, file, sha256: createHash("sha256").update(bytes).digest("hex"),
      permittedUse: lines(row.permittedUse), prohibitedUses: lines(row.prohibitedUses), limitations: lines(row.limitations), assumptions: lines(row.assumptions),
      units: lines(row.units), horizon: lines(row.horizon), missingValues: lines(row.missingValues), dataRequirement: lines(row.dataRequirement),
      // Null when the schema has no single list of fields (a choice between input forms).
      inputs: row.inputSchema?.properties ? Object.keys(row.inputSchema.properties).map((name) => ({ name, required: required.has(name) })) : null });
  }
  // One model on each line, so a change to a declaration is a small diff.
  const rows = Object.entries(models).map(([id, versions]) => `${JSON.stringify(id)}:${JSON.stringify(versions)}`);
  return `{"source":"services/quant-engine/declarations","models":{\n${rows.join(",\n")}\n}}\n`;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (!process.argv.includes("--check")) writeFileSync(target, buildContext());
  else if (readFileSync(target, "utf8") !== buildContext()) { console.error(`${fileURLToPath(target)} is stale. Run this script without --check.`); process.exitCode = 1; }
}
