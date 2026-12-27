// #1536: after a server restart, an admitted file is still readable and verified, and a waiting one can still be reviewed.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatasetUploads } from "../../../apps/api/src/dataset-uploads.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { ledger, ORG, PROJECT, sha, subject, type Person } from "./dataset-uploads-fixture.js";

const url = process.env.TEST_UPLOAD_DATABASE_URL, handoff = process.env.TEST_UPLOAD_HANDOFF;

describe.skipIf(!url || !handoff)("uploaded files after a restart", () => {
  let repository: Repository;
  const as = (person: Person) => createDatasetUploads(repository, { organizationId: ORG, subject: subject(person) });
  beforeAll(() => { process.env.PGUSER = DATABASE_ROLES.application; repository = postgresRepository(url!); });
  afterAll(async () => { await repository?.close(); });

  it("reads the admitted file and finishes the review that was waiting", async () => {
    const { id, waiting, sha256 } = JSON.parse(readFileSync(handoff!, "utf8")) as { id: string; waiting: string; sha256: string };
    const read = await as("analyst").rows(PROJECT, id);
    expect(read.sha256).toBe(sha256);
    expect(read.rows.map(row => "minor" in row ? row.minor : null)).toEqual(["125000", "50000", "30010"]);
    expect((await as("controller").review(PROJECT, waiting, "after-restart", { decision: "admit", sha256: sha(ledger("tamper-b")), reason: "Reviewed after the restart" })).state).toBe("admitted");
  });
});
