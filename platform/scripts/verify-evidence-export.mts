// Offline verifier for a GeFi evidence export (#1267). Needs only `pnpm install` at the recorded commit: no network and
// no GeFi service. Exit 0 when the archive verifies; 1 with the altered item named; 2 on a usage error.
//   tsx scripts/verify-evidence-export.mts <archive.tar> [--contents-sha256 <hex>]
import { readFileSync } from "node:fs";
import { verifyEvidenceExport } from "../packages/schemas/src/domain/evidence-export.ts";

const args = process.argv.slice(2);
const flag = args.indexOf("--contents-sha256");
const expected = flag >= 0 ? args[flag + 1] : undefined;
const files = args.filter((_, i) => i !== flag && i !== flag + 1);
if (files.length !== 1 || (flag >= 0 && !/^[a-f0-9]{64}$/.test(expected ?? ""))) {
  console.error("usage: verify-evidence-export.mts <archive.tar> [--contents-sha256 <hex>]");
  process.exit(2);
}
const result = await verifyEvidenceExport(new Uint8Array(readFileSync(files[0]!)), { expectedContentsSha256: expected });
if (result.ok) {
  console.log(JSON.stringify({ ok: true, sha256: result.sha256, contentsSha256: result.contentsSha256, bundleDigest: result.contents.bundleDigest,
    anchored: expected !== undefined, members: result.contents.members.map(({ path, role, inclusion }) => ({ path, role, inclusion })) }));
} else {
  console.log(JSON.stringify(result));
  process.exitCode = 1;
}
