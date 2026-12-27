// #1557: after a server restart, the auditor continues an export from the last confirmed position and gets the same rows.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuditExports } from "../../../apps/api/src/audit-exports.js";
import { verifyExport } from "../../schemas/src/domain/audit-export.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { ORG, subject } from "./audit-exports-fixture.js";

const url = process.env.TEST_AUDIT_EXPORT_DATABASE_URL, handoff = process.env.TEST_AUDIT_EXPORT_HANDOFF;

describe.skipIf(!url || !handoff)("audit exports after a restart", () => {
  let repository: Repository;
  beforeAll(() => { process.env.PGUSER = DATABASE_ROLES.application; repository = postgresRepository(url!); });
  afterAll(async () => { await repository?.close(); });

  it("computes the same frozen export from the stored chain", async () => {
    const made = JSON.parse(readFileSync(handoff!, "utf8")) as { id: string; manifest: { rows: number }; manifestDigest: string };
    const exports = createAuditExports(repository, { organizationId: ORG, subject: subject("auditor") }), rows: unknown[] = [];
    for (let after: number | null = 0; after !== null;) {
      const page = await exports.page(made.id, { after, limit: 100 });
      if ("refused" in page) throw new Error(page.refused);
      rows.push(...page.rows);
      after = page.next;
    }
    expect(rows).toHaveLength(made.manifest.rows);
    expect((await verifyExport(made.manifest, rows, made.manifestDigest)).ok).toBe(true);
  });
});
