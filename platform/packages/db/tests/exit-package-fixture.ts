import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExitManifest } from "../src/tenant-exit";

type Row = Record<string, unknown>;
export const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Runs the reader that is inside the package. */
export function readPackage(folder: string, ...rest: string[]) {
  const run = spawnSync("python3", ["-I", join(folder, "read_exit_package.py"), folder, ...rest], { encoding: "utf8" });
  return { status: run.status, report: JSON.parse(run.stdout || "{}") };
}

/** Copies a package, edits one table and corrects every digest, as someone who controls the package could. `null` removes a row. */
export function changedPackage(folder: string, copy: string, table: string, edit: (row: Row) => Row | null) {
  cpSync(folder, copy, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(copy, "exit.json"), "utf8")) as ExitManifest;
  const entry = manifest.tables.find(row => row.name === table)!;
  const lines = readFileSync(join(copy, entry.file!), "utf8").split("\n").filter(Boolean);
  // An unedited line keeps its bytes: writing it again from JavaScript would round its numbers.
  const kept = lines.flatMap(line => { const row = JSON.parse(line) as Row, after = edit(row); return after === row ? [line] : after ? [JSON.stringify(after)] : []; });
  const text = kept.map(line => `${line}\n`).join("");
  writeFileSync(join(copy, entry.file!), text);
  Object.assign(entry, { rows: kept.length, sha256: sha(text) });
  writeFileSync(join(copy, "exit.json"), JSON.stringify(manifest));
  return copy;
}
