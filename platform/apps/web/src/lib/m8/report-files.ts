import { z } from "zod";
import { bytesDigest } from "@gefi/schemas/domain/common";
import { verifyPackage, type Projection } from "@gefi/schemas/domain/reviewed-reports";

// The files of one stored report, checked in the browser with the rules that made them (#1551, #1553).
const file = z.object({ path: z.string(), text: z.string() });
export const filesResponse = z.object({ reportId: z.string(), manifestDigest: z.string(), files: z.array(file) });
export type SavedFile = { path: string; bytes: Uint8Array };

export const toSaved = (files: readonly z.infer<typeof file>[]): SavedFile[] => files.map(({ path, text }) => ({ path, bytes: new TextEncoder().encode(text) }));
/** The SHA-256 that stands for the whole set: the one of `manifest.json`, which names the SHA-256 of every other file. */
export async function setDigest(files: readonly SavedFile[]) {
  const manifest = files.find(row => row.path === "manifest.json");
  return manifest ? bytesDigest(manifest.bytes) : null;
}
/** Starts the name of each file saved from a version that is not released. */
export const NOT_RELEASED = "not-released-";
/** A browser saves a second "report.html" as "report (1).html", and a version that is not released has its own prefix. */
export const savedName = (name: string) => (name.startsWith(NOT_RELEASED) ? name.slice(NOT_RELEASED.length) : name).replace(/ ?\(\d+\)(?=\.[a-z]+$)/, "");

const PROBLEM: Record<string, string> = {
  file_duplicate: "The same file was chosen twice.", manifest_missing: "manifest.json is missing. Choose all files of the report together.",
  manifest_changed: "manifest.json was changed, or the SHA-256 is of another report or version.", file_missing: "This file is missing:", file_changed: "This file was changed:", file_unlisted: "This file does not belong to the report:",
  projection_mismatch: "The figures were changed.", tables_disagree: "tables.csv does not show the figures of this report.", document_disagrees: "report.html does not show the figures of this report.",
};
export type CheckedFiles = { ok: true; reviewed: boolean; audience: string; from: string; to: string; copy: boolean } | { ok: false; problems: string[] };
/** Recompute everything. `expected` is the SHA-256 noted apart from the files; the files prove nothing by themselves. */
export async function checkFiles(files: readonly SavedFile[], expected: string): Promise<CheckedFiles> {
  const digest = expected.trim().toLowerCase(), read = (path: string) => JSON.parse(new TextDecoder().decode(files.find(row => row.path === path)!.bytes)) as unknown;
  try {
    const manifest = await setDigest(files) === digest ? z.object({ audience: z.string(), recipientId: z.string().nullable() }).parse(read("manifest.json")) : null;
    const problems = await verifyPackage(files, { manifestDigest: digest, audience: manifest?.audience ?? "" });
    if (problems.length || !manifest) return { ok: false, problems: problems.map(problem => { const [name = "", path] = problem.split(":"); return `${PROBLEM[name] ?? problem}${path ? ` ${path}.` : ""}`; }) };
    const { label, definition } = read("projection.json") as Projection;
    return { ok: true, reviewed: label === "REVIEWED", audience: manifest.audience, from: definition.periodFrom, to: definition.periodTo, copy: manifest.recipientId !== null };
  } catch { return { ok: false, problems: ["These are not the files of a GeFi report."] }; }
}
