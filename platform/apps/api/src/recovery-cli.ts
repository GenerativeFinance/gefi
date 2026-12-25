// Operator entry point for a restore of one organisation (#1526). Reads both stores and changes neither.
//
//   RECOVERY_DATABASE_URL=postgres://... pnpm --filter @gefi/api exec tsx src/recovery-cli.ts capture <organisation id> <new checkpoint file>
//   RECOVERY_DATABASE_URL=postgres://... pnpm --filter @gefi/api exec tsx src/recovery-cli.ts verify <checkpoint file> <new report file>
//
// Exit status: 0 done and usable, 1 a finding is open or the command failed, 3 usage. The role must bypass row-level security.
// docs/operations/backup-restore.md says when to use it.
import { readFile, writeFile } from "node:fs/promises";
import { postgresOutputObjects, postgresRepository, systemIdentity, verifyAuditChains } from "@gefi/db";
import { captureCheckpoint, RecoveryCheckpoint, verifyRestored } from "./recovery-checkpoint.js";

const [action, subject, file, extra] = process.argv.slice(2), url = process.env.RECOVERY_DATABASE_URL;
const write = (value: unknown) => writeFile(file!, JSON.stringify(value, null, 2) + "\n", { flag: "wx", mode: 0o600 });

async function verify() {
  const checkpoint = RecoveryCheckpoint.parse(JSON.parse(await readFile(subject!, "utf8"))), { organizationId } = checkpoint;
  const repository = postgresRepository(url!), objects = postgresOutputObjects(url!, organizationId);
  try {
    const chain = (await verifyAuditChains(url!, { [organizationId]: checkpoint.audit })).organizations.find(row => row.organizationId === organizationId)!;
    const report = await verifyRestored(repository, objects, checkpoint, chain, await systemIdentity(url!));
    await write(report);
    console.log(JSON.stringify(report, null, 2));
    if (!report.usable) process.exitCode = 1;
  } finally { await Promise.all([repository.close(), objects.close()]); }
}
async function capture() {
  const repository = postgresRepository(url!);
  try { await write(await captureCheckpoint(repository, subject!, await systemIdentity(url!))); } finally { await repository.close(); }
}

if (!url || !["capture", "verify"].includes(action!) || !subject || !file || extra) {
  console.error("usage: RECOVERY_DATABASE_URL, then capture <organisation id> <new file> or verify <checkpoint> <new file>");
  process.exitCode = 3;
} else await (action === "capture" ? capture() : verify()).catch(error => { console.error(String((error as Error).message)); process.exitCode = 1; });
