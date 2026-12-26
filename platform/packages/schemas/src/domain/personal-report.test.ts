import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CreateReportRequest, EraseRunRequest, NewReportVersionRequest, REPORT_CONTENT_IDS, REPORT_ERRORS, REPORT_EXPORT_LABELS, REPORT_EXPORT_METHOD_AND_LIMITS,
  REPORT_EXPORT_SCHEMA, REPORT_OMISSIONS, REPORT_VERSION_LIMIT, REQUIRED_REPORT_CONTENT_IDS, ReportContents, ReportExport, ReportId, ReportList, ReportVersionView,
  RunErasure, SELF_CHECK_IDS, SelfCheckRequest, displayReportId, reportContents,
} from "./personal-report";
import { PERSONAL_ENGINE, PERSONAL_ERRORS } from "./personal-workspace";

// Invented figures and ids. No real person, no real company.
const RUN = "00000000-0000-4000-8000-000000000001", REPORT = "00000000-0000-4000-8000-000000000003";
const create = { source: { runId: "RUN-0001", version: 1 }, contents: ["answer", "inputs", "limits"], audience: "only_you" };
const view = { displayId: "RPT-0001", version: 1, recordId: REPORT, state: "private_draft", audience: "only_you", dataClass: "synthetic", review: "not_independently_reviewed",
  source: { runId: "RUN-0001", version: 1, recordId: RUN, resultDigest: "b".repeat(64), erased: false }, contents: ["answer", "inputs", "limits"],
  savedAt: "2026-12-25T10:00:00.000Z", previousVersion: null, selfCheck: null, export: { available: false, reason: "self_check_required" } };
const summary = { horizonMonths: 24, runwayMonths: 22, firstNegativeMonth: 23, firstNegativeLabel: "Nov 2028", closingLabel: "Dec 2028", closingCash: -324_280.4, reconciles: true };
const document = {
  schema: REPORT_EXPORT_SCHEMA, reportKind: "private report", state: "private_draft", audience: "only_you", dataClass: "synthetic", review: "not_independently_reviewed",
  sharing: "unavailable", labels: { ...REPORT_EXPORT_LABELS },
  report: { displayId: "RPT-0001", version: 1, recordId: REPORT, savedAt: "2026-12-25T10:00:00.000Z", previousVersion: null },
  source: { workspace: "My workspace", displayId: "RUN-0001", version: 1, recordId: RUN, engine: PERSONAL_ENGINE, savedAt: "2026-12-25T09:00:00.000Z",
    inputDigest: "a".repeat(64), resultDigest: "b".repeat(64), recalculated: true },
  contents: ["answer", "limits"], omitted: [], answer: summary, methodAndLimits: [...REPORT_EXPORT_METHOD_AND_LIMITS],
  selfCheck: { by: "owner", checkedAt: "2026-12-25T11:00:00.000Z", checks: [...SELF_CHECK_IDS] },
};
const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) => schema.safeParse(value).success;

describe("stored personal report contract", () => {
  it("names a report RPT-0001, in one spelling, like a run", () => {
    expect([displayReportId(1), displayReportId(42), displayReportId(9999), displayReportId(10_000)]).toEqual(["RPT-0001", "RPT-0042", "RPT-9999", "RPT-10000"]);
    for (const id of ["RPT-0001", "RPT-9999", "RPT-10000", "RPT-999999999"]) expect(accepts(ReportId, id), id).toBe(true);
    for (const id of ["RPT-0000", "RPT-1", "RPT-00001", "RPT-1234567890", "RUN-0001", "rpt-0001", "RPT-0001 ", REPORT, ""]) expect(accepts(ReportId, id), id).toBe(false);
    for (const number of [0, -1, 1.5, 1e9, Number.NaN]) expect(() => displayReportId(number), String(number)).toThrow("report_number_out_of_range");
  });

  it("has the same parts and the same owner's checks as the report step of the web app", () => {
    const page = readFileSync(new URL("../../../../apps/web/src/lib/m8/personal-report.ts", import.meta.url), "utf8");
    const ids = (block: string | undefined) => [...(block ?? "").matchAll(/\{ id: "([a-z]+)"/g)].map(match => match[1]);
    expect(ids(/export const CONTENT_CHOICES = \[(.*?)\] as const;/s.exec(page)?.[1])).toEqual([...REPORT_CONTENT_IDS]);
    expect(ids(/export const SELF_CHECKS = \[(.*?)\] as const;/s.exec(page)?.[1])).toEqual([...SELF_CHECK_IDS]);
    const required = [...(/export const CONTENT_CHOICES = \[(.*?)\] as const;/s.exec(page)?.[1] ?? "").matchAll(/\{ id: "([a-z]+)"[^}]*required: true/g)].map(match => match[1]);
    expect(required).toEqual([...REQUIRED_REPORT_CONTENT_IDS]);
  });

  it("stores fixed parts in their fixed order, always with the answer and the limits, and nothing else", () => {
    expect(reportContents([])).toEqual(["answer", "limits"]);
    expect(reportContents(["monthly", "inputs", "a title typed by a person", "monthly"])).toEqual(["answer", "inputs", "monthly", "limits"]);
    for (const list of [["answer", "limits"], ["answer", "inputs", "limits"], ["answer", "inputs", "monthly", "difference", "limits"]]) expect(accepts(ReportContents, list), list.join()).toBe(true);
    for (const list of [[], ["answer"], ["limits", "answer"], ["answer", "answer", "limits"], ["inputs", "limits"], ["answer", "monthly", "inputs", "limits"],
      ["answer", "limits", "note"], ["answer", "Our real third quarter", "limits"], "answer,limits", null])
      expect(accepts(ReportContents, list), JSON.stringify(list)).toBe(false);
  });

  it("accepts a request that names a saved run version and fixed parts, and refuses every other key and every figure", () => {
    expect(CreateReportRequest.parse(create)).toEqual(create);
    expect(accepts(NewReportVersionRequest, { ...create, basedOn: 1 })).toBe(true);
    expect(accepts(CreateReportRequest, { ...create, basedOn: 1 })).toBe(false);
    expect(accepts(NewReportVersionRequest, create)).toBe(false);
    for (const extra of ["title", "note", "name", "email", "figures", "summary", "resultDigest", "runResultDigest", "organizationId", "recipient", "inputs"])
      expect(accepts(CreateReportRequest, { ...create, [extra]: "x" }), extra).toBe(false);
    expect(accepts(CreateReportRequest, { ...create, source: { ...create.source, recordId: RUN } })).toBe(false);
    expect(accepts(CreateReportRequest, { ...create, source: { runId: RUN, version: 1 } })).toBe(false);
    expect(accepts(CreateReportRequest, { ...create, source: { runId: "RUN-0001", version: 0 } })).toBe(false);
    expect(accepts(CreateReportRequest, { ...create, source: { runId: "RUN-0001", version: "1" } })).toBe(false);
    // The first version of a run has no version before it to compare with.
    expect(accepts(CreateReportRequest, { ...create, contents: ["answer", "difference", "limits"] })).toBe(false);
    expect(accepts(CreateReportRequest, { ...create, source: { runId: "RUN-0001", version: 2 }, contents: ["answer", "difference", "limits"] })).toBe(true);
  });

  it("knows one audience: Only you", () => {
    for (const audience of ["project", "organization", "public", "client", "Only you", "", null, undefined, ["only_you"]])
      expect(accepts(CreateReportRequest, { ...create, audience }), String(audience)).toBe(false);
    expect(accepts(ReportVersionView, { ...view, audience: "project" })).toBe(false);
    expect(accepts(ReportExport, { ...document, audience: "project" })).toBe(false);
    expect(accepts(ReportExport, { ...document, sharing: "available" })).toBe(false);
  });

  it("takes the four fixed checks, all of them, in their order, and no comment", () => {
    expect(accepts(SelfCheckRequest, { checks: [...SELF_CHECK_IDS] })).toBe(true);
    for (const checks of [[], ["source", "figures", "synthetic"], ["figures", "source", "synthetic", "unreviewed"], [...SELF_CHECK_IDS, "approved"], ["source", "figures", "synthetic", "reviewed"]])
      expect(accepts(SelfCheckRequest, { checks }), checks.join()).toBe(false);
    expect(accepts(SelfCheckRequest, { checks: [...SELF_CHECK_IDS], comment: "looks right" })).toBe(false);
    expect(accepts(SelfCheckRequest, { checks: [...SELF_CHECK_IDS], reviewer: "someone else" })).toBe(false);
  });

  it("erases every version of a run or nothing: the request can choose nothing else", () => {
    const request = { erase: "figures_of_every_version", latestVersion: 2 };
    expect(accepts(EraseRunRequest, request)).toBe(true);
    for (const body of [{}, { erase: "figures_of_every_version" }, { ...request, erase: "figures" }, { ...request, latestVersion: 0 }, { ...request, latestVersion: "2" },
      { ...request, version: 1 }, { ...request, keep: "inputs" }, { ...request, erase: true }, null, "figures_of_every_version"])
      expect(accepts(EraseRunRequest, body), JSON.stringify(body)).toBe(false);
    const erased = { displayId: "RUN-0001", erased: true, versions: [{ version: 1, recordId: RUN, inputDigest: "a".repeat(64), resultDigest: "b".repeat(64), erasedAt: "2026-12-25T12:00:00.000Z" }] };
    expect(RunErasure.parse(erased)).toEqual(erased);
    // What is left holds ids, digests and a time: no input and no result.
    for (const extra of ["inputs", "summary", "closingCash"]) expect(accepts(RunErasure, { ...erased, versions: [{ ...erased.versions[0], [extra]: 1 }] }), extra).toBe(false);
    expect(accepts(RunErasure, { ...erased, versions: [] })).toBe(false);
    expect(accepts(RunErasure, { ...erased, erased: false })).toBe(false);
  });

  it("shows a stored version as a private, synthetic draft that nobody else reviewed, with the reason it cannot be exported", () => {
    expect(ReportVersionView.parse(view)).toEqual(view);
    const checked = { ...view, selfCheck: { checkedAt: "2026-12-25T11:00:00.000Z", checks: [...SELF_CHECK_IDS] }, export: { available: true } };
    expect(ReportVersionView.parse(checked)).toEqual(checked);
    for (const reason of ["run_erased", "run_not_reproduced", "self_check_required"]) expect(accepts(ReportVersionView, { ...view, export: { available: false, reason } }), reason).toBe(true);
    for (const exported of [{ available: false }, { available: false, reason: "not_reviewed" }, { available: true, reason: "self_check_required" }, { available: "yes" }])
      expect(accepts(ReportVersionView, { ...view, export: exported }), JSON.stringify(exported)).toBe(false);
    for (const change of [{ state: "approved" }, { state: "final" }, { review: "reviewed" }, { review: "independently_reviewed" }, { dataClass: "real" }, { version: 2 }, { previousVersion: 1 },
      { title: "Board pack" }, { owner: "google|synthetic-person-a" }, { organizationId: RUN }, { figures: [1] }, { contents: ["answer", "note", "limits"] }])
      expect(accepts(ReportVersionView, { ...view, ...change }), JSON.stringify(change)).toBe(false);
    expect(accepts(ReportVersionView, { ...view, version: 2, previousVersion: 1 })).toBe(true);
    expect(accepts(ReportList, { reports: [view] })).toBe(true);
    expect(accepts(ReportList, { reports: [view], total: 1 })).toBe(false);
    expect(accepts(ReportList, { reports: Array.from({ length: REPORT_VERSION_LIMIT + 1 }, () => view) })).toBe(false);
  });

  it("describes the exported document: three labels that are not a pass, the recalculated source, and the owner's own checks", () => {
    expect(ReportExport.parse(document)).toEqual(document);
    expect(REPORT_EXPORT_LABELS.private).toMatch(/^Private\./);
    expect(REPORT_EXPORT_LABELS.synthetic).toMatch(/^Synthetic data only\./);
    expect(REPORT_EXPORT_LABELS.review).toMatch(/^Not independently reviewed\./);
    const wording = JSON.stringify([REPORT_EXPORT_LABELS, REPORT_EXPORT_METHOD_AND_LIMITS, REPORT_OMISSIONS]);
    expect(wording).not.toMatch(/approved|verified by|signed off|certified|audited|guarantee/i);
    const full = { ...document, contents: ["answer", "inputs", "monthly", "limits"],
      inputs: { "A-01": 5_400_000, "A-02": 180_000, "A-03": 0.04, "A-04": 0.72, "A-05": 400_000, "A-06": 0.01 },
      monthly: Array.from({ length: 24 }, (_, index) => ({ month: index + 1, label: `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][index % 12]} ${2027 + Math.floor(index / 12)}`, cash: 1000 - index })),
      omitted: [{ id: "difference", reason: REPORT_OMISSIONS.no_earlier_version }] };
    expect(ReportExport.parse(full)).toEqual(full);
    for (const change of [{ labels: { ...REPORT_EXPORT_LABELS, review: "Reviewed." } }, { review: "independently_reviewed" }, { dataClass: "real" }, { state: "final" },
      { source: { ...document.source, recalculated: false } }, { selfCheck: { ...document.selfCheck, by: "reviewer" } }, { selfCheck: null }, { note: "free text" }, { title: "Board pack" },
      { monthly: [{ month: 1, label: "Jan 2027", cash: 1 }] }, { omitted: [{ id: "difference", reason: "because" }] }, { preparedBy: "person@example.test" }])
      expect(accepts(ReportExport, { ...document, ...change }), JSON.stringify(change).slice(0, 60)).toBe(false);
  });

  it("gives every new refusal a 409 and reuses no code of the workspace contract", () => {
    expect(REPORT_ERRORS).toEqual({ self_check_required: 409, run_erased: 409, run_not_reproduced: 409, audience_unavailable: 409, unchanged_report: 409, report_limit_reached: 409 });
    expect(Object.keys(REPORT_ERRORS).filter(code => code in PERSONAL_ERRORS)).toEqual([]);
  });
});
