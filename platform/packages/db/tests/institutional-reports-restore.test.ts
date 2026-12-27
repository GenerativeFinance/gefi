// #1552, #1553: a new process on a restored database reads the same report, and a restore gives no withdrawn permission back.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyAuditChains, type AuditChainReport } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { openApp, PROJECT, type Call } from "./institutional-reports-fixture.js";

const url = process.env.TEST_REPORT_RESTORED_URL, handoff = process.env.TEST_REPORT_HANDOFF;

describe.skipIf(!url || !handoff)("institutional reports after a database restore", () => {
  let repository: Repository, call: Call, chains: AuditChainReport;
  beforeAll(async () => { chains = await verifyAuditChains(url!); process.env.PGUSER = DATABASE_ROLES.application; repository = postgresRepository(url!); call = (await openApp(repository)).call; });
  afterAll(async () => { await repository?.close(); });
  it("reads the same history and still refuses the withdrawn data", async () => {
    expect(chains.ok).toBe(true);
    expect(chains.organizations.some(row => row.intactThrough > 5)).toBe(true);
    const kept = JSON.parse(readFileSync(handoff!, "utf8"));
    expect((await call("chair", "GET", `/v1/projects/${PROJECT}/reports/${kept.reportId}`)).body).toEqual(kept.report);
    expect((await call("board", "POST", `/v1/report-copies/${kept.copyId}/openings`, { purpose: "board-meeting" })).body).toMatchObject({ outcome: "report_unavailable", files: null });
  });
});
