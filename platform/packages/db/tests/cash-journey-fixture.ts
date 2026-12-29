import { createHash, randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import type { Repository } from "../src/index.js";
import { canonical } from "../../schemas/src/domain/common.js";
import type { CashFlowArtifactV1 } from "../../schemas/src/financial-cash-v1.js";
import type { CashProducer } from "../../../apps/api/src/cash-producer.js";
import { admitCashComponentVersion } from "./cash-version-fixture.js";

const hash = (bytes: string) => createHash("sha256").update(bytes).digest("hex");

/** The three-scenario cash inputs (#423): six months from 10,000.00 USD with a 2,500.00 USD threshold. */
export const scenarioInput = { currency: "USD", minorDigits: 2, startDate: "2026-01-01", horizonMonths: 6,
  openingCashMinor: "1000000", thresholdMinor: "250000", monthlyReceiptsMinor: "120000", monthlyPaymentsMinor: "150000", growthPpm: 0,
  collectionDelayDays: 0, events: [] };
export const scenarioInputs: Record<string, typeof scenarioInput> = {
  base: scenarioInput,
  downside: { ...scenarioInput, monthlyReceiptsMinor: "90000", growthPpm: -50000, collectionDelayDays: 30 },
  upside: { ...scenarioInput, growthPpm: 80000 },
};

/**
 * The financial journey's model (#88, #429): "Burn plan" at version 1 with the three scenarios above, each holding the
 * recorded assumptions its cash input uses. The browser journey (#428) and the PostgreSQL suite seed the same ids.
 */
export const journey = {
  model: "b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1",
  snapshot: "b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3",
  name: "Burn plan",
  scenarios: {
    base: { id: "b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2", name: "Base" },
    downside: { id: "b6b6b6b6-b6b6-4b6b-8b6b-b6b6b6b6b6b6", name: "Downside" },
    upside: { id: "b7b7b7b7-b7b7-4b7b-8b7b-b7b7b7b7b7b7", name: "Upside" },
  },
  /** The assumption the journey edits, and its value after the edit. */
  edit: { scenario: "downside" as const, key: "monthly_payments", before: 150000, after: 250000, source: "Board plan v2" },
};

/** Another institution's copy of the model needs ids of its own. */
export type JourneyIds = Pick<typeof journey, "model" | "snapshot" | "name" | "scenarios">;

/** Assumptions recorded per scenario: the values each scenario's cash input is computed from. */
function assumptionsOf(name: string) {
  const cash = scenarioInputs[name];
  return [
    { key: "monthly_receipts", value: Number(cash.monthlyReceiptsMinor) },
    { key: "monthly_payments", value: Number(cash.monthlyPaymentsMinor) },
    { key: "receipts_growth_ppm", value: cash.growthPpm },
    { key: "collection_delay_days", value: cash.collectionDelayDays },
  ];
}

/**
 * Seed the journey model at version 1, its snapshot and model version, the exact cash component for version 1 in
 * `project`, and an approved cash policy per scenario. Returns the version 1 snapshot digest. Run the cash requests,
 * review and edit through the API afterwards (docs/financial/cash-api.md, "Financial journey").
 */
export async function seedJourneyModel(repository: Repository, sql: Sql,
  producer: CashProducer, target: { organizationId: string; subject: string; projectId: string; createdBy: string }, at: JourneyIds = journey) {
  const { organizationId: org, projectId } = target;
  const createdAt = new Date();
  const names = Object.keys(at.scenarios) as (keyof typeof journey.scenarios)[];
  const scenarios = names.map(name => ({ id: at.scenarios[name].id, modelId: at.model, name: at.scenarios[name].name,
    description: null, createdAt }));
  const assumptions = names.flatMap(name => assumptionsOf(name).map(({ key, value }) => ({ id: randomUUID(), modelId: at.model,
    scenarioId: at.scenarios[name].id, key, value, unit: key.endsWith("_ppm") ? "ppm" : key.endsWith("_days") ? "days" : "currency",
    source: "Board plan v1", confidence: null, effectiveFrom: createdAt })));
  const snapshot = canonical({ schemaVersion: "gefi.financial-export.v1",
    model: { id: at.model, organizationId: org, name: at.name, version: 1, status: "draft" },
    scenarios: scenarios.map(row => ({ ...row, createdAt: createdAt.toISOString() })),
    assumptions: assumptions.map(row => ({ ...row, effectiveFrom: createdAt.toISOString() })), calculations: [] });
  await repository.transaction(org, async state => {
    state.models.push({ id: at.model, organizationId: org, name: at.name, version: 1, status: "draft", contentHash: hash(snapshot),
      createdAt, updatedAt: createdAt });
    state.scenarios.push(...scenarios);
    state.assumptions.push(...assumptions);
    state.artifacts.push({ id: at.snapshot, organizationId: org, modelId: at.model, modelVersion: 1, kind: "version_snapshot",
      content: snapshot, sha256: hash(snapshot), mediaType: "application/json", createdBy: target.createdBy, createdAt });
    state.modelVersions.push({ id: randomUUID(), modelId: at.model, version: 1, contentHash: hash(snapshot),
      artifactUri: `/v1/artifacts/${at.snapshot}`, createdAt });
  });
  await admitJourneyVersion(repository, sql, producer, target, 1, undefined, at);
  return hash(snapshot);
}

/** Admit the exact cash component and approve cash policies for `modelVersion` of the journey model. */
export async function admitJourneyVersion(repository: Repository, sql: Sql,
  producer: CashProducer, target: { organizationId: string; subject: string; projectId: string },
  modelVersion: number, scenarios: (keyof typeof journey.scenarios)[] = ["base", "downside", "upside"], at: JourneyIds = journey) {
  const { organizationId: org, projectId } = target;
  await admitCashComponentVersion(repository, target, producer,
    { projectId, modelId: at.model, modelVersion, sample: scenarioInputs.base });
  for (const name of scenarios) {
    await sql`insert into domain_cash_policies(organization_id,project_id,model_id,scenario_id,model_version,currency,minor_digits,snapshot_ids)
      values (${org},${projectId},${at.model},${at.scenarios[name].id},${modelVersion},'USD',2,ARRAY['snapshot-1'])`;
  }
}
