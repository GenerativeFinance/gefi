// Offline verifier for a GeFi evidence export (#1267).
// From platform/: pnpm evidence:verify <archive.tar> [--contents-sha256 <hex>]
import { readFileSync, statSync } from "node:fs";
import { parseArgs } from "node:util";
import { verifyEvidenceExport } from "../packages/schemas/src/domain/evidence-export.ts";

function argumentsFrom(args: string[]) {
  const { values, positionals, tokens } = parseArgs({
    args,
    allowPositionals: true,
    options: { "contents-sha256": { type: "string" } },
    tokens: true,
  });
  const expected = values["contents-sha256"];
  const digestOptions = tokens.filter((token) => token.kind === "option" && token.name === "contents-sha256");
  if (positionals.length !== 1 || digestOptions.length > 1 || (expected !== undefined && !/^[a-f0-9]{64}$/.test(expected))) {
    throw new Error("invalid_arguments");
  }
  return { file: positionals[0]!, expected };
}

async function main() {
  let options;
  try {
    options = argumentsFrom(process.argv.slice(2));
  } catch {
    console.error("usage: pnpm evidence:verify <archive.tar> [--contents-sha256 <hex>]");
    return 2;
  }
  let archive: Uint8Array;
  try {
    if (!statSync(options.file).isFile()) throw new Error("archive_not_file");
    archive = readFileSync(options.file);
  } catch {
    console.log(JSON.stringify({ ok: false, item: "archive", error: "export_archive_unreadable" }));
    return 1;
  }
  const result = await verifyEvidenceExport(archive, { expectedContentsSha256: options.expected });
  if (!result.ok) {
    console.log(JSON.stringify(result));
    return 1;
  }
  console.log(JSON.stringify({
    ok: true,
    sha256: result.sha256,
    contentsSha256: result.contentsSha256,
    bundleDigest: result.contents.bundleDigest,
    anchored: options.expected !== undefined,
    members: result.contents.members.map(({ path, role, inclusion }) => ({ path, role, inclusion })),
  }));
  return 0;
}

process.exitCode = await main();
