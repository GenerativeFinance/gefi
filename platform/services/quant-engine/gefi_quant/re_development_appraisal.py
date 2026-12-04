"""Labelled appraisal of unsold inventory and receivables at the GF-M45 horizon.

Runs the unchanged `re_development` producer, then applies supplied appraisal
assumptions to whatever is unrealised at the forecast end:

    inventory = sum(unsold units * value per unit * (1 - haircut) * (1 - selling cost))
    receivable = uncollected contract value * expected collection fraction
    appraised terminal = closing cash - debt tail + inventory + receivable
    appraised profit = appraised terminal - equity contributed

The mark is posted half-even once. Realised metrics from the producer (null
when realisation is incomplete) are copied unchanged and never replaced. When
nothing is unrealised, appraised and realised profit must agree exactly.
"""
from copy import deepcopy
from fractions import Fraction

from .cash import NumericalError, amount, round_even
from .re_development import re_development
from .reference_common import blocked, day, fields, identity, integer, metadata, ratio

VERSION = "re-development-appraisal-1.0.0"
LIMITATIONS = [
    "appraisal values, haircuts, selling costs and collection fractions are supplied assumptions, not verified valuations",
    "no time value, holding cost or sale-timing model is applied to the unrealised position",
    "appraised profit is not realised profit and cannot be distributed",
]


def re_development_appraisal(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "re_development_appraisal")
    meta = metadata(c, "GF-M45", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "development appraisalDate unitAppraisals haircutPpm sellingCostPpm receivableCollectionPpm receivableSourceId requestedAssurance", "re_development_appraisal")
    appraisal_date = day(c["appraisalDate"], "appraisalDate")
    haircut = Fraction(integer(c["haircutPpm"], 0, 1_000_000, "haircutPpm"), 1_000_000)
    selling = Fraction(integer(c["sellingCostPpm"], 0, 1_000_000, "sellingCostPpm"), 1_000_000)
    collect = Fraction(integer(c["receivableCollectionPpm"], 0, 1_000_000, "receivableCollectionPpm"), 1_000_000)
    identity(c["receivableSourceId"], "receivableSourceId")
    produced = re_development(deepcopy(c["development"]))
    realised = {k: produced[k] for k in ("realizationStatus", "developerProfitMinor", "finalDistributionMinor", "developerMoic", "developerIrr")}
    base = {**meta, "artifactType": "re_development_appraisal", "artifactVersion": 1, "producerVersion": produced["modelVersion"],
            "currency": produced["currency"], "moneyUnit": "integer_minor_units", "appraisalDate": c["appraisalDate"],
            "realised": realised, "permittedUse": "research_analysis_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
    if produced["computationStatus"] != "computed":
        return {**base, "computationStatus": "unavailable_incomplete_producer_path", "producerStatus": produced["computationStatus"], "appraised": None}
    horizon = day(produced["months"][-1]["endExclusive"], "months.endExclusive")
    if appraisal_date != horizon:
        raise NumericalError("APPRAISAL_DATE_NOT_HORIZON", "appraisalDate")
    unsold = {u["phaseId"]: int(u["unsoldUnits"]) for u in produced["months"][-1]["units"]}
    if not isinstance(c["unitAppraisals"], list):
        raise NumericalError("APPRAISAL_LIMIT", "unitAppraisals")
    values = {}
    for a in c["unitAppraisals"]:
        fields(a, "phaseId valueMinorPerUnit sourceId", "unitAppraisals")
        identity(a["sourceId"], "unitAppraisals.sourceId")
        if a["phaseId"] not in unsold or a["phaseId"] in values:
            raise NumericalError("APPRAISAL_PHASE", "unitAppraisals.phaseId")
        v = amount(a["valueMinorPerUnit"], "valueMinorPerUnit")
        if v < 0:
            raise NumericalError("NEGATIVE_DOMAIN", "valueMinorPerUnit")
        values[a["phaseId"]] = (v, a["sourceId"])
    missing = sorted(p for p, n in unsold.items() if n and p not in values)
    if missing:
        raise NumericalError("UNSOLD_PHASE_NOT_APPRAISED", ",".join(missing))
    phases, inventory = [], Fraction(0)
    for phase, n in sorted(unsold.items()):
        if phase not in values:
            continue
        v, source = values[phase]
        mark = n * v * (1 - haircut) * (1 - selling)
        inventory += mark
        phases.append({"phaseId": phase, "unsoldUnits": n, "valueMinorPerUnit": str(v), "sourceId": source, "netMarkMinorExact": ratio(mark)})
    receivable = int(produced["uncollectedContractMinor"]) * collect
    cash = int(produced["debtSchedule"]["periods"][-1]["closingCashMinor"])
    tail = int(produced["debtTailMinor"])
    equity = int(produced["months"][-1]["equityContributedToDateMinor"])
    exact = cash - tail + inventory + receivable
    terminal = round_even(exact.numerator, exact.denominator)
    profit = terminal - equity
    unrealised = sum(unsold.values()) > 0 or int(produced["uncollectedContractMinor"]) > 0
    if not unrealised and realised["developerProfitMinor"] is not None and str(profit) != realised["developerProfitMinor"]:
        raise NumericalError("APPRAISAL_REALISED_MISMATCH", "developerProfitMinor")
    return {**base, "computationStatus": "computed_provisional", "producerStatus": produced["computationStatus"],
            "appraised": {"label": "appraised_not_realised" if unrealised else "fully_realised_no_mark", "closingCashMinor": str(cash),
                          "debtTailMinor": str(tail), "inventory": phases, "inventoryMarkMinorExact": ratio(inventory),
                          "receivableMarkMinorExact": ratio(receivable), "terminalValueMinor": str(terminal),
                          "roundingAdjustmentMinor": ratio(terminal - exact), "equityContributedMinor": str(equity),
                          "appraisedProfitMinor": str(profit), "appraisedMoic": ratio(Fraction(terminal, equity)) if equity else None,
                          "shareOfTerminalFromMarks": ratio((inventory + receivable) / exact) if exact else None}}
