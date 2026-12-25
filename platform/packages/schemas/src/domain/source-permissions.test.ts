import { describe, expect, it } from "vitest";
import { assessCommitments, decidePermission, issuePermission, recheckPermission, rightsMatrix, sourceOperations,
  type PermissionRequest, type PilotCommitment, type ProviderTerms, type SourceOperation } from "./source-permissions";

const grant = { state: "permitted" as const, roles: ["analyst"], purposes: ["cash-review"], recipients: [], transformations: [] };
const internal: SourceOperation[] = ["ingest", "cache", "store", "compute", "historical_replay", "derived_statistics"];
const terms = (change: Partial<ProviderTerms> = {}): ProviderTerms => ({
  sourceId: "feed-a", sourceVersion: "v1", organizationId: "org-1", revision: 1, recordedAt: "2027-01-01T00:00:00Z",
  effectiveFrom: "2027-01-01T00:00:00Z", effectiveUntil: "2027-07-01T00:00:00Z",
  seller: "private:seller-a", rightsOwner: "private:owner-a", signedTerms: null, basis: "synthetic_fixture",
  territories: ["CA"], requiredNotices: ["Fictional feed A"], gaps: [], reviewOwner: "data-steward",
  grants: Object.fromEntries(internal.map(operation => [operation, grant])), onLapse: "hold", retainEvidenceDigest: true, ...change,
});
const fields: PermissionRequest["fields"] = [
  { name: "payment", sourceId: "feed-a", sourceVersion: "v1" },
  { name: "payment-masked", from: ["payment"], transformation: "mask" },
  { name: "weekly-total", from: ["payment"], transformation: "period_total" },
];
const request = (change: Partial<PermissionRequest> = {}): PermissionRequest => ({
  organizationId: "org-1", projectId: "project-1", subjectId: "user-1", role: "analyst", purpose: "cash-review",
  operation: "compute", territory: "CA", evaluatedAt: "2027-02-01T00:00:00Z", recipientId: null,
  outputs: ["weekly-total"], fields, ...change,
});
const reporting = (change: Partial<PermissionRequest> = {}) => request({ operation: "external_reporting", recipientId: "board-1", ...change });
const reportable = (change: Partial<ProviderTerms> = {}) => terms({ ...change, grants: { ...terms().grants,
  external_reporting: { ...grant, recipients: ["board-1"], transformations: ["period_total"] } } });

describe("separate source rights", () => {
  it("permits internal computation and denies the board copy", () => {
    expect(decidePermission(request(), [terms()])).toMatchObject({ outcome: "permitted", reasons: [], notices: ["Fictional feed A"] });
    expect(decidePermission(reporting(), [terms()]).reasons).toEqual(["permission_unknown:external_reporting"]);
    const denied = terms({ grants: { ...terms().grants, external_reporting: { ...grant, state: "denied" } } });
    expect(decidePermission(reporting(), [denied]).reasons).toEqual(["permission_denied:external_reporting"]);
  });

  it.each(sourceOperations)("never infers %s from every other right", operation => {
    const others = Object.fromEntries(sourceOperations.filter(o => o !== operation).map(o => [o, { ...grant, recipients: ["board-1"], transformations: ["period_total" as const] }]));
    const outbound = operation === "external_reporting" || operation === "redistribution";
    const result = decidePermission(request({ operation, recipientId: outbound ? "board-1" : null }), [terms({ grants: others })]);
    expect(result).toMatchObject({ outcome: "denied", reasons: [`permission_unknown:${operation}`] });
  });

  it.each(["public_url", "committed_file", "code_licence"] as const)("does not read %s as a licence", basis => {
    expect(decidePermission(request(), [terms({ basis })]).reasons).toEqual(["basis_is_not_a_licence"]);
  });

  it("refuses training on public bytes or beside licensed code, even when the record claims the grant", () => {
    const claimed = { ...terms().grants, ai_training: grant };
    const train = (basis: ProviderTerms["basis"]) => decidePermission(request({ operation: "ai_training" }), [terms({ basis, grants: claimed })]);
    expect((["public_url", "committed_file", "code_licence"] as const).map(basis => train(basis).outcome)).toEqual(["denied", "denied", "denied"]);
    expect(train("synthetic_fixture").outcome).toBe("permitted");
    // One unlicensed source in the lineage is enough to stop a mixed training set.
    const mixed = decidePermission(request({ operation: "ai_training", outputs: ["both"], fields: [...fields, { name: "weights", sourceId: "feed-b", sourceVersion: "v1" }, { name: "both", from: ["payment", "weights"], transformation: "identity" }] }),
      [terms({ grants: claimed }), terms({ sourceId: "feed-b", basis: "code_licence", grants: claimed })]);
    expect(mixed.sources.map(s => [s.sourceId, s.reasons])).toEqual([["feed-a", []], ["feed-b", ["basis_is_not_a_licence"]]]);
  });

  it("blocks unresolved ownership and keeps a maintenance gap visible without blocking", () => {
    const gap = (concern: "ownership" | "maintenance") => terms({ gaps: [{ component: "upstream", concern, note: "fictional" }] });
    expect(decidePermission(request(), [gap("ownership")]).reasons).toEqual(["ownership_unresolved"]);
    expect(decidePermission(request(), [gap("maintenance")]).outcome).toBe("permitted");
  });

  it("requires a signed agreement to name its terms and owner", () => {
    expect(decidePermission(request(), [{ ...terms(), basis: "signed_agreement" }]).reasons).toEqual(["terms_invalid"]);
    expect(decidePermission(request(), [terms({ basis: "signed_agreement", signedTerms: "private:terms-1" })]).outcome).toBe("permitted");
  });
});

describe("context", () => {
  it.each([
    [{ organizationId: "org-2" }, "terms_missing"], [{ territory: "US" }, "territory_not_covered"],
    [{ role: "viewer" }, "role_not_covered:compute"], [{ purpose: "marketing" }, "purpose_not_covered:compute"],
    [{ evaluatedAt: "2026-12-31T23:59:59Z" }, "terms_missing"], [{ evaluatedAt: "2027-07-01T00:00:00Z" }, "terms_expired"],
    [{ recipientId: "board-1" }, "recipient_mismatch"], [{ outputs: ["absent"] }, "lineage_unresolved"],
  ] as [Partial<PermissionRequest>, string][])("denies %o", (change, reason) => {
    expect(decidePermission(request(change), [terms()])).toMatchObject({ outcome: "denied", reasons: [reason] });
  });

  it("includes the first instant and excludes the last", () => {
    expect(decidePermission(request({ evaluatedAt: "2027-01-01T00:00:00Z" }), [terms()]).outcome).toBe("permitted");
    expect(decidePermission(request({ evaluatedAt: "2027-06-30T23:59:59.999Z" }), [terms()]).outcome).toBe("permitted");
  });

  it("denies malformed input, conflicting records and an empty register", () => {
    expect(decidePermission({ ...request(), note: "extra" }, [terms()]).reasons).toEqual(["request_invalid"]);
    expect(decidePermission(request(), [{ ...terms(), seller: "Acme Ltd" }]).reasons).toEqual(["terms_invalid"]);
    expect(decidePermission(request(), []).reasons).toEqual(["terms_missing"]);
    expect(decidePermission(request(), [terms(), terms({ territories: ["CA", "US"] })]).reasons).toEqual(["terms_conflict"]);
  });

  it("uses the revision known at the evaluated time", () => {
    const amended = terms({ revision: 2, recordedAt: "2027-03-01T00:00:00Z", grants: {} });
    expect(decidePermission(request(), [amended, terms()]).outcome).toBe("permitted");
    expect(decidePermission(request({ evaluatedAt: "2027-03-01T00:00:00Z" }), [terms(), amended]).reasons).toEqual(["permission_unknown:compute"]);
  });
});

describe("derived fields", () => {
  it("permits one covered aggregate for one named recipient", () => {
    expect(decidePermission(reporting(), [reportable()]).outcome).toBe("permitted");
    expect(decidePermission(reporting({ recipientId: "bank-9" }), [reportable()]).reasons).toEqual(["recipient_not_covered:external_reporting"]);
  });

  it("treats a masked or raw column as redistribution", () => {
    for (const output of ["payment", "payment-masked"]) {
      expect(decidePermission(reporting({ outputs: [output] }), [reportable()]).reasons).toEqual(["permission_unknown:redistribution"]);
      expect(decidePermission(reporting({ outputs: ["weekly-total", output] }), [reportable()]).outcome).toBe("denied");
    }
  });

  it("refuses an aggregate the terms do not cover", () => {
    const other = fields.map(field => field.name === "weekly-total" ? { ...field, transformation: "group_mean" as const } : field) as typeof fields;
    expect(decidePermission(reporting({ fields: other }), [reportable()]).reasons).toEqual(["transformation_not_covered:external_reporting"]);
  });

  it("needs the derived-statistics right as well as the reporting right", () => {
    const { derived_statistics: _omitted, ...grants } = reportable().grants;
    expect(decidePermission(reporting(), [terms({ grants })]).reasons).toEqual(["permission_unknown:derived_statistics"]);
  });

  it("applies the intersection of two sources", () => {
    const mixed: typeof fields = [...fields, { name: "rate", sourceId: "feed-b", sourceVersion: "v1" },
      { name: "converted", from: ["payment", "rate"], transformation: "period_total" }];
    const b = reportable({ sourceId: "feed-b" });
    const ask = reporting({ fields: mixed, outputs: ["converted"] });
    expect(decidePermission(ask, [reportable(), b]).outcome).toBe("permitted");
    const denied = decidePermission(ask, [reportable(), terms({ sourceId: "feed-b", reviewOwner: "rates-owner" })]);
    expect(denied.reasons).toEqual(["permission_unknown:external_reporting"]);
    expect(denied.sources).toEqual([
      { sourceId: "feed-a", sourceVersion: "v1", revision: 1, reasons: [], reviewOwner: "data-steward" },
      { sourceId: "feed-b", sourceVersion: "v1", revision: 1, reasons: ["permission_unknown:external_reporting"], reviewOwner: "rates-owner" },
    ]);
  });

  it("refuses circular and repeated lineage", () => {
    const loop: typeof fields = [{ name: "a", from: ["b"], transformation: "period_total" }, { name: "b", from: ["a"], transformation: "rename" }];
    expect(decidePermission(request({ fields: loop, outputs: ["a"] }), [terms()]).reasons).toEqual(["lineage_unresolved"]);
    expect(decidePermission(request({ fields: [...fields, fields[0]!] }), [terms()]).reasons).toEqual(["lineage_unresolved"]);
  });
});

describe("recheck before delivery", () => {
  it("stops a download after expiry and keeps the decision digest", async () => {
    const issued = await issuePermission(reporting(), [reportable()]);
    expect(recheckPermission(issued, [reportable()], "2027-06-30T00:00:00Z")).toMatchObject({ deliver: true, action: "none", amended: false });
    expect(recheckPermission(issued, [reportable()], "2027-07-01T00:00:00Z")).toMatchObject({
      deliver: false, action: "hold", retainDecisionDigest: issued.decisionDigest, decision: { reasons: ["terms_expired"] } });
  });

  it("applies an amendment recorded after the run started", async () => {
    const issued = await issuePermission(reporting(), [reportable()]);
    const withdrawn = terms({ revision: 2, recordedAt: "2027-02-02T00:00:00Z", onLapse: "delete", retainEvidenceDigest: false });
    expect(recheckPermission(issued, [reportable(), withdrawn], "2027-02-03T00:00:00Z")).toMatchObject({
      deliver: false, amended: true, action: "delete", retainDecisionDigest: null });
    const widened = reportable({ revision: 2, recordedAt: "2027-02-02T00:00:00Z", territories: ["CA", "US"] });
    expect(recheckPermission(issued, [reportable(), widened], "2027-02-03T00:00:00Z")).toMatchObject({ deliver: true, amended: true });
  });

  it("does not revive a refusal, go back in time or accept broken terms", async () => {
    const refusedFirst = await issuePermission(reporting(), [terms()]);
    const later = reportable({ revision: 2, recordedAt: "2027-02-02T00:00:00Z" });
    expect(recheckPermission(refusedFirst, [terms(), later], "2027-02-03T00:00:00Z").deliver).toBe(false);
    const issued = await issuePermission(reporting(), [reportable()]);
    expect(recheckPermission(issued, [reportable()], "2027-01-31T00:00:00Z").decision.reasons).toEqual(["recheck_time_invalid"]);
    expect(recheckPermission(issued, [{}], "2027-02-03T00:00:00Z")).toMatchObject({ deliver: false, action: "hold" });
  });

  it("reads the lapse action from the refused version of a source only", async () => {
    const both: typeof fields = [...fields, { name: "old", sourceId: "feed-a", sourceVersion: "v0" }, { name: "sum", from: ["payment", "old"], transformation: "period_total" }];
    const v0 = terms({ sourceVersion: "v0", onLapse: "delete" });
    const issued = await issuePermission(request({ fields: both, outputs: ["sum"] }), [terms(), v0]);
    const expired = terms({ effectiveUntil: "2027-02-02T00:00:00Z" });
    expect(recheckPermission(issued, [expired, v0], "2027-02-03T00:00:00Z")).toMatchObject({ deliver: false, action: "hold" });
  });

  it("carries no agreement reference in a decision", async () => {
    const text = JSON.stringify(await issuePermission(reporting(), [reportable({ basis: "signed_agreement", signedTerms: "private:terms-1" })]));
    expect(text).not.toContain("private:");
  });
});

describe("procurement evidence", () => {
  it("counts rights without naming a source or agreement", () => {
    const matrix = rightsMatrix([terms(), reportable({ sourceId: "feed-b" })]);
    expect(matrix.compute).toEqual({ permitted: 2, denied: 0, unknown: 0 });
    expect(matrix.external_reporting).toEqual({ permitted: 1, denied: 0, unknown: 1 });
    expect(matrix.ai_training).toEqual({ permitted: 0, denied: 0, unknown: 2 });
    expect(JSON.stringify(matrix)).not.toMatch(/private|feed/);
  });

  const complete: PilotCommitment = { id: "restore", reviewer: "ops-reviewer", dataRole: "processor", subprocessor: "private:sub-1",
    region: "CA", safeguard: "encrypted-backup", recoveryEvidence: "private:restore-1", incidentContact: "private:contact-1",
    exitObligation: "private:exit-1", renewalOn: "2027-06-01", operationalProof: "private:drill-1", gateOwner: "gate-owner" };
  it("flags a promise without operational proof and routes it to the gate owner", () => {
    expect(assessCommitments([complete, { ...complete, id: "sla", operationalProof: null, region: null }], "2027-05-31")).toEqual([
      { id: "restore", status: "supported", open: [], routeTo: null },
      { id: "sla", status: "open", open: ["missing:region", "operational_proof_missing"], routeTo: "gate-owner" }]);
    expect(assessCommitments([complete], "2027-06-01")[0]!.open).toEqual(["renewal_due"]);
    expect(() => assessCommitments([complete, complete], "2027-05-31")).toThrow("commitment_duplicate");
  });
});
