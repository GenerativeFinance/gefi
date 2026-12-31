// #2266: rehearsed explanations of one stored GF-M38 run on PostgreSQL, through the application role without BYPASSRLS. The pinned
// engine calculates the run from synthetic input. No language model runs: the answers come from the shared fixture.
//   scripts/test-runway-rehearsal.sh runs this on two new databases, then runway-rehearsal-restored.test.ts on a restored copy.
import { readdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rehearseRunway } from "../../../apps/api/src/generative/runway-rehearsal.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { INSURER, LENDER, personId, principal, PROJECT } from "./model-use-fixture.js";
import { input, options, OTHER, RECORD, admin, all, asking, changed, client, during, events, grant, matches, paragraph, policy, reasonOf, records, refusal, register, rehearse, root, run, shared, shown, sources, start, stop, text, versionId } from "./runway-rehearsal-fixture.js";

const url = process.env.TEST_RUNWAY_REHEARSAL_DATABASE_URL;

describe.skipIf(!url)("rehearsed runway explanations on PostgreSQL", () => {
  beforeAll(() => start(url!), 120_000); afterAll(stop);

  it("runs as an application role that cannot bypass row-level security", async () => {
    const [row] = await client.transaction(LENDER, async sql => [...await sql<{ user: string; bypass: boolean; superuser: boolean }[]>`select current_user as user, rolbypassrls as bypass, rolsuper as superuser from pg_roles where rolname = current_user`]);
    expect(row).toEqual({ user: DATABASE_ROLES.application, bypass: false, superuser: false });
  });

  it("gives the committed answer and digest twice, also when the fields come in another order", async () => {
    const first = await rehearse(), again = await rehearse(), request = JSON.parse(shared.trace.request);
    request.arguments.fields.reverse();
    const reordered = await rehearse({ ...shared.trace, request: JSON.stringify(request) });
    for (const result of [first, again, reordered]) matches(result);
    expect(Object.values(first.timingsMs).every(value => value > 0)).toBe(true);
    console.log(JSON.stringify({ rehearsalTimingsMs: Object.fromEntries(Object.entries(again.timingsMs).map(([stage, value]) => [stage, Math.round(value * 10) / 10])) }));
  });

  it("refuses every changed trace with the reason of the shared case, and keeps the manual path", async () => {
    for (const one of shared.cases) {
      const result = await rehearse(changed(one));
      expect({ status: result.status, reason: result.reason, statements: result.statements, manualPath: result.manualPath }, one.name).toEqual({ status: one.status, reason: one.reason, statements: [], manualPath: "available" });
    }
    for (const raw of [null, "text", { ...shared.trace, authority: "admin" }]) expect(await rehearse(raw)).toMatchObject(refusal("trace_not_permitted"));
  }, 120_000);

  it("explains no withheld result, no run of another project or tenant, and no project outside the synthetic list", async () => {
    const failed = await run("stale-input", { input: { ...input, sourceObservedOn: "2025-01-01" } });
    expect(await rehearse(asking(failed.body.attempt.runId))).toMatchObject(refusal("result_withheld"));
    const unsourced = await run("unsourced-input", { input: { ...input, maxAgeDays: 29 } });
    expect(await rehearse(asking(unsourced.body.attempt.runId))).toMatchObject(refusal("source_not_recorded"));
    const request = JSON.parse(shared.trace.request);
    expect(await rehearse(shared.trace, { projectId: OTHER })).toMatchObject(refusal("record_not_available"));
    expect(await rehearse(changed({ trace: { request: JSON.stringify({ ...request, project: OTHER }) } }), { projectId: OTHER })).toMatchObject(refusal("record_not_available"));
    expect(await rehearse(shared.trace, { organizationId: INSURER })).toMatchObject(refusal("record_not_available"));
    for (const person of ["viewer", "developer"] as const) expect(await rehearse(shared.trace, { person })).toMatchObject(refusal("not_found"));
    expect(await rehearseRunway(client, principal(LENDER, "admin"), PROJECT, shared.trace, { ...options, synthetic: new Set() })).toMatchObject(refusal("project_not_synthetic"));
    expect(await rehearseRunway(client, principal(LENDER, "admin"), PROJECT, shared.trace, { ...options, now: () => new Date("2026-06-01T00:00:00Z") })).toMatchObject(refusal("evidence_stale"));
  }, 60_000);

  it("withholds the answer when access, the source or the version ends while the model is answering", async () => {
    const [{ permissions }] = await admin<{ permissions: string[] }[]>`select permissions from domain_project_grants where organization_id = ${LENDER} and project_id = ${PROJECT} and user_id = ${personId(LENDER, "admin")}`;
    for (const missing of all) {
      expect(await during(() => grant("admin", permissions!.filter(name => name !== missing))), missing).toMatchObject(refusal("not_found"));
      await grant("admin", permissions!);
    }
    expect(await during(() => policy(2, true))).toMatchObject(refusal("source_withdrawn"));
    await policy(3, false);
    const useId = await register.registerUse(versionId);
    await register.validate(useId);
    matches(await rehearse());
    expect(await during(() => register.suspend(useId))).toMatchObject(refusal("model_version_suspended"));
    await register.reinstate(useId);
    matches(await rehearse());
  }, 60_000);

  it("shows a stored explanation only while its evidence stands, and stores no figure", async () => {
    const origin = { kind: "model", modelId: shared.trace.modelId, promptDigest: shared.trace.digests.prompt };
    await records("admin").save(PROJECT, RECORD, 0, paragraph(), origin, sources);
    const { contentSha256 } = await records("validator").export(PROJECT, RECORD, 1, "draft", sources);
    expect(await reasonOf(records("admin").approve(PROJECT, RECORD, { revision: 1, contentSha256 }, sources))).toBe("not_found");
    await records("validator").approve(PROJECT, RECORD, { revision: 1, contentSha256 }, sources);
    const before = await shown();
    expect(before).toMatchObject({ text: shared.expected.statements.at(-1), watermark: null });

    const [{ permissions }] = await admin<{ permissions: string[] }[]>`select permissions from domain_project_grants where organization_id = ${LENDER} and project_id = ${PROJECT} and user_id = ${personId(LENDER, "admin")}`;
    const [{ id: useId }] = await admin<{ id: string }[]>`select id from domain_model_uses where organization_id = ${LENDER} order by created_at desc limit 1`;
    const losses: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
      ["not_found", () => grant("admin", permissions!.filter(name => name !== "runs:read")), () => grant("admin", permissions!)],
      ["source_withdrawn", () => policy(4, true), () => policy(5, false)],
      ["model_version_suspended", () => register.suspend(useId!), () => register.reinstate(useId!)],
    ];
    for (const [reason, lose, restore] of losses) {
      await lose();
      for (const purpose of ["draft", "release"] as const) expect(await reasonOf(shown(purpose)), `${reason} ${purpose}`).toBe(reason);
      expect(await reasonOf(records("admin").save(PROJECT, RECORD, 1, paragraph(), origin, sources)), reason).toBe(reason);
      await restore();
      expect((await shown()).text).toBe(before.text);
    }
    // History, the stored rows and the log hold identifiers and digests. No amount of the run is in any of them.
    const rows = await admin`select content::text as body from domain_assisted_revisions where record_id = ${RECORD} union all select row_to_json(e)::text from domain_assisted_events e where record_id = ${RECORD}`;
    const kept = JSON.stringify([await records("validator").history(PROJECT, RECORD), rows, events]);
    expect(events.length).toBeGreaterThan(20);
    for (const amount of shared.amounts) { expect(before.text + shared.expected.statements.join(), amount).toContain(amount); expect(kept, amount).not.toContain(amount); }
  }, 60_000);
});

// Collected with or without a database, so a run without one is not an empty file.
describe("rehearsed runway explanations", () => { 
  it("pins a synthetic trace", () => { expect(shared.trace.modelId).toMatch(/^synthetic\//); });
  it("is not connected to a route", () => {
    const users = readdirSync(root + "apps/api/src", { recursive: true, encoding: "utf8" }).filter(path => path.endsWith(".ts") && !path.endsWith(".test.ts") && /generative\/runway-rehearsal\.js|\.\/runway-rehearsal\.js/.test(text(`apps/api/src/${path}`)));
    expect(users).toEqual([]);
  });
});
