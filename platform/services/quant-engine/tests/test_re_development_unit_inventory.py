"""#157: independent unit, availability and unsold-inventory reconciliation for re-development-1.0.0.

For every retained case (unit fixtures, the 2026-12-04 reference study and the pinned declaration example), the
physical ledger is recomputed from the input alone: phase completion, cumulative contracts, contracted value,
collections and receivables. Each output row must then agree with it. The pinned 1.0.0 conventions are recorded
as they are; any change to them needs a successor version decided by the owner:

* ``completedUnits`` counts a phase whose completion date is on or before the period's *end* (exclusive), while
  a contract needs completion on or before the period's *start*; a phase completing mid-period is shown complete
  in that period but can first be sold in the next one.
* ``unsoldUnits`` is all units not yet contracted, including units of phases that are not yet complete; completed
  unsold inventory is ``completedUnits - contractedUnits`` and is not reported as a separate field.
* No terminal value is ever given to unsold units or uncollected contracts: unless everything is sold, collected
  and the debt is repaid, profit, final distribution, MOIC and IRR are null.
"""
import copy
from datetime import date
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.re_development import re_development

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent


def retained_inputs():
    cases = [(c["id"], c["input"]) for c in json.loads((HERE / "re-development-fixtures.json").read_text())["cases"]]
    study = json.loads((HERE / "reference_studies/re-development-2026-12-04-inputs.json").read_text())["cases"]
    cases += [("study:" + c["id"], c["input"]) for c in study]
    cases.append(("declaration-example", json.loads((ROOT / "declarations/re-development-1.0.0-example.json").read_text())["input"]))
    return cases


def run(inp):
    try:
        return re_development(copy.deepcopy(inp))
    except NumericalError as error:
        return error


def ledger(inp):
    """The physical and contract ledger, from the input only."""
    phases = {p["id"]: {"units": int(p["units"]), "completion": date.fromisoformat(p["completionDate"]), "sold": 0}
              for p in inp["phases"]}
    contracts, rows = {}, []
    for month, period in zip(inp["months"], inp["debt"]["periods"]):
        start, end = date.fromisoformat(period["startDate"]), date.fromisoformat(period["endExclusive"])
        for c in month["contracts"]:
            phase = phases[c["phaseId"]]
            assert phase["completion"] <= start, "contract before availability reached the oracle"
            phase["sold"] += int(c["units"])
            contracts[c["id"]] = [int(c["units"]) * int(c["priceMinorPerUnit"]), 0]
        collected = 0
        for r in month["receipts"]:
            contracts[r["contractId"]][1] += int(r["amountMinor"])
            collected += int(r["amountMinor"])
        rows.append({
            "endExclusive": end.isoformat(),
            "collectedCashMinor": str(collected),
            "contractedValueToDateMinor": str(sum(v for v, _ in contracts.values())),
            "receivableMinor": str(sum(v - got for v, got in contracts.values())),
            "units": [{"phaseId": k, "completedUnits": str(p["units"] if p["completion"] <= end else 0),
                       "contractedUnits": str(p["sold"]), "unsoldUnits": str(p["units"] - p["sold"]), "unitResidual": "0"}
                      for k, p in sorted(phases.items())],
        })
    return phases, contracts, rows


class UnitInventoryReconciliation(unittest.TestCase):
    def test_every_computed_case_reconciles_with_the_input_ledger(self):
        computed = 0
        for name, inp in retained_inputs():
            out = run(inp)
            if isinstance(out, NumericalError):
                continue
            computed += 1
            with self.subTest(case=name):
                phases, contracts, rows = ledger(inp)
                self.assertEqual(len(out["months"]), len(rows))
                for got, want in zip(out["months"], rows):
                    self.assertEqual({k: got[k] for k in want}, want)
                    for u in got["units"]:
                        completed, contracted, unsold = (int(u[k]) for k in ("completedUnits", "contractedUnits", "unsoldUnits"))
                        total = phases[u["phaseId"]]["units"]
                        # Sold units never exceed completed units, and unsold + contracted is the whole phase.
                        self.assertLessEqual(contracted, completed)
                        self.assertEqual(unsold + contracted, total)
                unsold = sum(p["units"] - p["sold"] for p in phases.values())
                uncollected = sum(v - got for v, got in contracts.values())
                self.assertEqual((out["unsoldUnits"], out["uncollectedContractMinor"], out["collectionResidualMinor"]),
                                 (str(unsold), str(uncollected), "0"))
                if unsold or uncollected or out["debtTailMinor"] != "0" or out["computationStatus"] != "computed":
                    self.assertEqual(out["realizationStatus"], "incomplete_no_inventory_or_receivable_mark_assumed")
                    for metric in ("developerProfitMinor", "finalDistributionMinor", "developerMoic", "developerIrr"):
                        self.assertIsNone(out[metric], metric)
                else:
                    self.assertEqual(out["realizationStatus"], "complete")
        self.assertGreaterEqual(computed, 6)

    def test_slow_absorption_keeps_the_unsold_home_without_a_value(self):
        study = {n: i for n, i in retained_inputs()}["study:slow-absorption-unsold-home"]
        out = run(study)
        self.assertEqual(out["unsoldUnits"], "1")
        self.assertIsNone(out["developerProfitMinor"])
        last = out["months"][-1]["units"]
        self.assertEqual(sum(int(u["completedUnits"]) - int(u["contractedUnits"]) for u in last), 1)

    def test_mid_period_completion_is_shown_complete_but_saleable_only_next_period(self):
        # Pinned 1.0.0 convention: completion is compared with the period end for display and with the period
        # start for sales.
        name, inp = retained_inputs()[0]
        inp = copy.deepcopy(inp)
        first = inp["debt"]["periods"][0]
        start, end = date.fromisoformat(first["startDate"]), date.fromisoformat(first["endExclusive"])
        self.assertGreater((end - start).days, 1, name)
        target = next(p for p in inp["phases"] if all(c["phaseId"] != p["id"] for c in inp["months"][0]["contracts"]))
        target["completionDate"] = date.fromordinal(start.toordinal() + 1).isoformat()
        out = run(inp)
        self.assertNotIsInstance(out, NumericalError)
        row = next(u for u in out["months"][0]["units"] if u["phaseId"] == target["id"])
        self.assertEqual((row["completedUnits"], row["contractedUnits"]), (target["units"], "0"))
        inp["months"][0]["contracts"].append({"id": "early", "phaseId": target["id"], "units": "1", "priceMinorPerUnit": "1"})
        refused = run(inp)
        self.assertIsInstance(refused, NumericalError)
        self.assertEqual(refused.code, "SALE_BEFORE_AVAILABILITY_OR_OVERSELL")

    def test_unsold_units_include_phases_not_yet_complete(self):
        # Pinned 1.0.0 convention: before completion a phase shows zero completed units and all of its units unsold.
        for name, inp in retained_inputs():
            out = run(inp)
            if isinstance(out, NumericalError):
                continue
            for row in out["months"]:
                for u in row["units"]:
                    if u["completedUnits"] == "0":
                        with self.subTest(case=name, month=row["endExclusive"], phase=u["phaseId"]):
                            self.assertEqual(u["contractedUnits"], "0")
                            self.assertEqual(u["unsoldUnits"], next(p["units"] for p in inp["phases"] if p["id"] == u["phaseId"]))


if __name__ == "__main__":
    unittest.main()
