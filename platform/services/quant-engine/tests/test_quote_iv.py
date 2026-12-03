from copy import deepcopy
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.quote_iv import black_forward_price, quote_iv
from quote_iv_reference_inputs import base, cases
from reference_study import execute


class QuoteIVTests(unittest.TestCase):
    def evaluate(self, c):
        original = deepcopy(c)
        result = quote_iv(c)
        self.assertEqual(c, original)
        for row in result.get("quotes", []):
            if row["acceptedForCalibration"]:
                self.assertTrue(row["solver"]["converged"])
                self.assertLessEqual(abs(row["priceResidual"]), float(c["solver"]["priceTolerance"]))
                self.assertLessEqual(row["solver"]["iterations"], c["solver"]["maxIterations"])
                self.assertGreaterEqual(row["impliedVolatility"], 0)
                self.assertFalse(row["illConditioned"])
        return result

    def test_independent_high_precision_prices_vegas_and_closed_form_inverse(self):
        rows = execute({"module":"quote_iv","entry":"quote_iv","cases":cases()})
        self.assertEqual(len(rows),31)
        for case in cases():
            self.evaluate(case["input"])

    def test_analytical_limits_parity_and_annualized_units(self):
        self.assertEqual(black_forward_price(100,80,0.95,0,0.2,"call"),19)
        self.assertEqual(black_forward_price(100,120,1,1,0,"put"),20)
        self.assertAlmostEqual(black_forward_price(100,100,1,1,0.2,"call"),100*math.erf(0.2/(2*math.sqrt(2))),places=12)
        self.assertEqual(black_forward_price(100,100,1,4,0.1,"call"),black_forward_price(100,100,1,1,0.2,"call"))
        for strike in (80,100,120):
            for discount in (0.8,1,1.02):
                call = black_forward_price(100,strike,discount,2,0.3,"call")
                put = black_forward_price(100,strike,discount,2,0.3,"put")
                self.assertAlmostEqual(call-put,discount*(100-strike),places=12)

    def test_known_volatility_round_trips_supplement_independent_oracle(self):
        for strike in (80,100,120):
            for vol in (0.1,0.2,0.4,0.8):
                for kind in ("call","put"):
                    value = black_forward_price(100,strike,0.97,1,vol,kind)
                    c = base(); c["quotes"][0].update(strike=str(strike),optionType=kind,discountFactor="0.97",bid=f"{value:.12f}",ask=f"{value:.12f}")
                    r = self.evaluate(c)["quotes"][0]
                    self.assertTrue(r["acceptedForCalibration"])
                    self.assertAlmostEqual(r["impliedVolatility"],vol,delta=1e-8)

    def test_partial_exclusions_preserve_input_and_valid_quotes(self):
        c = base(); bad = deepcopy(c["quotes"][0]); bad.update(id="bad",bid="9",ask="8"); c["quotes"].append(bad)
        r = self.evaluate(c)
        self.assertEqual((r["acceptedCount"],r["excludedCount"]),(1,1))
        self.assertEqual(r["computationStatus"],"computed_with_exclusions")
        self.assertEqual(r["quotes"][1]["code"],"CROSSED_QUOTE")
        self.assertEqual(r["input"],c)
        changed = deepcopy(c); changed["quotes"][0]["sourceId"]="different-source"
        self.assertNotEqual(r["artifactSha256"],self.evaluate(changed)["artifactSha256"])

    def test_contract_duplicates_and_inconsistent_market_contexts(self):
        c = base(); c["quotes"].append({**c["quotes"][0],"id":"second-source"})
        r = self.evaluate(c)
        self.assertEqual(r["acceptedCount"],0)
        self.assertTrue(all(q["status"]=="duplicate_contract_quote" for q in r["quotes"]))
        c = base(); c["quotes"].append({**c["quotes"][0],"id":"put","optionType":"put","forward":"101"})
        r = self.evaluate(c)
        self.assertEqual(r["acceptedCount"],0)
        self.assertTrue(all(q["status"]=="inconsistent_tenor_market_context" for q in r["quotes"]))

    def test_invalid_roots_dates_nonfinite_values_and_domains(self):
        invalid = [None,[]]
        for key,value in [("volatilityUnit","percent"),("dayCount","ACT/360"),("quotes",[])]:
            c=base(); c[key]=value; invalid.append(c)
        c=base(); c["solver"]["maxIterations"]=False; invalid.append(c)
        c=base(); c["solver"]["priceTolerance"]="0"; invalid.append(c)
        c=base(); c["quotes"].append(deepcopy(c["quotes"][0])); invalid.append(c)
        c=base(); c["quotes"][0]["bid"]=float("inf"); invalid.append(c)
        for c in invalid:
            original=deepcopy(c)
            with self.assertRaises(NumericalError): quote_iv(c)
            self.assertEqual(c,original)
        for key,value in [("forward","0"),("strike","-1"),("discountFactor","0"),("bid","NaN"),("sourceId",[])]:
            c=base(); c["quotes"][0][key]=value
            r=self.evaluate(c)
            self.assertEqual(r["acceptedCount"],0)
            self.assertEqual(r["quotes"][0]["status"],"excluded_invalid_quote")

    def test_bounded_failure_and_conditioning_are_not_repaired(self):
        c=base(); c["solver"]["maxIterations"]=1
        r=self.evaluate(c)["quotes"][0]
        self.assertFalse(r["solver"]["converged"])
        self.assertEqual(r["candidateImpliedVolatility"],2.5)
        self.assertIsNone(r["impliedVolatility"])
        c=base(); c["solver"]["minimumVega"]="100"
        r=self.evaluate(c)["quotes"][0]
        self.assertTrue(r["solver"]["converged"])
        self.assertEqual(r["status"],"ill_conditioned")
        self.assertIsNone(r["impliedVolatility"])
        self.assertAlmostEqual(r["candidateImpliedVolatility"],0.2,delta=1e-8)

    def test_extreme_moneyness_and_zero_time_remain_finite(self):
        for forward,strike in [(1e-12,1e6),(1e6,1e-12),(100,100)]:
            for t,vol in [(0,0),(1,0),(1,0.2),(50,5)]:
                for kind in ("call","put"):
                    value=black_forward_price(forward,strike,1,t,vol,kind)
                    self.assertTrue(math.isfinite(value)); self.assertGreaterEqual(value,0)
        for arguments in [(0,100,1,1,0.2,"call"),(100,100,1,1,-1,"call"),(100,100,1,1,float("nan"),"call")]:
            with self.assertRaises(NumericalError): black_forward_price(*arguments)


if __name__=="__main__":
    unittest.main()
