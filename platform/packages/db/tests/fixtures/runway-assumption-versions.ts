import { z } from "zod";
import type { createProvisionedDatasetRepository } from "../../../../apps/api/src/project-admission.js";
import { bytesDigest, canonical, digest, type Scope } from "../../../schemas/src/domain/common.js";
import { SnapshotBody, type DataPolicy, type Dataset, type Snapshot } from "../../../schemas/src/domain/datasets.js";
import fixture from "./runway-assumption-versions.json" with { type: "json" };

export { fixture };
export const assumptionModelId = "e4380000-0000-4000-8000-000000000004";
export const selectionTime = new Date("2026-01-01T12:00:00Z");
const domainVersion = "gefi.domain.v1" as const;
const runwayDates = z.object({ sourceObservedOn: z.iso.date(), cash: z.object({ startDate: z.iso.date() }) });
type DatasetRepository = ReturnType<typeof createProvisionedDatasetRepository>;
type Decision = Awaited<ReturnType<DatasetRepository["admitUse"]>>;
type RunwayInput = { cash: { startDate: string }; sourceObservedOn: string; funding: { id: string; date: string; amountMinor: string }[] };

const inputDigest = (input: unknown) => bytesDigest(new TextEncoder().encode(canonical(input)));

export async function buildAssumptionVersions(scope: Scope, base: RunwayInput) {
  if (base.sourceObservedOn !== fixture.sourceObservedOn || base.cash.startDate !== fixture.forecastStart ||
      base.funding.length !== 1 || base.funding[0].date !== fixture.original.fundingDate) {
    throw new Error("runway_assumption_fixture_anchor_changed");
  }
  const dataset: Dataset = {
    schemaVersion: domainVersion, id: fixture.datasetId, providerId: fixture.providerId, scope,
    name: "Synthetic dated runway assumptions", storageBoundary: "tenant",
    fields: [{ name: "runwayInput", type: "string", unit: "canonical_worker_input_json" }],
  };
  const policy: DataPolicy = {
    schemaVersion: domainVersion, id: "runway-assumption-policy", datasetId: dataset.id, providerId: dataset.providerId, scope,
    version: 1, validFrom: "2025-12-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z", retentionUntil: "2099-01-01T00:00:00Z",
    revoked: false, permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact"], existingArtifactAction: "require_review",
  };
  const schemaDigest = await digest("data-schema", dataset.fields);
  const policyDigest = await digest("data-policy", policy);
  const corrected = { ...base, funding: [{ ...base.funding[0], date: fixture.correction.fundingDate }] };
  const versions = [
    { ...fixture.original, input: base, parentSnapshotId: null, correctionReason: null },
    { ...fixture.correction, input: corrected, parentSnapshotId: fixture.original.id, correctionReason: fixture.correction.reason },
  ] as const;
  return {
    dataset, policy,
    versions: await Promise.all(versions.map(async version => {
      const body = SnapshotBody.parse({
        schemaVersion: domainVersion, id: version.id, datasetId: dataset.id, providerId: dataset.providerId, scope,
        schemaDigest, policyDigest, contentDigest: await inputDigest(version.input), asOf: version.availableAt,
        interval: { start: "2025-12-28T00:00:00Z", end: "2025-12-29T00:00:00Z" },
        records: [{ id: fixture.sourceRecordId, eventTime: fixture.sourceObservedOn + "T00:00:00Z",
          availableAt: version.availableAt, vintageId: version.id }],
        parentSnapshotId: version.parentSnapshotId, correctionReason: version.correctionReason,
        quality: [{ checkId: "known-fixture-source", status: "passed", limitation: "Public synthetic source" }],
      });
      return { ...version, body };
    })),
  };
}

/** Test-only selection check. The merged GF-M38 route receives ordinary caller inputs. */
export async function selectRunwayAssumptions(scope: Scope, snapshot: Snapshot, decision: Decision, input: RunwayInput, now: Date) {
  const body = SnapshotBody.parse(snapshot.body);
  const { sourceObservedOn, cash: { startDate } } = runwayDates.parse(input);
  if (decision.status !== "permitted" || decision.boundary !== "tenant" || decision.permittedOutput !== "derived_artifact" ||
      canonical(body.scope) !== canonical(scope) || body.datasetId !== fixture.datasetId || body.providerId !== fixture.providerId) {
    throw new Error("runway_snapshot_use_unavailable");
  }
  const binding = decision.binding;
  if (binding.datasetId !== body.datasetId || binding.snapshotId !== body.id || binding.schemaDigest !== body.schemaDigest ||
      binding.snapshotDigest !== snapshot.snapshotDigest || await digest("dataset-snapshot", body) !== binding.snapshotDigest) {
    throw new Error("runway_snapshot_identity_mismatch");
  }
  if (Date.parse(body.asOf) > now.getTime() || body.asOf.slice(0, 10) > startDate || sourceObservedOn > startDate) {
    throw new Error("runway_snapshot_after_forecast_cutoff");
  }
  if (body.records.length !== 1 || body.records[0].id !== fixture.sourceRecordId ||
      body.records[0].eventTime.slice(0, 10) !== sourceObservedOn) {
    throw new Error("runway_snapshot_observation_date_mismatch");
  }
  const inputSha256 = await inputDigest(input);
  if (inputSha256 !== body.contentDigest) throw new Error("runway_snapshot_input_mismatch");
  return { binding, inputSha256, sourceObservedOn, forecastStart: startDate, snapshotAsOf: body.asOf };
}
