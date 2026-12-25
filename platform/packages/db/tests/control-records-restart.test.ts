// #1555: a new process and a restarted PostgreSQL read back what control-records.test.ts left.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyAuditChains, type AuditChainReport } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { controlsAs, PROJECT, SECOND } from "./control-records-fixture.js";

const url = process.env.TEST_CONTROL_DATABASE_URL, handoff = process.env.TEST_CONTROL_HANDOFF;

describe.skipIf(!url || !handoff)("control records after a PostgreSQL restart", () => {
  let repository: Repository, chains: AuditChainReport;
  // The verifier reads as the operator, before this process becomes the application role.
  beforeAll(async () => { chains = await verifyAuditChains(url!); process.env.PGUSER = DATABASE_ROLES.application; repository = postgresRepository(url!); });
  afterAll(async () => { await repository?.close(); });
  it("keeps the open case and the digests of deleted content", async () => {
    expect(chains.ok).toBe(true);
    expect(chains.organizations.some(row => row.intactThrough > 10)).toBe(true);
    const kept = JSON.parse(readFileSync(handoff!, "utf8")), clerk = controlsAs(repository, "clerk", "2027-02-01");
    expect(JSON.parse(JSON.stringify(await clerk.inspect(PROJECT)))).toEqual(kept.register);
    expect(kept.register.cases).toHaveLength(1);
    expect(await clerk.auditTrail(SECOND)).toEqual(kept.deleted);
    await expect(clerk.inspect(SECOND)).rejects.toThrow("control_content_deleted");
  });
});
