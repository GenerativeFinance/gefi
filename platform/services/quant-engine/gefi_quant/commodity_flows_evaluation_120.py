"""GF-M05 commodity-flows-evaluation-1.2.0: score each cargo class on its own and each cell once.

Rows of 1.0.0 and 1.1.0 do not name their cargo class, so errors for two classes in one unit are averaged together,
and a repeated corridor, port and week is counted twice. Every score here is a 1.1.0 score over one class's rows.
"""
from .cash import NumericalError
from .commodity_flows_evaluation_110 import evaluate_flows as score_rows
from .forecast_common import evaluation_meta, rows
from .reference_common import fields, identity

EVALUATION_VERSION = "commodity-flows-evaluation-1.2.0"


def evaluate_flows(c):
    fields(c, "registration holdout unit rows", "evaluation")
    plain, names, seen = [], [], set()
    for i, row in enumerate(rows(c["rows"], "rows", 100000, 1)):
        at = f"rows.{i}"
        fields(row, "cargoClass corridorId port week split estimate actual previousEstimate actualPublishedAt", at)
        names.append(identity(row["cargoClass"], at + ".cargoClass"))
        plain.append({k: v for k, v in row.items() if k != "cargoClass"})
    score_rows({**c, "rows": plain})  # every 1.1.0 refusal, at its own row index
    held_out = {}
    for i, (name, row) in enumerate(zip(names, plain, strict=True)):
        key = (name, row["corridorId"], row["port"], row["week"])
        if key in seen:
            raise NumericalError("DUPLICATE_CELL", f"rows.{i}")
        seen.add(key)
        if row["split"] == "holdout":
            held_out.setdefault(name, []).append(row)
    by_class = {name: {k: scored[k] for k in ("overall", "byCorridor")}
                    for name, group in sorted(held_out.items())
                    for scored in [score_rows({**c, "rows": group})]}
    return {**evaluation_meta("GF-M05", EVALUATION_VERSION), "registrationId": c["registration"]["id"], "unit": c["unit"],
            "byCargoClass": by_class, "cargoClassesWithoutHoldout": sorted(set(names) - set(by_class)),
            "priceImpact": {"status": "unavailable", "reason": "SEPARATE_VERSIONED_MODEL_REQUIRED"},
            "limitations": ["cargo classes are never pooled; no all-class error is reported"]}
