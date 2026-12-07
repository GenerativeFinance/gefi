// Explicitly user-authorized disposable-fixture revoke/restore only. Automatic 45-second maximum.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { writeFileSync, existsSync, rmSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
const platform = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const url = new URL(process.env.GEFI_CASH_DATABASE_URL ?? "invalid:");
assert.equal(url.protocol, "postgres:"); assert.equal(url.host, "127.0.0.1:3889"); assert.equal(url.pathname, "/gefi_s03_design_cash_fresh");
const load = createRequire(resolve(platform, "packages/db/package.json"));
const { default: postgres } = await import(pathToFileURL(load.resolve("postgres")).href);
const sql = postgres(url.href, { max: 1, onnotice: () => {} });
const org = "11111111-1111-4111-8111-111111111111", project = "portfolio", user = "22222222-2222-4222-8222-222222222222";
const record = { database: "gefi_s03_design_cash_fresh", host: "127.0.0.1:3889", organization: org, project, user, original: null, revoked: null, restored: null };
const stamp = new Date(); let changed = false;
const restoreSignal = "/private/tmp/s03-admin-grant-restore-now";
rmSync(restoreSignal, { force: true });
try {
  const initial = await sql`select revoked_at, permissions from domain_project_grants where organization_id=${org} and project_id=${project} and user_id=${user}`;
  assert.equal(initial.length, 1); assert.equal(initial[0].revoked_at, null);
  record.original = initial[0];
  const rows = await sql`update domain_project_grants set revoked_at=${stamp} where organization_id=${org} and project_id=${project} and user_id=${user} and revoked_at is null returning revoked_at, permissions`;
  assert.equal(rows.length, 1); changed = true; record.revoked = rows[0];
  console.log(JSON.stringify({ state: "revoked", scope: { org, project, user }, automaticRestoreAfterMs: 45000 }));
  await new Promise(resolve => {
    const finish = () => { clearTimeout(timer); clearInterval(poll); resolve(); };
    const timer = setTimeout(finish, 45000);
    const poll = setInterval(() => { if (existsSync(restoreSignal)) finish(); }, 250);
    process.once("SIGINT", finish); process.once("SIGTERM", finish);
  });
} finally {
  if (changed) {
    const rows = await sql`update domain_project_grants set revoked_at=null where organization_id=${org} and project_id=${project} and user_id=${user} and revoked_at=${stamp} returning revoked_at, permissions`;
    assert.equal(rows.length, 1, "Fixture changed outside this test; refuse to override another revocation");
    assert.deepEqual(rows[0].permissions, record.original.permissions);
    record.restored = { at: new Date().toISOString(), ...rows[0] };
    writeFileSync("/private/tmp/s03-admin-grant-recovery.json", JSON.stringify(record, null, 2) + "\n");
    console.log(JSON.stringify({ state: "restored", originalPermissionsUnchanged: true }));
  }
  await sql.end();
}
