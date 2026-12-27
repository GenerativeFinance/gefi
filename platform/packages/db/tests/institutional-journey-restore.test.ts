// #1513: a new process on a restored database finds the same case, and the restore gives no withdrawn permission back.
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyAuditChains, type AuditChainReport } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { fundingOver, openApp, ORG, PROJECT, type Call } from "./institutional-reports-fixture.js";

const url = process.env.TEST_JOURNEY_RESTORED_URL, handoff = process.env.TEST_JOURNEY_HANDOFF;

describe.skipIf(!url || !handoff)("the institution's case after a database restore", () => {
  let repository: Repository, call: Call, admin: postgres.Sql, chains: AuditChainReport;
  beforeAll(async () => { admin = postgres(url!, { max: 1 }); await admin`select 1`; chains = await verifyAuditChains(url!); process.env.PGUSER = DATABASE_ROLES.application; repository = postgresRepository(url!); call = (await openApp(repository)).call; });
  afterAll(async () => { await repository?.close(); await admin?.end(); });
  it("keeps the report, the application, the award and the audit events, and still refuses both deliveries", async () => {
    expect(chains.ok).toBe(true);
    expect(chains.organizations.some(row => row.intactThrough > 5)).toBe(true);
    const kept = JSON.parse(readFileSync(handoff!, "utf8")), funding = fundingOver(call, "finance"), plain = (value: unknown) => JSON.parse(JSON.stringify(value));
    expect((await call("chair", "GET", `/v1/projects/${PROJECT}/reports/${kept.reportId}`)).body).toEqual(kept.report);
    expect(plain(await funding.auditTrail(PROJECT, "grant-1"))).toEqual(kept.trail);
    expect(plain(await funding.inspect(PROJECT, "grant-1"))).toEqual(kept.application);
    const [events] = await admin`select count(*)::int as n from audit_events where organization_id = ${ORG} and subject_id in (${kept.reportId}, 'grant-1')`;
    expect(events!.n).toBe(kept.auditEvents);
    expect((await call("board", "POST", `/v1/report-copies/${kept.copyId}/openings`, { purpose: "board-meeting" })).body).toMatchObject({ files: null });
    expect(await funding.exportPackage(PROJECT, "grant-2", "after-restore")).toEqual({ exported: false, reasons: [`gap_source_not_current:${kept.runId}`, `gap_source_not_shareable:${kept.runId}`] });
  });
});
