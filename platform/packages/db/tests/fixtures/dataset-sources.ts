import { DataSourceEntry, type SnapshotSourceBinding } from "../../../schemas/src/domain/data-sources.js";
import { loadDataSourceRegister } from "../../../../apps/api/src/data-source-register.js";

/**
 * Test-only register (#1252): the production register plus one repository-owned fixture source that permits every
 * use, so suites about other behaviour keep their policies. Never part of `platform/data-sources/`.
 */
export const TEST_SOURCE_ID = "test-fixture";
export const TEST_SOURCES: ReadonlyMap<string, DataSourceEntry> = new Map([...loadDataSourceRegister(), [TEST_SOURCE_ID, DataSourceEntry.parse({
  schemaVersion: "gefi.data-source.v1", id: TEST_SOURCE_ID, name: "Test-only fictional records", kind: "fixture", providerIds: [],
  terms: { url: null, reference: "packages/db/tests (test-only)", version: "test-fixture-v1", date: "2026-12-14", textSha256: null,
    textSha256Missing: "Repository-authored test data." },
  permittedUses: ["training", "evaluation", "synthetic_release", "derived_artifact", "marketplace_redistribution"],
  permittedOutputs: ["commitment", "aggregate_metrics", "synthetic_records", "derived_artifact", "raw_records"],
  usesBasis: "repository_owned_synthetic", redistribution: true,
  legalReview: { status: "not_reviewed", reference: null, reviewedAt: null },
  decision: { issue: 1257, status: "not_answered", note: "Test-only entry." },
  withdrawnAt: null, committedRecords: [], note: "Test-only." })]]);

/** A complete binding to the test fixture source. */
export function testSource(sha256 = "b".repeat(64)): SnapshotSourceBinding {
  return { sourceId: TEST_SOURCE_ID, termsVersion: "test-fixture-v1",
    retrieval: { retrievedAt: "2000-01-01T00:00:00Z", retrievedBy: "test-fixture", locator: "packages/db/tests", sha256 } };
}
