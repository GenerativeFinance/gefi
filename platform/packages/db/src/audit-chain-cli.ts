// Operator entry point for the audit chain verifier (#1275). Reads only.
//
//   AUDIT_CHAIN_DATABASE_URL=postgres://... pnpm --filter @gefi/api exec tsx ../../packages/db/src/audit-chain-cli.ts [--heads <file>]
//
// It prints the report as JSON. --heads names an earlier report: every head in it must still be in its chain. Keep that file
// outside the database. Exit status: 0 intact, 1 broken, 3 usage or connection error. The role must bypass row-level security.
import { readFile } from "node:fs/promises";
import { chainHeads, describeAuditChains, verifyAuditChains } from "./audit-chain";

async function main() {
  const [flag, file, extra] = process.argv.slice(2);
  const url = process.env.AUDIT_CHAIN_DATABASE_URL;
  if (!url || extra || (flag && (flag !== "--heads" || !file))) throw new Error("usage: AUDIT_CHAIN_DATABASE_URL and optionally --heads <file>");
  const report = await verifyAuditChains(url, file ? chainHeads(JSON.parse(await readFile(file, "utf8"))) : {});
  console.log(JSON.stringify(report, null, 2));
  for (const line of describeAuditChains(report)) console.error(line);
  process.exitCode = report.ok ? 0 : 1;
}

main().catch(error => { console.error(String((error as Error).message)); process.exitCode = 3; });
