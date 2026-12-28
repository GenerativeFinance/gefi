import { expect, vi } from "vitest";
import type { createApp } from "../../../apps/api/src/index.js";
import type postgres from "postgres";

type App = ReturnType<typeof createApp>;

/** Runs `work` and returns everything the process wrote meanwhile. A server's output becomes a log or a diagnostic file, so it must hold no private value (#1231 part 3). */
export async function outputOf(work: () => Promise<unknown>): Promise<string> {
  const written: string[] = [];
  const keep = (...parts: unknown[]) => { written.push(parts.map(part => part instanceof Error ? `${part.stack} ${JSON.stringify(part)}` : typeof part === "string" ? part : JSON.stringify(part) ?? String(part)).join(" ")); };
  const spies = [...(["log", "info", "warn", "error", "debug", "trace"] as const).map(name => vi.spyOn(console, name).mockImplementation(keep)),
    ...[process.stdout, process.stderr].map(stream => vi.spyOn(stream, "write").mockImplementation(part => { keep(typeof part === "string" ? part : new TextDecoder().decode(part)); return true; }))];
  try { await work(); } finally { for (const spy of spies) spy.mockRestore(); }
  return written.join("\n");
}

/**
 * #1231 part 2 for cash runs, the only stored runs that can be compared (replay) and exported (approved review). Every
 * surface that serves one rechecks current authorization on each read. Case ids are SR-05 to SR-08; #61 owns the rule that
 * revocation applies on the next request. Each case puts back what it removed, so the rest of the suite is unchanged.
 */
export async function cashRunDenials(options: {
  sql: postgres.Sql;
  /** One app serves every read, so a denial after a success could only be skipped through a cache. */
  app: App;
  /** The same person, asking another organisation. */
  foreignApp: App; foreignOrg: string;
  headers: Record<string, string>; strangerHeaders: Record<string, string>;
  org: string; user: string; project: string; runId: string; replayId: string; reviewId: string;
  /** Values only this run holds, from its input and its review. */
  privateValues: string[];
}) {
  const { sql, app, foreignApp, foreignOrg, headers, strangerHeaders, org, user, project, runId, replayId, reviewId } = options;
  const run = `/v1/financial/cash-runs/${runId}`;
  const opened = await (await app.request(run, { headers })).json();
  const domain = `/v1/projects/${project}`;
  const reads: Record<string, string> = {
    reopen: run, artifact: `${run}/artifact`, history: `${run}/historical`, explanation: `${run}/explanations/first-shortfall`,
    compare: `${run}/replays/${replayId}`, reviews: `${run}/reviews`, review: `${run}/reviews/${reviewId}`,
    export: `${run}/reviews/${reviewId}/export`,
    attempt: `${domain}/attempts/${opened.attempt.id}`, receipt: `${domain}/receipts/${opened.receipt.id}`, evidence: `${domain}/evidence/${opened.evidenceId}`,
  };
  // Lists answer with what the reader may still see, so they are checked for content and not for a status.
  const lists: Record<string, string> = { runs: `/v1/financial/cash-runs?projectId=${project}`, projects: "/v1/financial/cash-projects",
    contexts: `/v1/financial/cash-projects/${project}/contexts` };
  const privateValues = [runId, reviewId, replayId, opened.receipt.id, opened.attempt.id, opened.manifest.manifestId, opened.evidenceId,
    opened.receipt.artifact.sha256, ...options.privateValues];
  expect(privateValues.every(value => typeof value === "string" && value.length > 8)).toBe(true);

  const read = async (target: App, path: string, as = headers) => {
    const response = await target.request(path, { headers: as });
    return { status: response.status, text: await response.text() };
  };
  const expectServed = async () => {
    for (const [name, path] of Object.entries({ ...reads, ...lists })) expect({ name, status: (await read(app, path)).status }).toEqual({ name, status: 200 });
    expect((await read(app, lists.runs!)).text).toContain(runId);
  };
  const expectDenied = async (target = app, as = headers) => {
    const output = await outputOf(() => expectRefusals(target, as));
    for (const value of privateValues) expect({ value, logged: output.includes(value) }).toEqual({ value, logged: false });
    // The other organisation's own audit trail must not name what its member asked for either.
    const trail = JSON.stringify(await sql`select * from audit_events where organization_id=${foreignOrg}`);
    for (const value of privateValues) expect({ value, audited: trail.includes(value) }).toEqual({ value, audited: false });
  };
  const expectRefusals = async (target: App, as: Record<string, string>) => {
    for (const [name, path] of Object.entries({ ...reads, ...lists })) {
      const { status, text } = await read(target, path, as);
      if (name in reads) {
        expect({ name, denied: status === 403 || status === 404, status }).toMatchObject({ name, denied: true });
        expect({ name, fields: Object.keys(JSON.parse(text)) }).toEqual({ name, fields: ["error"] });
      }
      for (const value of privateValues) expect({ name, value, leaked: text.includes(value) }).toEqual({ name, value, leaked: false });
    }
  };
  return {
    /** SR-05 */
    async membershipRemoved() {
      await expectServed();
      // The foreign keys also remove the member's project and provider grants.
      const grants = await sql`select * from domain_project_grants where organization_id=${org} and user_id=${user}`;
      const providers = await sql`select * from domain_dataset_provider_grants where organization_id=${org} and user_id=${user}`;
      const [membership] = await sql`delete from memberships where organization_id=${org} and user_id=${user} returning *`;
      try { await expectDenied(); } finally {
        await sql`insert into memberships ${sql(membership!)}`;
        await sql`insert into domain_project_grants ${sql(grants)}`;
        if (providers.length) await sql`insert into domain_dataset_provider_grants ${sql(providers)}`;
      }
      await expectServed();
    },
    /** SR-06 */
    async grantRevoked() {
      await expectServed();
      await sql`update domain_project_grants set revoked_at=now() where organization_id=${org} and project_id=${project} and user_id=${user}`;
      try { await expectDenied(); } finally {
        await sql`update domain_project_grants set revoked_at=null where organization_id=${org} and project_id=${project} and user_id=${user}`;
      }
      await expectServed();
    },
    /** SR-07: the same person owns a project of the same name in another organisation and asks it for this run. */
    async tenantSwitched() {
      await expectServed();
      await sql`insert into memberships(organization_id,user_id,role) values (${foreignOrg},${user},'owner')`;
      await sql`insert into domain_projects(organization_id,id) values (${foreignOrg},${project})`;
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
        select ${foreignOrg},project_id,user_id,permissions from domain_project_grants where organization_id=${org} and project_id=${project} and user_id=${user}`;
      try {
        // The other project itself opens, so the denials below are about this run and not about the organisation.
        expect((await read(foreignApp, lists.projects!)).text).toContain(project);
        await expectDenied(foreignApp);
      } finally {
        await sql`delete from memberships where organization_id=${foreignOrg} and user_id=${user}`;
        await sql`delete from domain_projects where organization_id=${foreignOrg} and id=${project}`;
      }
      await expectServed();
    },
    /** SR-08: a signed-in person of another organisation. */
    async noMembership() {
      await expectServed();
      await expectDenied(app, strangerHeaders);
    },
  };
}

/**
 * SR-09: the rights to a dataset the run used have ended. A new policy version ends them for good, so nothing is put back;
 * the reads after an ended membership or grant are SR-05 and SR-06. The person still belongs to the project here, so the
 * run's provenance record (who ran what, on which data, with which digests) stays readable and must hold no figure.
 */
export async function datasetRightsEnded(options: {
  app: App; headers: Record<string, string>; project: string; runId: string; replayId: string; reviewId: string;
  /** Stored ids, which carry the project as a prefix. */
  attemptId: string; receiptId: string; evidenceId: string;
  /** The stored result, read from the database: the API must not serve it any more. */
  artifact: string;
}) {
  const { app, headers, project, runId, replayId, reviewId } = options;
  const own = (id: string) => id.startsWith(`${project}:`) ? id.slice(project.length + 1) : id;
  const run = `/v1/financial/cash-runs/${runId}`, domain = `/v1/projects/${project}`;
  const receipt = `${domain}/receipts/${own(options.receiptId)}`, evidence = `${domain}/evidence/${own(options.evidenceId)}`;
  // Every amount in the result that is long enough not to turn up in an id by chance.
  const amounts = [...new Set([...options.artifact.matchAll(/"[A-Za-z]*Minor":"?(-?\d{4,})"?/g)].map(match => match[1]!))];
  expect(amounts.length).toBeGreaterThan(0);
  const read = async (path: string) => {
    let response!: Response, text = "";
    const output = await outputOf(async () => { response = await app.request(path, { headers }); text = await response.text(); });
    const holds = (written: string, amount: string) => new RegExp(`(?<!\\d)${amount}(?!\\d)`).test(written);
    for (const amount of amounts) expect({ path, amount, leaked: holds(text, amount), logged: holds(output, amount) }).toEqual({ path, amount, leaked: false, logged: false });
    return { status: response.status, body: JSON.parse(text) };
  };
  const refused = {
    reopen: run, artifact: `${run}/artifact`, history: `${run}/historical`, explanation: `${run}/explanations/first-shortfall`,
    compare: `${run}/replays/${replayId}`, reviews: `${run}/reviews`, review: `${run}/reviews/${reviewId}`, export: `${run}/reviews/${reviewId}/export`,
    stored: `${receipt}/artifact`, warnings: `${receipt}/warnings`, publication: `${evidence}/publication`,
  };
  for (const [name, path] of Object.entries(refused)) {
    const { status, body } = await read(path);
    expect({ name, status, error: typeof body.error }).toEqual({ name, status: 403, error: "string" });
    expect(Object.keys(body).filter(key => !["error", "artifactHandling"].includes(key))).toEqual([]);
  }
  for (const [name, path] of Object.entries({ run: `${domain}/runs/${runId}`, attempt: `${domain}/attempts/${own(options.attemptId)}`, receipt, evidence })) {
    expect({ name, status: (await read(path)).status }).toEqual({ name, status: 200 });
  }
  expect(JSON.stringify((await read(`/v1/financial/cash-runs?projectId=${project}`)).body)).not.toContain(runId);
}
