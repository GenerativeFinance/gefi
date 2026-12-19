// Entry point for one scheduled restore check (#1285). Reads earlier records from --records, restores --backup-file into
// an isolated release-validation-* database inside the cluster named by RESTORE_CHECK_ADMIN_URL, writes one new dated
// record and prints the notification that is owed, if any. It never sends one: delivery needs #1282's authorization.
//
//   RESTORE_CHECK_ADMIN_URL=postgres://... pnpm --filter @gefi/api exec tsx ../../packages/db/src/restore-check-cli.ts \
//     --backup-id <id> --backup-file <path> [--backup-sha256 <hex>] --records <dir> [--pg-bin <dir>] \
//     [--interval-minutes 1440 --grace-minutes 120]
//
// Exit status: 0 passed, 1 failed, 2 blocked or inconclusive, 3 usage error. The admin URL is read from the environment
// only, so it never appears in a process list or a record.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { latestPassing, restoreNotification, runRestoreCheck, type RestoreCheckRecord } from "./restore-check.js";

function args(argv: string[]) {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith("--") || argv[i + 1] === undefined) throw new Error(`usage: unexpected ${argv[i]}`);
    out[argv[i].slice(2)] = argv[i + 1];
  }
  return out;
}

async function main() {
  const a = args(process.argv.slice(2));
  const adminUrl = process.env.RESTORE_CHECK_ADMIN_URL;
  if (!adminUrl || !a["backup-id"] || !a["backup-file"] || !a.records) throw new Error("usage: RESTORE_CHECK_ADMIN_URL, --backup-id, --backup-file and --records are required");
  await mkdir(a.records, { recursive: true });
  const records: RestoreCheckRecord[] = [];
  for (const name of (await readdir(a.records)).filter(name => name.endsWith(".json")).sort()) {
    const record = JSON.parse(await readFile(join(a.records, name), "utf8")) as RestoreCheckRecord;
    if (record.schema !== "gefi.restore-check/v1") throw new Error(`unknown record schema in ${name}`);
    records.push(record);
  }
  const record = await runRestoreCheck({
    adminUrl, backup: { id: a["backup-id"], file: a["backup-file"], sha256: a["backup-sha256"] },
    previous: latestPassing(records), pgBin: a["pg-bin"],
    // No #1275 verifier exists yet; until one is wired here, every record is at best `blocked`.
    verifyAuditChain: undefined,
  });
  const file = join(a.records, `${record.checkedAt.replace(/[:.]/g, "-")}-${record.backup.id.replace(/[^A-Za-z0-9_-]/g, "-")}.json`);
  await writeFile(file, JSON.stringify(record, null, 2) + "\n", { flag: "wx" });
  const note = restoreNotification([...records, record], {
    intervalMinutes: Number(a["interval-minutes"] ?? 1440), graceMinutes: Number(a["grace-minutes"] ?? 120),
  }, new Date());
  console.log(JSON.stringify({ record: file, status: record.status, reasons: record.reasons,
    notification: note ? { owed: true, ...note, delivery: "not sent: notification_delivery_unauthorized:#1282" } : { owed: false } }, null, 2));
  process.exitCode = record.status === "passed" ? 0 : record.status === "failed" ? 1 : 2;
}

main().catch(error => { console.error(String((error as Error).message)); process.exitCode = 3; });
