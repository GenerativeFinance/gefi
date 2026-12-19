import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRegister, type DataSourceEntry } from "@gefi/schemas/domain/data-sources";

/** `platform/data-sources/`, the reviewed source-terms register (#1252). */
export const DATA_SOURCE_REGISTER_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../data-sources");

/** Read and validate every register entry. Throws on any invalid entry, duplicate id or doubly claimed provider. */
export function loadDataSourceRegister(dir: string = DATA_SOURCE_REGISTER_DIR): ReadonlyMap<string, DataSourceEntry> {
  const files = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
  const entries = parseRegister(files.map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as unknown));
  for (const [index, entry] of entries.entries()) {
    if (files[index] !== `${entry.id}.json`) throw new Error(`register file ${files[index]} holds ${entry.id}`);
  }
  return new Map(entries.map((entry) => [entry.id, Object.freeze(entry)]));
}
