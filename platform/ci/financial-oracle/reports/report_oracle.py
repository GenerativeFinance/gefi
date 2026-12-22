"""Institutional report reproducibility and attribution oracle (#1646, GEFI-INT-08.08).

Contract `gefi.oracle.report-binding.v1`. A report binds every published line to:

- a model id, a declared version and the declaration's digest;
- frozen inputs, each with origin, vintage, as-of, availability time and sha256;
- versioned assumptions, each with a value and a digest;
- evidence items whose status comes from the repository's outcome set
  (`not_run | blocked | failed | passed | inconclusive`, see #1289);
- a review by someone other than the author, bound to the report digest.

`verify_report` recomputes every line exactly from the frozen inputs. It
refuses, with a typed reason, the first binding that does not hold. Missing
or not-passed evidence is a refusal, never a success.

Synthetic data only. The oracle is independent: it imports nothing from the
API, the schemas package or any service. It is not wired to any export path.
Reviewer and author names are fixture strings, not authenticated identities.
"""
from __future__ import annotations

import hashlib
import json
import re
from fractions import Fraction

CONTRACT = "gefi.oracle.report-binding.v1"
RESULT_CONTRACT = "gefi.oracle.report-result.v1"
STATUSES = ("not_run", "blocked", "failed", "passed", "inconclusive")
ORIGINS = ("source_snapshot", "generated", "caller_supplied", "synthetic")
LIMITATIONS = (
    "synthetic_data_only",
    "oracle_not_wired_to_any_export_path",
    "reviewer_and_author_are_fixture_strings_not_authenticated_identities",
    "single_synthetic_model_family",
)
DIGEST = re.compile(r"^[a-f0-9]{64}$")
REVISION = re.compile(r"^[a-f0-9]{40}$")
TIMESTAMP = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$")
DATE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
NAME = re.compile(r"^[a-z0-9][a-z0-9_.-]{0,63}$")
DECIMAL = re.compile(r"^-?[0-9]+(\.[0-9]+)?$")


class Refusal(Exception):
    def __init__(self, reason: str, detail: str = ""):
        super().__init__(reason)
        self.reason, self.detail = reason, detail


def canonical(value) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def digest(value) -> str:
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def render(value: Fraction) -> str:
    return str(value.numerator) if value.denominator == 1 else f"{value.numerator}/{value.denominator}"


def round_half_even(value: Fraction) -> int:
    return round(value)  # Fraction.__round__ rounds ties to even


def report_core(report: dict) -> dict:
    """What the report digest and the review bind: everything except the digest and the review."""
    return {k: v for k, v in report.items() if k not in ("report_sha256", "governance")}


def input_set_digest(inputs: list) -> str:
    return digest(sorted(([i["name"], i["vintage_id"], i["sha256"]] for i in inputs)))


# ---- synthetic model: synthetic-liquidity-report-1.0.0 -------------------------------------------

def _d(text: str) -> Fraction:
    if not isinstance(text, str) or not DECIMAL.match(text):
        raise Refusal("malformed_assumption_value", repr(text))
    return Fraction(text)


def _int(value, where: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise Refusal("malformed_input_payload", where)
    return value


def net_burn_month1(inp, asm):
    f = inp["flow_forecast"]
    return Fraction(_int(f["payments_minor"][0], "payments") - _int(f["receipts_minor"][0], "receipts"))


def static_runway(inp, asm):
    f = inp["flow_forecast"]
    burn = sum(_int(p, "payments") - _int(r, "receipts") for p, r in zip(f["payments_minor"], f["receipts_minor"]))
    if burn <= 0:
        raise Refusal("line_undefined", "static_runway_months:non_positive_burn")
    return Fraction(_int(inp["cash_ledger"]["opening_cash_minor"], "opening") * len(f["payments_minor"]), burn)


def pv_net_flows(inp, asm):
    f = inp["flow_forecast"]
    monthly = _d(asm["discount-rate-annual"]) / 12
    total = Fraction(0)
    for t, (r, p) in enumerate(zip(f["receipts_minor"], f["payments_minor"]), start=1):
        total += Fraction(_int(r, "receipts") - _int(p, "payments")) / (1 + monthly) ** t
    return Fraction(round_half_even(total))


def stressed_coverage(inp, asm):
    haircuts = asm["haircut-schedule"]
    if not isinstance(haircuts, dict):
        raise Refusal("malformed_assumption_value", "haircut-schedule")
    buffer = Fraction(_int(inp["cash_ledger"]["opening_cash_minor"], "opening"))
    for h in inp["securities_holdings"]["positions"]:
        if h.get("asset_class") not in haircuts:
            raise Refusal("assumption_does_not_cover_input", f"haircut-schedule:{h.get('asset_class')}")
        buffer += _int(h["market_value_minor"], "market_value") * (1 - _d(haircuts[h["asset_class"]]))
    outflow = _d(asm["stress-outflow-multiplier"]) * _int(inp["flow_forecast"]["payments_minor"][0], "payments")
    if outflow <= 0:
        raise Refusal("line_undefined", "stressed_liquidity_coverage:non_positive_outflow")
    return buffer / outflow


MODEL_ID = "synthetic-liquidity-report"
MODEL_VERSION = "synthetic-liquidity-report-1.0.0"
LINES = {  # line id -> (method, inputs it reads, assumptions it reads)
    "net_burn_month1_minor": (net_burn_month1, ("flow_forecast",), ()),
    "static_runway_months": (static_runway, ("cash_ledger", "flow_forecast"), ()),
    "pv_net_flows_minor": (pv_net_flows, ("flow_forecast",), ("discount-rate-annual",)),
    "stressed_liquidity_coverage": (stressed_coverage, ("cash_ledger", "flow_forecast", "securities_holdings"),
                                    ("haircut-schedule", "stress-outflow-multiplier")),
}


def declaration() -> dict:
    """The declaration a report binds by digest; the methods are named, and their dependencies are explicit."""
    return {"model_id": MODEL_ID, "declared_version": MODEL_VERSION, "currency": "USD", "minor_digits": 2,
            "lines": {k: {"method": m.__name__, "inputs": list(i), "assumptions": list(a)} for k, (m, i, a) in LINES.items()},
            "rounding": {"pv_net_flows_minor": "half_even_to_minor_unit"}, "rational_lines": "exact n/d"}


IMPLEMENTED = {MODEL_VERSION: LINES}


# ---- verification --------------------------------------------------------------------------------

def _need(obj, keys, reason="malformed_report"):
    if not isinstance(obj, dict) or not all(k in obj for k in keys):
        raise Refusal(reason, ",".join(keys))


def _shape(report: dict) -> None:
    _need(report, ("contract", "report_id", "period", "cutoff", "model", "inputs", "assumptions", "lines",
                   "evidence", "governance", "report_sha256", "input_digest"))
    _need(report["period"], ("start", "end"))
    if not (DATE.match(str(report["period"]["start"])) and DATE.match(str(report["period"]["end"]))
            and report["period"]["start"] <= report["period"]["end"]):
        raise Refusal("malformed_report", "period")
    if not TIMESTAMP.match(str(report["cutoff"])) or report["cutoff"][:10] < report["period"]["end"]:
        raise Refusal("malformed_report", "cutoff")
    _need(report["model"], ("model_id", "declared_version", "declaration_sha256", "source_revision"))
    if not DIGEST.match(str(report["model"]["declaration_sha256"])) or not REVISION.match(str(report["model"]["source_revision"])):
        raise Refusal("malformed_report", "model")
    for key in ("inputs", "assumptions", "lines", "evidence"):
        if not isinstance(report[key], list) or not report[key]:
            raise Refusal("malformed_report", key)
    for i in report["inputs"]:
        _need(i, ("name", "origin", "vintage_id", "as_of", "available_at", "sha256"))
        if i["origin"] not in ORIGINS or not (TIMESTAMP.match(str(i["as_of"])) and TIMESTAMP.match(str(i["available_at"])))\
                or not DIGEST.match(str(i["sha256"])) or not NAME.match(str(i["name"])):
            raise Refusal("malformed_report", f"input:{i.get('name')}")
    for a in report["assumptions"]:
        _need(a, ("assumption_id", "version", "value", "sha256"))
    for line in report["lines"]:
        _need(line, ("line_id", "value", "inputs", "assumptions"))
        if not isinstance(line["value"], str):
            raise Refusal("malformed_report", f"line:{line.get('line_id')}")
    for e in report["evidence"]:
        _need(e, ("evidence_id", "status", "sha256", "covers"))
        if not isinstance(e["covers"], list):
            raise Refusal("malformed_report", f"evidence:{e.get('evidence_id')}")
    if len({i["name"] for i in report["inputs"]}) != len(report["inputs"]):
        raise Refusal("duplicate_binding", "inputs")
    if len({a["assumption_id"] for a in report["assumptions"]}) != len(report["assumptions"]):
        raise Refusal("duplicate_binding", "assumptions")
    if len({line["line_id"] for line in report["lines"]}) != len(report["lines"]):
        raise Refusal("duplicate_binding", "lines")


def _verify(bundle: dict) -> dict:
    if bundle.get("contract") != CONTRACT:
        raise Refusal("unsupported_contract", str(bundle.get("contract")))
    report = bundle.get("report")
    _shape(report)
    if report["contract"] != CONTRACT:
        raise Refusal("unsupported_contract", str(report["contract"]))
    core = report_core(report)
    if report["report_sha256"] != digest(core):
        raise Refusal("report_digest_mismatch")

    # Model revision.
    model, registry = report["model"], bundle["model_registry"]
    versions = registry.get(model["model_id"])
    if versions is None:
        raise Refusal("model_unknown", model["model_id"])
    if model["declared_version"] not in versions:
        raise Refusal("model_version_unknown", model["declared_version"])
    registered = versions[model["declared_version"]]
    if model["declaration_sha256"] != registered["declaration_sha256"]:
        raise Refusal("model_declaration_mismatch", model["declared_version"])
    if model["source_revision"] != registered.get("source_revision"):
        raise Refusal("model_source_revision_mismatch", model["declared_version"])
    if model["declared_version"] not in IMPLEMENTED:
        raise Refusal("model_version_unsupported", model["declared_version"])
    lines_spec = IMPLEMENTED[model["declared_version"]]
    model_declaration = declaration()
    if digest(model_declaration) != registered["declaration_sha256"]:
        raise Refusal("model_declaration_mismatch", "implementation_drift")

    # Inputs: frozen payload, digest, vintage, cutoff and staleness.
    frozen, vintages, cutoff = bundle["frozen_inputs"], bundle["vintage_registry"], report["cutoff"]
    payloads = {}
    for i in sorted(report["inputs"], key=lambda x: x["name"]):
        key = f"{i['name']}@{i['vintage_id']}"
        if key not in frozen:
            raise Refusal("input_missing", key)
        if digest(frozen[key]) != i["sha256"]:
            raise Refusal("input_digest_mismatch", key)
        known = {v["vintage_id"]: v for v in vintages.get(i["name"], [])}
        if i["vintage_id"] not in known:
            raise Refusal("input_vintage_unknown", key)
        if known[i["vintage_id"]]["available_at"] != i["available_at"] or known[i["vintage_id"]]["as_of"] != i["as_of"]:
            raise Refusal("input_vintage_mismatch", key)
        if i["available_at"] > cutoff:
            raise Refusal("input_after_cutoff", f"{key}:{i['available_at']}>{cutoff}")
        if i["as_of"][:10] < report["period"]["end"]:
            raise Refusal("stale_input_vintage", f"{key}:{i['as_of'][:10]}<{report['period']['end']}")
        latest = max((v for v in known.values() if v["available_at"] <= cutoff), key=lambda v: (v["available_at"], v["vintage_id"]))
        if latest["vintage_id"] != i["vintage_id"]:
            raise Refusal("superseded_input_vintage", f"{key}:{latest['vintage_id']}")
        payload = frozen[key]
        if not isinstance(payload, dict):
            raise Refusal("malformed_input_payload", key)
        if payload.get("currency") != model_declaration["currency"]:
            raise Refusal("input_currency_mismatch", key)
        if i["name"] == "flow_forecast":
            receipts, payments = payload.get("receipts_minor"), payload.get("payments_minor")
            if not isinstance(receipts, list) or not isinstance(payments, list) or not receipts or len(receipts) != len(payments):
                raise Refusal("malformed_input_payload", "flow_forecast:periods")
        payloads[i["name"]] = payload
    if report.get("input_digest") != input_set_digest(report["inputs"]):
        raise Refusal("input_set_digest_mismatch")

    # Assumptions: registered version, value and digest agree.
    store, values = bundle["assumption_registry"], {}
    for a in report["assumptions"]:
        ref = f"{a['assumption_id']}@{a['version']}"
        registered_a = store.get(a["assumption_id"], {}).get(a["version"])
        if registered_a is None:
            raise Refusal("assumption_version_unknown", ref)
        if a["sha256"] != digest(a["value"]) or a["sha256"] != registered_a["sha256"] or digest(registered_a["value"]) != registered_a["sha256"]:
            raise Refusal("assumption_digest_mismatch", ref)
        values[a["assumption_id"]] = a["value"]

    # Attribution: each line names exactly what its declared method reads, and nothing is unbound.
    reported = {line["line_id"]: line for line in report["lines"]}
    if set(reported) != set(lines_spec):
        raise Refusal("line_set_mismatch", ",".join(sorted(set(reported) ^ set(lines_spec))))
    for line_id, (_method, needs_inputs, needs_assumptions) in sorted(lines_spec.items()):
        line = reported[line_id]
        if sorted(line["inputs"]) != sorted(needs_inputs) or sorted(line["assumptions"]) != sorted(needs_assumptions):
            raise Refusal("attribution_mismatch", line_id)
        for name in needs_inputs:
            if name not in payloads:
                raise Refusal("input_unattributed", f"{line_id}:{name}")
        for aid in needs_assumptions:
            if aid not in values:
                raise Refusal("assumption_unattributed", f"{line_id}:{aid}")

    # Exact recompute from frozen inputs.
    recomputed = {}
    for line_id, (method, needs_inputs, needs_assumptions) in sorted(lines_spec.items()):
        try:
            value = method({n: payloads[n] for n in needs_inputs}, {a: values[a] for a in needs_assumptions})
        except (KeyError, IndexError, TypeError) as error:
            raise Refusal("malformed_input_payload", f"{line_id}:{type(error).__name__}") from None
        recomputed[line_id] = render(value)
        if reported[line_id]["value"] != recomputed[line_id]:
            raise Refusal("value_not_reproduced", f"{line_id}:{reported[line_id]['value']}!={recomputed[line_id]}")

    # Evidence: every line covered by passed evidence that resolves to the store.
    evidence_store, covered = bundle["evidence_store"], {}
    for e in report["evidence"]:
        if e["status"] not in STATUSES:
            raise Refusal("evidence_status_unknown", f"{e['evidence_id']}:{e['status']}")
        stored = evidence_store.get(e["evidence_id"])
        if stored is None:
            raise Refusal("evidence_unresolved", e["evidence_id"])
        if stored["sha256"] != e["sha256"] or digest(stored["record"]) != stored["sha256"]:
            raise Refusal("evidence_digest_mismatch", e["evidence_id"])
        if stored["record"]["status"] != e["status"]:
            raise Refusal("evidence_status_mismatch", f"{e['evidence_id']}:{e['status']}!={stored['record']['status']}")
        if stored["record"].get("report_input_digest") != report["input_digest"]:
            raise Refusal("evidence_not_bound_to_inputs", e["evidence_id"])
        if e["status"] != "passed":
            raise Refusal("evidence_not_passed", f"{e['evidence_id']}:{e['status']}")
        stored_coverage = stored["record"].get("covers")
        if not isinstance(stored_coverage, list) or any(line_id not in stored_coverage for line_id in e["covers"]):
            raise Refusal("evidence_coverage_mismatch", e["evidence_id"])
        for line_id in e["covers"]:
            covered.setdefault(line_id, []).append(e["evidence_id"])
    for line_id in sorted(lines_spec):
        if line_id not in covered:
            raise Refusal("evidence_missing", line_id)

    # Governance: an approved review by someone else, bound to this exact report.
    g = report["governance"]
    if not isinstance(g, dict) or not g.get("reviewer"):
        raise Refusal("reviewer_missing")
    if not g.get("author"):
        raise Refusal("author_missing")
    if g["reviewer"] == g["author"]:
        raise Refusal("self_review", g["reviewer"])
    if g.get("reviewed_report_sha256") != report["report_sha256"]:
        raise Refusal("review_not_bound_to_report")
    if g.get("decision") != "approved":
        raise Refusal("review_not_approved", str(g.get("decision")))

    return {
        "lines": recomputed,
        "attribution": {
            line_id: {
                "model": f"{model['model_id']}@{model['declared_version']}#{model['declaration_sha256'][:12]}",
                "inputs": [f"{n}@{next(i['vintage_id'] for i in report['inputs'] if i['name'] == n)}" for n in sorted(needs_inputs)],
                "assumptions": [f"{a['assumption_id']}@{a['version']}" for a in sorted(report['assumptions'], key=lambda x: x['assumption_id']) if a["assumption_id"] in needs_assumptions],
                "evidence": sorted(covered[line_id]),
            } for line_id, (_m, needs_inputs, needs_assumptions) in sorted(lines_spec.items())
        },
        "reviewer": g["reviewer"],
    }


def verify_report(bundle: dict) -> dict:
    base = {"contract": RESULT_CONTRACT, "limitations": list(LIMITATIONS)}
    try:
        ok = _verify(bundle)
    except Refusal as refusal:
        return {**base, "outcome": "refused", "reason": refusal.reason, "detail": refusal.detail,
                "reproduced_lines": {}, "publication": "not_authorized_by_this_oracle"}
    except (KeyError, TypeError, AttributeError, ValueError) as error:
        return {**base, "outcome": "refused", "reason": "malformed_bundle", "detail": type(error).__name__,
                "reproduced_lines": {}, "publication": "not_authorized_by_this_oracle"}
    report = bundle["report"]
    return {**base, "outcome": "reproduced", "reason": None, "detail": "", "report_sha256": report["report_sha256"],
            "input_digest": report["input_digest"], "reproduced_lines": ok["lines"], "attribution": ok["attribution"],
            "reviewer": ok["reviewer"],
            # Reproduced and review-bound under this oracle only; publication stays a separate, human decision.
            "publication": "not_authorized_by_this_oracle"}
