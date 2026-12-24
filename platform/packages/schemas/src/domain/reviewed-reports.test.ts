import { beforeEach, describe, expect, it } from "vitest";
import { bytesDigest, canonical } from "./common";
import { openReview, recordReview, type ReviewRecord } from "./review-decisions";
import { buildProjection, correctionRecipients, grantCopy, prepareCopy, readCopy, renderPackage, verifyPackage,
  type CopyResult, type DisclosurePolicy, type Figure, type ReportDefinition } from "./reviewed-reports";

const hash = (c: string) => c.repeat(64);
const now = "2027-02-10T00:00:00Z";
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
async function review(runDigest: string, approve = true): Promise<ReviewRecord> {
  const record = await openReview({ administrators: ["admin"], policy: { revision: "p1", approvalsRequired: 1, dissent: "blocks" },
    subject: { runDigest, assumptionsDigest: hash("b"), evidenceDigest: hash("c"), scope: "committee", attachments: [], requiredAttachments: [], preparerIds: ["preparer"], revision: 1 },
    reviewers: [{ grantId: "g1", reviewerId: "reviewer-1", scope: "committee", from: "2027-01-01T00:00:00Z", until: "2027-12-31T00:00:00Z", conflict: null }] });
  return approve ? recordReview(record, { id: "d1", kind: "decide", at: "2027-02-01T00:00:00Z", actorId: "reviewer-1", grantId: "g1", subjectDigest: record.subjectDigest, decision: "approve", rationaleRef: "n1", conditions: [] }).record : record;
}
const withdraw = (record: ReviewRecord) => recordReview(record, { id: "w1", kind: "withdraw_submission", at: "2027-02-09T00:00:00Z", actorId: "preparer" }).record;

const fig = (id: string, minor: string | null, change: Partial<Figure> = {}): Figure => ({ id, label: `Label ${id}`, runDigest: hash("a"), assumptionsDigest: hash("b"),
  sourceField: `field-${id}`, formula: "ledger sum", currency: "USD", minor, omission: null, contributors: 20, components: [], caveats: [], ...change });
const weeks = Array.from({ length: 13 }, (_, i) => fig(`week-${i + 1}`, String(-100_000 - i)));
const quarter = fig("quarter", "-1300078", { label: "13-week net cash", components: weeks.map(w => w.id), caveats: ["Fictional"] });
const payroll = fig("payroll", "-4321987", { label: "RESTRICTED-Avery Example", contributors: 1 });
const vendor = fig("vendor", "-987654", { label: "RESTRICTED-Vendor Example", contributors: 1 });
const figures = [...weeks, quarter, payroll, vendor];
const definition: ReportDefinition = { id: "board-cash", institutionId: "inst-1", entityId: "entity-1", audience: "board", templateRevision: "t1",
  periodFrom: "2027-01-04", periodTo: "2027-04-04", cutoff: "2027-01-31T00:00:00Z", currency: "USD", minorDigits: 2,
  sections: [{ id: "cash", title: "Net cash", figureIds: ["quarter"], showTotal: true }, { id: "detail", title: "Payments", figureIds: ["payroll", "vendor"], showTotal: true }] };
let run: ReviewRecord;
beforeEach(async () => { run = await review(hash("a")); });
const project = (change: Partial<ReportDefinition> = {}, list: Figure[] = figures, reviews = [run]) => buildProjection({ ...definition, ...change }, list, reviews, now);

describe("frozen projection", () => {
  it("carries source, formula, caveats and exact totals", () => {
    const p = project({ sections: [{ id: "weeks", title: "Weeks", figureIds: weeks.map(w => w.id), showTotal: true }, definition.sections[0]!] });
    expect(p).toMatchObject({ label: "REVIEWED", blocked: [] });
    expect(p.sections.map(s => s.total)).toEqual(["-1300078", "-1300078"]);
    expect(p.sections[1]!.rows[0]).toMatchObject({ sourceField: "field-quarter", formula: "ledger sum", runDigest: hash("a"), caveats: ["Fictional"] });
  });

  it("keeps an unreviewed, withdrawn or re-assumed run in draft", async () => {
    expect(project({}, figures, [])).toMatchObject({ label: "DRAFT", blocked: ["run_not_reviewed:payroll", "run_not_reviewed:quarter", "run_not_reviewed:vendor"] });
    expect(project({}, figures, [await review(hash("a"), false)]).blocked).toContain("run_pending:quarter");
    expect(project({}, figures, [withdraw(run)]).blocked).toContain("run_withdrawn:quarter");
    expect(project({}, figures.map(f => f.id === "quarter" ? { ...f, assumptionsDigest: hash("f") } : f)).blocked).toEqual(["assumptions_changed:quarter"]);
  });

  it("shows an omission and refuses a complete-looking total", () => {
    const p = project({}, [...weeks, quarter, payroll, { ...vendor, minor: null, omission: "Statement not received" }]);
    expect(p.sections[1]).toMatchObject({ total: null, totalStatus: "incomplete", rows: [{ figureId: "payroll" }, { omission: "Statement not received" }] });
    const mixed = project({}, [...weeks, quarter, payroll, { ...vendor, currency: "CAD" }]);
    expect(mixed).toMatchObject({ label: "DRAFT", blocked: ["currency_mismatch:vendor"] });
    // CAD 9,876.54 must not appear as a USD amount.
    expect(mixed.sections[1]).toMatchObject({ total: null, totalStatus: "incomplete", rows: [{}, { minor: null, omission: "The source is in CAD" }] });
  });

  it("refuses inconsistent inputs", () => {
    expect(() => project({}, [...weeks, { ...quarter, minor: "-1300079" }, payroll, vendor])).toThrow("component_sum_mismatch");
    expect(() => project({ sections: [{ id: "s", title: "S", figureIds: ["quarter", "week-1"], showTotal: true }] })).toThrow("total_double_counts");
    expect(() => project({ sections: [{ id: "s", title: "S", figureIds: ["absent"], showTotal: true }] })).toThrow("figure_unknown");
    expect(() => project({}, [...figures, vendor])).toThrow("figure_duplicate");
    expect(() => project({}, [...weeks, quarter, payroll, { ...vendor, minor: null }])).toThrow();
  });
});

describe("package", () => {
  it("writes the same figures to both files and neutralizes formulas", async () => {
    const list = [...weeks, quarter, { ...payroll, label: '=HYPERLINK("https://example.invalid","x")' }, { ...vendor, label: " @SUM(A1)", minor: "5" }];
    const { files } = await renderPackage(project({}, list));
    const table = text(files.find(f => f.path === "tables.csv")!.bytes);
    expect(table).toContain('"\'=HYPERLINK(""https://example.invalid"",""x"")",-43219.87,USD');
    expect(table).toContain('"\' @SUM(A1)",0.05,USD');
    expect(table).toContain('"cash",total,"Net cash",-13000.78,USD,"complete"');
    expect(table).toContain('"detail",total,"Payments",-43219.82,USD,"complete"');
  });

  const page = async (p: ReturnType<typeof project>) => text((await renderPackage(p)).files.find(f => f.path === "report.html")!.bytes);
  const count = (html: string, part: string) => html.split(part).length - 1;

  it("writes a page whose tables, notes and bars match the projection", async () => {
    const long = Array.from({ length: 120 }, (_, i) => fig(`item-${i}`, String((i - 60) * 1000 + 1), i === 7 ? { caveats: ["Estimated on 2027-01-30"] } : {}));
    const html = await page(project({ sections: [{ id: "long", title: "Items", figureIds: long.map(f => f.id), showTotal: true }] }, long));
    expect([count(html, '<th scope="row">'), count(html, "<rect "), count(html, "<thead>")]).toEqual([121, 0, 1]);
    // The note is the row right after its own figure.
    expect(html).toContain(`Label item-7</th><td class="n">\u2212529.99</td><td>field-item-7<br>ledger sum</td><td class="run">${hash("a")}</td></tr><tr class="note"><td colspan="4">Estimated on 2027-01-30</td></tr><tr><th scope="row">Label item-8<`);
    expect(html).toContain('Total</th><td class="n">\u2212598.80</td>');
    const charted = async (n: number) => page(project({ sections: [{ id: "few", title: "Items", figureIds: long.slice(0, n).map(f => f.id), showTotal: false }] }, long));
    const bars = await charted(24);
    // The largest amount, -599.99, has the full 300 units; item-23, -369.99, has 184.9.
    expect([count(bars, "<rect "), bars.includes('width="300" height="16" fill="#fff"'), bars.includes('width="184.9" height="16" fill="#fff"'), count(await charted(25), "<rect ")]).toEqual([24, true, true, 0]);
  });

  it("says what is missing and never runs or loads anything", async () => {
    const html = await page(project({}, [...weeks, quarter, { ...payroll, label: '<img src=x onerror="alert(1)">' }, { ...vendor, minor: null, omission: "Statement not received" }]));
    expect(html).toContain("Not reported: Statement not received");
    expect(html).toContain("No total: an amount is missing");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(/<script|<img|<link|https?:/.test(html)).toBe(false);
    const draft = await page(project({}, figures, []));
    expect(draft).toContain("Draft. Do not distribute.");
    expect(draft).toContain("<li>run_not_reviewed:payroll</li>");
  });

  it("notices a page that shows another report, even when its own digest is listed", async () => {
    const original = await renderPackage(project()), other = await renderPackage(project({}, figures.map(f => f.id === "vendor" ? { ...f, minor: "-1" } : f)));
    const files = original.files.map(f => f.path === "report.html" ? other.files.find(x => x.path === "report.html")! : f);
    expect(await verifyPackage(files, { manifestDigest: original.manifestDigest, audience: "board" })).toEqual(["file_changed:report.html"]);
    // Someone who rebuilds the manifest around the swapped page still fails, because the page is drawn again from the projection.
    const manifest = JSON.parse(text(original.files.find(f => f.path === "manifest.json")!.bytes));
    manifest.files.find((f: { path: string }) => f.path === "report.html").sha256 = await bytesDigest(files.find(f => f.path === "report.html")!.bytes);
    const bytes = new TextEncoder().encode(canonical(manifest));
    expect(await verifyPackage(files.map(f => f.path === "manifest.json" ? { path: f.path, bytes } : f), { manifestDigest: await bytesDigest(bytes), audience: "board" })).toEqual(["document_disagrees"]);
  });

  it("reopens intact and names each kind of change", async () => {
    const { files, manifestDigest } = await renderPackage(project());
    const expected = { manifestDigest, audience: "board" };
    expect(await verifyPackage(files, expected)).toEqual([]);
    const edit = (path: string, change: (b: Uint8Array) => Uint8Array) => files.map(f => f.path === path ? { path, bytes: change(f.bytes) } : f);
    const flip = (b: Uint8Array) => { const c = b.slice(); c[40]! ^= 1; return c; };
    expect(await verifyPackage(edit("tables.csv", flip), expected)).toEqual(["file_changed:tables.csv"]);
    expect(await verifyPackage(edit("manifest.json", flip), expected)).toEqual(["manifest_changed"]);
    expect(await verifyPackage(files.filter(f => f.path !== "tables.csv"), expected)).toEqual(["file_missing:tables.csv"]);
    expect(await verifyPackage([...files, { path: "extra.txt", bytes: new Uint8Array() }], expected)).toEqual(["file_unlisted:extra.txt"]);
    expect(await verifyPackage(files, { ...expected, audience: "risk" })).toEqual(["audience_changed"]);
    const other = await renderPackage(project({ templateRevision: "t2" }));
    expect(other.manifestDigest).not.toBe(manifestDigest);
    expect(await verifyPackage(files, expected)).toEqual([]);
  });
});

describe("recipient copies", () => {
  const policy: DisclosurePolicy = { revision: "d1", recipientId: "bank-1", audience: "board", purpose: "credit-review", expiresAt: "2027-03-01T00:00:00Z", allowedFigureIds: ["quarter"], minimumContributors: 5 };
  const prepared = async (change: Partial<DisclosurePolicy> = {}) => {
    const copy = await prepareCopy(project(), figures, { ...policy, ...change }, now);
    if (copy.status !== "prepared") throw new Error(copy.reason);
    return copy;
  };
  type Prepared = Extract<CopyResult, { status: "prepared" }>;

  it("keeps the approved aggregate and leaves no restricted text anywhere", async () => {
    const copy = await prepared({ allowedFigureIds: ["quarter", "payroll"] });
    expect(copy.projection.sections[0]).toMatchObject({ total: "-1300078", withheld: 0 });
    expect(copy.projection.sections[1]).toMatchObject({ rows: [], withheld: 2, total: null, totalStatus: "withheld" });
    const everything = copy.package.files.map(f => f.path + text(f.bytes)).join("\n");
    for (const marker of ["RESTRICTED", "Avery", "4321987", "43219.87", "987654", "5309641", "payroll", "vendor"]) expect(everything).not.toContain(marker);
    expect(text((await renderPackage(project())).files[0]!.bytes)).toContain("RESTRICTED");
  });

  it("refuses values that the shown figures give away", async () => {
    const sections = [{ id: "s", title: "S", figureIds: ["quarter", ...weeks.slice(1).map(w => w.id)], showTotal: false }];
    const all = [...weeks.slice(1).map(w => w.id), "quarter"];
    const attempt = (allowedFigureIds: string[], s = sections, list = figures) => prepareCopy(project({ sections: s }, list), list, { ...policy, allowedFigureIds }, now);
    expect(await attempt(all)).toEqual({ status: "refused", reason: "withheld_value_derivable", figureIds: ["week-1"] });
    const pair = fig("pair", String(-100_000 - 100_001), { components: ["week-1", "week-2"] });
    const list = [...figures, pair];
    const two = [{ id: "s", title: "S", figureIds: ["pair", "week-2"], showTotal: false }];
    expect(await attempt(["pair", "week-2"], two, list)).toEqual({ status: "refused", reason: "withheld_value_derivable", figureIds: ["week-1"] });
    expect((await attempt(["pair"], two, list)).status).toBe("prepared");
  });

  it("shares an entity's own figure without a contributor count, and still withholds one that was not allowed", async () => {
    const own = [...weeks.map(w => ({ ...w, contributors: null })), { ...quarter, contributors: null }, { ...payroll, contributors: null }, vendor];
    const result = await prepareCopy(project({}, own), own, policy, now);
    expect(result).toMatchObject({ status: "prepared", projection: { sections: [{ rows: [{ figureId: "quarter" }] }, { rows: [], withheld: 2 }] } });
    expect(() => project({}, [...weeks, quarter, { ...payroll, contributors: 0 }, vendor])).toThrow();
  });

  it("refuses to call a total the entity's own when any part counts other people", async () => {
    const total = (contributors: number | null) => fig("two-payments", "-5309641", { contributors, components: ["payroll", "vendor"] });
    const only = { sections: [{ id: "x", title: "X", figureIds: ["two-payments"], showTotal: false }] };
    const allow = { ...policy, allowedFigureIds: ["two-payments"] };
    const counted = [...figures, total(2)], mislabelled = [...figures, total(null)], partly = [...weeks, { ...payroll, contributors: null }, vendor, total(null)];
    expect(await prepareCopy(project(only, counted), counted, allow, now)).toMatchObject({ status: "prepared", projection: { sections: [{ rows: [], withheld: 1 }] } });
    for (const list of [mislabelled, partly]) {
      expect(() => project(only, list)).toThrow("own_figure_has_contributors");
      // The copy reads the figures again, so relabelling after the report was built is refused too.
      await expect(prepareCopy(project(only, counted), list, allow, now)).rejects.toThrow("own_figure_has_contributors");
    }
  });

  it("refuses drafts, another audience and an expired policy", async () => {
    const refuse = (source = project(), change: Partial<DisclosurePolicy> = {}) => prepareCopy(source, figures, { ...policy, ...change }, now);
    expect(await refuse(project({}, figures, []))).toEqual({ status: "refused", reason: "source_not_reviewed" });
    expect(await refuse(project(), { audience: "risk" })).toEqual({ status: "refused", reason: "audience_mismatch" });
    expect(await refuse(project(), { expiresAt: now })).toEqual({ status: "refused", reason: "policy_expired" });
  });

  it("needs a separate approval of the exact copy", async () => {
    const copy = await prepared();
    const other: Prepared = await prepared({ recipientId: "bank-2" });
    expect(copy.copyDigest).not.toBe(other.copyDigest);
    const approval = await review(copy.copyDigest);
    expect(grantCopy(copy, approval, "grant-1", now).recipientId).toBe("bank-1");
    expect(() => grantCopy(other, approval, "grant-2", now)).toThrow("copy_not_approved");
    const pending = await review(copy.copyDigest, false);
    expect(() => grantCopy(copy, pending, "grant-1", now)).toThrow("copy_not_approved");
  });

  it("checks every read again and records outcomes without values", async () => {
    const copy = await prepared();
    const copyReview = await review(copy.copyDigest);
    const grant = grantCopy(copy, copyReview, "grant-1", now);
    const current = { copyReview, sourceReviews: [run], sourcePermitted: true };
    const ask = { recipientId: "bank-1", purpose: "credit-review", now };
    const served = readCopy(copy, grant, ask, current);
    expect(served.files).toHaveLength(4);
    const outcomes = [
      readCopy(copy, grant, { ...ask, recipientId: "bank-2" }, current), readCopy(copy, grant, { ...ask, purpose: "marketing" }, current),
      readCopy(copy, grant, { ...ask, now: "2027-03-01T00:00:00Z" }, current), readCopy(copy, { ...grant, revokedAt: now }, ask, current),
      readCopy(copy, { ...grant, supersededAt: now }, ask, current), readCopy(copy, grant, ask, { ...current, sourcePermitted: false }),
      readCopy(copy, grant, ask, { ...current, copyReview: withdraw(copyReview) }), readCopy(copy, grant, ask, { ...current, sourceReviews: [withdraw(run)] }),
      readCopy(await prepared({ recipientId: "bank-2" }), grant, ask, current),
    ];
    expect(outcomes.map(o => o.log.outcome)).toEqual(["recipient_mismatch", "purpose_mismatch", "expired", "revoked", "superseded", "source_not_permitted", "copy_approval_lapsed", "run_approval_lapsed", "copy_mismatch"]);
    expect(outcomes.every(o => o.files === null)).toBe(true);
    expect(served.log).toEqual({ grantId: "grant-1", at: now, outcome: "served" });
    const quiet = { ...grant, grantId: "grant-9", recipientId: "bank-9" };
    expect(correctionRecipients([grant, quiet], [served.log, ...outcomes.map(o => o.log)], copy.copyDigest)).toEqual([{ recipientId: "bank-1", copiesOutsideControl: 1, firstServedAt: now }]);
  });
});
