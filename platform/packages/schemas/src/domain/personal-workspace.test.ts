import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CreateWorkspaceRequest, displayRunId, FirstVisit, monthLabel, NOT_OFFERED_CODES, NOTICE_VERSION, PERSONAL_ENGINE, PERSONAL_ERRORS, PersonalError, RunList, RunSummary, RunVersionView, SaveRunRequest,
  SixInputs, WorkspaceView } from "./personal-workspace";

// The Atlas example from the public calculator. Invented figures.
const inputs = { "A-01": 5_400_000, "A-02": 180_000, "A-03": 0.04, "A-04": 0.72, "A-05": 400_000, "A-06": 0.01 };
const request = { engine: PERSONAL_ENGINE, inputs, dataClass: "synthetic", noticeVersion: NOTICE_VERSION, consent: { copies: "six_inputs", destination: "my_workspace" } };
const summary = { horizonMonths: 24, runwayMonths: 22, firstNegativeMonth: 23, firstNegativeLabel: "Nov 2028", closingLabel: "Dec 2028", closingCash: -324_280.4, reconciles: true };
const run = { displayId: "RUN-0001", version: 1, recordId: "00000000-0000-4000-8000-000000000001", engine: PERSONAL_ENGINE, dataClass: "synthetic", savedAt: "2026-12-25T10:00:00.000Z",
  inputs, summary, inputDigest: "a".repeat(64), resultDigest: "b".repeat(64), previousVersion: null, reproduced: true };
const workspace = { workspaceId: "00000000-0000-4000-8000-000000000002", name: "My workspace", visibility: "only_you", dataClass: "synthetic", noticeVersion: NOTICE_VERSION,
  createdAt: "2026-12-25T09:00:00.000Z" };
const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) => schema.safeParse(value).success;

describe("personal workspace contract", () => {
  it("uses the notice version of the web notice", () => {
    const source = readFileSync(new URL("../../../../apps/web/src/lib/pilot-notice.ts", import.meta.url), "utf8");
    const version = /PILOT_NOTICE = \{[^}]*?version: "([^"]+)"/s.exec(source)?.[1];
    expect(version).toBeDefined();
    expect(NOTICE_VERSION).toBe(version);
    expect(source).toContain('text: "Synthetic data only. Do not enter real company figures."');
  });

  it("accepts the save request, with and without a version it is based on", () => {
    expect(SaveRunRequest.parse(request)).toEqual(request);
    expect(accepts(SaveRunRequest, { ...request, basedOn: { runId: "RUN-0001", version: 1 } })).toBe(true);
    expect(accepts(CreateWorkspaceRequest, { noticeVersion: NOTICE_VERSION })).toBe(true);
  });

  it("refuses any extra key, at every level", () => {
    for (const extra of ["result", "summary", "note", "name", "email", "organizationId", "file"]) expect(accepts(SaveRunRequest, { ...request, [extra]: "x" })).toBe(false);
    expect(accepts(SaveRunRequest, { ...request, inputs: { ...inputs, "A-07": 1 } })).toBe(false);
    expect(accepts(SaveRunRequest, { ...request, inputs: { ...inputs, note: "text" } })).toBe(false);
    expect(accepts(SaveRunRequest, { ...request, consent: { ...request.consent, shareWith: "project" } })).toBe(false);
    expect(accepts(SaveRunRequest, { ...request, basedOn: { runId: "RUN-0001", version: 1, recordId: run.recordId } })).toBe(false);
    expect(accepts(CreateWorkspaceRequest, { noticeVersion: NOTICE_VERSION, name: "Team space" })).toBe(false);
  });

  it("refuses a data class other than synthetic, a wrong notice version, another engine and a missing or different consent", () => {
    for (const dataClass of ["real", "customer", "", null, undefined]) expect(accepts(SaveRunRequest, { ...request, dataClass })).toBe(false);
    for (const noticeVersion of ["pilot-notice-0", "pilot-notice-2", "", undefined]) {
      expect(accepts(SaveRunRequest, { ...request, noticeVersion })).toBe(false);
      expect(accepts(CreateWorkspaceRequest, { noticeVersion })).toBe(false);
    }
    expect(accepts(SaveRunRequest, { ...request, engine: "runway-1.0.0" })).toBe(false);
    expect(accepts(SaveRunRequest, { ...request, consent: undefined })).toBe(false);
    expect(accepts(SaveRunRequest, { ...request, consent: { copies: "six_inputs", destination: "organization_project" } })).toBe(false);
    expect(accepts(SaveRunRequest, { ...request, consent: { copies: "everything", destination: "my_workspace" } })).toBe(false);
    for (const basedOn of [{ runId: "RUN-1", version: 1 }, { runId: run.recordId, version: 1 }, { runId: "RUN-0001", version: 0 }, { runId: "RUN-0001", version: 1.5 }, { runId: "RUN-0001" }])
      expect(accepts(SaveRunRequest, { ...request, basedOn })).toBe(false);
  });

  it("refuses inputs that are not finite numbers inside the calculator's limits", () => {
    expect(accepts(SixInputs, inputs)).toBe(true);
    for (const id of Object.keys(inputs)) {
      for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "1", null, undefined]) expect(accepts(SixInputs, { ...inputs, [id]: value })).toBe(false);
      const { [id as keyof typeof inputs]: _removed, ...missing } = inputs;
      expect(accepts(SixInputs, missing)).toBe(false);
    }
    for (const id of ["A-01", "A-02", "A-05"]) {
      for (const value of [-0.01, 1e12 + 1]) expect(accepts(SixInputs, { ...inputs, [id]: value })).toBe(false);
      for (const value of [0, 1e12]) expect(accepts(SixInputs, { ...inputs, [id]: value })).toBe(true);
    }
    for (const id of ["A-03", "A-06"]) {
      for (const value of [-1, -1.5, 1.0001]) expect(accepts(SixInputs, { ...inputs, [id]: value })).toBe(false);
      for (const value of [-0.99, 0, 1]) expect(accepts(SixInputs, { ...inputs, [id]: value })).toBe(true);
    }
    for (const value of [-0.01, 1.01]) expect(accepts(SixInputs, { ...inputs, "A-04": value })).toBe(false);
    for (const value of [0, 1]) expect(accepts(SixInputs, { ...inputs, "A-04": value })).toBe(true);
    // JSON.parse("-0") is negative zero. One number has one spelling, so it is refused.
    for (const id of Object.keys(inputs)) expect(accepts(SixInputs, { ...inputs, [id]: JSON.parse("-0") })).toBe(false);
  });

  it("gives a run one spelling of its id, and never the public sample's", () => {
    for (const runId of ["RUN-0001", "RUN-0042", "RUN-9999", "RUN-10000", "RUN-999999999"]) expect(accepts(SaveRunRequest, { ...request, basedOn: { runId, version: 1 } })).toBe(true);
    for (const runId of ["RUN-0000", "RUN-00001", "RUN-000000001", "RUN-1000000000", "RUN-001", "run-0001", "RUN-0001 ", "RUN-0001\n"])
      expect(accepts(SaveRunRequest, { ...request, basedOn: { runId, version: 1 } })).toBe(false);
    for (const runNumber of [0, -1, 1.5, Number.NaN, 1_000_000_000]) expect(() => displayRunId(runNumber)).toThrow(RangeError);
    expect(accepts(SaveRunRequest, { ...request, basedOn: { runId: displayRunId(999_999_999), version: 1 } })).toBe(true);
  });

  it("keeps the views strict, so a response cannot carry an organization, a subject or an email", () => {
    expect(RunVersionView.parse(run)).toEqual(run);
    expect(WorkspaceView.parse(workspace)).toEqual(workspace);
    expect(accepts(RunList, { runs: [run] })).toBe(true);
    for (const extra of ["organizationId", "identitySubject", "email", "members"]) {
      expect(accepts(RunVersionView, { ...run, [extra]: "x" })).toBe(false);
      expect(accepts(WorkspaceView, { ...workspace, [extra]: "x" })).toBe(false);
      expect(accepts(RunList, { runs: [run], [extra]: "x" })).toBe(false);
    }
    expect(accepts(WorkspaceView, { ...workspace, visibility: "organization" })).toBe(false);
    expect(accepts(WorkspaceView, { ...workspace, name: "Runway analysis" })).toBe(false);
    expect(accepts(WorkspaceView, { ...workspace, noticeVersion: "pilot-notice-2" })).toBe(true);
    for (const noticeVersion of ["A note typed by a person", "pilot-notice-0", "pilot-notice-1 ", ""]) expect(accepts(WorkspaceView, { ...workspace, noticeVersion })).toBe(false);
    expect(accepts(RunVersionView, { ...run, dataClass: "real" })).toBe(false);
    expect(accepts(RunVersionView, { ...run, inputDigest: "a" })).toBe(false);
  });

  it("ties a version to the one before it, and the runway to the first negative month", () => {
    expect(accepts(RunVersionView, { ...run, version: 2, previousVersion: 1 })).toBe(true);
    expect(accepts(RunVersionView, { ...run, version: 2, previousVersion: null })).toBe(false);
    expect(accepts(RunVersionView, { ...run, version: 1, previousVersion: 1 })).toBe(false);
    expect(accepts(RunVersionView, { ...run, version: 2, previousVersion: 2 })).toBe(false);
    expect(accepts(RunSummary, { ...summary, runwayMonths: null, firstNegativeMonth: null, firstNegativeLabel: null, closingCash: 1_196_313 })).toBe(true);
    expect(accepts(RunSummary, { ...summary, firstNegativeLabel: null })).toBe(false);
    expect(accepts(RunSummary, { ...summary, closingLabel: "A note typed by a person" })).toBe(false);
    expect(accepts(RunSummary, { ...summary, comment: "x" })).toBe(false);
    expect(accepts(RunSummary, { ...summary, runwayMonths: null })).toBe(false);
    expect(accepts(RunSummary, { ...summary, runwayMonths: 23 })).toBe(false);
    expect(accepts(RunSummary, { ...summary, firstNegativeMonth: null })).toBe(false);
    expect(accepts(RunSummary, { ...summary, closingCash: Number.NaN })).toBe(false);
    expect(accepts(RunSummary, { ...summary, horizonMonths: 12 })).toBe(false);
    // A label is the name of its month number and nothing else.
    expect([monthLabel(1), monthLabel(12), monthLabel(13), monthLabel(23), monthLabel(24)]).toEqual(["Jan 2027", "Dec 2027", "Jan 2028", "Nov 2028", "Dec 2028"]);
    expect(accepts(RunSummary, { ...summary, firstNegativeLabel: "Oct 2028" })).toBe(false);
    expect(accepts(RunSummary, { ...summary, closingLabel: "Nov 2028" })).toBe(false);
    expect(accepts(RunSummary, { ...summary, runwayMonths: 0, firstNegativeMonth: 1, firstNegativeLabel: "Jan 2027" })).toBe(true);
    expect(accepts(RunSummary, { ...summary, runwayMonths: 23, firstNegativeMonth: 24, firstNegativeLabel: "Dec 2028" })).toBe(true);
    expect([displayRunId(1), displayRunId(42), displayRunId(12345)]).toEqual(["RUN-0001", "RUN-0042", "RUN-12345"]);
  });

  it("lists every refusal with its status", () => {
    expect(PERSONAL_ERRORS).toEqual({ authenticated_mode_required: 409, personal_workspace_unavailable: 503, personal_store_failed: 503, personal_workspace_not_offered: 403, workspace_limit_reached: 403,
      session_required: 401, session_revoked: 401, not_found: 404, idempotency_conflict: 409, version_conflict: 409, unchanged_inputs: 409, notice_required: 409, run_limit_reached: 409, run_erased: 409, workspace_changed: 409 });
    expect(accepts(PersonalError, { error: "personal_workspace_not_offered" })).toBe(true);
    expect(accepts(PersonalError, { error: "saved" })).toBe(false);
    expect(accepts(PersonalError, { error: "not_found", detail: "RUN-0001" })).toBe(false);
    // Only the answer to a person without a workspace carries more: an opaque mark, never an account number.
    expect(accepts(FirstVisit, { error: "not_found", visitor: "a".repeat(64) })).toBe(true);
    for (const bad of [{ error: "not_found" }, { error: "not_found", visitor: "google|1001" }, { error: "session_required", visitor: "a".repeat(64) }, { error: "not_found", visitor: "a".repeat(64), email: "x" }])
      expect(accepts(FirstVisit, bad)).toBe(false);
    for (const code of NOT_OFFERED_CODES) expect(PERSONAL_ERRORS[code]).not.toBe(401);
    // A failure of one request says nothing about what the deployment offers.
    expect(NOT_OFFERED_CODES).not.toContain("personal_store_failed");
  });
});
