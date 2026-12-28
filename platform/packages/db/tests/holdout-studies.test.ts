// #1547: the durable final-holdout register on PostgreSQL, used through the restricted application role. Synthetic labels.
//   TEST_HOLDOUT_DATABASE_URL=postgres://<superuser>@.../<empty disposable database>, TEST_HOLDOUT_RESTART=<program that
//   crashes and restarts that server>, TEST_HOLDOUT_PYTHON=<python3>: scripts/test-holdout-studies.sh sets all three.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createHoldoutStudies, HoldoutProtocol } from "../../../apps/api/src/holdout-studies";
import { postgresTenantClient, type TenantClient } from "../src/tenant-client";

const url = process.env.TEST_HOLDOUT_DATABASE_URL;
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const A = "15470000-0000-4000-8000-00000000000a", B = "15470000-0000-4000-8000-00000000000b";
const user = (n: number) => `15470000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const AUTHOR = 1, SECOND = 2, REVIEWER = 3, READER = 4, OTHER_TENANT = 5;
const LABELS = { "firm-1": 1, "firm-2": 0 };

const protocol = (change: Record<string, unknown> = {}) => ({ benchmarkVersion: "synthetic-v1", metric: "auc", labelVintage: "2026-06-30",
  stoppingRule: "one-final-evaluation", materialThreshold: "0.02", cohort: { entities: ["firm-1", "firm-2"], from: "2025-01-01", to: "2026-01-01" },
  trialBudget: 3, exclusions: [], attemptIds: ["a1", "a2"], priorExposure: [], ...change });
const cohort = (entity: string, from = "2025-01-01", to = "2026-01-01") => ({ cohort: { entities: [entity], from, to } });

// Collected with or without a database.
describe("holdout protocol", () => {
  it("needs every frozen field, a sound cohort and a stated prior exposure", () => {
    expect(HoldoutProtocol.safeParse(protocol()).success).toBe(true);
    expect(HoldoutProtocol.safeParse(protocol({ priorExposure: "unknown" })).success).toBe(true);
    for (const field of Object.keys(protocol())) {
      const { [field]: _, ...rest } = protocol() as Record<string, unknown>;
      expect(HoldoutProtocol.safeParse(rest).success, field).toBe(false);
    }
    for (const bad of [{ extra: 1 }, { priorExposure: "none" }, { trialBudget: 1 }, { attemptIds: ["a1", "a1"] }, { attemptIds: [] },
      { cohort: { entities: [], from: "2025-01-01", to: "2026-01-01" } }, cohort("firm-1", "2026-01-01", "2026-01-01"), cohort("firm-1", "2025-02-30")]) {
      expect(HoldoutProtocol.safeParse(protocol(bad)).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

if (url) describe("durable holdout register on PostgreSQL", () => {
  let admin: postgres.Sql, clients: TenantClient[] = [];
  const appUrl = () => { const target = new URL(url); target.username = "gefi_app"; return target.toString(); };
  const connect = () => { const client = postgresTenantClient(appUrl()); clients.push(client); return client; };
  /** One caller with its own connection, as a separate job would have. */
  const as = (n: number, organizationId = n === OTHER_TENANT ? B : A) => createHoldoutStudies(connect(), { organizationId, subject: `holdout|${n}` });
  const code = async (work: Promise<unknown>) => { try { await work; return "ok"; } catch (error) { return (error as { code?: string }).code ?? String(error); } };
  const start = async (id: string, change: Record<string, unknown> = {}, extra: { parentId?: string } = {}, project = "p1") =>
    (await as(AUTHOR).register(project, { id, protocol: protocol(change), labels: LABELS, ...extra })).protocolSha256;
  const evaluate = async (id: string, protocolSha256: string, attemptId = "a1", project = "p1") => {
    const job = as(AUTHOR);
    await job.reserve(project, id, { protocolSha256, attemptId, requestId: `req-${attemptId}` });
    await job.readLabels(project, id, { attemptId, requestId: `req-${attemptId}` });
    await job.recordOutcome(project, id, { attemptId, status: "completed" });
  };
  const open = () => { admin = postgres(url, { max: 1, onnotice: () => {} }); };
  /** A statement as the application role with the tenant set, outside the service. */
  const raw = async (work: (sql: postgres.TransactionSql) => Promise<unknown>, tenant = A) => {
    const sql = postgres(appUrl(), { max: 1, onnotice: () => {} });
    try { return await sql.begin(async tx => { await tx`select set_config('gefi.organization_id', ${tenant}, true)`; return work(tx); }); }
    finally { await sql.end(); }
  };

  beforeAll(async () => {
    open();
    await migrate(drizzle(admin), { migrationsFolder: at("../drizzle") });
    await admin.unsafe(readFileSync(at("../scripts/setup-database-roles.sql"), "utf8"));
    await admin`insert into organizations(id, name, slug) values (${A}, 'Synthetic A', 'holdout-a'), (${B}, 'Synthetic B', 'holdout-b')`;
    for (const n of [AUTHOR, SECOND, REVIEWER, READER, OTHER_TENANT]) {
      const org = n === OTHER_TENANT ? B : A;
      await admin`insert into users(id, email, display_name, identity_subject) values (${user(n)}, ${`h${n}@example.test`}, ${`Synthetic ${n}`}, ${`holdout|${n}`})`;
      await admin`insert into memberships(organization_id, user_id, role) values (${org}, ${user(n)}, 'analyst')`;
    }
    await admin`insert into domain_projects(id, organization_id) values ('p1', ${A}), ('p2', ${A}), ('p1', ${B})`;
    const run = ["evidence:read", "evidence:write", "runs:write"];
    for (const [org, project, n, permissions] of [[A, "p1", AUTHOR, run], [A, "p2", AUTHOR, run], [A, "p1", SECOND, run],
      [A, "p1", REVIEWER, ["evidence:read", "results:review"]], [A, "p1", READER, ["evidence:read"]], [B, "p1", OTHER_TENANT, [...run, "results:review"]]] as const) {
      await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, ${project}, ${user(n)}, ${permissions as string[]})`;
    }
  }, 120_000);
  afterAll(async () => { await Promise.all(clients.map(client => client.close())); await admin?.end(); });

  it("two racing jobs get one reservation, and the winner's second delivery and a crashed server change nothing", async () => {
    const protocolSha256 = await start("race");
    const jobs = [{ job: as(AUTHOR), attemptId: "a1" }, { job: as(SECOND), attemptId: "a2" }];
    const raced = await Promise.all(jobs.map(({ job, attemptId }) => code(job.reserve("p1", "race", { protocolSha256, attemptId, requestId: `req-${attemptId}` }))));
    expect([...raced].sort()).toEqual(["holdout_already_reserved", "ok"]);
    const winner = jobs[raced.indexOf("ok")]!, attemptId = winner.attemptId, requestId = `req-${attemptId}`;
    const twice = await Promise.all([1, 2].map(() => winner.job.reserve("p1", "race", { protocolSha256, attemptId, requestId })));
    expect(twice.map(answer => answer.delivery)).toEqual(["repeated", "repeated"]);
    expect(await winner.job.readLabels("p1", "race", { attemptId, requestId })).toEqual(LABELS);
    await winner.job.recordOutcome("p1", "race", { attemptId, status: "completed" });
    const before = await as(READER).report("p1", "race");
    expect(before).toMatchObject({ independentEvaluations: 1, holdoutConsumed: true, classification: "confirmatory" });

    execFileSync(process.env.TEST_HOLDOUT_RESTART!, { stdio: "pipe" });
    await admin.end({ timeout: 1 }).catch(() => {});
    clients = [];
    open();
    expect(await as(READER).report("p1", "race")).toEqual(before);
    expect((await as(raced[0] === "ok" ? AUTHOR : SECOND).reserve("p1", "race", { protocolSha256, attemptId, requestId })).delivery).toBe("repeated");
    expect(await code(as(AUTHOR).reserve("p1", "race", { protocolSha256, attemptId: attemptId === "a1" ? "a2" : "a1", requestId: "after-restart" }))).toBe("holdout_already_reserved");
  }, 60_000);

  it("a mismatched retry, a missing permission, another project and another tenant get no labels and no hint", async () => {
    const protocolSha256 = await start("guarded", cohort("guarded"));
    const ask = { protocolSha256, attemptId: "a1", requestId: "r1" }, read = { attemptId: "a1", requestId: "r1" };
    await as(AUTHOR).reserve("p1", "guarded", ask);
    expect(await code(as(AUTHOR).reserve("p1", "guarded", { ...ask, attemptId: "a2" }))).toBe("request_conflict");
    expect(await code(as(AUTHOR).reserve("p1", "guarded", { ...ask, protocolSha256: "0".repeat(64) }))).toBe("request_conflict");
    expect(await code(as(SECOND).reserve("p1", "guarded", ask))).toBe("request_conflict");
    expect(await code(as(SECOND).readLabels("p1", "guarded", read))).toBe("no_reservation");
    expect(await code(as(AUTHOR).readLabels("p1", "guarded", { ...read, requestId: "r2" }))).toBe("no_reservation");
    for (const refused of [() => as(READER).readLabels("p1", "guarded", read), () => as(REVIEWER).readLabels("p1", "guarded", read), () => as(OTHER_TENANT).readLabels("p1", "guarded", read),
      () => as(OTHER_TENANT).report("p1", "guarded"), () => as(OTHER_TENANT, A).report("p1", "guarded"), () => as(READER).report("p2", "guarded"), () => as(READER).report("p1", "absent")]) {
      expect(await code(refused())).toBe("not_found");
    }
    expect((await as(READER).report("p1", "guarded")).history.map(event => event.event)).toEqual(["registered", "reserved"]);
    // Another tenant may use the same identifiers, and learns nothing from doing so.
    expect((await as(OTHER_TENANT).register("p1", { id: "guarded", protocol: protocol(cohort("guarded")), labels: LABELS })).protocolSha256).toBe(protocolSha256);
    await as(AUTHOR).readLabels("p1", "guarded", read);
    expect((await as(OTHER_TENANT).report("p1", "guarded")).reasons).toEqual([]);
  });

  it("a colleague cannot cancel a reservation and take the holdout", async () => {
    const protocolSha256 = await start("taken", cohort("taken")), mine = { attemptId: "a1", requestId: "r1" };
    await as(AUTHOR).reserve("p1", "taken", { protocolSha256, ...mine });
    for (const status of ["cancelled", "failed", "abandoned"]) expect(await code(as(SECOND).recordOutcome("p1", "taken", { attemptId: "a1", status, reason: "synthetic" }))).toBe("no_reservation");
    expect(await code(as(SECOND).reserve("p1", "taken", { protocolSha256, attemptId: "a2", requestId: "r2" }))).toBe("holdout_already_reserved");
    expect(await as(AUTHOR).readLabels("p1", "taken", mine)).toEqual(LABELS);
  });

  it("a report gives no digest to test guesses against until the labels were read", async () => {
    const protocolSha256 = await start("unread", cohort("unread"));
    expect((await as(READER).report("p1", "unread")).labelsSha256).toBeNull();
    await evaluate("unread", protocolSha256);
    expect((await as(READER).report("p1", "unread")).labelsSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("a revoked grant stops the next read of labels", async () => {
    const protocolSha256 = await start("revoked", cohort("revoked"));
    await as(SECOND).reserve("p1", "revoked", { protocolSha256, attemptId: "a1", requestId: "r1" });
    await admin`update domain_project_grants set revoked_at = now() where user_id = ${user(SECOND)}`;
    try { expect(await code(as(SECOND).readLabels("p1", "revoked", { attemptId: "a1", requestId: "r1" }))).toBe("not_found"); }
    finally { await admin`update domain_project_grants set revoked_at = null where user_id = ${user(SECOND)}`; }
    expect((await as(READER).report("p1", "revoked")).holdoutConsumed).toBe(false);
  });

  it("every unsuccessful attempt is kept, and cancelling gives the holdout back only before the labels were read", async () => {
    const early = await start("cancel-early", cohort("cancel-early")), job = as(AUTHOR);
    await job.reserve("p1", "cancel-early", { protocolSha256: early, attemptId: "a1", requestId: "r1" });
    await job.recordOutcome("p1", "cancel-early", { attemptId: "a1", status: "cancelled", reason: "host lost" });
    expect((await job.reserve("p1", "cancel-early", { protocolSha256: early, attemptId: "a2", requestId: "r2" })).delivery).toBe("first");
    expect((await job.report("p1", "cancel-early")).attempts.map(a => a.status)).toEqual(["cancelled", "open"]);
    for (const status of ["cancelled", "failed", "inconclusive", "abandoned"]) {
      const id = `late-${status}`, protocolSha256 = await start(id, cohort(id));
      await job.reserve("p1", id, { protocolSha256, attemptId: "a1", requestId: "r1" });
      expect(await code(job.recordOutcome("p1", id, { attemptId: "a1", status: "completed" }))).toBe("completed_without_labels");
      await job.readLabels("p1", id, { attemptId: "a1", requestId: "r1" });
      expect(await code(job.recordOutcome("p1", id, { attemptId: "a1", status }))).toBe("outcome_invalid");
      await job.recordOutcome("p1", id, { attemptId: "a1", status, reason: "synthetic" });
      expect(await code(job.reserve("p1", id, { protocolSha256, attemptId: "a2", requestId: "r2" }))).toBe("holdout_already_reserved");
      expect(await code(job.readLabels("p1", id, { attemptId: "a1", requestId: "r1" }))).toBe("attempt_closed");
      expect(await job.report("p1", id)).toMatchObject({ holdoutConsumed: true, independentEvaluations: 0, attempts: [{ status, labelsRead: true }] });
    }
  }, 30_000);

  it("a reproduction links to its original and adds no independent evaluation", async () => {
    const protocolSha256 = await start("repeat", cohort("repeat"));
    const again = { protocolSha256, attemptId: "again", requestId: "r-again", reproduces: "a1" };
    expect(await code(as(SECOND).reserve("p1", "repeat", again))).toBe("original_not_completed");
    await evaluate("repeat", protocolSha256);
    await as(SECOND).reserve("p1", "repeat", again);
    expect(await as(SECOND).readLabels("p1", "repeat", { attemptId: "again", requestId: "r-again" })).toEqual(LABELS);
    await as(SECOND).recordOutcome("p1", "repeat", { attemptId: "again", status: "completed" });
    const report = await as(READER).report("p1", "repeat");
    expect(report.independentEvaluations).toBe(1);
    expect(report.attempts[1]).toMatchObject({ purpose: "reproduction", reproduces: "a1", status: "completed" });
  });

  it("overlap is found by entity and date across renames and projects, and names only projects the reader can see", async () => {
    await evaluate("first", await start("first", cohort("shared")));
    await evaluate("hidden", await start("hidden", cohort("shared", "2025-06-01", "2025-07-01"), {}, "p2"), "a1", "p2");
    await start("renamed", { ...cohort("shared", "2025-12-31", "2026-06-01"), metric: "brier" });
    await start("next-year", cohort("shared", "2026-01-01", "2027-01-01"));
    await start("other-firm", cohort("unshared"));
    expect(await as(READER).report("p1", "renamed")).toMatchObject({ classification: "exploratory", reasons: ["overlapping_cohort_read:p1/first"] });
    await start("inside", cohort("shared", "2025-06-10", "2025-06-20"));
    expect((await as(READER).report("p1", "inside")).reasons).toEqual(["overlapping_cohort_read:p1/first", "overlapping_cohort_read:a study in another project"]);
    expect((await as(AUTHOR).report("p1", "inside")).reasons).toEqual(["overlapping_cohort_read:p1/first", "overlapping_cohort_read:p2/hidden"]);
    expect((await as(READER).report("p1", "next-year")).classification).toBe("confirmatory");
    expect((await as(READER).report("p1", "other-firm")).classification).toBe("confirmatory");
    expect((await as(READER).report("p1", "first")).classification).toBe("confirmatory");
  });

  it("an adaptive follow-up stays exploratory until a separate reviewer approves a fresh cohort; retirement keeps its reason", async () => {
    const parent = await start("parent", cohort("parent"));
    await evaluate("parent", parent);
    await start("reused", cohort("parent"), { parentId: "parent" });
    await start("fresh", cohort("fresh"), { parentId: "parent" });
    expect((await as(READER).report("p1", "fresh")).reasons).toEqual(["adaptive_reuse_without_approval"]);
    expect(await code(as(REVIEWER).approveFreshCohort("p1", "reused"))).toBe("cohort_not_fresh");
    expect(await code(as(AUTHOR).approveFreshCohort("p1", "fresh"))).toBe("not_found");
    // Holding both permissions does not make the registrant independent; the service and the database both refuse.
    await admin`update domain_project_grants set permissions = permissions || '{results:review}' where user_id = ${user(AUTHOR)} and project_id = 'p1'`;
    expect(await code(as(AUTHOR).approveFreshCohort("p1", "fresh"))).toBe("independent_reviewer_required");
    expect(await code(raw(tx => tx`insert into domain_holdout_events(organization_id, project_id, study_id, event, actor_id) values (${A}, 'p1', 'fresh', 'cohort_approved', ${user(AUTHOR)})`))).toBe("23514");
    await as(REVIEWER).approveFreshCohort("p1", "fresh");
    expect((await as(READER).report("p1", "fresh")).classification).toBe("confirmatory");
    await as(REVIEWER).retire("p1", "parent", "superseded by fresh");
    expect(await as(READER).report("p1", "parent")).toMatchObject({ retiredReason: "superseded by fresh", protocolSha256: parent, independentEvaluations: 1 });
    expect(await code(as(AUTHOR).reserve("p1", "parent", { protocolSha256: parent, attemptId: "again", requestId: "r9", reproduces: "a1" }))).toBe("study_retired");
    for (const priorExposure of ["unknown", ["an earlier notebook"]]) {
      const id = Array.isArray(priorExposure) ? "seen" : "unknown";
      await start(id, { ...cohort(id), priorExposure });
      expect((await as(READER).report("p1", id)).classification).toBe("exploratory");
    }
  });

  it("the database itself refuses a second reservation, a skipped exposure and any rewrite", async () => {
    const protocolSha256 = await start("direct", cohort("direct"));
    const event = (fields: Record<string, unknown>) => ({ organization_id: A, project_id: "p1", study_id: "direct", actor_id: user(AUTHOR), ...fields });
    const reserve = (attempt: string) => raw(tx => tx`insert into domain_holdout_events ${tx(event({ event: "reserved", attempt_id: attempt, request_id: `raw-${attempt}`, purpose: "evaluation" }))}`);
    expect((await Promise.all([code(reserve("a1")), code(reserve("a2"))])).sort()).toEqual(["23505", "ok"]);
    const [held] = await admin`select attempt_id, request_id from domain_holdout_events where study_id = 'direct' and event = 'reserved'`;
    const labels = (tx: postgres.TransactionSql) => tx`select labels from domain_holdout_labels where study_id = 'direct'`;
    const exposure = event({ event: "labels_read", attempt_id: held!.attempt_id, request_id: held!.request_id });
    expect(await raw(labels)).toHaveLength(0);
    // Recording the read and looking before it commits, meaning to roll back, shows nothing either, even from a savepoint.
    let peeked = -1;
    expect(await code(raw(async tx => {
      await tx.savepoint(sp => sp`insert into domain_holdout_events ${sp(exposure)}`);
      peeked = (await labels(tx)).length;
      throw new Error("rolled back");
    }))).toContain("rolled back");
    expect(peeked).toBe(0);
    expect(await raw(labels)).toHaveLength(0);
    await raw(tx => tx`insert into domain_holdout_events ${tx(exposure)}`);
    expect(await raw(labels)).toHaveLength(1);
    expect(await raw(labels, B)).toHaveLength(0);
    for (const table of ["domain_holdout_studies", "domain_holdout_events", "domain_holdout_labels"]) {
      expect(await code(raw(tx => tx`delete from ${tx(table)}`)), table).toBe("23514");
      expect(await code(raw(tx => tx`update ${tx(table)} set project_id = 'p2'`)), table).toBe("23514");
    }
    expect(await code(as(AUTHOR).register("p1", { id: "direct", protocol: protocol(cohort("direct")), labels: { "firm-1": 0 } }))).toBe("study_immutable");
    expect(await start("direct", cohort("direct"))).toBe(protocolSha256);
  });

  it("agrees with the SQLite reference on the same sequence of calls", async () => {
    // [call, study, ...arguments]; both sides report "ok" or a refusal code, then the final classification of each study.
    const steps = [
      ["register", "s1", "m1"], ["register", "s1", "m2"], ["reserve", "s1", "a1", "r1"], ["reserve", "s1", "a1", "r1"], ["reserve", "s1", "a2", "r1"], ["reserve", "s1", "a2", "r2"],
      ["reserve", "s1", "zz", "r3"], ["outcome", "s1", "a1", "completed"], ["read", "s1", "a1", "r1"], ["read", "s1", "a1", "rX"], ["outcome", "s1", "a1", "cancelled"], ["outcome", "s1", "a1", "failed"],
      ["read", "s1", "a1", "r1"], ["reserve", "s1", "a2", "r4"], ["register", "s2", "m3"], ["reserve", "s2", "a1", "r1"], ["outcome", "s2", "a1", "cancelled"], ["outcome", "s2", "a2", "failed"],
      ["reserve", "s2", "a2", "r2"], ["read", "s2", "a2", "r2"], ["outcome", "s2", "a2", "completed"], ["reserve", "none", "a1", "r1"],
    ];
    const python = `
import json, sys, tempfile, os
sys.path.insert(0, sys.argv[1])
from holdout_register import HoldoutRegister, RegisterError
steps, protocol, labels = json.load(sys.stdin)
r = HoldoutRegister(os.path.join(tempfile.mkdtemp(), "r.db")); digests = {}; out = []
for call, s, *a in steps:
    try:
        if call == "register": digests.setdefault(s, r.register("t", s, {**protocol, "metric": a[0]}, labels, registered_by="u"))
        elif call == "reserve": r.reserve("t", s, digests.get(s, "0" * 64), a[0], a[1], "u")
        elif call == "read": r.read_labels("t", s, a[0], a[1], "u")
        else: r.record_outcome("t", s, a[0], a[1], "u", reason="synthetic")
        out.append("ok")
    except RegisterError as e: out.append(e.code.lower())
for s in ("s1", "s2"):
    v = r.report("t", s); out.append([v["classification"], v["holdoutConsumed"], v["independentEvaluations"], [a["status"] for a in v["attempts"]]])
print(json.dumps(out))`;
    const frozen = protocol(cohort("reference"));
    const reference = JSON.parse(execFileSync(process.env.TEST_HOLDOUT_PYTHON ?? "python3", ["-c", python, at("../../../evaluation")],
      { input: JSON.stringify([steps, frozen, LABELS]), encoding: "utf8" })) as unknown[];
    const job = as(AUTHOR), digests: Record<string, string> = {}, observed: unknown[] = [], id = (s: string) => `ref-${s}`;
    for (const [call, s, a = "", b = ""] of steps as string[][]) {
      observed.push(await code(
        call === "register" ? job.register("p1", { id: id(s!), protocol: { ...frozen, metric: a }, labels: LABELS }).then(v => { digests[s!] ??= v.protocolSha256; })
        : call === "reserve" ? job.reserve("p1", id(s!), { protocolSha256: digests[s!] ?? "0".repeat(64), attemptId: a, requestId: b })
        : call === "read" ? job.readLabels("p1", id(s!), { attemptId: a, requestId: b })
        : job.recordOutcome("p1", id(s!), { attemptId: a, status: b, reason: "synthetic" })));
    }
    for (const s of ["s1", "s2"]) {
      const v = await job.report("p1", id(s));
      observed.push([v.classification, v.holdoutConsumed, v.independentEvaluations, v.attempts.map(a => a.status)]);
    }
    expect(observed.map(v => v === "not_found" ? "study_not_found" : v)).toEqual(reference);
    expect(new Set(reference.map(v => JSON.stringify(v))).size).toBeGreaterThan(8);
  }, 30_000);
});
