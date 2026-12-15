// Read-only reference readback of the retained GF-M77 export evidence from PR #888
// (#189). It re-reads the committed response bodies and index and checks them with
// exact equality. No retained file is written, rewritten or regenerated here.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const evidence = new URL("../../../../docs/generative/evidence/memo-export-route-2026-12-08/", import.meta.url);
const downloads = new URL("downloads/", evidence);
const read = (url: URL) => readFileSync(url);
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

type IndexEntry = { file: string; status: number; sha256: string; headers: Record<string, string> };
type Fact = {
  citation: { sourceId: string; factId: string; unit: string; currency: string | null };
  runId: string; resultId: string; receiptId: string; artifactDigest: string;
  id: string; metric: string; value: string; unit: string; currency: string | null;
  basis: string; severity: string; qualifiers: string[]; period: { start: string; end: string };
};

const verification = JSON.parse(read(new URL("verification.json", evidence)).toString("utf8"));
const index: IndexEntry[] = JSON.parse(read(new URL("downloads.json", downloads)).toString("utf8"));
const bodies = new Map(index.map((entry) => [entry.file, read(new URL(entry.file, downloads))]));
const json = (file: string) => JSON.parse(bodies.get(file)!.toString("utf8"));

// Fixed observations reconstructed from the capture order of memo-export-route.test.ts
// at source revision 3f44d1a7: each `download` call wrote the next numbered file.
const fixture = {
  tenantId: "memo-export-fixture", projectId: "memo-project", modelId: "00000000-0000-4000-8000-000000000077",
  recipient: "github|1403", reviewer: "github|1402", period: { start: "2026-01-01", end: "2026-03-31" },
};
type Success = { status: 200; artifactStatus: "draft" | "approved"; revisionState: "no_recorded_successor" | "superseded"; cash: string; recipient: string };
type Refusal = { status: 403 | 409 | 503; error: string };
const expected: Record<string, Success | Refusal> = {
  "export-01-200.json": { status: 200, artifactStatus: "draft", revisionState: "no_recorded_successor", cash: "12", recipient: fixture.recipient },
  "export-02-200.json": { status: 200, artifactStatus: "draft", revisionState: "no_recorded_successor", cash: "12", recipient: fixture.recipient },
  "export-03-409.json": { status: 409, error: "approved_revision_required" },
  "export-04-200.json": { status: 200, artifactStatus: "approved", revisionState: "superseded", cash: "12", recipient: fixture.recipient },
  "export-05-200.json": { status: 200, artifactStatus: "draft", revisionState: "no_recorded_successor", cash: "12", recipient: fixture.recipient },
  "export-06-409.json": { status: 409, error: "approved_revision_required" },
  "export-07-409.json": { status: 409, error: "stale_source_citation" },
  "export-08-200.json": { status: 200, artifactStatus: "draft", revisionState: "no_recorded_successor", cash: "14", recipient: fixture.recipient },
  "export-09-403.json": { status: 403, error: "recipient_access_required" },
  "export-10-403.json": { status: 403, error: "membership_required" },
  "export-11-403.json": { status: 403, error: "source_not_authorized" },
  "export-12-403.json": { status: 403, error: "owned_model_required" },
  "export-13-403.json": { status: 403, error: "recipient_access_required" },
  "export-14-403.json": { status: 403, error: "permission_denied" },
  "export-15-200.json": { status: 200, artifactStatus: "draft", revisionState: "no_recorded_successor", cash: "12", recipient: fixture.recipient },
  "export-16-403.json": { status: 403, error: "grounded_record_unavailable" },
  "export-17-503.json": { status: 503, error: "grounding_backend_unavailable" },
  "export-18-200.json": { status: 200, artifactStatus: "draft", revisionState: "no_recorded_successor", cash: "12", recipient: fixture.recipient },
  "export-19-200.json": { status: 200, artifactStatus: "draft", revisionState: "no_recorded_successor", cash: "12", recipient: fixture.reviewer },
  "http-proxy-download-200.json": { status: 200, artifactStatus: "draft", revisionState: "no_recorded_successor", cash: "12", recipient: fixture.recipient },
};
const criticalSources = ["deal_file", "financials", "risk", "template", "valuation"];
const successes = index.filter((entry) => entry.status === 200);
const refusals = index.filter((entry) => entry.status !== 200);

describe("retained memo export evidence index", () => {
  it("lists exactly the expected 20 responses and every retained file", () => {
    expect(index.map((entry) => entry.file)).toEqual(Object.keys(expected));
    expect(index.map((entry) => entry.status)).toEqual(Object.values(expected).map((row) => row.status));
    expect(readdirSync(downloads).sort()).toEqual(["downloads.json", ...Object.keys(expected)].sort());
  });

  it("tallies equal verification.json downloadResponses", () => {
    const count = (status: number) => index.filter((entry) => entry.status === status).length;
    expect({
      captured: index.length, success: count(200), forbidden: count(403), conflict: count(409), unconfiguredBackend: count(503),
      composedHttpProxySha256: sha256(bodies.get("http-proxy-download-200.json")!),
    }).toEqual(verification.downloadResponses);
    expect(verification.downloadResponses).toMatchObject({ captured: 20, success: 9, forbidden: 7, conflict: 3, unconfiguredBackend: 1 });
  });

  it("every artifact listed in verification.json matches its retained bytes", () => {
    const entries = Object.entries(verification.artifacts as Record<string, { sha256: string; bytes: number }>);
    expect(entries.length).toBe(31);
    for (const [path, artifact] of entries) {
      const bytes = read(new URL(path, evidence));
      expect({ path, sha256: sha256(bytes), bytes: bytes.length }).toEqual({ path, ...artifact });
    }
  });
});

describe.each(index)("retained response $file", (entry) => {
  const bytes = bodies.get(entry.file)!;

  it("body SHA-256 equals the index entry", () => {
    expect(sha256(bytes)).toBe(entry.sha256);
  });

  if (entry.status !== 200) {
    it("refusal body is exactly the error code with no attachment or financial content", () => {
      const row = expected[entry.file] as Refusal;
      expect(bytes.toString("utf8")).toBe(JSON.stringify({ error: row.error }));
      expect(entry.headers["content-disposition"]).toBeUndefined();
      expect(entry.headers["x-content-sha256"]).toBeUndefined();
      expect(entry.headers.etag).toBeUndefined();
    });
    return;
  }

  const artifact = json(entry.file);
  const row = expected[entry.file] as Success;
  const facts: Fact[] = artifact.draft.facts;

  it("x-content-sha256, ETag and attachment filename bind these exact bytes and this draft", () => {
    expect(entry.headers["x-content-sha256"]).toBe(sha256(bytes));
    expect(entry.headers.etag).toBe(`"sha256-${sha256(bytes)}"`);
    expect(entry.headers["content-type"]).toBe("application/json; charset=UTF-8");
    expect(entry.headers["x-content-type-options"]).toBe("nosniff");
    expect(entry.headers["content-disposition"]).toBe(`attachment; filename="gefi-document-${artifact.id}-${artifact.digest}.json"`);
  });

  it("keeps review status and watermark separate from the inner draft", () => {
    expect([artifact.status, artifact.watermark]).toEqual(row.artifactStatus === "approved" ? ["approved", "REVIEWED"] : ["draft", "DRAFT"]);
    expect(artifact.draft.watermark).toBe("DRAFT");
    expect(artifact.draft.languageGeneration).toBe("not_run");
    expect(artifact.specific.judgment).toBe("professional_review_required");
    expect(artifact.distribution).toBe("not_performed");
  });

  it("names tenant, project, model and the checked recipient, with an explicit revision state", () => {
    expect(artifact.exportScope).toEqual({ tenantId: fixture.tenantId, projectId: fixture.projectId, modelId: fixture.modelId, recipientSubject: row.recipient });
    expect(artifact.revision.state).toBe(row.revisionState);
    expect(artifact.revision.supersededByDraftIds.length > 0).toBe(row.revisionState === "superseded");
    expect(artifact.period).toEqual(fixture.period);
  });

  it("keeps every critical adverse covenant fact and lists each as a critical risk", () => {
    const critical = facts.filter((fact) => fact.severity === "critical");
    expect(critical.map((fact) => fact.citation.sourceId).sort()).toEqual(criticalSources);
    for (const fact of critical) {
      expect(fact).toMatchObject({ id: "risk", metric: "covenant", value: "1", unit: "breach", currency: null, basis: "historical", qualifiers: ["adverse"] });
      expect(fact.citation).toEqual({ sourceId: fact.citation.sourceId, factId: "risk", unit: "breach", currency: null });
    }
    expect(artifact.specific.criticalRisks.map((risk: { sourceId: string }) => risk.sourceId).sort()).toEqual(criticalSources);
    for (const risk of artifact.specific.criticalRisks) expect(risk).toEqual({ sourceId: risk.sourceId, factId: "risk", severity: "critical", qualifiers: ["adverse"] });
    expect(artifact.specific.approvalBlockedReasons).toEqual([]);
    expect(artifact.specific.reconciliation).toBe("engine_reconciled");
  });

  it("cites the authored source cash figure exactly, as a historical USD value", () => {
    const cash = facts.filter((fact) => fact.metric === "cash");
    expect(cash).toHaveLength(1);
    expect(cash[0]).toMatchObject({ id: "cash", value: row.cash, unit: "USD", currency: "USD", basis: "historical", severity: "normal", qualifiers: [] });
    expect(cash[0].citation).toEqual({ sourceId: "financials", factId: "cash", unit: "USD", currency: "USD" });
  });

  it("binds every fact of one source to one run, result, receipt and artifact digest", () => {
    const bySource = new Map<string, string>();
    for (const fact of facts) {
      const { sourceId } = fact.citation;
      const binding = JSON.stringify([fact.runId, fact.resultId, fact.receiptId, fact.artifactDigest]);
      expect(fact.runId).toBe(`run-${sourceId}`);
      expect(fact.resultId).toBe(`result-${sourceId}-${fact.artifactDigest.slice(0, 16)}`);
      expect(fact.receiptId).toBe(`receipt-${sourceId}-${fact.artifactDigest.slice(0, 16)}`);
      expect(fact.artifactDigest).toMatch(/^[0-9a-f]{64}$/);
      expect(fact.period).toEqual(fixture.period);
      expect(bySource.get(sourceId) ?? binding).toBe(binding);
      bySource.set(sourceId, binding);
    }
  });
});

describe("cross-response lineage", () => {
  const cashDigest = (file: string) => (json(file).draft.facts as Fact[]).find((fact) => fact.metric === "cash")!.artifactDigest;

  it("the approved superseded parent names its child and the child points back without inheriting approval", () => {
    const parent = json("export-04-200.json"), child = json("export-05-200.json");
    expect(parent.revision).toEqual({ parentDraftId: null, supersededByDraftIds: [child.id], state: "superseded" });
    expect(child.revision).toEqual({ parentDraftId: parent.id, supersededByDraftIds: [], state: "no_recorded_successor" });
    expect([child.status, child.watermark]).toEqual(["draft", "DRAFT"]);
    expect(child.digest).not.toBe(parent.digest);
  });

  it("the corrected-source regeneration is a new draft bound to a different financials artifact", () => {
    const corrected = json("export-08-200.json");
    expect(cashDigest("export-08-200.json")).not.toBe(cashDigest("export-04-200.json"));
    for (const file of successes.map((entry) => entry.file).filter((file) => file !== "export-08-200.json")) {
      expect(json(file).id).not.toBe(corrected.id);
      expect(cashDigest(file)).toBe(cashDigest("export-01-200.json"));
    }
  });

  it("one revision exported to two recipients differs only in recipient scope and bytes", () => {
    const first = json("export-18-200.json"), second = json("export-19-200.json");
    expect([first.id, first.digest, first.draft, first.specific, first.revision]).toEqual([second.id, second.digest, second.draft, second.specific, second.revision]);
    expect([first.exportScope.recipientSubject, second.exportScope.recipientSubject]).toEqual([fixture.recipient, fixture.reviewer]);
    expect(sha256(bodies.get("export-18-200.json")!)).not.toBe(sha256(bodies.get("export-19-200.json")!));
  });

  it("no refusal body leaks draft, facts, scope or the cited figure", () => {
    for (const entry of refusals) {
      const text = bodies.get(entry.file)!.toString("utf8");
      for (const leaked of ["draft", "facts", "exportScope", "\"value\"", "recipientSubject"]) expect(text).not.toContain(leaked);
    }
  });
});
