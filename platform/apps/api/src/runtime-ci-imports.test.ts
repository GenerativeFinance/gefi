// #1262: the API must not import or load code from the repository's ci/ directory at run time. The admission-bundle
// verifier it used to load from `GEFI_SOURCE_ROOT/ci/gfm-admission-bundle.mts` is now the package export
// `@gefi/schemas/domain/admission-bundle`. Test files may still read ci/ fixtures and scripts.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = fileURLToPath(new URL(".", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(m|c)?(t|j)sx?$/.test(entry.name) && !/\.test\.(m|c)?(t|j)sx?$/.test(entry.name) ? [path] : [];
  });
}

/** String literals in code (comments removed) that name a ci/ module or a code file under ci/. */
export function ciCodeReferences(code: string): string[] {
  const stripped = code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  const literals = stripped.match(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g) ?? [];
  return literals.map((literal) => literal.slice(1, -1))
    .filter((value) => /(^|[/\\])ci[/\\]/.test(value) && (/\.(m|c)?(t|j)sx?$|\.py$/.test(value) || /(^|\/)\.\.\/.*ci\//.test(value)));
}

describe("API runtime modules load no code from ci/", () => {
  it("detects the former runtime load, a static import and a relative path", () => {
    expect(ciCodeReferences('await import(pathToFileURL(join(root, "ci/gfm-admission-bundle.mts")).href)')).toEqual(["ci/gfm-admission-bundle.mts"]);
    expect(ciCodeReferences('import { x } from "../../../ci/gfm-replay.mts";')).toEqual(["../../../ci/gfm-replay.mts"]);
    expect(ciCodeReferences('// loads ci/gfm-admission-bundle.mts\n/* ci/a.mts */ const ok = "@gefi/schemas/domain/admission-bundle";')).toEqual([]);
  });

  it("no non-test module under apps/api/src names a ci/ code file", () => {
    const found = sources(src).flatMap((path) => ciCodeReferences(readFileSync(path, "utf8")).map((ref) => `${relative(src, path)}: ${ref}`));
    expect(found).toEqual([]);
  });
});
