// Operator entry point for a restore of one organisation (#1526). `capture` and `verify` change neither store. `accept` writes one
// audit event: the owner's decision to go on without the events that the backup does not hold.
//
//   RECOVERY_DATABASE_URL=postgres://... pnpm --filter @gefi/api exec tsx src/recovery-cli.ts capture <organisation id> <new checkpoint file>
//   RECOVERY_DATABASE_URL=postgres://... pnpm --filter @gefi/api exec tsx src/recovery-cli.ts verify <checkpoint file> <new report file>
//   RECOVERY_DATABASE_URL=postgres://... pnpm --filter @gefi/api exec tsx src/recovery-cli.ts accept <checkpoint file> <owner's user id> <reference>
//
// Exit status: 0 done and usable, 1 a finding is open or the command failed, 3 usage. The role must bypass row-level security.
// docs/operations/backup-restore.md says when to use it.
import { readFile, writeFile } from "node:fs/promises";
import type { ChainHead } from "@gefi/audit-events";
import { postgresOutputObjects, postgresRepository, systemIdentity, verifyAuditChains } from "@gefi/db";
import { acceptLoss, captureCheckpoint, RecoveryCheckpoint, verifyRestored } from "./recovery-checkpoint.js";

const [action, subject, file, reference, extra] = process.argv.slice(2), url = process.env.RECOVERY_DATABASE_URL;
const write = (value: unknown) => writeFile(file!, JSON.stringify(value, null, 2) + "\n", { flag: "wx", mode: 0o600 });

const stored = async () => RecoveryCheckpoint.parse(JSON.parse(await readFile(subject!, "utf8")));

async function verify() {
  const checkpoint = await stored(), { organizationId } = checkpoint;
  const repository = postgresRepository(url!), objects = postgresOutputObjects(url!, organizationId);
  try {
    const chain = async (head: ChainHead | null) => (await verifyAuditChains(url!, head ? { [organizationId]: head } : {})).organizations.find(row => row.organizationId === organizationId)!;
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

async function accept() {
  const repository = postgresRepository(url!);
  try { console.log(JSON.stringify(await acceptLoss(repository, await stored(), { requestedBy: file!, reference: reference! }))); } finally { await repository.close(); }
}

const actions = { capture, verify, accept };
if (!url || !Object.hasOwn(actions, action ?? "") || !subject || !file || (action === "accept") !== Boolean(reference) || extra) {
  console.error("usage: RECOVERY_DATABASE_URL, then capture <organisation id> <new file>, verify <checkpoint> <new file> or accept <checkpoint> <owner's user id> <reference>");
  process.exitCode = 3;
} else await actions[action as keyof typeof actions]().catch(error => { console.error(String((error as Error).message)); process.exitCode = 1; });
