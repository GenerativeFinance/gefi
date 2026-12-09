"""Feed signed, posted PPA settlements into the existing project cash waterfall."""

from copy import deepcopy

from .cash import NumericalError, amount, checked, day, integer
from .debt import _nonnegative
from .ppa_settlement import ppa_settlement
from .project_finance import project_finance
from .reference_common import blocked, fields, metadata


VERSION = "renewable-ppa-project-1.0.0"


def renewable_ppa_project(config):
    """Map one supplied PPA settlement schedule to full operating periods."""
    fields(config, "project settlement requestedAssurance", "renewablePpaProject")
    meta = metadata(config, "GF-M44", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)

    settlement = config["settlement"]
    fields(settlement, "currency minorDigits capacityMilliMw contract negativePriceRule periods", "settlement")
    project = deepcopy(config["project"])
    if not isinstance(project, dict) or not all(
        project.get(key) == settlement[key] for key in ("currency", "minorDigits")
    ):
        raise NumericalError("PPA_PROJECT_MONEY_CONTEXT", "settlement")
    periods = project.get("periods")
    if not isinstance(periods, list) or not 1 <= len(periods) <= 120:
        raise NumericalError("PERIOD_LIMIT", "project.periods")

    operation = []
    for period in periods:
        if not isinstance(period, dict) or period.get("phase") not in ("construction", "operation"):
            raise NumericalError("PROJECT_PHASE", "project.periods")
        start = day(period.get("startDate"), "startDate")
        end = day(period.get("endExclusive"), "endExclusive")
        if not 1 <= (end - start).days <= 366:
            raise NumericalError("PROJECT_PERIOD_GRID", "project.periods")
        if period.get("revenueMinor") != "0":
            raise NumericalError("PPA_PROJECT_REVENUE_ALREADY_SUPPLIED", "revenueMinor")
        if period["phase"] == "operation":
            operation.append((start, end, period))

    inputs = settlement["periods"]
    if not isinstance(inputs, list) or not operation or len(inputs) != len(operation):
        raise NumericalError("PPA_PROJECT_PERIOD_BINDING", "settlement.periods")
    for (start, end, _), supplied in zip(operation, inputs):
        fields(supplied, "id blocks", "settlement.periods")
        if supplied["id"] != start.isoformat():
            raise NumericalError("PPA_PROJECT_PERIOD_BINDING", "settlement.periods.id")
        hours = (end - start).days * 24
        blocks = supplied["blocks"]
        if not isinstance(blocks, list) or not 1 <= len(blocks) <= hours:
            raise NumericalError("PPA_PROJECT_BLOCK_HOURS", "settlement.periods.blocks")
        covered = 0
        for block in blocks:
            fields(block, "hours generationMwh referencePriceMinorPerMwh", "blocks")
            covered += integer(block["hours"], 1, hours, "blocks.hours")
        if covered != hours:
            raise NumericalError("PPA_PROJECT_BLOCK_HOURS", "settlement.periods.blocks")

    settled = ppa_settlement({**settlement, "requestedAssurance": "none"})
    bridge = []
    for (start, end, period), row in zip(operation, settled["periods"]):
        signed = amount(row["totalRevenueMinor"], "totalRevenueMinor")
        receipt, payment = max(0, signed), max(0, -signed)
        opex = _nonnegative(period.get("cashOperatingCostMinor"), "cashOperatingCostMinor")
        period["revenueMinor"] = str(receipt)
        period["cashOperatingCostMinor"] = str(checked(opex + payment))
        bridge.append({
            "startDate": start.isoformat(),
            "endExclusive": end.isoformat(),
            "settlementPeriodId": row["id"],
            "signedElectricityCashMinor": str(signed),
            "electricityReceiptsMinor": str(receipt),
            "electricityPaymentsMinor": str(payment),
            "operatingExpensesBeforeSettlementMinor": str(opex),
            "operatingExpensesWithSettlementMinor": period["cashOperatingCostMinor"],
        })

    financing = project_finance(project)
    posted_starts = {period["startDate"] for period in financing["periods"]}
    for row in bridge:
        row["includedInProjectFinance"] = row["startDate"] in posted_starts
    status = financing["computationStatus"]
    if status == "computed" and int(financing["debtTailMinor"]):
        status = "blocked_terminal_debt"
    return {
        **meta,
        "currency": project["currency"],
        "minorDigits": project["minorDigits"],
        "computationStatus": status,
        "resourceStatus": "supplied_generation_blocks_no_exceedance_probability",
        "settlement": settled,
        "cashBridge": bridge,
        "projectFinance": financing,
    }
