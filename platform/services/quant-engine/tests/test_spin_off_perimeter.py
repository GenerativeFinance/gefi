import copy
import hashlib
import json
from fractions import Fraction
from pathlib import Path

import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.spin_off import spin_off
from gefi_quant.spin_off_perimeter import spin_off_perimeter

ROOT = Path(__file__).resolve().parents[1]
STUDY = ROOT / "tests/reference_studies"
INPUTS = json.loads((STUDY / "spin-off-2026-12-04-inputs.json").read_text())
OBSERVED = json.loads((STUDY / "spin-off-2026-12-04-observed.json").read_text())
V1 = json.loads((ROOT / "declarations/spin-off-1.0.0.json").read_text())


def line(identity, category, value, method, basis=None, parent_driver=None, spin_driver=None, parent=None,
         spin=None, repaid="0"):
    return {"id": identity, "category": category, "amountMinor": value, "method": method, "basis": basis,
            "parentDriver": parent_driver, "spinDriver": spin_driver, "parentMinor": parent, "spinMinor": spin,
            "repaidAtSeparationMinor": repaid}


def separation(parent_cash="193", spin_cash="32"):
    base = copy.deepcopy(INPUTS["cases"][0]["input"])
    base["parentOpeningCashMinor"], base["spinOpeningCashMinor"] = parent_cash, spin_cash
    return base


def case():
    # Combined balance sheet at 2026-01-01: cash 205 + operating assets 550 - payables 90 - debt 250 = equity 415.
    return {
        "separation": separation(),
        "balanceSheet": {
            "asOf": "2026-01-01",
            "combinedEquityMinor": "415",
            "lines": [
                line("cash", "cash", "205", "pro_rata_driver", "revenue", "600", "400"),
                line("receivables", "operating_asset", "100", "pro_rata_driver", "usage", "1", "2"),
                line("plant", "operating_asset", "300", "specific_spin"),
                line("headquarters", "operating_asset", "150", "specific_parent"),
                line("payables", "operating_liability", "90", "explicit_amounts", parent="50", spin="40"),
                line("term-loan", "debt", "200", "specific_parent", repaid="80"),
                line("revolver", "debt", "50", "pro_rata_driver", "headcount", "3", "2"),
            ],
            "spinNewDebtMinor": "100",
            "spinDistributionToParentMinor": "150",
        },
    }


def _v1_bytes_unchanged():
    path = ROOT / "gefi_quant/spin_off.py"
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    assert digest == V1["producer"]["sha256"] == OBSERVED["moduleSha256"]


def _replay(record):
    try:
        expected = spin_off(copy.deepcopy(record["input"]))
    except NumericalError as error:
        try:
            spin_off_perimeter({"separation": copy.deepcopy(record["input"]), "balanceSheet": None})
        except NumericalError as raised:
            assert (raised.code, raised.field) == (error.code, error.field)
        else:
            raise AssertionError("1.1.0 accepted an input that 1.0.0 refuses")
        return
    out = spin_off_perimeter({"separation": copy.deepcopy(record["input"]), "balanceSheet": None})
    assert out["spinOff"] == expected
    assert out["perimeterStatus"] == "not_supplied" and out["perimeter"] is None


def _frozen_v1_cases_replay_verbatim():
    assert len(INPUTS["cases"]) == 6
    for record in INPUTS["cases"]:
        _replay(record)


def _hand_reconciled_perimeter():
    out = spin_off_perimeter(case())
    assert out["modelVersion"] == "spin-off-1.1.0" and out["perimeterStatus"] == "computed"
    assert out["spinOff"] == spin_off(separation())
    p = out["perimeter"]
    rows = {r["id"]: (r["parentMinor"], r["spinMinor"], r["repaidAtSeparationMinor"]) for r in p["lines"]}
    # Cash 205 on revenue 600:400 = 123/82 exactly; receivables 100 on usage 1:2 = 33.33/66.67 -> largest
    # remainder gives the spare unit to SpinCo (0.67 > 0.33); revolver 50 on headcount 3:2 = 30/20.
    assert rows == {
        "cash": ("123", "82", "0"), "receivables": ("33", "67", "0"), "plant": ("0", "300", "0"),
        "headquarters": ("150", "0", "0"), "payables": ("50", "40", "0"), "term-loan": ("120", "0", "80"),
        "revolver": ("30", "20", "0"),
    }
    assert p["combined"] == {"cashMinor": "205", "operatingAssetsMinor": "550", "operatingLiabilitiesMinor": "90",
                             "debtMinor": "250", "equityMinor": "415"}
    # Parent cash 123 - repayment 80 + distribution 150 = 193; SpinCo 82 + new debt 100 - distribution 150 = 32.
    assert p["parent"] == {"cashMinor": "193", "operatingAssetsMinor": "183", "operatingLiabilitiesMinor": "50",
                           "debtMinor": "150", "netDebtMinor": "-43", "netAssetsMinor": "176"}
    assert p["spin"] == {"cashMinor": "32", "operatingAssetsMinor": "367", "operatingLiabilitiesMinor": "40",
                         "debtMinor": "120", "netDebtMinor": "88", "netAssetsMinor": "239"}
    assert int(p["parent"]["netAssetsMinor"]) + int(p["spin"]["netAssetsMinor"]) == 415
    assert p["separationFinancing"] == {"debtRepaidAtSeparationMinor": "80", "spinNewDebtMinor": "100",
                                        "spinDistributionToParentMinor": "150"}
    assert (p["combinedBalanceResidualMinor"], p["equityConservationResidualMinor"], p["cashLinkResidualMinor"]) == (
        "0", "0", "0")
    # The perimeter opening cash is the 1.0.0 opening cash: closing = 193 + 245 and 32 + 115.
    assert out["spinOff"]["periods"][0]["parentClosingCashMinor"] == "438"
    assert out["spinOff"]["periods"][0]["spinClosingCashMinor"] == "147"


def _independent_fraction_reconciliation():
    c = case()
    out = spin_off_perimeter(c)["perimeter"]
    for source, row in zip(c["balanceSheet"]["lines"], out["lines"]):
        total = int(source["amountMinor"]) - int(source["repaidAtSeparationMinor"])
        assert int(row["parentMinor"]) + int(row["spinMinor"]) == total
        if source["method"] == "pro_rata_driver":
            pa, sp = int(source["parentDriver"]), int(source["spinDriver"])
            exact = Fraction(total * sp, pa + sp)
            assert abs(int(row["spinMinor"]) - exact) < 1


def _unmapped_line_blocks_perimeter_without_zero_fill():
    c = case()
    c["balanceSheet"]["lines"][2] = line("plant", "operating_asset", "300", "unmapped")
    out = spin_off_perimeter(c)
    assert out["perimeterStatus"] == "blocked_unmapped_balance"
    assert out["unmappedBalanceIds"] == ["plant"] and out["perimeter"] is None
    assert out["spinOff"] == spin_off(separation())


def mutate(change):
    c = case()
    change(c["balanceSheet"], c["separation"])
    return c


REFUSALS = [
    ("BALANCE_SHEET_RECONCILIATION", lambda b, s: b.update(combinedEquityMinor="416")),
    ("PERIMETER_CASH_LINK", lambda b, s: s.update(spinOpeningCashMinor="33")),
    ("BALANCE_SHEET_DATE", lambda b, s: b.update(asOf="2025-12-31")),
    ("ALLOCATION_DRIVER", lambda b, s: b["lines"][0].update(parentDriver="601")),
    ("ALLOCATION_DRIVER", lambda b, s: b["lines"][1].update(parentDriver="0", spinDriver="0")),
    ("LINE_CONSERVATION", lambda b, s: b["lines"][4].update(spinMinor="39")),
    ("LINE_CONSERVATION", lambda b, s: b["lines"][5].update(repaidAtSeparationMinor="201")),
    ("REPAYMENT_NOT_DEBT", lambda b, s: b["lines"][1].update(repaidAtSeparationMinor="1")),
    ("ALLOCATION_TERMS", lambda b, s: b["lines"][2].update(basis="usage")),
    ("ALLOCATION_TERMS", lambda b, s: b["lines"][0].update(parentMinor="1")),
    ("DUPLICATE_BALANCE_LINE", lambda b, s: b["lines"].append(copy.deepcopy(b["lines"][0]))),
    ("BALANCE_CLASSIFICATION", lambda b, s: b["lines"][0].update(category="goodwill")),
    ("BALANCE_LINE_LIMIT", lambda b, s: b.update(lines=[])),
]


def _refused(value):
    try:
        spin_off_perimeter(value)
    except NumericalError as error:
        return error.code
    raise AssertionError("expected a NumericalError")


def _refusals():
    for code, change in REFUSALS:
        assert _refused(mutate(change)) == code, code


def _v1_refusal_precedes_perimeter():
    c = case()
    c["separation"]["history"]["reportedCostMinor"] = "599"
    assert _refused(c) == "REPORTED_HISTORY_RECONCILIATION"


def _funding_block_is_kept_alongside_computed_perimeter():
    # A perimeter that leaves SpinCo with negative opening cash still links; v1 reports blocked_funding.
    c = case()
    c["balanceSheet"]["spinDistributionToParentMinor"] = "300"
    c["separation"].update(parentOpeningCashMinor="343", spinOpeningCashMinor="-118")
    out = spin_off_perimeter(c)
    assert out["perimeterStatus"] == "computed" and out["spinOff"]["computationStatus"] == "blocked_funding"
    assert out["perimeter"]["spin"]["cashMinor"] == "-118"


class SpinOffPerimeterTests(unittest.TestCase):
    def test_v1_bytes_unchanged(self):
        _v1_bytes_unchanged()

    def test_frozen_v1_cases_replay_verbatim(self):
        _frozen_v1_cases_replay_verbatim()

    def test_hand_reconciled_perimeter(self):
        _hand_reconciled_perimeter()

    def test_independent_fraction_reconciliation(self):
        _independent_fraction_reconciliation()

    def test_unmapped_line_blocks_perimeter_without_zero_fill(self):
        _unmapped_line_blocks_perimeter_without_zero_fill()

    def test_refusals(self):
        _refusals()

    def test_v1_refusal_precedes_perimeter(self):
        _v1_refusal_precedes_perimeter()

    def test_funding_block_is_kept_alongside_computed_perimeter(self):
        _funding_block_is_kept_alongside_computed_perimeter()


if __name__ == "__main__":
    unittest.main()
