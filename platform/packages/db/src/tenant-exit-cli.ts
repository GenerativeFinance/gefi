// Operator entry point for the exit package (#1518). Reads the database, writes one new folder.
//
//   EXIT_DATABASE_URL=postgres://... pnpm --filter @gefi/api exec tsx ../../packages/db/src/tenant-exit-cli.ts <organisation id> <absolute new folder>
//
// Exit status: 0 written, 1 refused, 3 usage. The role must bypass row-level security.
import { isAbsolute } from "node:path";
import { exportTenant } from "./tenant-exit";

const [organizationId, folder, extra] = process.argv.slice(2);
const url = process.env.EXIT_DATABASE_URL;
if (!url || !organizationId || !folder || !isAbsolute(folder) || extra) {
  console.error("usage: EXIT_DATABASE_URL, then <organisation id> <absolute new folder>");
  process.exitCode = 3;
} else {
  await exportTenant({ url, organizationId, folder }).then(({ sha256, manifest }) => {
    console.log(JSON.stringify({ folder, exitJsonSha256: sha256, cutoff: manifest.cutoff, rows: manifest.tables.reduce((sum, row) => sum + row.rows, 0),
      withheldValues: manifest.withheldValues.length, openAtCutoff: manifest.openAtCutoff.map(row => `${row.ids.length} ${row.item}`) }, null, 2));
  }, error => { console.error(String((error as Error).message)); process.exitCode = 1; });
}
