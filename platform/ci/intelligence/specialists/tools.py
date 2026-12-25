"""Small deterministic research tools used by the closed specialist dispatcher."""

from datetime import datetime, timezone
from fractions import Fraction
import re

from ..local_runtime.common import HEX64, Refusal, require_str

_METHOD_TOKEN = re.compile(r"[A-Za-z0-9_.:-]{1,128}")
_CURRENCY = re.compile(r"[A-Z]{3}")
_DECIMAL = re.compile(r"-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?")
_STAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z")


def fields(raw, *names):
    if not isinstance(raw, dict) or set(raw) != set(names):
        raise Refusal("tool_input_shape_invalid")


def exact(value, *, integer=False):
    if not isinstance(value, str) or not _DECIMAL.fullmatch(value) or (integer and "." in value):
        raise Refusal("exact_decimal_required")
    return Fraction(value)


def items(values, limit=32):
    if not isinstance(values, list) or not 1 <= len(values) <= limit:
        raise Refusal("population_size_invalid")
    return values


def ratio(value):
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def money(currency, value):
    return {"currency": require_str(currency, "currency", _CURRENCY), "unit": "minor", **ratio(value)}


def date_utc(text):
    require_str(text, "timestamp", _STAMP)
    try:
        return datetime.fromisoformat(text[:-1]).replace(tzinfo=timezone.utc)
    except ValueError:
        raise Refusal("timestamp_invalid") from None


def dcf(args, _):
    fields(args, "currency", "periodic_rate", "flows_minor")
    rate = exact(args["periodic_rate"])
    if not -1 < rate <= 10:
        raise Refusal("periodic_rate_outside_profile")
    flows = [exact(value, integer=True) for value in items(args["flows_minor"], 24)]
    # Backward recursion puts the first cash flow at period zero.
    pv = Fraction()
    for flow in reversed(flows):
        pv = flow + pv / (1 + rate)
    return {"present_value": money(args["currency"], pv), "valuation_period": 0}


def working_capital(args, _):
    fields(args, "currency", "opening", "closing")

    def total(row):
        fields(row, "receivables", "inventory", "payables")
        ar, inventory, ap = [exact(row[key], integer=True) for key in ("receivables", "inventory", "payables")]
        if min(ar, inventory, ap) < 0:
            raise Refusal("unsigned_working_capital_required")
        return ar + inventory - ap

    change = total(args["closing"]) - total(args["opening"])
    return {"working_capital_change": money(args["currency"], change),
            "cash_effect": money(args["currency"], -change)}


def calibration_bounds(args, _):
    fields(args, "currency", "option_kind", "forward_minor", "strike_minor", "discount", "premium_minor")
    forward, strike, discount, premium = (
        exact(args[name]) for name in ("forward_minor", "strike_minor", "discount", "premium_minor")
    )
    kind = args["option_kind"]
    if kind not in ("call", "put") or min(forward, strike, discount) <= 0 or premium < 0:
        raise Refusal("option_inputs_outside_profile")
    observed, other = (forward, strike) if kind == "call" else (strike, forward)
    lower, upper = discount * max(0, observed - other), discount * observed
    state = "at_boundary" if premium in (lower, upper) else (
        "within_bounds" if lower < premium < upper else "outside_bounds")
    return {"lower": money(args["currency"], lower), "upper": money(args["currency"], upper),
            "quote_state": state, "volatility": None}


def as_of_vintage(args, _):
    fields(args, "cutoff", "records")
    cutoff = date_utc(args["cutoff"])
    visible = []
    ids = set()
    for record in items(args["records"]):
        fields(record, "revision", "published_at", "available_at", "value")
        published, available = date_utc(record["published_at"]), date_utc(record["available_at"])
        revision = require_str(record["revision"], "revision", _METHOD_TOKEN)
        if published > available or revision in ids:
            raise Refusal("vintage_identity_or_clock_invalid")
        ids.add(revision)
        value = exact(record["value"])
        if max(published, available) <= cutoff:
            visible.append(((published, available), revision, value))
    if not visible:
        return {"state": "unavailable", "revision": None, "value": None}
    stamp = max(row[0] for row in visible)
    winning = [row for row in visible if row[0] == stamp]
    if len(winning) != 1:
        raise Refusal("vintage_ambiguous")
    _, revision, value = winning[0]
    return {"state": "available", "revision": revision, "value": ratio(value)}


def allocation_feasibility(args, _):
    fields(args, "bounds")
    bounds = []
    for row in items(args["bounds"]):
        fields(row, "minimum", "maximum")
        low, high = exact(row["minimum"]), exact(row["maximum"])
        if not 0 <= low <= high <= 1:
            raise Refusal("weight_bounds_invalid")
        bounds.append((low, high))
    low_sum, high_sum = map(sum, zip(*bounds))
    return {"state": "feasible" if low_sum <= 1 <= high_sum else "infeasible",
            "sum_minimum": ratio(low_sum), "sum_maximum": ratio(high_sum)}


def loss_tail(args, _):
    fields(args, "currency", "confidence", "losses_minor")
    confidence = exact(args["confidence"])
    if not 0 < confidence < 1:
        raise Refusal("confidence_outside_profile")
    losses = sorted(exact(value, integer=True) for value in items(args["losses_minor"]))
    mass = Fraction(1, len(losses))
    tail = Fraction()
    var = None
    for index, value in enumerate(losses, 1):
        low, high = mass * (index - 1), mass * index
        if high >= confidence and var is None:
            var = value
        if high > confidence:
            tail += value * (high - max(low, confidence))
    return {"var": money(args["currency"], var),
            "expected_shortfall": money(args["currency"], tail / (1 - confidence)),
            "loss_count": len(losses)}


def ledger_balance(args, _):
    fields(args, "currency", "postings")
    net = Fraction()
    for posting in items(args["postings"]):
        fields(posting, "currency", "side", "minor")
        if posting["currency"] != args["currency"] or posting["side"] not in ("debit", "credit"):
            raise Refusal("ledger_scope_invalid")
        amount = exact(posting["minor"], integer=True)
        if amount < 0:
            raise Refusal("unsigned_postings_required")
        net += amount if posting["side"] == "debit" else -amount
    return {"state": "balanced" if net == 0 else "imbalanced", "net_debit": money(args["currency"], net)}


def _evidence_shape(evidence, *names):
    """Refuse a retained record with a missing or unread field, such as a revocation this tool would ignore."""
    if set(evidence) != set(names):
        raise Refusal("reference_fields_unsupported")


def _bound_artifact(args, evidence, *names):
    fields(args, "subject_id", "artifact_sha256")
    _evidence_shape(evidence, "subject_id", "artifact_sha256", *names)
    require_str(args["subject_id"], "subject_id", _METHOD_TOKEN)
    require_str(args["artifact_sha256"], "artifact_sha256", HEX64)
    if any(args[key] != evidence.get(key) for key in ("subject_id", "artifact_sha256")):
        raise Refusal("subject_or_artifact_mismatch")


def report_lineage(args, evidence):
    _bound_artifact(args, evidence, "review", "complete")
    if evidence.get("review") not in ("pending", "recorded") or evidence.get("complete") is not True:
        raise Refusal("report_lineage_incomplete")
    return {"state": "lineage_matches", "human_review": evidence["review"], "publication": "not_authorized"}


def read_verification(args, evidence):
    _bound_artifact(args, evidence, "recorded_outcome")
    if evidence.get("recorded_outcome") != "verified":
        raise Refusal("verification_receipt_not_passed")
    return {"state": "recorded_verified", "verification": "retained_readback"}


def read_privacy(args, evidence):
    _bound_artifact(args, evidence, "recorded_outcome")
    state = evidence.get("recorded_outcome")
    if state not in ("conditional_bound", "unavailable"):
        raise Refusal("privacy_receipt_outcome_unsupported")
    return {"state": state, "deployment": "not_qualified"}


def review_config(args, evidence):
    fields(args, "binding_ids")
    _evidence_shape(evidence, "approved_binding_ids")
    approved = evidence["approved_binding_ids"]
    if (not isinstance(approved, list) or not all(isinstance(name, str) and _METHOD_TOKEN.fullmatch(name)
                                                  for name in approved) or len(set(approved)) != len(approved)):
        raise Refusal("reference_payload_invalid")
    requested = [require_str(name, "binding_id", _METHOD_TOKEN) for name in items(args["binding_ids"])]
    if any(name not in approved for name in requested):
        raise Refusal("configuration_binding_outside_review")
    return {"state": "within_recorded_scope", "changes": 0}


def read_secure_review(args, evidence):
    _bound_artifact(args, evidence, "recorded_outcome")
    if evidence.get("recorded_outcome") != "reviewed":
        raise Refusal("secure_review_unavailable")
    return {"state": "retained_review_matches", "release": "not_authorized"}
