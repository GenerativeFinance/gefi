"""Generate the synthetic institutional report fixtures for #1646 (`--check` to verify).

Every value is synthetic. The published line values below are the author's
figures, written as constants; the generator never calls the oracle's line
methods, so a fixture cannot confirm itself. It only uses the binding helpers
(digests, the declaration, the report core).
"""
from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import report_oracle as o  # noqa: E402

OUT = HERE / "fixtures" / "reports.json"
PERIOD = {"start": "2026-07-01", "end": "2026-09-30"}
CUTOFF = "2026-10-05T00:00:00Z"
LATER_CUTOFF = "2026-10-10T00:00:00Z"
REVISION = "5" * 40  # synthetic source revision registered for this model version

FROZEN = {
    "cash_ledger@2026-08-31-close": {"entity": "synthetic-fund-a", "currency": "USD", "opening_cash_minor": 131000000},
    "cash_ledger@2026-09-30-close": {"entity": "synthetic-fund-a", "currency": "USD", "opening_cash_minor": 120000000},
    "cash_ledger@2026-09-30-restated": {"entity": "synthetic-fund-a", "currency": "USD", "opening_cash_minor": 118000000},
    "flow_forecast@fcst-2026-10-01": {"entity": "synthetic-fund-a", "currency": "USD",
                                      "receipts_minor": [4000000] * 12, "payments_minor": [9500000] + [9000000] * 11},
    "securities_holdings@hold-2026-09-30": {"entity": "synthetic-fund-a", "currency": "USD", "positions": [
        {"id": "synthetic-govt-1", "asset_class": "govt", "market_value_minor": 30000000},
        {"id": "synthetic-equity-1", "asset_class": "equity", "market_value_minor": 21000000},
        {"id": "synthetic-credit-1", "asset_class": "credit", "market_value_minor": 10000000}]},
    "securities_holdings@hold-2026-09-30-corrected": {"entity": "synthetic-fund-a", "currency": "USD", "positions": [
        {"id": "synthetic-govt-1", "asset_class": "govt", "market_value_minor": 30000000},
        {"id": "synthetic-equity-1", "asset_class": "equity", "market_value_minor": 20000000},
        {"id": "synthetic-credit-1", "asset_class": "credit", "market_value_minor": 10000000}]},
}
VINTAGES = {
    "cash_ledger": [
        {"vintage_id": "2026-08-31-close", "as_of": "2026-08-31T23:59:59Z", "available_at": "2026-09-02T00:00:00Z"},
        {"vintage_id": "2026-09-30-close", "as_of": "2026-09-30T23:59:59Z", "available_at": "2026-10-02T00:00:00Z"},
        {"vintage_id": "2026-09-30-restated", "as_of": "2026-09-30T23:59:59Z", "available_at": "2026-10-08T00:00:00Z"}],
    "flow_forecast": [
        {"vintage_id": "fcst-2026-10-01", "as_of": "2026-10-01T00:00:00Z", "available_at": "2026-10-01T12:00:00Z"}],
    "securities_holdings": [
        {"vintage_id": "hold-2026-09-30", "as_of": "2026-09-30T23:59:59Z", "available_at": "2026-10-02T00:00:00Z"},
        {"vintage_id": "hold-2026-09-30-corrected", "as_of": "2026-09-30T23:59:59Z", "available_at": "2026-10-04T09:00:00Z"}],
}
ASSUMPTIONS = {
    "discount-rate-annual": {"1.0.0": "0.06"},
    "haircut-schedule": {"2.1.0": {"govt": "0.02", "equity": "0.25", "credit": "0.10"}},
    "stress-outflow-multiplier": {"1.0.0": "1.30"},
}
CHOSEN_ASSUMPTIONS = {"discount-rate-annual": "1.0.0", "haircut-schedule": "2.1.0", "stress-outflow-multiplier": "1.0.0"}
# Author's published figures (hand-derived; see expected.json).
PUBLISHED = {"net_burn_month1_minor": "5500000", "static_runway_months": "2880/121",
             "pv_net_flows_minor": "-58592173", "stressed_liquidity_coverage": "3468/247"}
PUBLISHED_RESTATED = {**PUBLISHED, "static_runway_months": "2832/121", "stressed_liquidity_coverage": "3428/247"}
EVIDENCE = {"synthetic-ev-recompute-0001": ("independent_recompute", ["net_burn_month1_minor", "static_runway_months", "pv_net_flows_minor"]),
            "synthetic-ev-stress-0001": ("stress_liquidity_check", ["stressed_liquidity_coverage"])}


def input_binding(name: str, vintage_id: str) -> dict:
    v = next(v for v in VINTAGES[name] if v["vintage_id"] == vintage_id)
    return {"name": name, "origin": "synthetic", "vintage_id": vintage_id, "as_of": v["as_of"],
            "available_at": v["available_at"], "sha256": o.digest(FROZEN[f"{name}@{vintage_id}"])}


def evidence_record(evidence_id: str, status: str, report: dict, **stale) -> dict:
    kind, covers = EVIDENCE[evidence_id]
    record = {"evidence_id": evidence_id, "kind": kind, "status": status, "covers": covers,
              "report_input_digest": report["input_digest"], "report_basis_digest": o.basis_digest(report),
              "data_scope": "public_synthetic", **stale}
    return {"record": record, "sha256": o.digest(record)}


def seal(bundle: dict) -> dict:
    """Author recomputes the report digest; the reviewer signs that digest."""
    report = bundle["report"]
    report["report_sha256"] = o.digest(o.report_core(report))
    if isinstance(report.get("governance"), dict) and "reviewed_report_sha256" in report["governance"]:
        report["governance"]["reviewed_report_sha256"] = report["report_sha256"]
    return bundle


def base(vintages=None, cutoff=CUTOFF, published=PUBLISHED) -> dict:
    vintages = {"cash_ledger": "2026-09-30-close", "flow_forecast": "fcst-2026-10-01",
                "securities_holdings": "hold-2026-09-30-corrected", **(vintages or {})}
    inputs = [input_binding(n, v) for n, v in sorted(vintages.items())]
    input_digest = o.input_set_digest(inputs)
    spec = o.declaration()["lines"]
    report = {
        "contract": o.CONTRACT, "report_id": "synthetic-fund-a-liquidity-2026q3", "entity": "synthetic-fund-a",
        "period": dict(PERIOD), "cutoff": cutoff,
        "model": {"model_id": o.MODEL_ID, "declared_version": o.MODEL_VERSION,
                  "declaration_sha256": o.digest(o.declaration()), "source_revision": REVISION},
        "inputs": inputs, "input_digest": input_digest,
        "assumptions": [{"assumption_id": a, "version": v, "value": ASSUMPTIONS[a][v], "sha256": o.digest(ASSUMPTIONS[a][v])}
                        for a, v in sorted(CHOSEN_ASSUMPTIONS.items())],
        "lines": [{"line_id": k, "value": published[k], "inputs": spec[k]["inputs"], "assumptions": spec[k]["assumptions"]}
                  for k in sorted(spec)],
        "governance": {"author": "synthetic-analyst-a", "reviewer": "synthetic-reviewer-b", "decision": "approved",
                       "reviewed_at": cutoff.replace("T00", "T10"), "reviewed_report_sha256": ""},
        "data_scope": "public_synthetic",
    }
    store = {e: evidence_record(e, "passed", report) for e in EVIDENCE}
    report["evidence"] = [{"evidence_id": e, "status": "passed", "sha256": store[e]["sha256"], "covers": EVIDENCE[e][1]}
                          for e in sorted(EVIDENCE)]
    bundle = {
        "contract": o.CONTRACT, "report": report, "frozen_inputs": copy.deepcopy(FROZEN), "vintage_registry": copy.deepcopy(VINTAGES),
        "assumption_registry": {a: {v: {"value": val, "sha256": o.digest(val)} for v, val in vs.items()} for a, vs in ASSUMPTIONS.items()},
        "model_registry": {o.MODEL_ID: {o.MODEL_VERSION: {"declaration_sha256": o.digest(o.declaration()),
                                                          "source_revision": REVISION}}},
        "evidence_store": store,
    }
    return seal(bundle)


def line(bundle, line_id):
    return next(x for x in bundle["report"]["lines"] if x["line_id"] == line_id)


def evidence(bundle, evidence_id):
    return next(x for x in bundle["report"]["evidence"] if x["evidence_id"] == evidence_id)


def assumption(bundle, aid):
    return next(x for x in bundle["report"]["assumptions"] if x["assumption_id"] == aid)


def set_evidence_status(bundle, evidence_id, status, report_status=None):
    rec = evidence_record(evidence_id, status, bundle["report"])
    bundle["evidence_store"][evidence_id] = rec
    item = evidence(bundle, evidence_id)
    item["status"], item["sha256"] = report_status or status, rec["sha256"]


def build() -> list:
    cases = []

    def case(fixture_id, mutate=None, reseal=True, **kw):
        bundle = base(**kw)
        if mutate:
            mutate(bundle)
            if reseal:
                seal(bundle)
        cases.append({"fixture_id": fixture_id, "bundle": bundle})

    def wrong_pv(b):
        line(b, "pv_net_flows_minor")["value"] = "-58592172"  # truncation toward zero instead of half-even

    case("positive-reference")
    case("positive-restated-vintage-later-cutoff", vintages={"cash_ledger": "2026-09-30-restated"},
         cutoff=LATER_CUTOFF, published=PUBLISHED_RESTATED)
    case("line-value-edited-after-sealing", lambda b: line(b, "static_runway_months").__setitem__("value", "24"), reseal=False)
    case("line-value-reviewed-but-not-reproduced", wrong_pv)
    case("restated-values-on-original-vintage", lambda b: line(b, "static_runway_months").__setitem__("value", "2832/121"))
    case("model-version-unknown", lambda b: b["report"]["model"].__setitem__("declared_version", "synthetic-liquidity-report-1.1.0"))
    case("model-declaration-mismatch", lambda b: b["report"]["model"].__setitem__("declaration_sha256", o.digest("other declaration")))
    case("model-unknown", lambda b: b["report"]["model"].__setitem__("model_id", "synthetic-unregistered-model"))
    case("input-payload-drift", lambda b: b["frozen_inputs"]["flow_forecast@fcst-2026-10-01"]["payments_minor"].__setitem__(0, 9400000))
    case("input-frozen-payload-missing", lambda b: b["frozen_inputs"].pop("securities_holdings@hold-2026-09-30-corrected"))
    case("stale-input-vintage", vintages={"cash_ledger": "2026-08-31-close"})
    case("superseded-input-vintage", vintages={"securities_holdings": "hold-2026-09-30"})
    case("input-after-cutoff-look-ahead", vintages={"cash_ledger": "2026-09-30-restated"})
    case("input-vintage-unregistered", lambda b: b["vintage_registry"].__setitem__("flow_forecast", []))
    case("input-vintage-times-rewritten",
         lambda b: next(i for i in b["report"]["inputs"] if i["name"] == "cash_ledger").__setitem__("available_at", "2026-09-29T00:00:00Z"))
    case("input-set-digest-stale", lambda b: b["report"].__setitem__("input_digest", o.digest("previous input set")))
    case("assumption-version-unknown", lambda b: assumption(b, "discount-rate-annual").__setitem__("version", "1.1.0"))

    def silent_change(b):
        a = assumption(b, "discount-rate-annual")
        a["value"], a["sha256"] = "0.05", o.digest("0.05")
    case("assumption-value-changed-silently", silent_change)
    case("assumption-displayed-value-differs", lambda b: assumption(b, "stress-outflow-multiplier").__setitem__("value", "1.10"))
    case("assumption-unattributed", lambda b: b["report"].__setitem__(
        "assumptions", [a for a in b["report"]["assumptions"] if a["assumption_id"] != "haircut-schedule"]))
    case("attribution-mismatch", lambda b: line(b, "pv_net_flows_minor").__setitem__("assumptions", []))
    case("evidence-missing", lambda b: b["report"].__setitem__(
        "evidence", [e for e in b["report"]["evidence"] if e["evidence_id"] != "synthetic-ev-stress-0001"]))
    case("evidence-not-run", lambda b: set_evidence_status(b, "synthetic-ev-stress-0001", "not_run"))
    case("evidence-failed", lambda b: set_evidence_status(b, "synthetic-ev-recompute-0001", "failed"))
    case("evidence-blocked", lambda b: set_evidence_status(b, "synthetic-ev-recompute-0001", "blocked"))
    case("evidence-inconclusive", lambda b: set_evidence_status(b, "synthetic-ev-stress-0001", "inconclusive"))
    case("evidence-status-overstated", lambda b: set_evidence_status(b, "synthetic-ev-stress-0001", "inconclusive", report_status="passed"))
    case("evidence-unresolved", lambda b: b["evidence_store"].pop("synthetic-ev-recompute-0001"))
    case("evidence-status-unknown", lambda b: evidence(b, "synthetic-ev-stress-0001").__setitem__("status", "ok"))

    def old_evidence(b):
        rec = evidence_record("synthetic-ev-recompute-0001", "passed", b["report"], report_input_digest=o.digest("previous input set"))
        b["evidence_store"]["synthetic-ev-recompute-0001"] = rec
        evidence(b, "synthetic-ev-recompute-0001")["sha256"] = rec["sha256"]
    case("evidence-from-previous-inputs", old_evidence)
    case("evidence-record-tampered", lambda b: b["evidence_store"]["synthetic-ev-stress-0001"]["record"].__setitem__("covers", []))
    # Refresh all fixture bindings so these failures test the financial or
    # governance invariant rather than detecting a simple digest mismatch.
    def replace_input(b, name, field, value):
        binding = next(i for i in b["report"]["inputs"] if i["name"] == name)
        payload = b["frozen_inputs"][f"{name}@{binding['vintage_id']}"]
        payload[field] = value
        binding["sha256"] = o.digest(payload)
        b["report"]["input_digest"] = o.input_set_digest(b["report"]["inputs"])
        for evidence_id in EVIDENCE:
            set_evidence_status(b, evidence_id, "passed")

    def evidence_overstates_coverage(b):
        item = evidence(b, "synthetic-ev-recompute-0001")
        item["covers"] = [*item["covers"], "stressed_liquidity_coverage"]
        b["report"]["evidence"] = [item]

    case("model-source-revision-mismatch", lambda b: b["report"]["model"].__setitem__("source_revision", "6" * 40))
    case("forecast-mixed-currency", lambda b: replace_input(b, "flow_forecast", "currency", "EUR"))
    case("forecast-unmatched-period", lambda b: replace_input(b, "flow_forecast", "receipts_minor", [4000000] * 12 + [1]))
    case("evidence-coverage-overstated", evidence_overstates_coverage)
    case("reviewer-missing", lambda b: b["report"]["governance"].__setitem__("reviewer", ""))
    case("self-review", lambda b: b["report"]["governance"].__setitem__("reviewer", "synthetic-analyst-a"))

    def review_of_draft(b):
        seal(b)
        b["report"]["governance"]["reviewed_report_sha256"] = o.digest("earlier draft")
    case("review-not-bound-to-report", review_of_draft, reseal=False)
    case("review-rejected", lambda b: b["report"]["governance"].__setitem__("decision", "changes_requested"))
    case("duplicate-input-binding", lambda b: b["report"]["inputs"].append(copy.deepcopy(b["report"]["inputs"][0])))
    case("cutoff-before-period-end", lambda b: b["report"].__setitem__("cutoff", "2026-09-15T00:00:00Z"))
    # Version 2: the basis of the evidence, the entity, real dates, value domains and the review.
    def rebind(b, aid, value, refresh=True):
        """Register and use a new assumption version; `refresh` also reissues the evidence."""
        b["assumption_registry"][aid]["9.0.0"] = {"value": value, "sha256": o.digest(value)}
        assumption(b, aid).update(version="9.0.0", value=value, sha256=o.digest(value))
        if refresh:
            for evidence_id in EVIDENCE:
                set_evidence_status(b, evidence_id, "passed")

    def evidence_for_old_rate(b):
        rebind(b, "discount-rate-annual", "0", refresh=False)
        line(b, "pv_net_flows_minor")["value"] = "-60500000"  # at 0% the net flows simply add up

    case("evidence-from-previous-assumption", evidence_for_old_rate)
    case("input-from-other-entity", lambda b: replace_input(b, "cash_ledger", "entity", "synthetic-fund-b"))
    case("cutoff-not-a-real-time", lambda b: b["report"].__setitem__("cutoff", "2026-99-99T99:99:99Z"))
    case("cutoff-trailing-newline", lambda b: b["report"].__setitem__("cutoff", CUTOFF + "\n"))
    case("period-not-a-real-date", lambda b: b["report"]["period"].__setitem__("start", "2026-02-31"))
    case("ambiguous-input-vintage", lambda b: b["vintage_registry"]["cash_ledger"].append(
        {**b["vintage_registry"]["cash_ledger"][1], "vintage_id": "2026-09-30-other"}))
    case("discount-rate-below-minus-one", lambda b: rebind(b, "discount-rate-annual", "-12"))
    case("haircut-above-one", lambda b: rebind(b, "haircut-schedule", {"govt": "0.02", "equity": "9", "credit": "0.10"}))
    case("negative-opening-cash", lambda b: replace_input(b, "cash_ledger", "opening_cash_minor", -5500000))
    case("self-review-respelled", lambda b: b["report"]["governance"].__setitem__("reviewer", "synthetic-analyst-a "))
    case("review-before-cutoff", lambda b: b["report"]["governance"].__setitem__("reviewed_at", "1999-01-01T00:00:00Z"))
    case("unsupported-contract", lambda b: b.__setitem__("contract", "gefi.oracle.report-binding.v0"))
    return cases


def render() -> str:
    """One compact case per line: still a single JSON document, and each case diffs as one line."""
    head = json.dumps({"contract": o.CONTRACT, "data_scope": "public_synthetic",
                       "generator": "ci/financial-oracle/reports/build_fixtures.py"}, sort_keys=True)[:-1]
    rows = ",\n".join(json.dumps(c, sort_keys=True, separators=(",", ":")) for c in build())
    return f'{head}, "cases": [\n{rows}\n]}}\n'



if __name__ == "__main__":
    text = render()
    if "--check" in sys.argv:
        if OUT.read_text() != text:
            sys.exit("fixtures/reports.json is not reproduced by build_fixtures.py")
        print("fixtures/reports.json reproduced")
    else:
        OUT.write_text(text)
        print(f"wrote {OUT} ({len(text)} bytes)")
