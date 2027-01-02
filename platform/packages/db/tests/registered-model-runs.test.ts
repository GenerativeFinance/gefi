import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import { inputPlace, refusedPlace } from "@gefi/schemas/domain/model-contract";
import { postgresRepository } from "../src/repository.js";

// Models whose registered experiment passed, run in one project on their recorded synthetic study (#134 to #136, #141 to #143, #154, #155, #157 to #159, #161, #173, #177, #195, #198, #201, #202). Each needs
// its adopted evidence, its version and an activation, in that order. scripts/test-project-evidence.sh starts the database.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path));
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
type Input = Record<string, unknown>;
/** What a recorded study kept, with the fields that name how a run ended. */
type Observed = Record<string, unknown> & { computationStatus?: string; search?: { searchExhaustive?: boolean }; cells?: { estimate: string | null }[]; cycles?: { status: string }[]; screens?: Record<"value" | "lowVolatility", { eligible: number }> };
type Case = { id: string; input: Input; observed: Observed };
type Model = { experiment: string; versionId: string; tag: string; declaration?: string; study: string; passes?: string;
  entry?: (recorded: Case) => Case;
  /** The last digits differ between computers, and so does the digest of the whole result. */
  rounded?: 6 | 11;
  /** How a run ends that the model stopped, when it is not `blocked`. */
  stops?: "inconclusive";
  blocked?: { input: (cases: Case[]) => Input; reason: string } };
const MODELS: Model[] = [
  { experiment: "GF-M29", versionId: "growth-equity-1_0_0", tag: "growth-equity-1.0.0", study: "growth-equity-2026-12-04",
    // Fees above the new money leave the company short of cash. The study holds this case.
    blocked: { input: cases => cases.find(entry => entry.id === "issuer-fees-exceed-cash")!.input, reason: "blocked_issuer_funding" } },
  { experiment: "GF-M30", versionId: "ipo-1_0_0", tag: "ipo-1.0.0", study: "ipo-2026-12-04",
    // The study's fee gap exists at the lower of two prices. With that price alone, no price pays the fees.
    blocked: { input: cases => { const { input } = cases.find(entry => entry.id === "issuer-fixed-fee-gap")!;
      return { ...input, pricePointsMinor: (input.pricePointsMinor as string[]).slice(0, 1) }; }, reason: "blocked_fee_funding" } },
  { experiment: "GF-M42", versionId: "project-finance-1_0_0", tag: "project-finance-1.0.0", study: "project-finance-2026-12-04",
    // Without revenue the loan payment due in 2027 is missed, and the terms do not say what follows. Not a study case.
    blocked: { input: cases => ({ ...cases[0]!.input, periods: (cases[0]!.input.periods as Input[]).map(period => ({ ...period, revenueMinor: "0" })) }),
      reason: "blocked_default_terms_required" } },
  { experiment: "GF-M43", versionId: "infrastructure-1_0_0", tag: "infrastructure-1.0.0", study: "infrastructure-2026-12-04",
    blocked: { input: cases => cases.find(entry => entry.id === "final-year-zero-utilisation")!.input, reason: "blocked_terminal_debt" } },
  { experiment: "GF-M45", versionId: "re-development-1_0_0", tag: "re-development-1.0.0", study: "re-development-2026-12-04",
    // A cash reserve that the project never reaches. Not a study case.
    blocked: { input: cases => ({ ...cases[0]!.input, debt: { ...(cases[0]!.input.debt as Input), reserveCashMinor: "999999999" } }), reason: "blocked_funding" } },
  { experiment: "GF-M46", versionId: "re-underwriting-1_0_0", tag: "re-underwriting-1.0.0", study: "real-estate-2026-12-04", passes: "funded_scenario",
    blocked: { input: cases => cases.find(entry => entry.id === "exit-below-payoff")!.input, reason: "unfunded_scenario" } },
  { experiment: "GF-M47", versionId: "lease-buy-1_0_0", tag: "lease-buy-1.0.0", study: "lease-buy-2026-12-04" },
  { experiment: "GF-M28", versionId: "purchase-allocation-1_0_0", tag: "purchase-allocation-1.0.0", study: "purchase-allocation-2026-12-04", passes: "computed_provisional",
    blocked: { input: cases => cases.find(entry => entry.id === "bargain-review")!.input, reason: "bargain_review_required" } },
  // The study measured one period at a time. The declared entry takes a list, so each case is sent as a forecast of one period.
  { experiment: "GF-M49", versionId: "working-capital-1_0_0", tag: "working-capital-1.0.0", declaration: "working-capital-accounting-1.0.0", study: "working-capital-2026-12-04",
    entry: ({ id, input: { currency, minorDigits, opening, ...period }, observed }) => ({ id, input: { currency, minorDigits, opening, periods: [period] },
      observed: "errorCode" in observed ? observed : { model: "GF-M49", modelVersion: "working-capital-1.0.0", experimentStatus: "not_run",
        method: "explicit_driver_accounting_baseline", periods: [observed], closing: observed.closing } }) },
  { experiment: "GF-M83", versionId: "deposit-behavior-1_0_0", tag: "deposit-behavior-1.0.0", study: "deposit-behavior-2026-12-04" },
  { experiment: "GF-M90", versionId: "lp-treasury-1_0_0", tag: "lp-treasury-1.0.0", study: "treasury-2026-12-03", passes: "computed_provisional",
    blocked: { input: cases => cases.find(entry => entry.id === "delayed-distribution")!.input, reason: "infeasible_scenario_constraints" } },
  { experiment: "GF-M21", versionId: "merger-1_0_0", tag: "merger-1.0.0", study: "merger-2026-12-04", passes: "computed_provisional",
    blocked: { input: cases => cases.find(entry => entry.id === "funding-gap")!.input, reason: "blocked_insufficient_funding" } },
  { experiment: "GF-M22", versionId: "accretion-dilution-1_0_0", tag: "accretion-dilution-1.0.0", study: "accretion-dilution-2026-12-04", passes: "computed_provisional",
    blocked: { input: cases => cases.find(entry => entry.id === "blocked-funding")!.input, reason: "blocked_insufficient_funding" } },
  { experiment: "GF-M23", versionId: "lbo-1_0_0", tag: "lbo-1.0.0", study: "lbo-2026-12-04",
    blocked: { input: cases => cases.find(entry => entry.id === "unfunded-entry")!.input, reason: "blocked_entry_funding" } },
  { experiment: "GF-M61", versionId: "merger-arbitrage-spread-1_0_0", tag: "merger-arbitrage-spread-1.0.0", study: "merger-arbitrage-2026-12-04",
    blocked: { input: cases => cases.find(entry => entry.id === "stale-quote-suspends")!.input, reason: "signal_suspended" } },
  { experiment: "GF-M65", versionId: "avellaneda-stoikov-replay-1_0_0", tag: "avellaneda-stoikov-replay-1.0.0", study: "market-making-2026-12-04", passes: "computed_provisional" },
  { experiment: "GF-M86", versionId: "depeg-monitor-1_0_0", tag: "depeg-monitor-1.0.0", study: "depeg-monitor-2026-12-04", passes: "computed_observed", stops: "inconclusive",
    blocked: { input: cases => cases.find(entry => entry.id === "venue-outage")!.input, reason: "insufficient_coverage" } },
  { experiment: "GF-M89", versionId: "quote-iv-black76-1_0_0", tag: "quote-iv-black76-1.0.0", study: "quote-iv-2026-12-03", passes: "computed_provisional", stops: "inconclusive", rounded: 11,
    blocked: { input: cases => cases.find(entry => entry.id === "bounded-nonconvergence")!.input, reason: "unavailable_no_identifiable_quotes" } },
  // It has no result that stops halfway: contracts that cannot be converted are refused.
  { experiment: "GF-M36", versionId: "conversion-1_0_0", tag: "conversion-1.0.0", study: "conversion-s04-2026-12-04" },
  { experiment: "GF-M35", versionId: "waterfall-1_0_0", tag: "waterfall-1.0.0", study: "waterfall-s04-2026-12-04" },
  { experiment: "GF-M34", versionId: "cap-table-1_0_0", tag: "cap-table-1.0.0", study: "cap-table-s04-2026-12-04" },
  { experiment: "GF-M37", versionId: "follow-on-1_0_0", tag: "follow-on-1.0.0", study: "follow-on-s04-2026-12-04" },
  { experiment: "GF-M41", versionId: "capital-budgeting-1_0_1", tag: "capital-budgeting-1.0.1", study: "capital-budgeting-101-2026-12-15" },
  { experiment: "GF-M33", versionId: "vc-portfolio-1_0_0", tag: "vc-portfolio-1.0.0", study: "vc-portfolio-s04-2026-12-04",
    // The same payments without the money that the investors paid in.
    blocked: { reason: "unfunded", input: cases => ({ ...cases[0]!.input, openingCashMinor: "0", fundingEvents: [], lpDistributions: [] }) } },
  { experiment: "GF-M40", versionId: "fund-performance-1_0_1", tag: "fund-performance-1.0.1", study: "fund-performance-101-2026-12-27" },
  { experiment: "GF-M02", versionId: "portfolio-optimiser-1_0_0", tag: "portfolio-optimiser-1.0.0", study: "portfolio-2026-12-03", passes: "optimal",
    blocked: { input: cases => cases.find(entry => entry.id === "infeasible_budget")!.input, reason: "infeasible" } },
  { experiment: "GF-M70", versionId: "risk-parity-1_0_1", tag: "risk-parity-1.0.1", study: "risk-parity-scaled-2026-12-03", passes: "computed_provisional",
    // Weights of two assets that must both stay under two fifths cannot add up to one.
    blocked: { input: cases => ({ ...cases[0]!.input, limits: { ...(cases[0]!.input.limits as Input), upper: ["0.4", "0.4"] } }), reason: "infeasible_exact_risk_budgets_under_limits" } },
  { experiment: "GF-M07", versionId: "liquidity-stress-1_0_0", tag: "liquidity-stress-1.0.0", study: "liquidity-2026-12-03", passes: "computed_provisional",
    blocked: { input: cases => cases.find(entry => entry.id === "clustered")!.input, reason: "truncated_first_unmet_obligation" } },
  // Its amounts are binary numbers of up to ten million, so they are compared to the sixth decimal.
  { experiment: "GF-M60", versionId: "fixed-income-arb-1_0_1", tag: "fixed-income-arb-1.0.1", study: "fixed-income-arb-101-2026-12-27", passes: "computed_provisional", rounded: 6 },
  { experiment: "GF-M75", versionId: "strategy-joint-lots-1_0_0", tag: "strategy-joint-lots-1.0.0", study: "strategy-joint-lots-2026-12-27", passes: "computed",
    blocked: { input: cases => cases.find(entry => entry.id === "turnover_too_large")!.input, reason: "NO_FEASIBLE_DECLARED_GRID_POINT" } },
  { experiment: "GF-M73", versionId: "paper-book-execution-1_0_0", tag: "paper-book-execution-1.0.0", study: "paper-book-execution-2026-12-27", passes: "computed_provisional" },
  { experiment: "GF-M58", versionId: "pairs-financing-ledger-1_1_0", tag: "pairs-financing-ledger-1.1.0", study: "pairs-financing-110-2026-12-27", passes: "computed_provisional" },
  // Its amounts are binary fractions of the first capital.
  { experiment: "GF-M57", versionId: "stat-arb-causal-1_0_0", tag: "stat-arb-causal-1.0.0", study: "stat-arb-hand-2026-12-27", passes: "computed_provisional", rounded: 6 },
  // Only a yield is a binary number. Every amount and ratio is exact.
  { experiment: "GF-M50", versionId: "securitization-1_2_0", tag: "securitization-1.2.0", study: "securitization-120-2026-12-27", rounded: 6 },
  { experiment: "GF-M08", versionId: "mortgage-hazard-1_1_0", tag: "mortgage-hazard-1.1.0", study: "mortgage-path-hand-2026-12-27", passes: "completed" },
  { experiment: "GF-M04", versionId: "yield-curve-forecast-1_0_0", tag: "yield-curve-forecast-1.0.0", study: "yield-curve-forecast-hand-2026-12-27", passes: "computed_provisional" },
  { experiment: "GF-M53", versionId: "breakout-1_1_0", tag: "breakout-1.1.0", study: "breakout-freshness-2026-12-28", passes: "computed" },
  { experiment: "GF-M55", versionId: "macro-signal-1_2_0", tag: "macro-signal-1.2.0", study: "macro-signal-120-2026-12-28", passes: "computed_provisional" },
  { experiment: "GF-M14", versionId: "payment-router-1_0_0", tag: "payment-router-1.0.0", study: "payment-router-hand-2026-12-28", passes: "computed_provisional" },
  { experiment: "GF-M09", versionId: "vendor-risk-1_2_0", tag: "vendor-risk-1.2.0", study: "vendor-risk-120-2026-12-28", passes: "computed_provisional" },
  { experiment: "GF-M13", versionId: "trade-doc-recon-1_2_0", tag: "trade-doc-recon-1.2.0", study: "trade-doc-recon-120-2026-12-28", passes: "computed_provisional" },
  { experiment: "GF-M03", versionId: "filing-sentiment-1_1_0", tag: "filing-sentiment-1.1.0", study: "filing-language-110-2026-12-28", passes: "completed" },
  { experiment: "GF-M05", versionId: "commodity-flow-interface-1_1_0", tag: "commodity-flow-interface-1.1.0", study: "commodity-flow-110-2026-12-28", passes: "completed" },
  { experiment: "GF-M54", versionId: "reversal-detector-1_2_0", tag: "reversal-detector-1.2.0", study: "reversal-detector-120-2026-12-29", passes: "computed_provisional" },
  { experiment: "GF-M52", versionId: "cross-sectional-reversion-1_2_0", tag: "cross-sectional-reversion-1.2.0", study: "cross-sectional-reversion-120-2026-12-29", passes: "computed" },
  { experiment: "GF-M67", versionId: "multifactor-ranking-1_2_0", tag: "multifactor-ranking-1.2.0", study: "multifactor-ranking-120-2026-12-29", passes: "computed_provisional" },
  { experiment: "GF-M69", versionId: "value-low-vol-1_2_0", tag: "value-low-vol-1.2.0", study: "value-low-vol-120-2026-12-29", passes: "computed_provisional" },
  { experiment: "GF-M44", versionId: "renewable-1_1_0", tag: "renewable-1.1.0", study: "renewable-v1-1-2026-12-09",
    blocked: { input: cases => cases.find(entry => entry.id === "terminal-debt-blocked")!.input, reason: "blocked_terminal_debt" } },
  { experiment: "GF-M62", versionId: "fx-triangular-cycle-1_1_0", tag: "fx-triangular-cycle-1.1.0", study: "fx-triangular-110-2027-01-01", passes: "computed_provisional" },
  { experiment: "GF-M63", versionId: "calendar-spread-1_3_0", tag: "calendar-spread-1.3.0", study: "calendar-spread-130-2027-01-01", passes: "computed_provisional" },
  { experiment: "GF-M77", versionId: "credit-memo-facts-1_1_0", tag: "credit-memo-facts-1.1.0", study: "credit-memo-facts-110-2027-01-01" },
  { experiment: "GF-M24", versionId: "mbo-1_1_0", tag: "mbo-1.1.0", study: "mbo-dated-vesting-110-2027-01-01",
    blocked: { input: cases => cases.find(entry => entry.id === "blocked-entry")!.input, reason: "blocked_entry_funding" } },
  { experiment: "GF-M66", versionId: "l2-replay-exact-clock-1_0_0", tag: "l2-replay-exact-clock-1.0.0", study: "l2-replay-exact-clock-100-2027-01-01", passes: "computed_provisional" },
  { experiment: "GF-M18", versionId: "esg-materiality-1_2_0", tag: "esg-materiality-1.2.0", study: "esg-materiality-120-2027-01-01" },
  { experiment: "GF-M17", versionId: "regulatory-change-1_2_0", tag: "regulatory-change-1.2.0", study: "regulatory-change-120-2027-01-01" },
  { experiment: "GF-M88", versionId: "monte-carlo-1_1_0", tag: "monte-carlo-1.1.0", study: "monte-carlo-110-2027-01-01", rounded: 6 },
  { experiment: "GF-M92", versionId: "reserving-1_1_0", tag: "reserving-1.1.0", study: "reserving-110-2027-01-01", passes: "computed_provisional" },
];
/** Every number to so many decimals, so that two computers agree on it. */
const rounded = (value: unknown, digits: number): unknown => typeof value === "number" ? Math.round(value * 10 ** digits) / 10 ** digits + 0 : Array.isArray(value) ? value.map(item => rounded(item, digits))
  : typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "artifactSha256").map(([key, item]) => [key, rounded(item, digits)])) : value;
const casesOf = ({ study, entry }: Model): Case[] => {
  const { cases } = JSON.parse(read(`services/quant-engine/tests/reference_studies/${study}-observed.json`).toString()) as { cases: Case[] };
  return entry ? cases.map(entry) : cases;
};

function verifyPins() {
  for (const { experiment, versionId, tag, declaration } of MODELS) {
    const bundle = JSON.parse(read(`ci/fixtures/gfm-admission-${experiment}.json`).toString());
    expect(bundle, experiment).toMatchObject({ experimentId: experiment, status: "passed", producer: { modelVersionId: versionId, version: tag } });
    expect(JSON.parse(read(`services/quant-engine/declarations/${declaration ?? tag}.json`).toString()).producer, experiment)
      .toMatchObject({ modelVersionId: versionId, sha256: bundle.producer.engine.sha256 });
  }
}

const database = process.env.TEST_REGISTERED_MODEL_RUNS_URL;
if (!database) {
  it("pins each model's evidence to its declared producer", verifyPins);
} else {
  describe("registered models in a project", { concurrent: true }, () => {
    const user = randomUUID(), subject = "github|14201";
    const headers = { Authorization: "Bearer gho_registeredModels", "Content-Type": "application/json" };
    const sql = postgres(database), repo = postgresRepository(database);
    // Each request reads the whole stored history of its organization, so every study has an organization and a project of its own.
    // Nothing is shared between two studies, so Vitest may run five at a time.
    let producers: NonNullable<Awaited<ReturnType<typeof valuationOptionsFromEnvironment>>>, appFor: (organization: string) => Promise<ReturnType<typeof createApp>>;
    const poster = (app: ReturnType<typeof createApp>) => (path: string, key: string, body: unknown) =>
      app.request(path, { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(body) });

    beforeAll(async () => {
      if (!process.env.TEST_REGISTERED_MODEL_PYTHON) throw new Error("TEST_REGISTERED_MODEL_PYTHON is required");
      producers = (await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_REGISTERED_MODEL_PYTHON }))!;
      const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "registered-models", verifyIdentity: async request =>
        request.headers.get("authorization") !== headers.Authorization ? { active: false }
          : { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "registered-models",
            iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } } };
      appFor = async organization => createApp(repo, organization, security, undefined, undefined, undefined, undefined, undefined,
        await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root }), undefined, producers);
      await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
      await sql`insert into users(id,email,display_name,identity_subject) values (${user},'registered-models@example.test','Owner',${subject})`;
    }, 60_000);
    async function openProject() {
      const org = randomUUID(), model = randomUUID(), app = await appFor(org), post = poster(app);
      await sql`insert into organizations(id,name,slug) values (${org},'Registered models',${`registered-models-${org}`})`;
      await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner')`;
      const project = await post("/v1/projects", "registered-models", { name: "Registered models" });
      expect(project.status).toBe(201);
      const { projectId } = await project.json() as { projectId: string };
      await repo.transaction(org, async state => {
        const content = '{"fixture":"registered-models"}', sha = hash(content), artifact = randomUUID(), stamp = new Date();
        state.models.push({ id: model, organizationId: org, projectId, name: "Registered models", version: 1, status: "draft",
          contentHash: sha, createdAt: stamp, updatedAt: stamp });
        state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
          sha256: sha, mediaType: "application/json", createdBy: user, createdAt: stamp });
        state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
      });
      return { app, post, model, projectId };
    }
    afterAll(async () => { await Promise.all([repo.close(), sql.end()]); });

    it("pins each model's evidence to its declared producer", verifyPins);

    async function runStudy(member: Model) {
      const { app, post, model, projectId } = await openProject();
      const { experiment, versionId } = member, cases = casesOf(member), base = `/v1/projects/${projectId}/model-registry/${versionId}`;
      let sent = 0;
      const run = (input: Input, proofRequired = false) =>
        post(`${base}/runs`, `${experiment}-${++sent}`, { modelId: model, modelVersion: 1, input, proofRequired });
      expect((await run(cases[0]!.input)).status).toBe(404);
      const bundle = read(`ci/fixtures/gfm-admission-${experiment}.json`);
      const adopted = await app.request(`/v1/projects/${projectId}/model-evidence/admission-bundles`, {
        method: "POST", headers: { ...headers, "X-Content-SHA256": hash(bundle) }, body: new Uint8Array(bundle) });
      expect({ status: adopted.status, body: await adopted.clone().json() }).toMatchObject({ status: 201, body: { version: { id: versionId } } });
      const { resultId } = await adopted.json(), producer = producers.get(versionId)!;
      const added = await post(base, "", { experimentResultId: resultId });
      expect({ status: added.status, body: await added.json() }).toMatchObject({ status: 201,
        body: { id: versionId, engine: producer.engine, configuration: producer.configuration } });
      const early = await run(cases[0]!.input);
      expect({ status: early.status, body: await early.json() }).toEqual({ status: 409, body: { error: "valuation_activation_unavailable" } });
      expect((await post(`${base}/activations`, `${experiment}-activation`, { capability: "deterministic", experimentResultId: resultId,
        permittedUse: ["Reproduce the recorded study"], limitations: ["Synthetic inputs"], reason: `Registered ${experiment} evidence` })).status).toBe(201);

      const outputOf = async (response: Response) => {
        const body = await response.json(), bytes = new Uint8Array(await (await app.request(body.artifact.uri, { headers })).arrayBuffer());
        expect(hash(bytes)).toBe(body.receipt.artifact.sha256);
        return { wire: body.result.wire, output: JSON.parse(new TextDecoder().decode(bytes)).output };
      };
      // Each recorded case returns its recorded result, or the model's own refusal code and no artifact.
      const seen = { passed: 0, blocked: 0, refused: 0 };
      for (const { id, input, observed } of cases) {
        const response = await run(input);
        expect(response.status, id).toBe(201);
        if ("errorCode" in observed) {
          const refused = await response.json();
          expect(refused, id).toMatchObject({ result: { wire: { status: "failed", reason: observed.errorCode } }, receipt: null });
          // Opened again, the run still says why, and which input the model named.
          const again = await (await app.request(`/v1/projects/${projectId}/attempts/${refused.attempt.id}`, { headers })).json();
          const refusedAt = refusedPlace(refused.result.limitations);
          expect(again.evidence, id).toEqual({ id: refused.result.id, status: "failed", reason: observed.errorCode, refusedAt });
          expect(refusedAt, id).toBe(inputPlace(producer.contract.inputSchema, observed.field));
          seen.refused++;
          continue;
        }
        const { wire, output } = await outputOf(response);
        if (member.rounded) expect(rounded(output, member.rounded), id).toEqual(rounded(observed, member.rounded)); else expect(output, id).toEqual(observed);
        // GF-M61 states no computation status. It says whether its signal is suspended. GF-M75 names the reason itself. GF-M14 says whether its search stopped early, GF-M13 whether a person must read a text first, and GF-M03 whether any section could be read.
        const state = observed.signalStatus === "suspended" ? "signal_suspended" : observed.search?.searchExhaustive === false ? "route_search_stopped_early" : observed.bundleStatus === "review_required" ? "documents_need_review" : observed.measurementStatus === "abstained" ? "no_section_could_be_read" : observed.model === "GF-M05" && observed.cells?.every((cell: { estimate: string | null }) => cell.estimate === null) ? "no_week_with_enough_coverage" : observed.model === "GF-M69" && observed.screens?.value.eligible === 0 && observed.screens.lowVolatility.eligible === 0 ? "no_company_could_be_ranked" : observed.model === "GF-M62" && observed.cycles?.every((cycle: { status: string }) => cycle.status === "rejected_stale_quote") ? "every_round_trip_has_an_old_price" : observed.model === "GF-M77" && observed.reconciliationStatus === "unavailable" ? "accounts_cannot_be_reconciled" : observed.model === "GF-M92" && ["computed_partial", "unavailable"].includes(observed.computationStatus ?? "") ? "an_accident_year_has_no_result" : observed.computationStatus ?? "computed";
        expect(wire, id).toMatchObject(state === (member.passes ?? "computed") ? { status: "passed" } : { status: observed.code ? "blocked" : ["solver_failed", "route_search_stopped_early", "documents_need_review", "no_section_could_be_read", "no_week_with_enough_coverage", "abstained_insufficient_data", "unavailable_no_resolved_bars", "no_company_could_be_ranked", "every_round_trip_has_an_old_price", "accounts_cannot_be_reconciled", "an_accident_year_has_no_result"].includes(state) ? "inconclusive" : member.stops ?? "blocked", reason: observed.code ?? (member.experiment === "GF-M75" ? observed.reason : state) });
        seen[wire.status === "passed" ? "passed" : "blocked"]++;
      }
      // This engine stops with an error on a period without a date. The published schema says what is wrong, and where.
      if (experiment === "GF-M43") {
        const { input } = cases[0]!, project = input.project as { periods: Input[] }, periods = project.periods.map(({ startDate, ...rest }, index) => index === 1 ? rest : { startDate, ...rest });
        const wrong = await (await run({ ...input, project: { ...project, periods } })).json();
        expect(wrong).toMatchObject({ result: { wire: { status: "failed", reason: "valuation_input_invalid" } }, receipt: null });
        expect(refusedPlace(wrong.result.limitations)).toBe("project.periods.1.startDate");
      }
      // A result that stops for missing funds or terms is kept, and never reads as passed.
      if (member.blocked) {
        const { wire, output } = await outputOf(await run(member.blocked.input(cases))), { reason } = member.blocked;
        expect(wire).toMatchObject({ status: member.stops ?? "blocked", reason });
        expect(output).toMatchObject(member.experiment === "GF-M30" ? { priceSensitivity: [{ computationStatus: reason }] }
          : member.experiment === "GF-M33" ? { fundingStatus: reason } : member.experiment === "GF-M61" ? { signalStatus: "suspended", spread: null } : member.experiment === "GF-M75" ? { computationStatus: "infeasible", reason } : { computationStatus: reason });
      }
      expect(await (await run(cases[0]!.input, true)).json()).toMatchObject({ result: { wire: { status: "blocked", reason: "UNSUPPORTED_CAPABILITY" } }, receipt: null });
      return seen;
    }
    // Literal titles: ci/run.py's POSTGRES_LIVE_CASES names them.
    it("GF-M29 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[0]!)).toEqual({ passed: 4, blocked: 1, refused: 2 });
    }, 120_000);
    it("GF-M30 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[1]!)).toEqual({ passed: 4, blocked: 0, refused: 3 });
    }, 120_000);
    it("GF-M42 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[2]!)).toEqual({ passed: 5, blocked: 0, refused: 2 });
    }, 120_000);
    it("GF-M43 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[3]!)).toEqual({ passed: 4, blocked: 1, refused: 2 });
    }, 120_000);
    it("GF-M45 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[4]!)).toEqual({ passed: 5, blocked: 0, refused: 2 });
    }, 120_000);
    it("GF-M46 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[5]!)).toEqual({ passed: 3, blocked: 2, refused: 2 });
    }, 120_000);
    it("GF-M47 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[6]!)).toEqual({ passed: 4, blocked: 0, refused: 2 });
    }, 120_000);
    it("GF-M28 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[7]!)).toEqual({ passed: 3, blocked: 2, refused: 2 });
    }, 120_000);
    it("GF-M49 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[8]!)).toEqual({ passed: 4, blocked: 0, refused: 2 });
    }, 120_000);
    it("GF-M83 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[9]!)).toEqual({ passed: 5, blocked: 1, refused: 1 });
    }, 120_000);
    it("GF-M90 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[10]!)).toEqual({ passed: 10, blocked: 6, refused: 3 });
    }, 120_000);
    it("GF-M21 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[11]!)).toEqual({ passed: 4, blocked: 2, refused: 3 });
    }, 120_000);
    it("GF-M22 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[12]!)).toEqual({ passed: 6, blocked: 1, refused: 1 });
    }, 120_000);
    it("GF-M23 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[13]!)).toEqual({ passed: 4, blocked: 1, refused: 2 });
    }, 120_000);
    it("GF-M61 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[14]!)).toEqual({ passed: 8, blocked: 3, refused: 1 });
    }, 120_000);
    it("GF-M65 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[15]!)).toEqual({ passed: 2, blocked: 0, refused: 0 });
    }, 120_000);
    it("GF-M86 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[16]!)).toEqual({ passed: 8, blocked: 5, refused: 1 });
    }, 120_000);
    it("GF-M89 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[17]!)).toEqual({ passed: 15, blocked: 17, refused: 0 });
    }, 120_000);
    it("GF-M36 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[18]!)).toEqual({ passed: 4, blocked: 0, refused: 3 });
    }, 120_000);
    it("GF-M35 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[19]!)).toEqual({ passed: 6, blocked: 0, refused: 2 });
    }, 120_000);
    it("GF-M34 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[20]!)).toEqual({ passed: 5, blocked: 0, refused: 3 });
    }, 120_000);
    it("GF-M37 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[21]!)).toEqual({ passed: 5, blocked: 0, refused: 2 });
    }, 120_000);
    it("GF-M41 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[22]!)).toEqual({ passed: 5, blocked: 0, refused: 2 });
    }, 120_000);
    it("GF-M33 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[23]!)).toEqual({ passed: 4, blocked: 0, refused: 3 });
    }, 120_000);
    it("GF-M40 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[24]!)).toEqual({ passed: 5, blocked: 0, refused: 2 });
    }, 120_000);
    it("GF-M02 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[25]!)).toEqual({ passed: 8, blocked: 2, refused: 0 });
    }, 120_000);
    it("GF-M70 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[26]!)).toEqual({ passed: 5, blocked: 5, refused: 0 });
    }, 120_000);
    it("GF-M07 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[27]!)).toEqual({ passed: 4, blocked: 5, refused: 1 });
    }, 120_000);
    it("GF-M60 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[28]!)).toEqual({ passed: 5, blocked: 1, refused: 1 });
    }, 120_000);
    it("GF-M75 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[29]!)).toEqual({ passed: 8, blocked: 5, refused: 2 });
    }, 120_000);
    it("GF-M73 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[30]!)).toEqual({ passed: 12, blocked: 1, refused: 2 });
    }, 120_000);
    it("GF-M58 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[31]!)).toEqual({ passed: 14, blocked: 1, refused: 2 });
    }, 120_000);
    it("GF-M57 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[32]!)).toEqual({ passed: 9, blocked: 1, refused: 2 });
    }, 120_000);
    it("GF-M50 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[33]!)).toEqual({ passed: 11, blocked: 1, refused: 2 });
    }, 120_000);
    it("GF-M08 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[34]!)).toEqual({ passed: 6, blocked: 1, refused: 3 });
    }, 120_000);
    it("GF-M04 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[35]!)).toEqual({ passed: 9, blocked: 1, refused: 4 });
    }, 120_000);
    it("GF-M53 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[36]!)).toEqual({ passed: 12, blocked: 1, refused: 3 });
    }, 120_000);
    it("GF-M55 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[37]!)).toEqual({ passed: 13, blocked: 1, refused: 3 });
    }, 120_000);
    it("GF-M14 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[38]!)).toEqual({ passed: 12, blocked: 2, refused: 2 });
    }, 120_000);
    it("GF-M09 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[39]!)).toEqual({ passed: 17, blocked: 1, refused: 2 });
    }, 120_000);
    it("GF-M13 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[40]!)).toEqual({ passed: 14, blocked: 9, refused: 2 });
    }, 120_000);
    it("GF-M03 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[41]!)).toEqual({ passed: 22, blocked: 3, refused: 2 });
    }, 120_000);
    it("GF-M05 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[42]!)).toEqual({ passed: 19, blocked: 2, refused: 4 });
    }, 120_000);
    it("GF-M54 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[43]!)).toEqual({ passed: 5, blocked: 3, refused: 2 });
    }, 120_000);
    it("GF-M52 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[44]!)).toEqual({ passed: 8, blocked: 1, refused: 2 });
    }, 120_000);
    it("GF-M67 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[45]!)).toEqual({ passed: 12, blocked: 1, refused: 2 });
    }, 120_000);
    it("GF-M69 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[46]!)).toEqual({ passed: 12, blocked: 2, refused: 1 });
    }, 120_000);
    it("GF-M44 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[47]!)).toEqual({ passed: 8, blocked: 4, refused: 4 });
    }, 120_000);
    it("GF-M62 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[48]!)).toEqual({ passed: 13, blocked: 3, refused: 3 });
    }, 120_000);
    it("GF-M63 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[49]!)).toEqual({ passed: 14, blocked: 1, refused: 9 });
    }, 120_000);
    it("GF-M77 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[50]!)).toEqual({ passed: 10, blocked: 2, refused: 3 });
    }, 120_000);
    it("GF-M24 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[51]!)).toEqual({ passed: 11, blocked: 1, refused: 7 });
    }, 120_000);
    it("GF-M66 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[52]!)).toEqual({ passed: 10, blocked: 1, refused: 5 });
    }, 120_000);
    it("GF-M18 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[53]!)).toEqual({ passed: 17, blocked: 2, refused: 3 });
    }, 120_000);
    it("GF-M17 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[54]!)).toEqual({ passed: 18, blocked: 2, refused: 4 });
    }, 120_000);
    it("GF-M88 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[55]!)).toEqual({ passed: 8, blocked: 1, refused: 5 });
    }, 120_000);
    it("GF-M92 returns its recorded study's results", async () => {
      expect(await runStudy(MODELS[56]!)).toEqual({ passed: 11, blocked: 6, refused: 3 });
    }, 120_000);
  });
}
