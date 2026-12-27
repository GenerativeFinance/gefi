// #1513: a new process on a restored database finds the same case, and the restore gives no withdrawn permission back.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyAuditChains, type AuditChainReport } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { exportTenant, type ExitManifest } from "../src/tenant-exit.js";
import { readPackage } from "./exit-package-fixture.js";
import { fundingOver, openApp, ORG, PROJECT, type Call } from "./institutional-reports-fixture.js";

const url = process.env.TEST_JOURNEY_RESTORED_URL, source = process.env.TEST_JOURNEY_DATABASE_URL, handoff = process.env.TEST_JOURNEY_HANDOFF;

describe.skipIf(!url || !source || !handoff)("the institution's case after a database restore", () => {
  let repository: Repository, call: Call, admin: postgres.Sql, chains: AuditChainReport, scratch: string, left: Awaited<ReturnType<typeof exportTenant>>, again: ExitManifest;
  beforeAll(async () => { admin = postgres(url!, { max: 1 }); await admin`select 1`; chains = await verifyAuditChains(url!);
    // The exit export reads every row, so it runs as the operator, before anything below writes to the restored database.
    scratch = mkdtempSync(join(tmpdir(), "gefi-journey-exit-"));
    left = await exportTenant({ url: source!, organizationId: ORG, folder: join(scratch, "source") });
    again = (await exportTenant({ url: url!, organizationId: ORG, folder: join(scratch, "restored") })).manifest;
    process.env.PGUSER = DATABASE_ROLES.application; repository = postgresRepository(url!); call = (await openApp(repository)).call; }, 60_000);
  afterAll(async () => { await repository?.close(); await admin?.end(); if (scratch) rmSync(scratch, { recursive: true, force: true }); });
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
  it("lets the institution leave with the same package from either database, without the figures its provider withdrew", () => {
    expect(readPackage(left.folder, "--sha256", left.sha256)).toMatchObject({ status: 0, report: { ok: true, comparedWithSeparateDigest: true } });
    expect(again.tables).toEqual(left.manifest.tables);
    expect(again.withheldValues).toEqual(left.manifest.withheldValues);
    const table = (name: string) => readFileSync(join(left.folder, `tables/${name}.jsonl`), "utf8"), rows = (name: string) => left.manifest.tables.find(entry => entry.name === name)!.rows;
    for (const name of ["domain_report_records", "domain_funding_records", "domain_funding_gaps", "domain_dataset_upload_records", "domain_audit_export_records", "domain_cash_runs"]) expect([name, rows(name) > 0]).toEqual([name, true]);
    // Both datasets lost their permission, so every report, application and gap keeps its digests and decisions and loses its content.
    for (const [name, column] of [["domain_report_records", "record"], ["domain_funding_records", "record"], ["domain_funding_gaps", "result"], ["domain_dataset_upload_objects", "bytes"]] as const) {
      expect([name, left.manifest.withheldValues.filter(value => value.table === name && value.column === column).length]).toEqual([name, rows(name)]);
      expect(table(name)).not.toMatch(/"(record|result|bytes)": /);
    }
    expect(left.manifest.withheldValues.every(value => /ledger/.test(value.reason))).toBe(true);
  });
});
