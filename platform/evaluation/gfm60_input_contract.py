"""GF-M60 (#172): coupon/settlement input contract over the retained, versioned inputs.

#920 checks accrual and calendar boundaries on its own new fixtures. This audit covers the inputs the
repository already retains and versions for `fixed-income-arb-1.0.0`:

* the four owner-reference cases (`tests/reference_studies/fixed-income-arb-2026-12-04-inputs.json`),
  admitted through `ci/financial-owner-reference-admission.mts`;
* the declaration's worked example (`declarations/fixed-income-arb-1.0.0-example.json`);
* the seven #830 paper-stress inputs, rebuilt with that study's own `build_input` (inputs only: the #830
  scorer is not replayed).

For every input it records the declaration's closed JSON-schema verdict, the producer's runtime verdict
(reference and example cases only), and which coupon/settlement conventions the input actually exercises.
It then adds each irregular-stub, issue-date and settlement-calendar field the contract cannot express to
every accepted input and requires refusal by both the schema and the producer, with the input unchanged.
Finally it records, from the declaration and an actual producer output, that the coupon schedule basis
(regular, generated backward from maturity) is not reported in the output: irregular-stub metadata is
unavailable, not defaulted.

Usage (from platform/): PYTHONPATH=evaluation python3 evaluation/gfm60_input_contract.py [--write | --verify]
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import sys
from datetime import date
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

HERE = Path(__file__).resolve().parent
QUANT = HERE.parent / "services" / "quant-engine"
sys.path.insert(0, str(QUANT))

from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.fixed_income_arb import fixed_income_arb, schedule  # noqa: E402

DECLARATION = QUANT / "declarations/fixed-income-arb-1.0.0.json"
EXAMPLE = QUANT / "declarations/fixed-income-arb-1.0.0-example.json"
REFERENCE = QUANT / "tests/reference_studies/fixed-income-arb-2026-12-04-inputs.json"
OBSERVED = QUANT / "tests/reference_studies/fixed-income-arb-2026-12-04-observed.json"
PRODUCER = QUANT / "gefi_quant/fixed_income_arb.py"
OUTPUT = HERE / "results/gfm60-input-contract/report.json"
PINS = {  # accepted bytes this audit binds to; any drift refuses
    "declaration": "f825ae3f5d4a53dc0ab6f5e6ea9073db2123a0987277702b61c0067456b0e1a6",
}
# Metadata an irregular first/last coupon or a settlement calendar would need; none is in the closed contract.
STUB_FIELDS = {
    "bond": {"issueDate": "2025-08-20", "datedDate": "2025-08-20", "firstCouponDate": "2026-08-15",
             "penultimateCouponDate": "2035-08-15", "stubType": "short_first", "endOfMonth": True,
             "businessDayConvention": "following"},
    "top": {"calendarId": "US-GOVT", "settlementLagDays": 1, "settlementCalendar": "US-GOVT",
            "businessDayAdjustment": "following", "adjustedSettlement": "2026-03-03", "exCouponDays": 7},
}


class ContractError(ValueError):
    pass


def require(ok, code):
    if not ok:
        raise ContractError(code)


def sha(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def validator(declaration):
    return Draft202012Validator(declaration["inputSchema"], format_checker=FormatChecker())


def runtime(config):
    before = canonical(config)
    try:
        out = fixed_income_arb(config)
        verdict = {"status": out.get("computationStatus", "computed"), "code": out.get("code")}
    except NumericalError as e:
        verdict, out = {"status": "refused", "code": getattr(e, "code", str(e))}, None
    except Exception as e:  # noqa: BLE001 - recorded, and the tests require none
        verdict, out = {"status": "unexpected", "code": f"{type(e).__name__}: {e}"}, None
    require(canonical(config) == before, "input_mutated")
    return verdict, out


def conventions(config):
    """Which coupon/settlement inputs a schema-valid input exercises."""
    settle = date.fromisoformat(config["settlement"])
    legs = {}
    for leg in ("long", "short"):
        b = config[leg]
        maturity = date.fromisoformat(b["maturity"])
        dates = schedule(maturity, b["frequency"], settle)
        prev = max(d for d in dates if d <= settle)
        legs[leg] = {"dayCount": b["dayCount"], "frequency": b["frequency"],
                     "settlementOnCouponDate": prev == settle,
                     "maturityDay": maturity.day,
                     "previousCoupon": prev.isoformat(),
                     "scheduleBasis": "regular_backward_from_maturity"}
    return {"settlement": config["settlement"], "settlementBasis": "literal_supplied_date", "legs": legs}


def inputs():
    reference = json.loads(REFERENCE.read_text())
    out = [{"source": "owner_reference", "id": c["id"], "input": c["input"]} for c in reference["cases"]]
    out.append({"source": "declaration_example", "id": "worked_example", "input": json.loads(EXAMPLE.read_text())["input"]})
    import fixed_income_paper_stress as stress  # pins #830's protocol, producer, example and reference bytes
    protocol = stress.load_protocol()
    example = json.loads(EXAMPLE.read_text())["input"]
    out += [{"source": "gfm60_paper_stress_830", "id": s["id"], "input": stress.build_input(protocol, example, s)}
            for s in protocol["scenarios"]]
    return out


def mutations(config):
    for field, value in STUB_FIELDS["top"].items():
        yield f"top.{field}", {**config, field: value}
    for leg in ("long", "short"):
        for field, value in STUB_FIELDS["bond"].items():
            yield f"{leg}.{field}", {**config, leg: {**config[leg], field: value}}


def audit():
    declaration_bytes = DECLARATION.read_bytes()
    require(sha(declaration_bytes) == PINS["declaration"], "declaration_digest_mismatch")
    declaration = json.loads(declaration_bytes)
    v = validator(declaration)
    observed = {c["id"]: c["observed"] for c in json.loads(OBSERVED.read_text())["cases"]}
    rows, refusals = [], []
    for item in inputs():
        c = item["input"]
        errors = sorted(e.message for e in v.iter_errors(c))
        row = {"source": item["source"], "id": item["id"], "schemaValid": not errors, "schemaErrors": errors[:3]}
        if item["source"] != "gfm60_paper_stress_830":
            row["runtime"], out = runtime(c)
            if item["source"] == "owner_reference":
                row["matchesRetainedObservation"] = _matches(row["runtime"], observed[item["id"]])
        if not errors:
            row["conventions"] = conventions(c)
            for name, mutated in mutations(c):
                before = canonical(mutated)
                schema_refused = any(True for _ in v.iter_errors(mutated))
                verdict, _ = runtime(mutated)
                refusals.append({"input": f"{item['source']}:{item['id']}", "field": name, "schemaRefused": schema_refused,
                                 "runtime": verdict, "unchanged": canonical(mutated) == before})
        rows.append(row)
    require(all(r["schemaRefused"] and r["unchanged"] and r["runtime"]["status"] in ("refused", "blocked") for r in refusals),
            "unsupported_metadata_accepted")
    probe = next(r for r in rows if r["id"] == "worked_example")
    _, example_out = runtime(json.loads(EXAMPLE.read_text())["input"])
    output_keys = sorted(_keys(example_out))
    declared_output = canonical(declaration["outputSchema"])
    stub_words = ("stub", "issueDate", "firstCoupon", "calendar", "scheduleBasis", "settlementLag")
    supported = sorted({(r["conventions"]["legs"][leg]["dayCount"], r["conventions"]["legs"][leg]["frequency"])
                        for r in rows if r.get("conventions") for leg in ("long", "short")})
    return {
        "scope": "input_contract_audit_of_retained_inputs_not_a_new_study", "issue": 172,
        "producer": {"version": declaration["producer"]["version"] if isinstance(declaration.get("producer"), dict) else None,
                     "sourceSha256": sha(PRODUCER.read_bytes())},
        "declarationSha256": sha(declaration_bytes),
        "inputs": rows,
        "supported": {"dayCountFrequencyPairsExercised": [list(p) for p in supported],
                      "declaredDayCounts": declaration["inputSchema"]["properties"]["long"]["properties"]["dayCount"]["enum"],
                      "declaredFrequencies": declaration["inputSchema"]["properties"]["long"]["properties"]["frequency"]["enum"],
                      "settlement": "literal supplied date; no lag, calendar or business-day adjustment",
                      "schedule": "regular coupon dates generated backward from maturity at the declared frequency"},
        "unexercisedDeclaredConventions": sorted(
            f"{d}/{f}" for d in declaration["inputSchema"]["properties"]["long"]["properties"]["dayCount"]["enum"]
            for f in declaration["inputSchema"]["properties"]["long"]["properties"]["frequency"]["enum"]
            if [d, f] not in [list(p) for p in supported]),
        "unavailable": {"fieldsRefused": sorted({r["field"].split(".", 1)[1] for r in refusals}),
                        "mutations": len(refusals),
                        "schemaRefused": sum(r["schemaRefused"] for r in refusals),
                        "runtimeRefused": sum(r["runtime"]["status"] == "refused" for r in refusals),
                        "runtimeCodes": sorted({r["runtime"]["code"] for r in refusals if r["runtime"]["code"]}),
                        "inputsUnchanged": all(r["unchanged"] for r in refusals),
                        "outputReportsScheduleBasis": any(w in k for k in output_keys for w in stub_words),
                        "declaredOutputMentionsStub": any(w in declared_output for w in stub_words),
                        "meaning": "an irregular first/last coupon, issue or dated date, or settlement calendar cannot be "
                                   "supplied; a bond with an irregular period would be priced on a regular schedule, so "
                                   "such bonds are outside the contract rather than approximated"},
        "probe": probe["id"],
        "refusals": refusals,
    }


def _keys(value, prefix=""):
    if isinstance(value, dict):
        for k, v in value.items():
            yield f"{prefix}{k}"
            yield from _keys(v, f"{prefix}{k}.")
    elif isinstance(value, list):
        for v in value:
            yield from _keys(v, prefix)


def _matches(verdict, observed):
    if verdict["status"] == "refused":
        return verdict["code"] in (observed.get("errorCode"), observed.get("error"), observed.get("code"))
    if verdict["status"] == "blocked":
        return observed.get("computationStatus") == "blocked" and observed.get("code") == verdict["code"]
    return observed.get("computationStatus") == verdict["status"] and "errorCode" not in observed


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args(argv)
    text = json.dumps(audit(), indent=1, sort_keys=True, allow_nan=False) + "\n"
    if args.write:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text(text)
    if args.verify:
        same = OUTPUT.read_text() == text
        print(json.dumps({"verified": same, "sha256": sha(text.encode())}))
        return 0 if same else 1
    print(f"sha256={sha(text.encode())}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
