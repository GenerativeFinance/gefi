// Builds the committed view of the source-terms register (#1252) that /data/rights shows.
// No HTTP route serves the register, so the page reads this build-time record instead of fetching.
//
// Every file under platform/data-sources/ is validated with parseRegister (the schema the API loader uses), then the
// fields a reader needs are copied out with the file's path and SHA-256. No git revision is recorded: it would change on
// every commit and the replay test could never pass. Terms text is never copied; only its URL or reference.
//
// Regenerate after any register change, from platform/apps/web:
//   node --import ./scripts/ts-extension-hook.mjs scripts/data-source-register-view.mjs
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export const VIEW_VERSION = "gefi.data-source-register-view.v1";
export const REGISTER_DIR = "data-sources";
export const SCHEMA_PATH = "packages/schemas/src/domain/data-sources.ts";
export const OUTPUT = new URL("../src/lib/m8/data-source-register-observed.json", import.meta.url);
const PLATFORM = new URL("../../../", import.meta.url);

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/**
 * Reads and validates the register and returns the view the web page commits. `registerDir` is the directory read
 * (the committed one unless a test passes another); the schema is always this repository's.
 */
export async function buildRegisterView(registerDir = new URL(REGISTER_DIR + "/", PLATFORM)) {
  const { parseRegister } = await import(new URL(SCHEMA_PATH, PLATFORM).href);
  const dir = registerDir;
  const names = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
  const bytes = names.map((name) => readFileSync(new URL(name, dir)));
  const entries = parseRegister(bytes.map((file) => JSON.parse(file.toString("utf8"))));
  return {
    schemaVersion: VIEW_VERSION,
    schema: { path: SCHEMA_PATH, sha256: sha256(readFileSync(new URL(SCHEMA_PATH, PLATFORM))) },
    entries: entries.map((entry, index) => {
      // Same rule as the API loader: a file holds the entry it is named after.
      if (names[index] !== `${entry.id}.json`) throw new Error(`register file ${names[index]} holds ${entry.id}`);
      return {
        file: { path: `${REGISTER_DIR}/${names[index]}`, sha256: sha256(bytes[index]) },
        id: entry.id,
        name: entry.name,
        kind: entry.kind,
        terms: {
          url: entry.terms.url,
          reference: entry.terms.reference,
          version: entry.terms.version,
          date: entry.terms.date,
          textSha256: entry.terms.textSha256,
          textSha256Missing: entry.terms.textSha256Missing,
        },
        permittedUses: entry.permittedUses,
        permittedOutputs: entry.permittedOutputs,
        usesBasis: entry.usesBasis,
        redistribution: entry.redistribution,
        legalReview: { status: entry.legalReview.status, reference: entry.legalReview.reference, reviewedAt: entry.legalReview.reviewedAt },
        decision: { issue: entry.decision.issue, status: entry.decision.status, note: entry.decision.note },
        withdrawnAt: entry.withdrawnAt,
      };
    }),
  };
}

/** The exact bytes of the committed file. */
export const serializeRegisterView = (view) => JSON.stringify(view, null, 2) + "\n";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const view = await buildRegisterView();
  writeFileSync(OUTPUT, serializeRegisterView(view));
  console.log(`Wrote ${fileURLToPath(OUTPUT)}: ${view.entries.length} register entries`);
}
