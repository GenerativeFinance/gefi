"""Full deterministic replay across the preserved Session 03 numerical stack."""

import copy, importlib, json
from pathlib import Path

ROOT = Path(__file__).parents[1]
TARGETS = {
    "purchase-journals": ("purchase_journals", "purchase_accounting_journals"),
    "merger-accrual": ("merger_accrual", "merger_accrual_forecast"),
    "accretion-dated-sensitivity": ("accretion_dated", "accretion_dilution_dated_sensitivity"),
    "purchase-allocation-stepup": (
        "purchase_allocation_stepup",
        "purchase_allocation_stepup",
    ),
    "merger-forecast": ("merger_forecast", "merger_forecast"),
    "accretion-forecast": ("accretion_forecast", "accretion_dilution_forecast"),
    "accretion-sensitivity": ("accretion_forecast", "accretion_dilution_sensitivity"),
    "monte-carlo": ("monte_carlo", "monte_carlo"),
    "vc-portfolio": ("vc_portfolio", "vc_portfolio"),
    "follow-on": ("follow_on", "follow_on"),
    "liquidation": ("liquidation", "liquidation"),
    "purchase-allocation": ("purchase_allocation", "purchase_allocation"),
    "merger": ("merger", "merger"),
    "accretion-dilution": ("accretion_dilution", "accretion_dilution"),
    "recapitalization": ("recapitalization", "recapitalization"),
    "lbo": ("lbo", "lbo"),
    "mbo": ("mbo", "mbo"),
    "growth-equity": ("growth_equity", "growth_equity"),
    "ipo": ("ipo", "ipo"),
    "spin-off": ("spin_off", "spin_off"),
    "carve-out": ("carve_out", "carve_out"),
    "infrastructure": ("infrastructure", "infrastructure"),
    "renewable": ("renewable", "renewable"),
    "re-development": ("re_development", "re_development"),
    "real-options": ("real_options", "real_options"),
    "debt": ("debt", "debt_schedule"),
    "startup": ("startup", "startup_model"),
    "capital-budgeting": ("capital_budgeting", "capital_budget"),
    "vc-valuation": ("vc_valuation", "vc_valuation"),
    "cap-table": ("cap_table", "cap_table"),
    "conversion": ("conversion", "convert_instruments"),
    "waterfall": ("waterfall", "distribute_waterfall"),
    "fund-cash": ("fund_cash", "fund_cash_flow"),
    "fund-performance": ("fund_performance", "fund_performance"),
    "lease-buy": ("lease_buy", "lease_vs_buy"),
    "project-finance": ("project_finance", "project_finance"),
    "real-estate": ("real_estate", "underwrite_acquisition"),
    "financed-startup": ("financed_startup", "financed_startup_model"),
    "sparse-fund-performance": (
        "sparse_dated_returns",
        "fund_performance_with_sparse_irrs",
    ),
}


PUBLISHED_PROFILE = "published-2026-12-02"
EXTENDED_PROFILE = "extended-2026-12-03"
EXTENDED_TARGETS = frozenset({"purchase-journals", "merger-accrual", "accretion-dated-sensitivity"})


def replay(profile=PUBLISHED_PROFILE):
    """Keep the frozen owner receipt stable; opt into later numerical slices."""
    if profile not in (PUBLISHED_PROFILE, EXTENDED_PROFILE):
        raise ValueError("unknown numerical replay profile")
    rows = []
    for name, (module, entry) in TARGETS.items():
        if profile == PUBLISHED_PROFILE and name in EXTENDED_TARGETS:
            continue
        function = getattr(importlib.import_module("gefi_quant." + module), entry)
        data = json.loads((ROOT / "tests" / f"{name}-observed.json").read_text())
        assert data["cases"]
        for case in data["cases"]:
            supplied = copy.deepcopy(case["input"])
            output = function(supplied)
            assert supplied == case["input"], (name, case["id"], "mutated input")
            assert output == case["observed"], (
                name,
                case["id"],
                "changed complete output",
            )
            rows.append(
                {
                    "component": name,
                    "caseId": case["id"],
                    "fullRecordedObservationMatched": True,
                    "inputUnchanged": True,
                }
            )
    for name, module, entry in [
        ("cash-flow", "cash", "project_cash"),
        ("runway", "runway", "plan_runway"),
        ("working-capital", "working_capital", "working_capital_period"),
    ]:
        data = json.loads(
            (
                ROOT.parents[1] / "packages/calc/fixtures" / f"{name}-observed.json"
            ).read_text()
        )
        function = getattr(importlib.import_module("gefi_quant." + module), entry)
        for case in data["cases"]:
            supplied = copy.deepcopy(case["input"])
            output = function(supplied)
            assert (
                supplied == case["input"]
                and output == case["observedPython"] == case["observedTypeScript"]
            ), (name, case["id"])
            rows.append(
                {
                    "component": name,
                    "caseId": case["id"],
                    "fullRecordedObservationMatched": True,
                    "inputUnchanged": True,
                }
            )
    collection = json.loads(
        (
            ROOT.parents[1] / "packages/calc/fixtures/working-capital-observed.json"
        ).read_text()
    )["collections"]
    supplied = copy.deepcopy(collection["input"])
    function = getattr(
        importlib.import_module("gefi_quant.working_capital"), "schedule_collections"
    )
    output = function(supplied)
    assert (
        supplied == collection["input"]
        and output == collection["observedPython"] == collection["observedTypeScript"]
    )
    rows.append(
        {
            "component": "working-capital",
            "caseId": "collection-schedule",
            "fullRecordedObservationMatched": True,
            "inputUnchanged": True,
        }
    )
    if profile == EXTENDED_PROFILE:
        native = json.loads((ROOT / "tests/dated-share-spreadsheet-observed.json").read_text())
        function = getattr(importlib.import_module("gefi_quant.accretion_dated"), "accretion_dilution_dated_forecast")
        assert native["variants"]
        for case in native["variants"]:
            supplied = copy.deepcopy(case["input"])
            assert function(supplied) == case["observed"] and supplied == case["input"]
            rows.append({"component":"accretion-dated-forecast","caseId":case["id"],"fullRecordedObservationMatched":True,"inputUnchanged":True})
        producer=json.loads((ROOT/"tests/cash-artifact-producer-fixtures.json").read_text())
        function=getattr(importlib.import_module("gefi_quant.cash_artifact"),"cash_flow_artifact")
        assert producer["cases"] and producer["realRunAdmitted"] is False
        for case in producer["cases"]:
            supplied=copy.deepcopy(case["producerInput"])
            assert function(supplied)==case["artifact"] and supplied==case["producerInput"]
            rows.append({"component":"cash-artifact-producer","caseId":case["id"],"fullRecordedObservationMatched":True,"inputUnchanged":True})
    assert rows and len(TARGETS) == 39
    return rows
