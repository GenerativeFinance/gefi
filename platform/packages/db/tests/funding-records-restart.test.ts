// #1569-#1573: a new process and a restarted PostgreSQL read back what funding-records.test.ts left.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyAuditChains, type AuditChainReport } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { fundingAs, PROJECT } from "./funding-records-fixture.js";

const url = process.env.TEST_FUNDING_DATABASE_URL, handoff = process.env.TEST_FUNDING_HANDOFF;

describe.skipIf(!url || !handoff)("funding records after a PostgreSQL restart", () => {
  let repository: Repository, chains: AuditChainReport;
  // The verifier reads as the operator, before this process becomes the application role.
  beforeAll(async () => { chains = await verifyAuditChains(url!); process.env.PGUSER = DATABASE_ROLES.application; repository = postgresRepository(url!); });
  afterAll(async () => { await repository?.close(); });
  it("keeps the award, its obligations and the digests of deleted content", async () => {
    expect(chains.ok).toBe(true);
    expect(chains.organizations.some(row => row.intactThrough > 10)).toBe(true);
    const kept = JSON.parse(readFileSync(handoff!, "utf8")), viewer = fundingAs(repository, "viewer");
    expect(JSON.parse(JSON.stringify(await viewer.inspect(PROJECT, "journey")))).toEqual(kept.journey);
    expect(await viewer.auditTrail(PROJECT, "expired")).toEqual(kept.expired);
    await expect(viewer.inspect(PROJECT, "expired")).rejects.toThrow("funding_content_deleted");
  });
});
