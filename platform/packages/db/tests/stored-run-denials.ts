import { expect } from "vitest";
import { createApp } from "../../../apps/api/src/index.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { OutputReceipt } from "../../schemas/src/domain/manifests.js";
import type { postgresRepository } from "../src/repository.js";
import type postgres from "postgres";

type App = ReturnType<typeof createApp>;
type Read = { status: number; text: string };

/**
 * #1231 part 2: every surface that serves a stored valuation run rechecks current authorization on each read. The suites
 * that store such a run share these checks, under the stable case ids SR-01 to SR-04. Revocation on the next request is
 * #61's rule, applied here to stored runs. Each case puts back what it removed, so the rest of a suite is unchanged.
 */
export function storedRunDenials(options: {
  sql: postgres.Sql; repo: ReturnType<typeof postgresRepository>;
  /** One app instance serves every read, so a denial after a success could only be skipped through a cache. */
  app: () => App;
  security: Extract<ApiSecurity, { mode: "authenticated" }>; headers: Record<string, string>;
  org: string; user: string; project: string; model: string; versionId: string;
  /** Another organization the same person owns, with a project of the same id. */
  foreignOrg: string;
  /** Values only this stored run holds, from its recorded parameters and artifact, besides its ids and digests. */
  privateTo: (parameters: any, artifact: any) => string[];
}) {
  const { sql, repo, security, headers, org, user, project, model, versionId, foreignOrg } = options;
  const storedRun = async () => {
    const app = options.app();
    const [row] = await sql`select o.receipt, m.manifest->'body'->'parameters' as parameters
      from domain_run_outputs o join domain_run_manifests m on m.id=o.manifest_id and m.organization_id=o.organization_id
      where o.organization_id=${org} and o.receipt->>'modelVersionId'=${versionId}
        and m.manifest->'body'->'parameters'->>'execution'='catalogue_valuation_v1' order by o.receipt->>'runId' limit 1`;
    const receipt = OutputReceipt.parse(row.receipt);
    const base = `/v1/projects/${project}`;
    const attempt = await (await app.request(`${base}/attempts/${receipt.attemptId}`, { headers })).json();
    // The surfaces that serve a stored run: history list, reopen, attempt, receipt, evidence and artifact download.
    const surfaces = {
      list: `${base}/model-registry/${versionId}/runs?modelId=${model}`,
      reopen: `${base}/runs/${receipt.runId}`,
      attempt: `${base}/attempts/${receipt.attemptId}`,
      receipt: `${base}/receipts/${receipt.id}`,
      evidence: `${base}/evidence/${attempt.evidence.id}`,
      artifact: `${base}/receipts/${receipt.id}/artifact`,
    };
    // None of these may appear in a denial or in another workspace.
    const artifact = JSON.parse(Buffer.from(await (await app.request(surfaces.artifact, { headers })).arrayBuffer()).toString());
    const privateValues = [receipt.runId, receipt.id, receipt.manifestId, receipt.attemptId, attempt.evidence.id,
      receipt.artifact.sha256, row.parameters.requestDigest, ...options.privateTo(row.parameters, artifact)];
    expect(privateValues.every(value => typeof value === "string" && value.length > 8)).toBe(true);
    const readAll = async (target = app): Promise<Record<string, Read>> => Object.fromEntries(await Promise.all(Object.entries(surfaces).map(
      async ([name, path]) => { const response = await target.request(path, { headers }); return [name, { status: response.status, text: await response.text() }]; })));
    const expectServed = async () => {
      for (const [name, read] of Object.entries(await readAll())) expect({ name, status: read.status }).toEqual({ name, status: 200 });
    };
    const expectDenied = (reads: Record<string, Read>, status: number, error: string) => {
      for (const [name, read] of Object.entries(reads)) {
        // A recoverable denial: one status and JSON error code, and nothing else.
        expect({ name, status: read.status, body: JSON.parse(read.text) }).toEqual({ name, status, body: { error } });
        for (const value of privateValues) expect({ name, leaked: read.text.includes(value) }).toEqual({ name, leaked: false });
      }
    };
    return { readAll, expectServed, expectDenied };
  };
  return {
    /** SR-01 */
    async membershipRemoved() {
      const { readAll, expectServed, expectDenied } = await storedRun();
      await expectServed();
      // Removing the membership also removes the member's project and provider grants (the foreign keys cascade).
      const grants = await sql`select * from domain_project_grants where organization_id=${org} and user_id=${user}`;
      const providerGrants = await sql`select * from domain_dataset_provider_grants where organization_id=${org} and user_id=${user}`;
      const [membership] = await sql`delete from memberships where organization_id=${org} and user_id=${user} returning *`;
      try {
        expect(await sql`select 1 from domain_project_grants where organization_id=${org} and user_id=${user}`).toHaveLength(0);
        expectDenied(await readAll(), 403, "membership_required");
      } finally {
        await sql`insert into memberships ${sql(membership)}`;
        await sql`insert into domain_project_grants ${sql(grants)}`;
        if (providerGrants.length) await sql`insert into domain_dataset_provider_grants ${sql(providerGrants)}`;
      }
      await expectServed();
    },
    /** SR-02 */
    async grantRevoked() {
      const { readAll, expectServed, expectDenied } = await storedRun();
      await expectServed();
      await sql`update domain_project_grants set revoked_at=now() where organization_id=${org} and project_id=${project} and user_id=${user}`;
      try {
        expectDenied(await readAll(), 404, "not_found");
      } finally {
        await sql`update domain_project_grants set revoked_at=null where organization_id=${org} and project_id=${project} and user_id=${user}`;
      }
      await expectServed();
    },
    /** SR-03 */
    async tenantSwitched() {
      const { readAll, expectServed, expectDenied } = await storedRun();
      await expectServed();
      // The same subject owns another organization holding a project with the same id, and asks it for A's model and
      // run ids. Workspace B neither serves them nor says they exist.
      const foreign = createApp(repo, foreignOrg, security);
      expectDenied(await readAll(foreign), 404, "not_found");
      await expectServed();
    },
    /** SR-04 */
    async noMembership() {
      const { readAll, expectServed, expectDenied } = await storedRun();
      const stranger = createApp(repo, org, { ...security, verifyIdentity: async () => ({ active: true, credential_type: "user",
        claims: { iss: "https://github.com", sub: "github|8099", aud: "valuation-test",
          iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }) });
      expectDenied(await readAll(stranger), 403, "membership_required");
      await expectServed();
    },
  };
}
