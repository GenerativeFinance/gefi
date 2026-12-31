// #2266: the rehearsed runway explanations in a restored copy of the database that runway-rehearsal.test.ts filled.
// scripts/test-runway-rehearsal.sh makes the copy.
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testSource } from "./fixtures/dataset-sources.js";
import { buildAssumptionVersions } from "./fixtures/runway-assumption-versions.js";
import { activationsAs, LENDER } from "./model-use-fixture.js";
import { admin, datasets, input, matches, modelId, reasonOf, refusal, rehearse, repository, scope, shared, shown, start, stop, versionId } from "./runway-rehearsal-fixture.js";

const url = process.env.TEST_RUNWAY_REHEARSAL_DATABASE_URL;

describe.skipIf(!url)("rehearsed runway explanations on PostgreSQL in a restored copy", () => {
  beforeAll(() => start(url!, true), 120_000); afterAll(stop);

  it("gives the same digest and the same stored text from a restored copy with its rows in another order", async () => {
    // The restore wrote the rows again; a rewrite in reverse order also changes how an unordered read returns them.
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`create temp table held on commit drop as select * from domain_dataset_snapshots`;
      await sql`delete from domain_dataset_snapshots`; await sql`insert into domain_dataset_snapshots select * from held order by id desc`;
      await sql`create temp table moves on commit drop as select * from domain_model_use_events`; await sql`delete from domain_model_use_events`; await sql`insert into domain_model_use_events select * from moves order by sequence desc`; });
    matches(await rehearse());
    expect(await shown()).toMatchObject({ text: shared.expected.statements.at(-1), watermark: null });
  });

  it("shows nothing once the source is corrected, the activation is revoked, or the result is withheld or damaged", async () => {
    const expected = async (reason: string) => { expect(await rehearse()).toMatchObject(refusal(reason)); expect(await reasonOf(shown())).toBe(reason); };
    const [terms] = await admin<{ policyDigest: string }[]>`select policy_digest as "policyDigest" from domain_dataset_policies where organization_id = ${LENDER} order by version desc limit 1`;
    await datasets().snapshot({ ...(await buildAssumptionVersions(scope, input)).versions[1].body, policyDigest: terms!.policyDigest }, testSource());
    await expected("source_corrected");
    const [active] = await admin<{ id: string }[]>`select id from domain_model_activations where organization_id = ${LENDER}`;
    await activationsAs(repository, LENDER).revoke(scope, versionId, active!.id, { reason: "Synthetic revocation" });
    await expected("model_activation_revoked");
    // The database refuses both changes itself. Here its guards are off, to see that the reader does not rely on them.
    const tamper = (change: (sql: postgres.TransactionSql) => Promise<unknown>) => admin.begin(async sql => { await sql`set local session_replication_role = replica`; await change(sql); });
    await tamper(sql => sql`update domain_experiment_results set result = jsonb_set(result, '{wire,status}', '"inconclusive"') where run_id = ${JSON.parse(shared.trace.request).arguments.run}`);
    await expected("result_withheld");
    await tamper(sql => sql`update domain_experiment_results set result = jsonb_set(result, '{wire,status}', '"passed"') where run_id = ${JSON.parse(shared.trace.request).arguments.run}`);
    await expected("model_activation_revoked");
    await admin`alter table artifacts drop constraint artifact_bytes_digest`;
    await tamper(sql => sql`update artifacts set content = replace(content, '"100000"', '"900000"') where kind <> 'version_snapshot' and model_id = ${modelId}`);
    await expected("record_damaged");
  });
});
