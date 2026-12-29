// #1568: dated funding gaps over HTTP on PostgreSQL, from real runs of the pinned cash producer. Every person and amount is fictional.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canonical } from "../../schemas/src/domain/common.js";
import { gapConfig, projectFundingGap, type GapRequest } from "../../schemas/src/domain/project-funding-gap.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { approvedRun, fundingOver, id, INTERNAL, openApp, ORG, OTHER, PROJECT, provision, withdrawLedger, type Call } from "./institutional-reports-fixture.js";

const url = process.env.TEST_GAP_DATABASE_URL, gaps = `/v1/projects/${PROJECT}/funding/gaps`;
type Run = Awaited<ReturnType<typeof approvedRun>>;
const python = (config: unknown) => JSON.parse(execFileSync(process.env.TEST_REPORT_PYTHON!, ["-c", "import json,sys;from gefi_quant.project_funding_gap import project_funding_gap as f;print(json.dumps(f(json.load(sys.stdin))))"],
  { cwd: fileURLToPath(new URL("../../../services/quant-engine", import.meta.url)), input: JSON.stringify(config), encoding: "utf8" }));

describe.skipIf(!url)("funding gaps from stored cash results on PostgreSQL", () => {
  let admin: postgres.Sql, direct: postgres.Sql, repository: Repository, call: Call, base: Run, second: Run;
  const request = (change: Partial<GapRequest> = {}): GapRequest => ({ datedRunId: base.runId, planRunId: base.runId, entityId: "company", cutoff: "2026-01-05", start: "2026-02-01", reserveMinor: "900000", restrictedOpeningMinor: "0", restrictedOpeningSource: "bank-letter",
    datedReceipts: [], planReceipts: [], contributions: [], ...change });
  const calculate = (change: Partial<GapRequest> = {}, key?: string) => call("finance", "POST", gaps, request(change), key);
  const refusal = async (change: Partial<GapRequest>) => (await calculate(change)).body.error as string;
  const flip = (sql: string) => admin.begin(async tx => { await tx`set local session_replication_role = replica`; await tx.unsafe(sql); });

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!);
    direct = postgres(url!, { max: 1, onnotice: () => {} });
    const opened = await openApp(repository);
    ({ call } = opened);
    await provision(admin, repository, opened.producer);
    base = await approvedRun(call, "base", "gap-base");
    second = await approvedRun(call, "base", "gap-second");
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), direct?.end(), admin?.end()]); });

  it("calculates from the approved results alone, and Python agrees to the digest", async () => {
    const contributions = [{ id: "in-time", date: "2026-02-01", order: 1, instrument: "credit" as const, amountMinor: "140000", sourceRef: "hypothetical" }, { id: "too-late", date: "2026-05-02", order: 1, instrument: "grant" as const, amountMinor: "140000", sourceRef: "hypothetical" }];
    const made = await calculate({ planRunId: second.runId, contributions }, "first");
    expect(made).toMatchObject({ status: 201, body: { planIsIndependent: true, calculatedBy: id("finance") } });
    const { gap } = made.body;
    expect(gap).toMatchObject({ openingSpendableMinor: "970000", base: { minimumTimelyContributionMinor: "140000" }, sources: { dated: { runId: base.runId, artifactSha256: base.sha256 }, monthly: { runId: second.runId } } });
    expect(gap.hypotheticalScenarios["in-time"].firstReserveBreach).toBeNull();
    expect(gap.hypotheticalScenarios["too-late"].minimumTimelyContributionMinor).toBe("140000");
    const read = async (run: Run) => ({ artifact: (await call("finance", "GET", `/v1/financial/cash-runs/${run.runId}/artifact`)).body, sha256: run.sha256, scenarioId: gap.sources.dated.scenarioId });
    const config = gapConfig(request({ planRunId: second.runId, contributions }), await read(base), await read(second));
    expect(canonical(python(config))).toBe(canonical(gap));
    // The same question, by key or by content, is one stored answer. A key reused for another question is refused.
    expect((await calculate({ planRunId: second.runId, contributions }, "first")).body).toEqual(made.body);
    expect((await calculate({ planRunId: second.runId, contributions })).body.id).toBe(made.body.id);
    expect((await calculate({}, "first")).body).toEqual({ error: "idempotency_conflict" });
    expect((await call("reader", "GET", `${gaps}/${made.body.id}`)).body).toEqual(made.body);
    const listed = await call("reader", "GET", gaps);
    expect(listed.body.gaps).toEqual([{ id: made.body.id, calculationSha256: gap.calculationSha256, datedRunId: base.runId, planRunId: second.runId, calculatedBy: id("finance"), calculatedAt: made.body.calculatedAt }]);
  });

  it("agrees with Python on generated schedules, and on which ones it refuses", async () => {
    // A small seeded generator: 300 schedules. Five in every twelve get one fault that the calculation must refuse.
    let seed = 1568; const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const pick = <T>(items: readonly T[]) => items[next(items.length)]!, day = (n: number) => new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);
    const cases = Array.from({ length: 300 }, (_, n) => {
      const start = day(next(60)), first = Date.parse(start) / 86_400_000 - Date.UTC(2027, 0, 1) / 86_400_000, source = { projectId: "p", entityId: "e", scenarioId: "s", cutoff: pick([start, day(0)]), currency: "USD", minorDigits: 2, runId: "r", artifactSha256: "a".repeat(64) };
      const events = Array.from({ length: next(14) }, (_, i) => { const payment = next(2) === 0; return { id: `e${i}`, date: day(first + next(91)), order: 1 + i, kind: payment ? "payment" : "receipt", state: payment ? pick(["due", "settled"]) : pick(["settled", "scheduled", "conditional", "hypothetical", "unawarded"]),
        restriction: pick(["unrestricted", "unrestricted", "restricted"]), instrument: pick(["operating", "grant", "credit", "equity", "other"]), amountMinor: String(1 + next(9_000_000)), sourceRef: "x" }; });
      const end = day(first + 91), monthlySlices = [];
      for (let from = start; from < end;) { const [y, m] = from.split("-").map(Number) as [number, number], month = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10), until = month < end ? month : end;
        const total = (kind: string) => events.filter(e => e.kind === kind && e.date >= from && e.date < until && e.restriction === "unrestricted" && (kind === "payment" || e.state === "settled" || e.state === "scheduled" && e.instrument === "operating")).reduce((sum, e) => sum + Number(e.amountMinor), 0);
        monthlySlices.push({ start: from, endExclusive: until, receiptsMinor: String(total("receipt")), paymentsMinor: String(total("payment")) }); from = until; }
      const extra = { id: "extra", date: start, order: 900, kind: "receipt", state: "unawarded", restriction: "unrestricted", instrument: "grant", amountMinor: "5", sourceRef: "x" };
      if (n % 12 === 1) source.cutoff = day(first + 1);
      if (n % 12 === 2) events.push(extra, { ...extra, order: 901 });
      if (n % 12 === 3) events.push(extra, { ...extra, id: "extra-2" });
      if (n % 12 === 4) events.push({ ...extra, date: end });
      if (n % 12 === 5) monthlySlices[0]!.paymentsMinor = String(Number(monthlySlices[0]!.paymentsMinor) + 1);
      return { datedSource: source, monthlySource: source, start, openingSpendableMinor: String(next(9_000_000)), reserveMinor: String(next(3_000_000)), events, monthlySlices, contributionScenarios: next(2) ? [{ id: "c", date: day(first + next(91)), order: 500, instrument: "grant", amountMinor: "1000", sourceRef: "x" }] : [] };
    });
    const theirs = JSON.parse(execFileSync(process.env.TEST_REPORT_PYTHON!, ["-c", "import json,sys\nfrom gefi_quant.project_funding_gap import project_funding_gap as f\nfrom gefi_quant.cash import NumericalError\ndef go(c):\n  try: return f(c)['calculationSha256']\n  except NumericalError as e: return e.code\nprint(json.dumps([go(c) for c in json.load(sys.stdin)]))"],
      { cwd: fileURLToPath(new URL("../../../services/quant-engine", import.meta.url)), input: JSON.stringify(cases), encoding: "utf8" })) as string[];
    const ours = await Promise.all(cases.map(c => projectFundingGap(c as never).then(result => result.calculationSha256, error => error.code as string)));
    expect(ours).toEqual(theirs);
    expect(theirs.filter(answer => answer.length === 64)).toHaveLength(175);
    expect([...new Set(theirs.filter(answer => answer.length !== 64))].sort()).toEqual(["AMBIGUOUS_INTRADAY_ORDER", "DUPLICATE_EVENT_ID", "EVENT_OUTSIDE_HORIZON", "LOOK_AHEAD_CUTOFF", "MONTHLY_OVERLAP_MISMATCH"]);
  });

  it("refuses a result that is not approved, belongs elsewhere, or uses data from after the cutoff", async () => {
    const waiting = await approvedRun(call, "base", "gap-waiting", false), elsewhere = await approvedRun(call, "base", "gap-internal", true, INTERNAL);
    expect(await refusal({ datedRunId: waiting.runId })).toBe("funding_gap_run_not_approved");
    expect(await refusal({ planRunId: elsewhere.runId })).toBe("not_found");
    expect(await refusal({ cutoff: "2026-01-04" })).toBe("funding_gap_data_after_cutoff");
    expect(await refusal({ cutoff: "2026-02-02" })).toBe("funding_gap_look_ahead_cutoff");
    expect(await refusal({ start: "2030-02-01" })).toBe("funding_gap_run_does_not_cover_window");
    expect(await refusal({ restrictedOpeningMinor: "970001" })).toBe("funding_gap_negative_amount");
    const other = await approvedRun(call, "downside", "gap-downside");
    expect(await refusal({ planRunId: other.runId })).toBe("funding_gap_source_context_mismatch");
    expect((await call("reader", "POST", gaps, request())).status).toBe(404);
    expect((await call("board", "GET", gaps)).status).toBe(404);
    expect(await refusal({ reserveMinor: "-1" })).toBe("invalid_funding_request");
  });

  it("lets a funding package cite only a gap that GeFi calculated", async () => {
    const funding = fundingOver(call, "finance"), { gap } = (await calculate()).body;
    // Smaller numbers with a digest of their own, which is all that was checked before.
    const { calculationSha256: _own, ...body } = structuredClone(gap); body.base.minimumTimelyContributionMinor = "100";
    const { createHash } = await import("node:crypto"), forged = { ...body, calculationSha256: createHash("sha256").update(canonical(body)).digest("hex") };
    const reasons = async (name: string, cited: typeof gap) => {
      const minor = cited.base.minimumTimelyContributionMinor;
      await funding.prepare(PROJECT, name, { fundingGap: cited, application: { id: name, projectId: PROJECT, applicantId: "applicant", preparedBy: id("finance"), audienceId: "fictional-funder", notice: { id: "call-1", revision: "r1" }, fundingGapRunDigest: cited.calculationSha256, requested: { currency: "USD", minor }, matchMinor: "0",
        budget: [{ id: "b1", label: "Pilot", minor, funding: "requested", confidential: false }], milestones: [{ id: "m1", dueOn: "2097-09-01" }], claims: [{ id: "c1", text: "The reserve falls short", sourceDigest: cited.calculationSha256, ownerId: "finance", disclosure: "permitted", generated: false, reviewed: true }], attachments: [], requiredAttachmentIds: [] } });
      const result = await funding.exportPackage(PROJECT, name, `${name}-export`); return result.exported ? [] : result.reasons;
    };
    expect(await reasons("honest", gap)).toEqual(["not_approved", "notice_not_checked"]);
    expect(await reasons("forged", forged)).toEqual(["gap_not_calculated_here", "not_approved", "notice_not_checked"]);
  });

  it("compares ways to close a gap from its stored figures, and shows them only while the gap may be shown", async () => {
    const asked = { reserveMinor: "850000" }, { id: gapId, gap } = (await calculate(asked)).body, at = `${gaps}/${gapId}/comparisons`, needed = gap.base.minimumTimelyContributionMinor as string;
    const option = (change: object = {}) => ({ id: "line", instrument: "credit", entityId: "company", currency: "USD", source: "term sheet 3", amountMinor: needed, expectedOn: "2026-02-01", settlementDays: 0, fees: [], limitMinor: "9000000", owedMinor: "0", repayments: [{ paidOn: "2026-12-01", principalMinor: needed, costMinor: "500" }], ...change });
    const compare = (options: object[], key?: string, person: "finance" | "reader" | "board" = "finance", path = at) => call(person, "POST", path, { options }, key);
    const made = await compare([option(), option({ id: "small-limit", limitMinor: "1" })], "compared");
    expect(made).toMatchObject({ status: 201, body: { madeBy: id("finance"), comparison: { gapSha256: gap.calculationSha256, neededMinor: needed, options: [{ closes: true, open: ["costs_after_window"], figures: { stillNeededMinor: "0", owedAtEndMinor: needed } }, { closes: false, blocked: ["debt_limit_exceeded"] }] } } });
    // The same terms are one stored answer. A key used for other terms, a reader who writes and terms from before the window are refused.
    expect((await compare([option(), option({ id: "small-limit", limitMinor: "1" })], "compared")).body).toEqual(made.body); expect((await compare([option(), option({ id: "small-limit", limitMinor: "1" })])).body.id).toBe(made.body.id);
    expect((await compare([option()], "compared")).body.error).toBe("idempotency_conflict");
    expect((await compare([option({ expectedOn: "2026-01-31" })])).body.error).toBe("funding_gap_financing_before_window");
    expect((await compare([option({ amountMinor: "0" })])).status).toBe(400);
    expect([(await compare([option()], undefined, "reader")).status, (await compare([option()], undefined, "board")).status, (await compare([option()], undefined, "finance", `${gaps}/${id("chair")}/comparisons`)).status]).toEqual([404, 404, 404]);
    expect((await call("reader", "GET", at)).body).toEqual({ comparisons: [made.body] }); expect((await call("board", "GET", at)).status).toBe(404);
    // The gap is what it was. An application still cites the gap, never one of these.
    expect((await call("finance", "GET", `${gaps}/${gapId}`)).body.gap).toEqual(gap);
    const read = async () => { const got = await call("reader", "GET", at); return got.status === 200 ? "read" : got.body.error; };
    await admin`update domain_cash_policies set revoked_at = now() where project_id = ${PROJECT}`; expect(await read()).toBe("funding_gap_run_not_approved"); expect((await compare([option()])).body.error).toBe("funding_gap_run_not_approved");
    await admin`update domain_cash_policies set revoked_at = null where project_id = ${PROJECT}`; expect(await read()).toBe("read");
    const [row] = await admin`select * from domain_financing_comparisons limit 1`;
    await flip(`update domain_financing_comparisons set result = jsonb_set(result, '{options,1,closes}', 'true')`); expect(await read()).toBe("funding_gap_source_changed");
    await flip(`update domain_financing_comparisons set result = jsonb_set(result, '{options,1,closes}', 'false')`); expect(await read()).toBe("read");
    // The database refuses a comparison of another gap, a changed digest and any rewriting. Another institution sees none.
    const as = <T>(work: (sql: postgres.TransactionSql) => Promise<T>, org = ORG) => direct.begin(async sql => { await sql`select set_config('gefi.organization_id', ${org}, true)`; return work(sql); });
    const copy = (change: (result: Record<string, unknown>) => void, column: object = {}) => { const result = structuredClone(row!.result) as Record<string, unknown>; change(result); return as(sql => sql`insert into domain_financing_comparisons ${sql({ ...row, id: crypto.randomUUID(), idempotency_key: crypto.randomUUID(), request: sql.json(row!.request as never), result: sql.json(result as never), ...column } as never)}`); };
    await expect(copy(result => { result.gapSha256 = result.comparisonSha256 = "b".repeat(64); }, { comparison_sha256: "b".repeat(64) })).rejects.toThrow("names a stored funding gap");
    await expect(copy(result => { result.comparisonSha256 = "c".repeat(64); })).rejects.toThrow("domain_financing_comparison_shape");
    await expect(as(sql => sql`update domain_financing_comparisons set project_id = 'other'`)).rejects.toThrow(/append-only|permission denied/);
    expect(await as(sql => sql`select id from domain_financing_comparisons`, OTHER)).toHaveLength(0);
    expect(JSON.stringify(await admin`select payload from audit_events where kind = 'funding.financing.compared'`)).not.toContain(needed);
  });

  it("stops reading a gap when a review, the source bytes or the data right changes", async () => {
    // Another reserve than the tests above use, so that this key is stored with the answer.
    const asked = { reserveMinor: "650000" };
    const { id: gapId, gap } = (await calculate(asked, "repeated")).body, read = async () => { const got = await call("reader", "GET", `${gaps}/${gapId}`); return got.status === 200 ? "read" : got.body.error; };
    // Repeating the request is a read too, with its key or as a new request, so it follows the same rules.
    const repeat = async (key?: string) => { const got = await calculate(asked, key); return got.status === 201 ? got.body.id : got.body.error; };
    expect([await read(), await repeat("repeated"), await repeat()]).toEqual(["read", gapId, gapId]);
    await admin`update domain_project_grants set revoked_at = now() where user_id = ${id("chair")} and project_id = ${PROJECT}`;
    expect(await read()).toBe("funding_gap_run_not_approved");
    await admin`update domain_project_grants set revoked_at = null where user_id = ${id("chair")} and project_id = ${PROJECT}`;
    // A recalled model: its cash policy is revoked, so neither an old gap nor a new one is available.
    const recall = (on: boolean) => admin`update domain_cash_policies set revoked_at = case when ${on} then now() end where project_id = ${PROJECT}`;
    await recall(true);
    expect(await read()).toBe("funding_gap_run_not_approved");
    expect(await repeat("repeated")).toBe("funding_gap_run_not_approved");
    expect(await refusal({ reserveMinor: "700000" })).toBe("funding_gap_run_not_approved");
    await recall(false);
    expect(await read()).toBe("read");
    // The database keeps the source bytes and their digest together. A stored answer that no longer follows from them is not served.
    await expect(flip(`update artifacts set content = replace(content, '"openingCashMinor":"1', '"openingCashMinor":"2') where sha256 = '${base.sha256}'`)).rejects.toThrow("artifact_bytes_digest");
    const swap = (minor: string) => flip(`update domain_funding_gaps set result = jsonb_set(result, '{base,minimumTimelyContributionMinor}', '"${minor}"') where id = '${gapId}'`);
    await swap("100");
    expect(await read()).toBe("funding_gap_source_changed");
    expect([await repeat("repeated"), await repeat()]).toEqual(["funding_gap_source_changed", "funding_gap_source_changed"]);
    await swap(gap.base.minimumTimelyContributionMinor);
    expect(await read()).toBe("read");
    // The database refuses rewriting, a result with another digest, and a gap over results nobody approved.
    const as = <T>(work: (sql: postgres.TransactionSql) => Promise<T>, org = ORG) => direct.begin(async sql => { await sql`select set_config('gefi.organization_id', ${org}, true)`; return work(sql); });
    await expect(as(sql => sql`update domain_funding_gaps set result = null, request = null`)).rejects.toThrow("append-only");
    await expect(as(sql => sql`delete from domain_funding_gaps`)).rejects.toThrow("append-only");
    expect(await as(sql => sql`select 1 from domain_funding_gaps`, OTHER)).toHaveLength(0);
    const forge = (edit: string, digest: string) => as(sql => sql.unsafe(`insert into domain_funding_gaps select gen_random_uuid(), organization_id, project_id, '${digest}', dated_run_id, plan_run_id, request, ${edit}, actor_id, 'forged', input_hash, now() from domain_funding_gaps where id = '${gapId}'`));
    await expect(forge("result", "b".repeat(64))).rejects.toThrow("domain_funding_gap_shape");
    await expect(forge(`jsonb_set(jsonb_set(result, '{calculationSha256}', '"${"b".repeat(64)}"'), '{sources,dated,artifactSha256}', '"${"c".repeat(64)}"')`, "b".repeat(64))).rejects.toThrow("two approved cash results");
    // The provider withdraws: neither an old gap nor a new one is available, and the audit log never held an amount.
    await withdrawLedger(repository);
    expect(await read()).toBe("funding_gap_data_not_permitted");
    expect(await repeat("repeated")).toBe("funding_gap_data_not_permitted");
    expect(await refusal({ reserveMinor: "800000" })).toBe("funding_gap_data_not_permitted");
    expect((await call("reader", "GET", gaps)).body.gaps.length).toBeGreaterThan(0);
    expect(JSON.stringify(await admin`select payload from audit_events where kind = 'funding.gap.calculated'`)).not.toMatch(/970000|140000|900000|650000/);
  });
});
