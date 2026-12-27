import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import raw from "./report-figures-observed.json" with { type: "json" };
import { registerRecordFor } from "./model-register-record.ts";
import { REPORT_FIGURES_SLUG, REPORT_FIGURE_CASES, decodeReportFigures, ratioDecimal, readReportFigures } from "./report-figures-view.ts";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const PLATFORM = new URL("../../../../../", import.meta.url);
const shown = (id) => decodeReportFigures(raw, id).shown;
const figures = (id) => Object.fromEntries(shown(id).rows.map((row) => [row.id, row]));
/** Changes one recorded blob and gives it a matching digest, so only the agreement checks can refuse it. */
function resealed(id, part, change) {
  const copy = structuredClone(raw);
  const record = copy.cases.find((item) => item.id === id)[part];
  const value = JSON.parse(record.json);
  change(value);
  record.json = JSON.stringify(value);
  record.sha256 = sha(record.json);
  return copy;
}
const factOf = (value, metric, name = "") => value.groundingPayload.facts.find((item) => item.metric === metric && item.id.includes(name));

test("the recorded sources and plan are the committed files", () => {
  for (const { path, sha256 } of [...raw.producers, raw.study.inputs, raw.study.observed, raw.plan])
    assert.equal(sha(readFileSync(new URL(path, PLATFORM))), sha256, path);
  assert.equal(raw.producers[0].path, "services/quant-engine/gefi_quant/lp_report_facts.py");
});

test("what the page says about the check agrees with the register record on the same page", () => {
  const record = registerRecordFor(REPORT_FIGURES_SLUG);
  assert.equal(record.loaded, true);
  assert.equal(record.evidence.headline.label, "Synthetic experiment passed");
  assert.deepEqual(record.routedApiVersions, []);
});

test("all six cases read, and the first is shown by default", () => {
  assert.equal(REPORT_FIGURE_CASES.length, 6);
  assert.equal(decodeReportFigures(raw).shown.id, "reference-fund-scope");
  assert.deepEqual(REPORT_FIGURE_CASES.map((item) => shown(item.id).kind), ["computed", "computed", "computed", "computed", "refused", "blocked"]);
});

test("fund figures keep their exact recorded text, labels and rounding", () => {
  const rows = figures("reference-fund-scope");
  assert.equal(Object.keys(rows).length, 15);
  const tvpi = rows["tvpi-fund-net-marks-v1"];
  assert.deepEqual([tvpi.value, tvpi.fees, tvpi.cash], ["0.909091", "Net: after fees and carry", "Both: cash paid out and marked value"]);
  assert.match(tvpi.rounding, /^Rounded to 6 decimal places/);
  assert.deepEqual([rows["paid_in-fund-net-marks-v1"].value, rows["paid_in-fund-net-marks-v1"].unit, rows["paid_in-fund-net-marks-v1"].rounding], ["1.1", "USD", "Exact"]);
  assert.deepEqual([rows["irr-fund-net-marks-v1"].value, rows["irr-fund-net-marks-v1"].unit], ["-0.091147", "a year, as a decimal"]);
});

test("an investor's case still labels the annual rates as fund figures", () => {
  const view = shown("investor-scope");
  assert.equal(view.investorOnly, true);
  assert.deepEqual(view.rows.filter((row) => row.id.startsWith("irr-")).map((row) => row.whose), ["Fund", "Fund"]);
  assert.equal(figures("investor-scope")["paid_in-lp-a-net-marks-v1"].whose, "Investor lp-a");
});

test("a corrected mark that adds up is separate from amounts that do not", () => {
  const corrected = shown("mark-correction");
  assert.deepEqual(corrected.correction, { amount: "-0.05 USD", replaces: "marks-v1", before: "0.85 USD", after: "0.8 USD" });
  assert.equal(corrected.mismatch, null);
  const mismatch = shown("allocation-mismatch");
  assert.equal(mismatch.correction, null);
  assert.deepEqual(mismatch.mismatch, { apart: "0.01 USD", lines: [{ key: "distributed", text: "Paid out: investors add up to 0.21 USD, the fund total is 0.2 USD." }] });
});

test("refused and blocked cases show a reason and no figures", () => {
  for (const [id, reason] of [["unknown-investor-scope", /lp-z is not one of the investors/], ["proof-required-blocked", /full proof of the calculation/]]) {
    assert.match(shown(id).reason, reason);
    assert.equal("rows" in shown(id), false);
  }
});

test("changed amounts, ratios, rates and labels are refused even with a matching digest", () => {
  for (const change of [
    (value) => { factOf(value, "distributed", "net").value = "0.21"; },
    (value) => { factOf(value, "dpi", "net").value = "0.181819"; },
    (value) => { factOf(value, "irr", "net").value = "0.091147"; },
    (value) => { factOf(value, "irr", "gross").value = "0.200604"; },
    (value) => { factOf(value, "paid_in", "gross").qualifiers = ["net"]; },
    (value) => { factOf(value, "paid_in", "gross").currency = "EUR"; },
    (value) => { value.groundingPayload.facts.reverse(); },
    (value) => { value.groundingPayload.facts.pop(); },
    (value) => { value.groundingPayload.period.end = "2026-12-30"; },
    (value) => { value.reconciliationStatus = "failed"; },
    (value) => { value.markSnapshotId = "marks-v2"; },
  ]) assert.throws(() => decodeReportFigures(resealed("reference-fund-scope", "outcome", change)), /do not agree/);
  assert.throws(() => decodeReportFigures(resealed("mark-correction", "outcome", (value) => { value.markCorrectionMinor = "5"; })), /do not agree/);
  assert.throws(() => decodeReportFigures(resealed("allocation-mismatch", "outcome", (value) => { factOf(value, "reconciliation_residual").severity = "normal"; })), /do not agree/);
  assert.throws(() => decodeReportFigures(resealed("unknown-investor-scope", "outcome", (value) => { value.field = "lp-a"; })), /do not agree/);
});

test("the difference is the sum of absolute gaps, so opposite gaps do not cancel", () => {
  // Paid out is 1 over and value still held is 1 under: a signed sum would be 0.
  const both = resealed("allocation-mismatch", "input", (value) => { value.investors[0].residualValueMinor = "47"; });
  const record = both.cases.find((item) => item.id === "allocation-mismatch").outcome;
  const set = (text) => {
    const value = JSON.parse(record.json);
    value.allocationResidualsMinor.residualValue = "-1";
    factOf(value, "reconciliation_residual").value = text;
    record.json = JSON.stringify(value);
    record.sha256 = sha(record.json);
    return both;
  };
  assert.equal(decodeReportFigures(set("0.02"), "allocation-mismatch").shown.mismatch.apart, "0.02 USD");
  for (const wrong of ["0", "0.01"]) assert.throws(() => decodeReportFigures(set(wrong)), /do not agree/);
});

test("an extra or missing field, a changed byte and an unknown address are refused", () => {
  assert.throws(() => decodeReportFigures({ ...raw, note: "x" }));
  assert.throws(() => decodeReportFigures(resealed("reference-fund-scope", "outcome", (value) => { value.approved = true; })));
  assert.throws(() => decodeReportFigures(resealed("reference-fund-scope", "outcome", (value) => { delete value.distribution; })));
  assert.throws(() => decodeReportFigures(resealed("reference-fund-scope", "outcome", (value) => { value.distribution = "performed"; })));
  assert.throws(() => decodeReportFigures(resealed("reference-fund-scope", "input", (value) => { delete value.ratioPlaces; })));
  const altered = structuredClone(raw);
  altered.cases[5].input.json += " ";
  assert.throws(() => decodeReportFigures(altered), /does not match its digest/);
  assert.deepEqual(readReportFigures("nope"), { kind: "unavailable", message: "The address names a report figure case that is not recorded." });
  assert.equal(readReportFigures(["a", "b"]).kind, "unavailable");
});

test("decimal text rounds half to even and drops trailing zeros", () => {
  assert.deepEqual(ratioDecimal(1n, 8n, 2), { text: "0.12", exact: false });
  assert.deepEqual(ratioDecimal(3n, 8n, 2), { text: "0.38", exact: false });
  assert.deepEqual(ratioDecimal(-5n, 100n, 2), { text: "-0.05", exact: true });
  assert.deepEqual(ratioDecimal(7n, 1n, 0), { text: "7", exact: true });
  assert.deepEqual(ratioDecimal(100n, 1n, 0), { text: "100", exact: true });
});
