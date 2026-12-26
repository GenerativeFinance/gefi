import { describe, expect, it, vi } from "vitest";
import { approveParagraph, checkField, decideField, explainVariance, exportParagraph, requestScenario, saveParagraph, within, type InputRevision, type Origin, type ReviewEvent } from "./assisted-review.js";
import { assist } from "./inference-gate.js";
import { base, source } from "./assistance-cases.fixture.js";

// All documents and figures are invented.
const INVOICE = "Invoice 17\nDue 2026-03-31\nIssued 03/04/2026\nTotal EUR 1.234,56\nPaid 1,234.50 USD\n";
const model: Origin = { kind: "model", modelId: "@cf/synthetic/model", promptDigest: "a".repeat(64) }, person: Origin = { kind: "person" };
const document = (text = INVOICE, permitted = true) => async () => ({ permitted, text });
const span = (text: string) => ({ start: INVOICE.indexOf(text), end: INVOICE.indexOf(text) + text.length, text });
const due = { field: "due_date", ...span("2026-03-31"), reading: { kind: "date", format: "YYYY-MM-DD", value: "2026-03-31" } };
const issued = { field: "issued", ...span("03/04/2026"), reading: { kind: "date", format: "DD/MM/YYYY", value: "2026-04-03" } };
const total = { field: "total", ...span("EUR 1.234,56"), reading: { kind: "money", currency: "EUR", minorDigits: 2, decimalMark: ",", amountMinor: "123456" } };
const reason = async (work: () => unknown) => { try { await work(); return "ok"; } catch (error) { return (error as { reason?: string }).reason ?? String(error); } };
const log = () => { const events: ReviewEvent[] = []; return { events, record: (event: ReviewEvent) => { events.push(event); } }; };

describe("one field from a document", () => {
  it("reads dates, currencies and amounts from the span itself", async () => {
    expect(await checkField(due, document())).toMatchObject({ value: "2026-03-31", needsConfirmation: false, span: { text: "2026-03-31" } });
    expect(await checkField(total, document())).toMatchObject({ value: "123456", needsConfirmation: false });
    expect(await checkField({ field: "paid", ...span("1,234.50 USD"), reading: { kind: "money", currency: "USD", minorDigits: 2, decimalMark: ".", amountMinor: "123450" } }, document())).toMatchObject({ value: "123450" });
  });
  it("refuses each unsupported proposal with its own reason", async () => {
    const cases: [string, unknown, ReturnType<typeof document>][] = [
      ["access_denied", due, document(INVOICE, false)], ["span_not_in_document", { ...due, start: due.start + 1 }, document()], ["span_not_in_document", due, document("Another document")],
      ["value_not_in_span", { ...due, reading: { ...due.reading, value: "2026-03-30" } }, document()], ["value_not_in_span", { ...total, reading: { ...total.reading, currency: "USD" } }, document()],
      ["value_not_in_span", { ...total, reading: { ...total.reading, amountMinor: "123457" } }, document()], ["value_not_in_span", { ...total, ...span("1.234,56") }, document()],
      ["value_not_in_span", { ...total, reading: { ...total.reading, minorDigits: 1, amountMinor: "12345" } }, document()], ["proposal_invalid", { ...due, confidence: 0.9 }, document()], ["proposal_invalid", {}, document()]];
    for (const [expected, proposal, access] of cases) expect(await reason(() => checkField(proposal, access)), expected).toBe(expected);
  });
  it("keeps the currency and scale of an amount, and asks about a scale the currency does not use", async () => {
    const first: InputRevision = { revision: 1, parent: null, actorId: null, fields: {} };
    const accept = (text: string, currency: string, minorDigits: number, amountMinor: string, confirmed = false) => decideField(first,
      { field: "total", start: 0, end: text.length, text, reading: { kind: "money", currency, minorDigits, decimalMark: ".", amountMinor } }, model, { accept: true, confirmed }, "ana", document(text), log().record);
    expect((await accept("USD 100", "USD", 2, "10000")).fields.total).toMatchObject({ value: "10000", money: { currency: "USD", minorDigits: 2 } });
    expect((await accept("JPY 100", "JPY", 0, "100")).fields.total).toMatchObject({ value: "100", money: { currency: "JPY", minorDigits: 0 } });
    expect(await reason(() => accept("USD 100", "USD", 0, "100"))).toBe("reading_needs_confirmation");
    expect(await reason(() => accept("JPY 100", "JPY", 2, "10000"))).toBe("reading_needs_confirmation");
    expect(await reason(() => accept("QQQ 100", "QQQ", 2, "10000"))).toBe("reading_needs_confirmation");
    expect((await accept("USD 100", "USD", 0, "100", true)).fields.total).toMatchObject({ money: { currency: "USD", minorDigits: 0 } });
  });
  it("makes a new input revision only when a person accepts, and asks about a date with two readings", async () => {
    const first: InputRevision = { revision: 1, parent: null, actorId: null, fields: {} }, { events, record } = log();
    expect(await decideField(first, due, model, { accept: false, confirmed: false }, "ana", document(), record)).toBe(first);
    const second = await decideField(first, due, model, { accept: true, confirmed: false }, "ana", document(), record);
    expect(second).toMatchObject({ revision: 2, parent: 1, actorId: "ana", fields: { due_date: { value: "2026-03-31", origin: model } } });
    expect(first.fields).toEqual({});
    expect(await reason(() => decideField(second, issued, model, { accept: true, confirmed: false }, "ana", document(), record))).toBe("reading_needs_confirmation");
    const third = await decideField(second, issued, person, { accept: true, confirmed: true }, "ana", document(), record);
    expect(Object.keys(third.fields)).toEqual(["due_date", "issued"]);
    expect(await reason(() => decideField(third, due, model, { accept: true, confirmed: true }, "ana", document(INVOICE, false), record))).toBe("access_denied");
    expect(events.map(event => event.outcome)).toEqual(["rejected", "accepted", "accepted"]);
    expect(JSON.stringify(events)).not.toMatch(/2026-03-31|03\/04\/2026|Invoice/);
  });
});

describe("why two runs differ", () => {
  const facts = base()[0]!.payload.facts;
  const moved = facts.map(fact => fact.id === "cash" ? { ...fact, value: "1000000.5" } : fact.id === "minimum" ? { ...fact, unit: "ratio" } : fact);
  const before = { runId: "run-1", receiptId: "receipt-1", source: source("first", facts) }, after = { runId: "run-2", receiptId: "receipt-2", source: source("second", moved) };
  const said = (text: string, ...cites: string[]) => ({ status: "answered", claims: [{ kind: "prose", text, cites: cites.map(row => ({ sourceId: row.split("/")[0], factId: row.split("/")[1] })) }] });

  it("calculates the change exactly and links both runs", () => {
    const result = explainVariance(before, after, null);
    expect(result.runs).toMatchObject({ before: { runId: "run-1", receiptId: "receipt-1" }, after: { runId: "run-2", receiptId: "receipt-2" } });
    expect(result.calculated).toEqual([{ factId: "cash", before: "1250000.00", after: "1000000.5", unit: "USD", change: "-249999.50", reason: null },
      { factId: "losses", before: null, after: null, unit: "percent", change: null, reason: "value_missing" }, { factId: "minimum", before: "4.49", after: "4.49", unit: null, change: null, reason: "not_comparable" }]);
    expect(result.hypothesis).toBeNull();
    expect(() => explainVariance(before, before, null)).toThrow("runs_not_distinct");
  });
  it("keeps a suggested reason apart, untested, and refuses one with an uncited or missing figure", () => {
    const raw = said("Cash moved from {{first/cash}} to {{second/cash}}, perhaps because a customer paid late.", "first/cash", "second/cash");
    const result = explainVariance(before, after, { raw, origin: model });
    expect(result.hypothesis).toMatchObject({ status: "suggested", tested: false, origin: model });
    expect(result.calculated).toEqual(explainVariance(before, after, null).calculated);
    expect(explainVariance(before, after, { raw: said("Cash fell by 20% to {{second/cash}}.", "second/cash"), origin: model }).hypothesis).toEqual({ status: "refused", reason: "uncited_figure" });
    expect(explainVariance(before, after, { raw: said("See {{third/cash}}.", "third/cash"), origin: model }).hypothesis).toEqual({ status: "refused", reason: "citation_not_found" });
    expect(explainVariance(before, after, { raw: { status: "abstained", reason: "evidence_missing" }, origin: model }).hypothesis).toEqual({ status: "abstained", reason: "evidence_missing" });
  });
  it("sends a suggested scenario through the ordinary run request, inputs only", async () => {
    const { events, record } = log(), submit = vi.fn(async () => { throw new Error("cost_estimate_required"); });
    const change = { inputId: "delay_days", value: "30" };
    await expect(requestScenario({ changes: [change] }, model, ["delay_days"], "ana", submit, record)).rejects.toThrow("cost_estimate_required");
    expect(submit).toHaveBeenCalledWith({ delay_days: "30" });
    for (const [bad, expected] of [[{ changes: [change], result: "1000" }, "scenario_invalid"], [{ changes: [{ ...change, inputId: "tax" }] }, "input_not_permitted"], [{ changes: [change, change] }, "input_not_permitted"]] as const)
      expect(await reason(() => requestScenario(bad, model, ["delay_days"], "ana", submit, record))).toBe(expected);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
  });
});

describe("one report paragraph", () => {
  const paragraph = { text: "Cash was {{bank/cash}} at the end of the period.", cites: [{ sourceId: "bank", factId: "cash" }] };
  const approved = async () => base();
  const changed = async () => { const [bank] = base(); return [{ ...bank!, fingerprint: "rev2-bank", payload: { ...bank!.payload, facts: bank!.payload.facts.map(fact => fact.id === "cash" ? { ...fact, value: "1.00" } : fact) } }]; };
  const revoked = async () => [];
  const conflicting = async () => [...base(), source("other", base()[0]!.payload.facts.map(fact => fact.id === "cash" ? { ...fact, value: "9.00" } : fact))];

  it("needs a second reviewer for a release and shows drafts as drafts", async () => {
    const { events, record } = log(), draft = await saveParagraph(null, paragraph, model, "ana", approved, record);
    expect(await exportParagraph(draft, "draft", "ana", approved, record)).toMatchObject({ text: "Cash was 1250000.00 USD at the end of the period.", watermark: "DRAFT" });
    expect(await reason(() => exportParagraph(draft, "release", "ana", approved, record))).toBe("second_reviewer_required");
    expect(await reason(() => approveParagraph(draft, 1, "ana", approved, record))).toBe("second_reviewer_required");
    const ready = await approveParagraph(draft, 1, "ben", approved, record);
    expect(await exportParagraph(ready, "release", "ana", approved, record)).toMatchObject({ watermark: null, evidence: { bank: "rev1-bank" } });
    // An edit removes the approval, and an earlier editor can never be the second reviewer.
    const edited = await saveParagraph(ready, { ...paragraph, text: "Closing cash was {{bank/cash}}." }, person, "cho", approved, record);
    expect(edited).toMatchObject({ revision: 2, approval: null, editors: ["ana", "cho"] });
    expect(await reason(() => exportParagraph(edited, "release", "ana", approved, record))).toBe("second_reviewer_required");
    expect(await reason(() => approveParagraph(edited, 2, "ana", approved, record))).toBe("second_reviewer_required");
    expect(await reason(() => approveParagraph(edited, 1, "ben", approved, record))).toBe("revision_changed");
    expect(JSON.stringify(events)).not.toMatch(/1250000|Closing cash|Cash was/);
  });
  it("stops at save, approval and export when a reference is missing, changed or contradicted", async () => {
    const { record } = log(), draft = await saveParagraph(null, paragraph, model, "ana", approved, record), ready = await approveParagraph(draft, 1, "ben", approved, record);
    for (const [now, expected] of [[changed, "source_changed"], [revoked, "citation_not_found"], [conflicting, "sources_conflict"]] as const) {
      expect(await reason(() => approveParagraph(draft, 1, "ben", now, record)), expected).toBe(expected);
      for (const purpose of ["draft", "release"] as const) expect(await reason(() => exportParagraph(ready, purpose, "ana", now, record)), expected).toBe(expected);
    }
    expect(await reason(() => saveParagraph(null, paragraph, model, "ana", revoked, record))).toBe("citation_not_found");
    expect(await reason(() => saveParagraph(null, paragraph, model, "ana", conflicting, record))).toBe("sources_conflict");
    expect(await reason(() => saveParagraph(null, { ...paragraph, text: "Cash was 5 and {{bank/cash}}." }, person, "ana", approved, record))).toBe("uncited_figure");
    // Saving again binds the paragraph to the new figure and needs a new approval.
    const again = await saveParagraph(ready, paragraph, person, "ana", changed, record);
    expect(await exportParagraph(again, "draft", "ana", changed, record)).toMatchObject({ text: "Cash was 1.00 USD at the end of the period." });
    expect(await reason(() => exportParagraph(again, "release", "ana", changed, record))).toBe("second_reviewer_required");
  });
});

describe("without a model", () => {
  it("a late answer fails, a part of an answer is refused, and the manual path finishes", async () => {
    await expect(within(5, () => new Promise(() => {}))()).rejects.toThrow("inference_timed_out");
    expect(await within(1000, async (value: number) => value + 1)(1)).toBe(2);
    const sources = base(), first = { runId: "a", receiptId: "a", source: sources[0]! }, second = { runId: "b", receiptId: "b", source: source("later", sources[0]!.payload.facts) };
    expect(explainVariance(first, second, { raw: '{"status":"answered","claims":[{"kind":"pro', origin: model }).hypothesis).toEqual({ status: "refused", reason: "answer_shape_not_permitted" });
    const refused = await assist({ operation: "draft_paragraph", input: { sourceIds: ["bank"], section: "cash" }, projectId: "p", dataClass: "synthetic", jurisdiction: "CH", estimatedCostMicros: 1 },
      { release: () => ({ enabled: false, reason: "case_missing" }), access: vi.fn(), retrieve: vi.fn(), infer: vi.fn(), record: () => {}, now: () => new Date("2026-12-23T00:00:00Z") });
    expect(refused).toMatchObject({ status: "blocked", reason: "no_approval", manualPath: "available" });
    const { events, record } = log(), approved = async () => sources, text = { text: "Cash was {{bank/cash}}.", cites: [{ sourceId: "bank", factId: "cash" }] };
    const draft = await approveParagraph(await saveParagraph(null, text, person, "ana", approved, record), 1, "ben", approved, record);
    expect(await exportParagraph(draft, "release", "ana", approved, record)).toMatchObject({ watermark: null });
    expect(events.every(event => event.origin.kind === "person")).toBe(true);
  });
});
