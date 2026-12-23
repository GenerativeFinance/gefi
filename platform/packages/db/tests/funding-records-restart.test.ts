// #1569-#1573: a new process and a restarted PostgreSQL read back what funding-records.test.ts left.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { fundingAs, PROJECT } from "./funding-records-fixture.js";

const url = process.env.TEST_FUNDING_DATABASE_URL, handoff = process.env.TEST_FUNDING_HANDOFF;

describe.skipIf(!url || !handoff)("funding records after a PostgreSQL restart", () => {
  let repository: Repository;
  beforeAll(() => { process.env.PGUSER = DATABASE_ROLES.application; repository = postgresRepository(url!); });
  afterAll(async () => { await repository?.close(); });
  it("keeps the award, its obligations and the digests of deleted content", async () => {
    const kept = JSON.parse(readFileSync(handoff!, "utf8")), viewer = fundingAs(repository, "viewer");
    expect(JSON.parse(JSON.stringify(await viewer.inspect(PROJECT, "journey")))).toEqual(kept.journey);
    expect(await viewer.auditTrail(PROJECT, "expired")).toEqual(kept.expired);
    await expect(viewer.inspect(PROJECT, "expired")).rejects.toThrow("funding_content_deleted");
  });
});
