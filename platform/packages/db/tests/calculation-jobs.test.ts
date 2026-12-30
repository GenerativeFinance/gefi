// #1522/#1525: a calculation from submission to download. The real API on PostgreSQL, over HTTP, and the real worker client
// and supervisor in Python. Synthetic input. Set TEST_CALCULATION_IMAGE (the image's content id) to run the container itself.
//   TEST_CALCULATION_JOBS_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { calculationOptionsFromEnvironment } from "../../../apps/api/src/calculation-jobs.js";
import { recoveryReportFromEnvironment, type RecoveryReport } from "../../../apps/api/src/recovery-checkpoint.js";
import { createRuntime } from "../../../apps/api/src/runtime.js";
import { exportTenant } from "../src/tenant-exit.js";
import { setTenantFreeze } from "../src/tenant-freeze";
import { changedPackage, readPackage } from "./exit-package-fixture.js";

const url = process.env.TEST_CALCULATION_JOBS_DATABASE_URL;
const python = process.env.TEST_CALCULATION_PYTHON ?? "python3";
const image = process.env.TEST_CALCULATION_IMAGE ?? `sha256:${"a".repeat(64)}`;
/** In the image, the binary64 back-test. As a plain process, the exact decimal plan: the back-test's last digits differ on Python 3.11. */
const calculated = process.env.TEST_CALCULATION_IMAGE
  ? { study: "stat-arb-deterministic-2026-12-04", entry: "stat-arb-backtest", modelVersion: "stat-arb-1.0.0", rounding: "binary64", modelDefinitionId: "GF-M57", modelVersionId: "stat-arb-1-0-0" }
  : { study: "runway-2026-12-04", entry: "runway", modelVersion: "runway-1.0.0", rounding: "half-even", modelDefinitionId: "GF-M38", modelVersionId: "runway-1-0-0" };
const supervisorFolder = fileURLToPath(new URL("../../../services/calculation-supervisor", import.meta.url));
const studies = fileURLToPath(new URL("../../../services/quant-engine/tests/reference_studies/", import.meta.url));
const id = (n: number) => `15221000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ORG = id(1), OTHER = id(2), PROJECT = "calculations";
const subject = (n: number) => `github|152210${n}`;
const people = { owner: [11, ORG, "owner", ["jobs:write", "jobs:read", "runs:read", "runs:write"]], viewer: [12, ORG, "viewer", ["jobs:read", "runs:read"]],
  reader: [13, ORG, "analyst", ["jobs:read"]], worker: [14, ORG, "developer", ["jobs:work", "runs:read", "runs:write"]],
  supervisor: [15, ORG, "developer", ["jobs:recover"]], second: [16, ORG, "developer", ["jobs:work", "runs:read", "runs:write"]],
  secondSupervisor: [17, ORG, "developer", ["jobs:recover"]], stranger: [18, OTHER, "owner", ["jobs:write", "jobs:read", "runs:read", "runs:write"]] } as const;
type Person = keyof typeof people;
const token = (who: Person) => people[who][0].toString(16).padStart(2, "0").repeat(32);
const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "calculations",
  verifyIdentity: async request => {
    const who = Object.keys(people).find(name => request.headers.get("authorization") === `Bearer gho_${name}`) as Person | undefined;
    if (!who) return { active: false };
    const iat = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject(people[who][0]), aud: "calculations", iat, exp: iat + 60 } };
  } };
const MIB = 2 ** 20;

describe.skipIf(!url)("calculation jobs from submission to download", () => {
  let sql: ReturnType<typeof postgres>, runtime: ReturnType<typeof createRuntime>, other: ReturnType<typeof createRuntime>, server: Server, address: string, folder: string;
  let open: (organization: string, change?: object, database?: string, recovery?: RecoveryReport) => ReturnType<typeof createRuntime>;
  let input: Record<string, unknown>, expected: unknown, refused: Record<string, unknown>;
  const path = `/v1/projects/${PROJECT}/jobs`;
  const call = (who: Person, target: string, body?: unknown, at = runtime) => at.app.request(target, { method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer gho_${who}`, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const internal = (who: Person, target: string, body: unknown) => runtime.app.request(`/internal/v1/${target}`, { method: "POST",
    headers: { Authorization: `Bearer ${token(who)}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const submit = async (key: string, change: object = {}, who: Person = "owner") => {
    const response = await call(who, path, { calculation: "main", idempotencyKey: key, input, ...change });
    return { status: response.status, body: await response.json() as Record<string, any> };
  };
  const job = async (name: string) => (await call("viewer", `${path}/${name}`)).json() as Promise<Record<string, any>>;
  const pass = (state: string, mode = "run") => new Promise<{ code: number; output: any; errors: string }>(resolve => {
    execFile(python, ["-B", join(supervisorFolder, "fixture_worker.py"), address, PROJECT, join(folder, state), mode],
      { env: { PATH: process.env.PATH, HOME: process.env.HOME, TEST_CALCULATION_IMAGE: process.env.TEST_CALCULATION_IMAGE, GEFI_WORKER_TOKEN: token("worker"), GEFI_SUPERVISOR_TOKEN: token("supervisor") }, timeout: 60_000 },
      (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, output: stdout ? JSON.parse(stdout) : null, errors: stderr }));
  });
  const waitFor = async (check: () => Promise<boolean>) => {
    for (let n = 0; n < 200; n++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 100)); }
    throw new Error("condition_never_met");
  };
  /** The run and its attempts have names of their own. */
  const runOf = async (name: string) => (await sql`select body->'spec'->>'runId' as run from domain_jobs where project_id = ${PROJECT} and id = ${`${PROJECT}:${name}`} and organization_id = ${ORG}`)[0].run as string;
  const stops = async (name: string) => (await sql`select actor_id, subject_id, payload from audit_events where kind = 'job.execution_stopped' and subject_id like ${`${PROJECT}:${await runOf(name)}-%`} order by sequence`);

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { max: 2, onnotice: () => undefined });
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations(id, name, slug) values (${ORG}, 'Calculations', 'calculations'), (${OTHER}, 'Other', 'other')`;
    await sql`insert into domain_projects(organization_id, id) values (${ORG}, ${PROJECT}), (${OTHER}, ${PROJECT})`;
    for (const [n, organization, role, permissions] of Object.values(people)) {
      await sql`insert into users(id, email, display_name, identity_subject) values (${id(n)}, ${n + "@example.test"}, 'Synthetic', ${subject(n)})`;
      await sql`insert into memberships(organization_id, user_id, role) values (${organization}, ${id(n)}, ${role})`;
      await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${organization}, ${PROJECT}, ${id(n)}, ${permissions as unknown as string[]})`;
    }
    const cases = JSON.parse(await readFile(join(studies, `${calculated.study}-observed.json`), "utf8")).cases;
    input = cases[0].input; expected = cases[0].observed;
    refused = cases.find((row: any) => row.observed.errorCode).input;
    const sourceSha256 = execFileSync(python, ["-B", "-c", "import supervisor; print(supervisor.source_digest())"], { cwd: supervisorFolder, encoding: "utf8" }).trim();
    const { study: _study, ...pins } = calculated;
    const calculation = { id: "main", ...pins, sourceRevision: "a".repeat(40), image, architecture: "amd64", sourceSha256, tolerance: "0", seedPath: null,
      ceilings: { cpuSeconds: 30, memoryBytes: 128 * MIB, wallSeconds: 120, artifactBytes: 2 * MIB, gpuCount: 0, spendingMicros: "0" },
      cpuSlots: 1, maxInputBytes: 64 * 1024, maxAttempts: 2, leaseSeconds: 5 };
    const env = { GEFI_MODE: "demo", DATABASE_URL: url,
      GEFI_CALCULATIONS: JSON.stringify({ capacity: { cpuSlots: 2, memoryBytes: 256 * MIB, gpuCount: 0 }, calculations: [calculation, { ...calculation, id: "short", ceilings: { ...calculation.ceilings, cpuSeconds: 20 }, maxAttempts: 1 }] }),
      GEFI_CALCULATION_WORKERS: JSON.stringify([["worker", "supervisor"], ["second", "secondSupervisor"]].map(([worker, supervisor]) =>
        ({ subject: subject(people[worker as Person][0]), token: token(worker as Person), supervisor: { subject: subject(people[supervisor as Person][0]), token: token(supervisor as Person) } }))) };
    open = (organization, change = {}, database = url!, recovery) => { const all = { ...env, DATABASE_URL: database, GEFI_ORGANIZATION_ID: organization, GEFI_CALCULATIONS: env.GEFI_CALCULATIONS.replace(JSON.stringify(calculation), JSON.stringify({ ...calculation, ...change })) };
      return createRuntime(all, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { ...calculationOptionsFromEnvironment(all)!, recovery }); };
    runtime = open(ORG); other = open(OTHER);
    server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const answer = await runtime.app.fetch(new Request(`http://127.0.0.1${request.url}`, { method: request.method, headers: request.headers as Record<string, string>, body: Buffer.concat(chunks) }));
      response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    folder = await mkdtemp(join(tmpdir(), "gefi-calculations-"));
  }, 60_000);
  afterAll(async () => {
    await new Promise(resolve => server ? server.close(resolve) : resolve(null));
    for (const each of [runtime, other]) if (each) await Promise.all([each.calculationJobs?.close(), each.repository.close(), each.readiness.close()]);
    await sql?.end();
    if (folder) await rm(folder, { recursive: true, force: true });
  });

  it("answers a submission at once with one durable receipt, runs it in the runner and serves the frozen result", async () => {
    const [first, second] = await Promise.all([submit("whole"), submit("whole")]);
    expect(first.status).toBe(202);
    expect(second).toEqual(first);
    expect(Object.keys(first.body).sort()).toEqual(["admittedAt", "jobId", "scope", "specDigest"]);
    const name = first.body.jobId as string, run = await runOf(name);
    expect(await job(name)).toMatchObject({ status: "queued", attempt: 0, result: { status: "none" }, capacityHeld: false });
    expect((await call("viewer", `${path}/${name}/result`)).status).toBe(404);

    const done = await pass("main");
    expect(done, done.errors).toMatchObject({ code: 0, output: { recovered: {}, runs: [{ jobId: name, attemptId: `${run}-a1`, status: "completed", reason: null }] } });
    expect(await job(name)).toMatchObject({ status: "completed", attempt: 1, result: { status: "accepted", receiptId: `${run}-a1-output` }, capacityHeld: false });
    const result = await call("viewer", `${path}/${name}/result`);
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    const bytes = Buffer.from(await result.arrayBuffer());
    // /workspace/jobs shows a result only when it matches this header.
    expect(result.headers.get("x-content-sha256")).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(JSON.parse(bytes.toString())).toEqual(expected);
    expect(await stops(name)).toEqual([{ actor_id: id(15), subject_id: `${PROJECT}:${run}-a1`, payload: { fence: 1, attempt: 1 } }]);
    // The same key again returns the first receipt; the queue is empty; nothing runs twice.
    expect(await submit("whole")).toEqual(first);
    expect((await pass("main")).output.runs).toEqual([]);
    expect(await sql`select count(*)::int as outputs from domain_run_outputs where run_id = ${run}`).toEqual([{ outputs: 1 }]);
  }, 60_000);

  it("refuses other input under a used key, unknown calculations, large input and people without the rights", async () => {
    expect(await submit("whole", { input: { other: true } })).toEqual({ status: 409, body: { error: "idempotency_conflict" } });
    expect(await submit("whole", { calculation: "short" })).toEqual({ status: 409, body: { error: "idempotency_conflict" } });
    expect(await submit("unknown", { calculation: "nothing" })).toEqual({ status: 404, body: { error: "calculation_unavailable" } });
    expect(await submit("large", { input: { text: "x".repeat(64 * 1024) } })).toEqual({ status: 413, body: { error: "capacity_or_input_limit" } });
    expect(await submit("extra", { ceilings: { cpuSeconds: 1e6 } })).toEqual({ status: 400, body: { error: "invalid_submission" } });
    expect((await submit("viewer", {}, "viewer")).status).toBe(403);
    expect(await submit("reader", {}, "reader")).toEqual({ status: 404, body: { error: "not_found" } });
    const name = (await submit("whole")).body.jobId, run = await runOf(name);
    expect((await call("reader", `${path}/${name}/result`)).status).toBe(404);
    expect((await call("stranger", `${path}/${name}/result`, undefined, other)).status).toBe(404);
    // The same key in another organisation is another job, and this organisation's worker never sees it.
    const foreign = await call("stranger", path, { calculation: "main", idempotencyKey: "whole", input }, other);
    expect(foreign.status).toBe(202);
    expect((await foreign.json() as { jobId: string }).jobId).not.toBe(name);
    expect(await (await internal("worker", `job-dispatches/${PROJECT}`, { command: "pending" })).json()).toEqual({ references: [] });
  });

  it("answers a repeated request also after the calculation was changed or withdrawn", async () => {
    const first = await submit("deployment");
    for (const change of [{ leaseSeconds: 6 }, { id: "renamed" }]) {
      const next = open(ORG, change);
      try {
        const repeat = async (key: string, body: object = {}) => { const response = await call("owner", path, { calculation: "main", idempotencyKey: key, input, ...body }, next);
          return { status: response.status, body: await response.json() }; };
        expect(await repeat("deployment")).toEqual(first);
        expect(await repeat("deployment", { input: { other: true } })).toEqual({ status: 409, body: { error: "idempotency_conflict" } });
        expect((await repeat("deployment", { calculation: "short" })).status).toBe(409);
      } finally { await Promise.all([next.calculationJobs?.close(), next.repository.close(), next.readiness.close()]); }
    }
    expect((await call("owner", `${path}/${first.body.jobId}/cancellation`, {})).status).toBe(200);
  });

  it("keeps a result of a superseded model version readable to an authorised reviewer, and to nobody else (#1525)", async () => {
    const name = (await submit("whole")).body.jobId as string, run = await runOf(name);
    const read = async (who: Person, at: typeof runtime) => { const response = await call(who, `${path}/${name}/result`, undefined, at);
      return { status: response.status, digest: response.headers.get("x-content-sha256"), body: await response.text() }; };
    const before = await read("viewer", runtime);
    expect(before.status).toBe(200);
    // The configuration has a new version of the model, and then no longer the calculation at all.
    for (const change of [{ modelVersionId: "superseding", modelVersion: "superseding" }, { id: "withdrawn" }]) {
      const next = open(ORG, change);
      try {
        expect(await read("viewer", next)).toEqual(before);
        expect((await read("reader", next)).status).toBe(404);
        const [grant] = await sql`delete from domain_project_grants where organization_id = ${ORG} and user_id = ${id(people.viewer[0])} returning project_id, permissions`;
        const revoked = await read("viewer", next);
        await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${ORG}, ${grant.project_id}, ${id(people.viewer[0])}, ${grant.permissions})`;
        expect(revoked).toMatchObject({ status: 404, digest: null });
      } finally { await Promise.all([next.calculationJobs?.close(), next.repository.close(), next.readiness.close()]); }
    }
    // The run still names the version that produced it.
    const [{ version }] = await sql`select m.manifest->'body'->>'modelVersionId' as version from domain_run_manifests m join domain_jobs j on j.body->'spec'->>'manifestId' = m.id where j.body->'spec'->>'runId' = ${run} and m.organization_id = ${ORG} and m.project_id = ${PROJECT}`;
    expect(version).toBe(calculated.modelVersionId);
  });

  it("refuses input that cannot be stored or read everywhere, and more than fifty waiting jobs", async () => {
    let deep: unknown = 1;
    for (let n = 0; n < 3000; n++) deep = [deep];
    for (const [key, value] of Object.entries({ nul: { a: "x\0" }, surrogate: { a: "\ud800" }, name: { "\udc00": 1 }, deep: { a: deep }, prototype: JSON.parse('{"__proto__":{"a":1}}') })) {
      expect(await submit(key, { input: value }), key).toEqual({ status: 422, body: { error: "invalid_calculation_input" } });
    }
    const all = []; // This organisation already has one waiting job, from the test above.
    for (let n = 0; n < 51; n++) all.push((await call("stranger", path, { calculation: "main", idempotencyKey: `waiting-${n}`, input }, other)).status);
    expect(all).toEqual([...Array(49).fill(202), 429, 429]);
    expect((await call("stranger", path, { calculation: "main", idempotencyKey: "waiting-0", input }, other)).status).toBe(202);
  }, 60_000);

  it("lets only the worker's own supervisor confirm a stop, and completes nothing before that", async () => {
    const name = (await submit("trust")).body.jobId as string, run = await runOf(name);
    const { references } = await (await internal("worker", `job-dispatches/${PROJECT}`, { command: "pending" })).json() as { references: string[] };
    const { job: { fence } } = await (await internal("worker", `job-dispatches/${PROJECT}`, { command: "deliver", reference: references[0] })).json() as { job: { fence: number } };
    const command = async (body: object) => { const response = await internal("worker", `jobs/${PROJECT}/${name}`, { fence, ...body }); return [response.status, await response.json()] as [number, any]; };
    const [, work] = await command({ command: "assignment" });
    expect(JSON.parse(work.input)).toEqual(input);
    const content = Buffer.from("{}"), receipt = { id: `${run}-a1-output`, scope: { tenantId: ORG, projectId: PROJECT }, runId: run, attemptId: `${run}-a1`, manifestId: work.manifest.manifestId,
      modelVersionId: calculated.modelVersionId, createdAt: new Date().toISOString(), artifact: { id: "x", mediaType: "application/json", bytes: 2, sha256: "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a" } };
    const publish = (who: Person, change = {}) => internal(who, `jobs/${PROJECT}/${name}/output`, { fence, receipt: { ...receipt, ...change }, content: content.toString("base64") });
    await command({ command: "advance", stage: "evaluating" });
    await command({ command: "advance", stage: "publishing" });
    expect((await publish("second")).status).toBe(409); // It holds no lease on this job.
    expect((await publish("worker", { scope: { tenantId: OTHER, projectId: PROJECT } })).status).toBe(404);
    expect((await publish("worker")).status).toBe(200);
    expect((await publish("worker")).status).toBe(200);
    const complete = { command: "advance", stage: "completed", receiptId: receipt.id };
    expect(await command(complete)).toEqual([409, { error: "worker_stop_unconfirmed" }]);

    const confirm = (who: Person, attemptId = `${run}-a1`) => internal(who, `job-supervision/${PROJECT}`, { command: "confirm_stop", jobId: name, attemptId });
    expect((await confirm("worker")).status).toBe(401); // A worker's credential does not open the supervisor's route.
    expect((await confirm("secondSupervisor")).status).toBe(404);
    expect((await confirm("supervisor", `${run}-a2`)).status).toBe(404);
    expect(await command(complete)).toEqual([409, { error: "worker_stop_unconfirmed" }]);
    expect((await internal("supervisor", `jobs/${PROJECT}/${name}`, { command: "heartbeat", fence })).status).toBe(401);
    expect((await internal("supervisor", `job-supervision/${PROJECT}`, { command: "recover", jobId: name })).status).toBe(409);
    for (let n = 0; n < 2; n++) expect((await confirm("supervisor")).status).toBe(200);
    expect(await stops(name)).toHaveLength(1);
    expect((await command(complete))[0]).toBe(200);
  });

  it("gives a job to a new attempt after its host died, and only after the supervisor stopped the old one", async () => {
    const name = (await submit("host")).body.jobId as string, run = await runOf(name);
    expect((await pass("main", "die")).code).toBe(9);
    expect(await job(name)).toMatchObject({ status: "running", attempt: 1, capacityHeld: true });
    // A second supervisor directory knows nothing about the attempt, so it must not call it stopped.
    await waitFor(async () => ((await (await internal("supervisor", `job-supervision/${PROJECT}`, { command: "expired" })).json()) as any).attempts.length === 1);
    expect((await pass("elsewhere", "new")).output).toEqual({ recovered: { [name]: "stop_unconfirmed" }, runs: [] });
    expect(await stops(name)).toHaveLength(0);
    const done = await pass("main");
    expect(done, done.errors).toMatchObject({ output: { recovered: { [name]: "queued" }, runs: [{ jobId: name, attemptId: `${run}-a2`, status: "completed" }] } });
    expect(await (await call("viewer", `${path}/${name}/result`)).json()).toEqual(expected);
    expect(await sql`select attempt->>'parentAttemptId' as parent from domain_run_attempts where run_id = ${run} order by created_at`).toEqual([{ parent: null }, { parent: `${run}-a1` }]);
    expect((await stops(name)).map(row => row.payload)).toEqual([{ fence: 1, attempt: 1 }, { fence: 3, attempt: 2 }]);
  }, 60_000);

  it("publishes nothing for a refused calculation and fails the job when its attempts are spent", async () => {
    const name = (await submit("refused", { calculation: "short", input: refused })).body.jobId as string, run = await runOf(name);
    expect((await pass("main")).output.runs).toEqual([{ jobId: name, attemptId: `${run}-a1`, status: "failed", reason: expect.stringMatching(/^worker:[A-Z_]+$/) }]);
    expect(await job(name)).toMatchObject({ status: "running", capacityHeld: true });
    await waitFor(async () => (await pass("main")).output.recovered[name] === "failed");
    expect(await job(name)).toMatchObject({ status: "failed", capacityHeld: false, result: { status: "none" } });
    expect(await sql`select id from domain_run_outputs where run_id = ${run}`).toEqual([]);
    expect(await sql`select key from domain_run_output_objects where organization_id = ${ORG}`).toHaveLength(3);
  }, 60_000);

  it.skipIf(process.env.TEST_CALCULATION_IMAGE)("stops a running calculation when a person cancels it, and frees its capacity", async () => {
    const name = (await submit("cancel")).body.jobId as string, run = await runOf(name);
    const running = pass("main", "endless");
    await waitFor(async () => (await job(name)).stage === "evaluating");
    expect(await (await call("owner", `${path}/${name}/cancellation`, {})).json()).toMatchObject({ status: "stopping", capacityHeld: true });
    expect((await running).output.runs).toEqual([{ jobId: name, attemptId: `${run}-a1`, status: "failed", reason: "cancelled" }]);
    expect(await job(name)).toMatchObject({ status: "canceled", capacityHeld: false, result: { status: "none" } });
    expect((await call("viewer", `${path}/${name}/result`)).status).toBe(404);
  }, 60_000);

  it("finishes accepted work after the cutoff of a leaving organisation, and refuses a new job", async () => {
    const name = (await submit("leaving")).body.jobId as string;
    const freeze = (frozen: boolean) => setTenantFreeze(runtime.repository, { organizationId: ORG, frozen, requestedBy: id(people.owner[0]), reference: "ticket-1" });
    await freeze(true);
    try {
      expect(await submit("late")).toEqual({ status: 409, body: { error: "organization_frozen" } });
      expect((await submit("leaving")).status).toBe(202); // The receipt of accepted work is still answered.
      expect((await pass("first")).output.runs).toEqual([{ jobId: name, attemptId: `${await runOf(name)}-a1`, status: "completed", reason: null }]);
      expect((await call("viewer", `${path}/${name}/result`)).status).toBe(200);
    } finally { await freeze(false); }
  });

  it("gives a leaving organisation its results, and the package's own reader notices a changed one", async () => {
    const { folder: whole, manifest } = await exportTenant({ url: url!, organizationId: ORG, folder: join(folder, "exit") });
    expect(manifest.withheldValues).toEqual([]);
    expect(manifest.tables.find(row => row.name === "domain_run_output_objects")).toMatchObject({ rows: 4, section: "runs" });
    expect(readPackage(whole)).toMatchObject({ status: 0, report: { ok: true } });
    const edited = changedPackage(whole, join(folder, "edited"), "domain_run_output_objects", row => ({ ...row, bytes: "\\x7b7d0a" }));
    expect(readPackage(edited).report.error).toMatch(/^output_changed:/);
  });

  // The targets of #1281, declared before the drill: at most 15 minutes of lost work, service within 4 hours.
  it("becomes usable again from a real backup, repeats nothing and keeps a revoked person out", async () => {
    const done = (await submit("whole")).body.jobId, waiting = (await submit("backup-waiting")).body.jobId, cut = (await submit("backup-cut")).body.jobId;
    const cutRun = await runOf(cut), waitingRun = await runOf(waiting);
    await call("owner", `${path}/${waiting}/cancellation`, {}); // Only so that the next pass takes the other job first.
    const queued = (await submit("backup-queued")).body.jobId, queuedRun = await runOf(queued);
    expect((await pass("main", "die")).code).toBe(9); // The host stops during the calculation, and then the backup is made.

    const live = new URL(url!), copy = new URL(url!), dump = join(folder, "backup.dump"), maintenance = new URL(url!);
    copy.pathname = live.pathname.replace(/_test$/, "_restored_test"); maintenance.pathname = "/postgres";
    const files = { checkpoint: join(folder, "checkpoint.json"), first: join(folder, "first.json"), repaired: join(folder, "repaired.json"), second: join(folder, "second.json") };
    const operator = (database: URL, ...args: string[]) => new Promise<number>(resolve => {
      execFile("pnpm", ["--silent", "--filter", "@gefi/api", "exec", "tsx", "src/recovery-cli.ts", ...args], { cwd: fileURLToPath(new URL("../../..", import.meta.url)), env: { ...process.env, RECOVERY_DATABASE_URL: database.href } },
        error => resolve(error ? Number(error.code) : 0));
    });
    const tool = (name: string) => process.env.TEST_RECOVERY_PG_BIN ? join(process.env.TEST_RECOVERY_PG_BIN, name) : name;
    execFileSync(tool("pg_dump"), ["--format=custom", "--no-owner", "--file", dump, "--dbname", live.href]);
    // After the backup, someone reads a result, which is recorded, and someone loses their access.
    expect((await call("viewer", `${path}/${done}/result`)).status).toBe(200);
    await sql`update domain_project_grants set revoked_at = now() where user_id = ${id(people.reader[0])}`;
    expect(await operator(live, "capture", ORG, files.checkpoint)).toBe(0);
    const admin = postgres(maintenance.href, { max: 1, onnotice: () => undefined }), before = runtime, database = copy.pathname.slice(1);
    let restored: ReturnType<typeof createRuntime> | undefined;
    try {
      const started = Date.now();
      await admin.unsafe(`create database "${database}"`);
      execFileSync(tool("pg_restore"), ["--exit-on-error", "--no-owner", "--dbname", copy.href, dump]);
      expect(await operator(copy, "verify", files.checkpoint, files.first)).toBe(1);
      const uncertain = { subjectId: `${PROJECT}:${cut}`, reason: "attempt_uncertain" };
      const start = (file: string) => recoveryReportFromEnvironment({ GEFI_RECOVERY_REPORT: file, GEFI_ORGANIZATION_ID: ORG });
      expect(JSON.parse(await readFile(files.first, "utf8"))).toEqual({ organizationId: ORG, usable: false, ledgerTrusted: false,
        findings: [{ subjectId: null, reason: "ledger_behind_checkpoint" }, { subjectId: `grant:${PROJECT}:${id(people.reader[0])}`, reason: "access_returned" }, uncertain] });
      expect(() => start(files.first)).toThrow("recovery_not_accepted");
      // The operator closes that access again, and the owner accepts that one event is gone.
      const repair = postgres(copy.href, { max: 1 });
      await repair`update domain_project_grants set revoked_at = now() where user_id = ${id(people.reader[0])}`;
      // Five hours pass before the restore, and the work that was waiting is not too old to run.
      await repair`set session_replication_role = replica`;
      await repair`update domain_job_events set created_at = created_at - interval '5 hours' where job_id = ${`${PROJECT}:${queued}`}`;
      await repair.end();
      expect(await operator(copy, "accept", files.checkpoint, id(people.owner[0]), "incident-1")).toBe(0);
      expect(await operator(copy, "verify", files.checkpoint, files.repaired)).toBe(1);
      const report = start(files.repaired)!;
      expect(report).toEqual({ organizationId: ORG, usable: false, ledgerTrusted: true, findings: [uncertain] });
      runtime = restored = open(ORG, {}, copy.href, report);

      // The frozen result is the recorded one. The revoked person stays out.
      expect(await (await call("viewer", `${path}/${done}/result`)).json()).toEqual(expected);
      expect((await call("reader", `${path}/${done}`)).status).toBe(404);
      // The host that ran the interrupted attempt confirms its end. That job has another attempt left, but it stays closed until a new report. The other one runs.
      let seen: any;
      await waitFor(async () => { const { output } = await pass("main"); seen = { recovered: { ...seen?.recovered, ...output.recovered }, runs: [...(seen?.runs ?? []), ...output.runs] }; return Object.keys(output.recovered).length > 0; });
      expect(seen.recovered).toEqual({ [cut]: "queued" });
      expect(seen.runs).toEqual([{ jobId: queued, attemptId: `${queuedRun}-a1`, status: "completed", reason: null }]);
      expect(await operator(copy, "verify", files.checkpoint, files.second)).toBe(0);
      const usableAfter = Date.now() - started;

      // The next allowed write, and nothing twice.
      await restored.calculationJobs?.close(); await restored.repository.close(); await restored.readiness.close();
      runtime = restored = open(ORG, {}, copy.href, JSON.parse(await readFile(files.second, "utf8")));
      expect((await pass("main")).output.runs).toEqual([{ jobId: cut, attemptId: `${cutRun}-a2`, status: "completed", reason: null }]);
      const next = (await submit("after-restore")).body.jobId;
      expect(await submit("whole")).toMatchObject({ status: 202, body: { jobId: done } });
      expect((await pass("main")).output.runs).toMatchObject([{ jobId: next, status: "completed" }]);
      const check = postgres(copy.href, { max: 1 });
      try { expect(await check`select run_id from domain_run_outputs group by run_id having count(*) > 1`).toEqual([]);
        expect(await check`select 1 from domain_run_outputs where run_id = ${waitingRun}`).toEqual([]); } finally { await check.end(); }
      const { folder: whole } = await exportTenant({ url: copy.href, organizationId: ORG, folder: join(folder, "restored-exit") });
      expect(readPackage(whole)).toMatchObject({ status: 0, report: { ok: true } });
      const lost = report.findings.filter(finding => finding.reason.endsWith("missing_from_ledger")).length;
      console.log(`recovery drill: backup fidelity passed, application compatibility passed, service usability passed; ${lost} jobs or results lost, 1 audit event lost and accepted; usable after ${usableAfter} ms`);
      expect(usableAfter).toBeLessThan(4 * 3_600_000);
    } finally {
      runtime = before;
      await Promise.all([restored?.calculationJobs?.close(), restored?.repository.close(), restored?.readiness.close()]);
      await admin.unsafe(`drop database if exists "${database}" with (force)`);
      await admin.end();
    }
  }, 120_000);
});

describe("calculation settings", () => {
  it("needs both variables, distinct credentials and content-pinned images, and never repeats a secret in an error", () => {
    expect(calculationOptionsFromEnvironment({})).toBeUndefined();
    expect(() => calculationOptionsFromEnvironment({ GEFI_CALCULATIONS: "{}" })).toThrow("must be set together");
    const secret = "f".repeat(64);
    expect(() => calculationOptionsFromEnvironment({ GEFI_CALCULATIONS: "{}", GEFI_CALCULATION_WORKERS: `[{"token":"${secret}"` })).toThrow("is not valid JSON");
  });
});
