// #1548: project backtests. A study is a saved model definition (migration 0042) that pins one stored input (0045), and
// its attempts are approved runs (0043). This file joins the three; it has no engine, approval rule or run table of its own.
import type { TenantClient } from "@gefi/db";
import { bytesDigest, canonical, Id } from "@gefi/schemas/domain/common";
import type { ModelDefinitionBody } from "@gefi/schemas/domain/model-definition-body";
import { z } from "zod";
import { ABANDONED_AFTER_SECONDS, createApprovedRuns } from "./approved-runs.js";
import { BACKTEST_BUSY, BACKTEST_INPUT, BACKTEST_VERSION, type BacktestProducer } from "./backtest-producer.js";
import type { VerifiedDomainPrincipal } from "./domain-access.js";
import { approvalNow, createModelDefinitions, DefinitionError } from "./model-definition-versions.js";
import { projectTransactions, type ProjectWork } from "./project-transactions.js";

const refuse = (code: string, detail?: unknown): never => { throw new DefinitionError(code, detail); };
/** Reasons that are about this service and not about what was asked. */
const FAILURES: Record<string, string> = { producer_failed: "backtest_unavailable", [BACKTEST_BUSY]: BACKTEST_BUSY };
const TEMPLATE = "strategy-backtest", MAX_INPUT_BYTES = 224 * 1024;
const Version = z.number().int().positive();
// The shape and size of an input. What its values mean is checked by `backtest_run.py`, which reads the same limits.
const Decimal = z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,12})?$/), Day = z.string().regex(/^\d{4}-\d\d-\d\d$/), Text = z.string().min(1).max(200);
const Whole = z.number().int().min(0).max(2_000).refine(value => !Object.is(value, -0));
const Input = z.strictObject({ schemaVersion: Text, maxOrders: Whole,
  feed: z.strictObject({ id: Id, vintage: Text, currency: z.string().regex(/^[A-Z]{3}$/), classification: Text }),
  strategy: z.strictObject({ rule: Text, fastBars: Whole, slowBars: Whole, quantity: Decimal, holdBars: Whole, shortAllowed: z.boolean() }),
  plan: z.strictObject({ informationCutoff: Text, benchmarks: z.array(Text).max(20), openingCash: Decimal, maxParticipation: Decimal, blockLength: Whole,
    costs: z.strictObject({ id: Text, feeBps: Decimal, halfSpreadBps: Decimal, impactBpsPerParticipation: Decimal, latencyBars: Whole, fundingBpsAnnual: Decimal, borrowBpsAnnual: Decimal }) }),
  bars: z.record(Id, z.array(z.strictObject({ date: Day, mid: Decimal, volume: Decimal })).max(2_000)), universe: z.record(Id, z.tuple([Day, Day])) });
/** The first entry that has the wrong shape, by its place in the input. */
const checked = (raw: unknown): z.infer<typeof Input> => {
  const parsed = Input.safeParse(raw);
  return parsed.success ? parsed.data : refuse("input_refused", { code: "FIELD_INVALID", field: parsed.error.issues[0]!.path.join(".") });
};
const Save = z.strictObject({ name: z.string().trim().min(1).max(200), input: z.unknown(), changeReason: z.string(), headVersion: Version.nullable(), derivedFrom: Version.nullable() });

/** What the study reports, in the closed vocabulary of a definition. Everything that decides the figures is in the pinned input. */
function definitionBody(name: string, currency: string, sha256: string): ModelDefinitionBody {
  const money = { kind: "money" as const, currency, minorDigits: 2 }, bound = "999999999999999999";
  const input = (id: string, label: string, sign: "any" | "nonnegative") => ({ id, label, unit: money, sign, timing: "period_flow" as const, minimum: sign === "any" ? `-${bound}` : "1", maximum: bound,
    uncertainty: { kind: "exact" as const }, source: { kind: "assumption" as const, reason: "From the pinned synthetic backtest input" } });
  return { schemaVersion: "gefi.model-definition-body.v1", name, notes: [], templateId: TEMPLATE,
    inputs: [input("strategy-net", "Strategy net result", "any"), input("benchmark-net", "Benchmark net result", "any"), input("opening-cash", "Opening cash", "nonnegative")],
    formulas: [{ id: "excess", label: "Net result less benchmark", operation: "subtract", arguments: ["strategy-net", "benchmark-net"] },
      { id: "net-return", label: "Net return on opening cash", operation: "ratio", arguments: ["strategy-net", "opening-cash"] }],
    constraints: [], outputs: ["excess", "net-return"], dependencies: [{ id: BACKTEST_INPUT, version: BACKTEST_VERSION, sha256 }] };
}

export function createBacktestStudies(client: TenantClient, principal: VerifiedDomainPrincipal, producer: BacktestProducer) {
  const transaction = projectTransactions(client, principal, refuse);
  const definitions = createModelDefinitions(client, principal), runs = createApprovedRuns(client, principal, producer.approved);
  const settled = <T>(outcome: { output: T } | { reason: string }): T => "output" in outcome ? outcome.output : refuse(FAILURES[outcome.reason] ?? "input_refused", { code: outcome.reason });

  /** The stored input of one study version, checked against its digest. Any other kind of definition is not found here. */
  async function stored({ sql, organizationId, projectId }: ProjectWork, definitionId: string, version: number) {
    const [row] = await sql<{ input: string; inputSha256: string }[]>`select i.input, i.input_sha256 from domain_model_definition_versions v
      join domain_backtest_inputs i on (i.organization_id, i.project_id) = (v.organization_id, v.project_id)
        and v.body::jsonb -> 'dependencies' @> jsonb_build_array(jsonb_build_object('id', ${BACKTEST_INPUT}::text, 'sha256', i.input_sha256))
      where v.organization_id = ${organizationId} and v.project_id = ${projectId} and v.definition_id = ${definitionId} and v.version = ${version} and v.body::jsonb ->> 'templateId' = ${TEMPLATE}`;
    if (!row) return refuse("not_found");
    if (await bytesDigest(new TextEncoder().encode(row.input)) !== row.inputSha256) return refuse("input_altered");
    return { inputSha256: row.inputSha256, input: JSON.parse(row.input) as Record<string, z.infer<ReturnType<typeof z.json>>> };
  }
  const at = (definitionId: string, version: number) => Id.safeParse(definitionId).success && Version.safeParse(version).success ? undefined : refuse("not_found");
  /** Saved runs of other calculations share the table, so a key is answered here only when it names a backtest. */
  const isBacktest = async ({ sql, organizationId, projectId }: ProjectWork, key: string) => {
    const [row] = await sql`select 1 as found from domain_approved_runs where organization_id = ${organizationId} and project_id = ${projectId} and request_key = ${key} and dependency_id = ${BACKTEST_INPUT} limit 1`;
    if (!row) refuse("not_found");
  };
  async function attempts(projectId: string, key: string) {
    if (!Id.safeParse(key).success) return refuse("not_found");
    await transaction(projectId, "runs:read", context => isBacktest(context, key));
    return runs.read(projectId, key);
  }

  return {
    /** Counts, exclusions and spend of an input that is not saved yet. Never a result, so a scope cannot be tuned on it. */
    async preview(projectId: string, raw: unknown) {
      await transaction(projectId, "models:write", async () => {});
      return settled(await producer.preview(checked(raw)));
    },

    /** Saves a new version. A changed input is a changed dependency, so the earlier approval does not reach it. */
    async save(projectId: string, definitionId: string, raw: unknown) {
      const parsed = Save.safeParse(raw);
      if (!parsed.success || !Id.safeParse(definitionId).success) return refuse("request_invalid");
      const { name, input: given, ...rest } = parsed.data;
      await transaction(projectId, "models:write", async ({ sql, organizationId }) => {
        // A study cannot be started on the name of another kind of definition.
        const [other] = await sql`select 1 as found from domain_model_definition_versions where organization_id = ${organizationId} and project_id = ${projectId}
          and definition_id = ${definitionId} and body::jsonb ->> 'templateId' <> ${TEMPLATE} limit 1`;
        if (other) refuse("definition_of_another_kind");
      });
      const input = checked(given), text = canonical(input);
      if (Buffer.byteLength(text) > MAX_INPUT_BYTES) return refuse("input_refused", { code: "INPUT_TOO_LARGE" });
      const preview = settled(await producer.preview(input)), inputSha256 = await bytesDigest(new TextEncoder().encode(text));
      await transaction(projectId, "models:write", ({ sql, organizationId, actorId }) => sql`insert into domain_backtest_inputs
        ${sql({ organization_id: organizationId, project_id: projectId, input_sha256: inputSha256, input: text, actor_id: actorId })} on conflict do nothing`);
      return { ...await definitions.save(projectId, definitionId, { ...rest, body: definitionBody(name, input.feed.currency, inputSha256) }), inputSha256, preview };
    },

    async review(projectId: string, definitionId: string, version: number, raw: unknown) {
      at(definitionId, version);
      await transaction(projectId, "results:review", context => stored(context, definitionId, version));
      await definitions.review(projectId, definitionId, version, raw);
      return { version, reviewed: true };
    },

    /** The newest version of every study, with its approval at this moment. */
    list(projectId: string) {
      return transaction(projectId, "models:read", async context => {
        const { sql, organizationId } = context;
        const rows = await sql<{ definitionId: string; version: number; name: string; createdAt: Date }[]>`select distinct on (definition_id) definition_id, version, body::jsonb ->> 'name' as name, created_at
          from domain_model_definition_versions where organization_id = ${organizationId} and project_id = ${projectId} and body::jsonb ->> 'templateId' = ${TEMPLATE}
          order by definition_id, version desc limit 200`;
        const studies = [];
        for (const row of rows) studies.push({ ...row, approval: await approvalNow(context, row.definitionId, row.version) });
        return { studies };
      });
    },

    /** One version as a reviewer or analyst needs it: the exact input, the history, and the runs started from any version. */
    async open(projectId: string, definitionId: string, version: number) {
      at(definitionId, version);
      const input = await transaction(projectId, "models:read", context => stored(context, definitionId, version));
      const { body: { name }, ...definition } = await definitions.read(projectId, definitionId, version);
      const { versions, reviews } = await definitions.history(projectId, definitionId);
      const list = await transaction(projectId, "runs:read", ({ sql, organizationId }) => sql`select r.request_key, r.version, r.attempt, r.started_at, r.actor_id,
          coalesce(o.status, case when r.started_at < clock_timestamp() - make_interval(secs => ${ABANDONED_AFTER_SECONDS}) then 'abandoned' else 'running' end) as status, o.reason
        from domain_approved_runs r left join domain_approved_run_outcomes o on (o.organization_id, o.run_id) = (r.organization_id, r.id)
        where r.organization_id = ${organizationId} and r.project_id = ${projectId} and r.definition_id = ${definitionId} order by r.started_at desc, r.attempt desc limit 200`)
        .then(rows => [...rows], error => { if (error instanceof DefinitionError && error.code === "not_found") return null; throw error; });
      return { ...definition, definitionId, name, ...input, versions, reviews, runs: list };
    },

    /** Starts one attempt on the stored input. The caller names the study and a key, and can supply nothing else. */
    async run(projectId: string, definitionId: string, version: number, requestKey: string) {
      at(definitionId, version);
      const { input } = await transaction(projectId, "runs:write", context => stored(context, definitionId, version));
      return runs.run(projectId, { requestKey, definitionId, version, input, changes: {} });
    },

    /** Every attempt under one key. Reopening reads what was stored; nothing is calculated again. */
    read: attempts,

    async compare(projectId: string, keys: readonly string[]) {
      if (keys.length < 2 || keys.length > 8 || new Set(keys).size !== keys.length) return refuse("comparison_refused", { code: "COMPARISON_INVALID" });
      const chosen = [];
      for (const key of keys) {
        const done = (await attempts(projectId, key)).find(attempt => attempt.status === "succeeded");
        if (!done) return refuse("comparison_refused", { code: "RUN_NOT_FINISHED", run: key });
        chosen.push({ key, done });
      }
      const [first] = chosen;
      if (chosen.some(({ done }) => done.producerSha256 !== first!.done.producerSha256 || done.environmentSha256 !== first!.done.environmentSha256)) return refuse("comparison_refused", { code: "RUNTIME_DIFFERS" });
      const outcome = await producer.compare(chosen.map(({ key, done }) => ({ key, output: done.result })));
      if ("reason" in outcome) return refuse(FAILURES[outcome.reason] ?? "comparison_refused", { code: outcome.reason });
      return { comparison: outcome.output, runs: chosen.map(({ key, done }) => ({ key, definitionId: done.definitionId, version: done.version, resultSha256: done.resultSha256, approvalNow: done.approvalNow })),
        producerSha256: first!.done.producerSha256, environmentSha256: first!.done.environmentSha256 };
    },
  };
}
