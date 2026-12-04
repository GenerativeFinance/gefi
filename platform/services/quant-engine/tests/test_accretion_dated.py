from copy import deepcopy
from fractions import Fraction
import json
import hashlib
from pathlib import Path
import unittest

from gefi_quant.accretion_dated import POLICY, accretion_dilution_dated_forecast, accretion_dilution_dated_sensitivity
from gefi_quant.accretion_forecast import accretion_dilution_forecast
from gefi_quant.cash import NumericalError
from record_transaction_oracle import fraction
from transaction_partial_cases import reference_cases
from record_partial_period_oracle import compare_partial
from record_transaction_oracle import cached_workbook
from reference_study import replay


def config(index=0):
    return {**deepcopy(reference_cases()[index]["input"]),"shareTimingPolicy":POLICY,"sourceIdentities":{"transaction":"synthetic-deal-1","standalone":"synthetic-earnings-1","financing":"synthetic-loan-1"}}


class DatedAccretionTests(unittest.TestCase):
    def test_native_dated_share_references_and_full_observations(self):
        root=Path(__file__).parents[1]
        record=json.loads((root/"tests/dated-share-spreadsheet-observed.json").read_text())
        self.assertEqual(len(record["variants"]),8)
        for case in record["variants"]:
            supplied=deepcopy(case["input"])
            result=accretion_dilution_dated_forecast(supplied)
            self.assertEqual(supplied,case["input"])
            self.assertEqual(result,case["observed"])
            path=root/case["nativeArtifact"]
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(),case["nativeWorkbookSha256"])
            sheets,formulas=cached_workbook(path)
            self.assertEqual(compare_partial(sheets,supplied,result),case["checks"])
            self.assertEqual(hashlib.sha256(json.dumps(formulas).encode()).hexdigest(),case["formulaSha256"])

    def test_midperiod_split_has_independent_daily_share_reference(self):
        c = config()
        c["splitEvents"] = [{"date":"2026-01-20","numerator":2,"denominator":1}]
        before = deepcopy(c)
        r = accretion_dilution_dated_forecast(c)
        p = r["periods"][0]
        self.assertEqual(fraction(p["weightedStandaloneBuyerUnits"]),Fraction(4300,31))
        self.assertEqual(fraction(p["weightedAverageUnits"]),Fraction(4440,31))
        self.assertEqual(fraction(p["proFormaEps"]),Fraction(25,888))
        self.assertEqual([s["days"] for s in p["segments"]],[15,4,12])
        self.assertEqual(fraction(p["breakEvenEpsResidual"]),0)
        self.assertEqual(c,before)

    def test_split_before_close_adjusts_both_price_basis_and_issuance_cohort(self):
        c = config()
        c["splitEvents"] = [{"date":"2026-01-10","numerator":2,"denominator":1}]
        p = accretion_dilution_dated_forecast(c)["periods"][0]
        self.assertEqual(fraction(p["weightedStandaloneBuyerUnits"]),Fraction(5300,31))
        self.assertEqual(fraction(p["weightedAverageUnits"]),Fraction(5460,31))
        self.assertEqual(fraction(p["proFormaEps"]),Fraction(25,1092))
        self.assertEqual(fraction(p["segments"][-1]["acquisitionUnits"]),10)

    def test_leap_close_split_and_exact_exclusive_date_weighting(self):
        c = config(1)
        c["splitEvents"] = [{"date":"2024-02-29","numerator":2,"denominator":1}]
        p = accretion_dilution_dated_forecast(c)["periods"][0]
        self.assertEqual(fraction(p["weightedStandaloneBuyerUnits"]),Fraction(3000,29))
        self.assertEqual(fraction(p["weightedAverageUnits"]),Fraction(3010,29))
        self.assertEqual(fraction(p["proFormaEps"]),Fraction(59,1505))
        self.assertEqual([s["days"] for s in p["segments"]],[28,1])

    def test_two_intraperiod_splits_compose_without_losing_the_acquired_cohort(self):
        c=config()
        c["splitEvents"]=[{"date":"2026-01-10","numerator":2,"denominator":1},{"date":"2026-01-20","numerator":1,"denominator":2}]
        r=accretion_dilution_dated_forecast(c)
        p=r["periods"][0]
        self.assertEqual(fraction(p["weightedStandaloneBuyerUnits"]),Fraction(4100,31))
        self.assertEqual(fraction(p["weightedAverageUnits"]),Fraction(4200,31))
        self.assertEqual(fraction(p["proFormaEps"]),Fraction(5,168))
        self.assertEqual(fraction(p["closingSplitFactor"]),1)
        self.assertEqual(fraction(r["periods"][1]["weightedAverageUnits"]),105)

    def test_boundary_splits_match_existing_contract_and_do_not_apply_twice(self):
        for events in ([],[{"date":"2026-01-01","numerator":2,"denominator":1}],[{"date":"2026-02-01","numerator":2,"denominator":3}]):
            c = config()
            c["splitEvents"] = events
            r = accretion_dilution_dated_forecast(c)
            old = accretion_dilution_forecast({"forecast":c["forecast"],"splitEvents":events})
            for new,prior in zip(r["periods"],old["periods"]):
                for key in ("weightedAverageUnits","standaloneEps","proFormaEps","relativeChange","breakEvenFullPeriodAfterTaxSynergyMinor"):
                    self.assertEqual(new[key],prior[key])
            if events and events[0]["date"]=="2026-02-01":
                self.assertEqual(fraction(r["periods"][2]["closingSplitFactor"]),Fraction(2,3))

    def test_zero_negative_and_funding_states_are_explicit(self):
        for income,status in [("0","undefined_zero_baseline"),("-10","undefined_negative_baseline")]:
            c = config()
            c["forecast"]["periods"][0]["buyerFullPeriodNetIncomeMinor"] = income
            p = accretion_dilution_dated_forecast(c)["periods"][0]
            self.assertIsNone(p["relativeChange"])
            self.assertEqual(p["relativeChangeStatus"],status)
        c = config()
        c["forecast"]["periods"][0]["buyerPostCloseOperatingCashMinor"]="-1000"
        r = accretion_dilution_dated_forecast(c)
        self.assertIsNone(r["periods"])
        self.assertEqual(r["computationStatus"],"blocked_debt_funding")

    def test_invalid_dates_terms_policy_and_sources_fail_without_mutation(self):
        for events in ([{"date":"2026-01-20","numerator":0,"denominator":1}],[{"date":"2026-01-20","numerator":True,"denominator":1}],[{"date":"2026-04-01","numerator":2,"denominator":1}],[{"date":"2026-01-20","numerator":2,"denominator":1}]*2,[{"date":"2026-01-20","numerator":2,"denominator":1,"cashRaisedMinor":"10"}]):
            c = config(); c["splitEvents"] = events
            before = deepcopy(c)
            with self.assertRaises(NumericalError): accretion_dilution_dated_forecast(c)
            self.assertEqual(c,before)
        for field,value in [("shareTimingPolicy","retrospective_inferred"),("sourceIdentities",None)]:
            c = config(); c[field] = value
            with self.assertRaises(NumericalError): accretion_dilution_dated_forecast(c)

    def test_sensitivity_retains_close_financing_and_source_identity(self):
        grids = json.loads(Path(__file__).with_name("accretion-sensitivity-fixtures.json").read_text())["cases"]
        for i,case in enumerate(grids):
            s = deepcopy(case["input"])
            s["splitEvents"] = [{"date":"2026-01-16","numerator":2,"denominator":1}]
            c = {"sensitivity":s,"shareTimingPolicy":POLICY,"sourceIdentities":config()["sourceIdentities"]}
            before = deepcopy(c)
            r = accretion_dilution_dated_sensitivity(c)
            self.assertEqual(c,before)
            self.assertEqual(r["blockedCellCount"],0 if i==0 else 4)
            self.assertEqual(len({cell["scenarioSources"]["configurationSha256"] for cell in r["cells"]}),8)
            for cell in r["cells"]:
                for key in ("sourceIdentities","closingDate","reportingGridSha256","financingTermsSha256"):
                    self.assertEqual(cell["scenarioSources"][key],r["scenarioSourceBasis"][key])
            if i==0:
                self.assertEqual(fraction(r["cells"][0]["periods"][0]["weightedAverageUnits"]),Fraction(5405,31))
                self.assertEqual(fraction(r["cells"][0]["periods"][0]["proFormaEps"]),Fraction(-248,5405))

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('accretion-dated-2026-12-04')), 6)

    def test_versioned_sensitivity_reference_study_replays(self):
        self.assertEqual(len(replay('accretion-dated-sensitivity-2026-12-04')), 6)


if __name__=="__main__": unittest.main()
