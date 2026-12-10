from copy import deepcopy
from decimal import Decimal, ROUND_HALF_EVEN
import unittest

from gefi_quant.funding_runoff import funding_runoff_sensitivity
from gefi_quant.reference_common import NumericalError
from test_liquidity_stress import asset, config, flow


def funding_input():
    ladder = config()
    ladder["flows"] = [
        flow("receipt", "inflow", 50),
        flow("bill", "outflow", 40),
        flow("later", "outflow", 20, "2024-03-01"),
    ]
    ladder["collateral"] = [{**asset(), "faceMinor": "40"}]
    ladder["scenario"].update(inflowMultiplier="0.5", outflowMultiplier="1.5",
                              inflowDelayDays=1, collateralHaircut="0.2")
    cohort = dict(id="nmd", sourceId="nmd-snapshot", settlementDate="2024-02-29",
                  openingBalanceMinor="100")
    profiles = [
        dict(id=name, ownerId="treasury", sourceId="scenario-paper",
             effectiveDate="2024-02-28", rates={"nmd": rate})
        for name, rate in [("baseline", "0.1"), ("adverse", "0.5"), ("severe", "1")]
    ]
    return dict(ladder=ladder, cohorts=[cohort], profiles=profiles,
                baselineId="baseline", requestedAssurance="none")


class FundingRunoffTests(unittest.TestCase):
    def test_joint_shocks_against_independent_decimal_cash_bridge(self):
        candidate = funding_input()
        snapshot = deepcopy(candidate)
        output = funding_runoff_sensitivity(candidate)
        contractual = output["contractualLadder"]
        # Day two receipt 25 + collateral 16, contractual bills 60 and 30.
        before_runoff = Decimal(100) - Decimal(40) * Decimal("1.5")
        cash_in = Decimal(50) * Decimal("0.5") + Decimal(40) * Decimal("0.8") * Decimal("0.5")
        contractual_close = before_runoff + cash_in - Decimal(20) * Decimal("1.5")
        self.assertEqual(int(contractual["closingFreeMinor"]), contractual_close)
        for item in output["profiles"]:
            with self.subTest(profile=item["profile"]["id"]):
                runoff = (Decimal(100) * Decimal(item["profile"]["rates"]["nmd"])).quantize(
                    Decimal(1), rounding=ROUND_HALF_EVEN
                )
                result = item["ladder"]
                self.assertEqual(int(item["scheduledRunoff"][0]["amountMinor"]), runoff)
                self.assertEqual(result["collateral"][0]["fundingSourceId"], "bond-principal")
                if runoff > before_runoff:
                    cutoff = result["firstUnmetObligation"]
                    self.assertEqual(cutoff["id"], "nmd")
                    self.assertEqual(cutoff["date"], "2024-02-29")
                    self.assertEqual(int(cutoff["gapMinor"]), runoff - before_runoff)
                    self.assertEqual(result["daysCovered"], 1)
                    self.assertEqual(item["coveredDaysChangeFromBaseline"], -3)
                    self.assertEqual(result["collateral"][0]["state"], "scheduled")
                    self.assertEqual(int(result["closingFreeMinor"]), before_runoff)
                else:
                    self.assertIsNone(result["firstUnmetObligation"])
                    self.assertEqual(result["daysCovered"], 4)
                    self.assertEqual(item["coveredDaysChangeFromBaseline"], 0)
                    self.assertEqual(int(result["closingFreeMinor"]), contractual_close - runoff)
                    self.assertEqual(result["collateral"][0]["state"], "monetized_once")
                self.assertEqual(result["closingRestrictedMinor"], "40")
                self.assertIsNone(result["regulatory"]["LCR"])
                self.assertIsNone(result["regulatory"]["NSFR"])
                for period in result["periods"]:
                    for pool in ("free", "restricted"):
                        row = period[pool]
                        self.assertEqual(int(row["openingMinor"]) + int(row["availableInflowsMinor"])
                                         - int(row["paidOutflowsMinor"]), int(row["closingMinor"]))
        self.assertEqual(candidate, snapshot)
        self.assertEqual(output["experimentStatus"], "not_run")
        self.assertEqual(output["assurance"], "unsupported_complete_workload")

    def test_exact_posting_at_and_above_javascript_safe_integer(self):
        candidate = funding_input()
        candidate["ladder"]["openingCashMinor"] = "9007199254741000"
        candidate["cohorts"][0]["openingBalanceMinor"] = "9007199254740993"
        candidate["profiles"][0]["rates"]["nmd"] = "0.5"
        candidate["profiles"][1]["rates"]["nmd"] = "1"
        candidate["profiles"][2]["rates"]["nmd"] = "0"
        output = funding_runoff_sensitivity(candidate)
        self.assertEqual([p["scheduledRunoff"][0]["amountMinor"] for p in output["profiles"]],
                         ["4503599627370496", "9007199254740993", "0"])
        self.assertEqual(output["profiles"][1]["ladder"]["firstUnmetObligation"]["gapMinor"], "53")
        self.assertEqual(output["profiles"][2]["ladder"]["closingFreeMinor"], "9007199254740951")
        self.assertEqual(output, funding_runoff_sensitivity(candidate))
        candidate["profiles"][0]["rates"]["nmd"] = "0.4"
        self.assertNotEqual(output["configurationSha256"],
                            funding_runoff_sensitivity(candidate)["configurationSha256"])

    def test_multiple_cohorts_use_independent_rates_and_explicit_dates(self):
        candidate = funding_input()
        candidate["cohorts"].append(dict(
            id="other", sourceId="other-snapshot", settlementDate="2024-03-02", openingBalanceMinor="7",
        ))
        for item in candidate["profiles"]:
            item["rates"]["other"] = "0.5"
        output = funding_runoff_sensitivity(candidate)
        self.assertEqual(output["profiles"][0]["scheduledRunoff"][1]["amountMinor"], "4")
        self.assertEqual(output["profiles"][0]["ladder"]["closingFreeMinor"], "37")
        self.assertIn("other", [event["id"] for event in output["profiles"][1]["ladder"]["unprocessedEvents"]])

    def test_duplicate_capacity_is_rejected(self):
        for field, value in [("id", "bill"), ("sourceId", "source-bill"),
                             ("id", "bond"), ("sourceId", "bond-principal")]:
            candidate = funding_input()
            candidate["cohorts"][0][field] = value
            with self.subTest(field=field, value=value), self.assertRaisesRegex(NumericalError, "DUPLICATE_FUNDING_CAPACITY"):
                funding_runoff_sensitivity(candidate)
        candidate = funding_input()
        candidate["cohorts"].append({**candidate["cohorts"][0], "id": "another"})
        with self.assertRaisesRegex(NumericalError, "DUPLICATE_FUNDING_CAPACITY"):
            funding_runoff_sensitivity(candidate)

    def test_invalid_profile_policy_and_bounds(self):
        examples = [
            ("RUNOFF_COHORT_COVERAGE", lambda c: c["profiles"][0].update(rates={})),
            ("RUNOFF_COHORT_COVERAGE", lambda c: c["profiles"][0]["rates"].update(extra="0")),
            ("RUNOFF_RATE_RANGE", lambda c: c["profiles"][0]["rates"].update(nmd="1.01")),
            ("RUNOFF_RATE_RANGE", lambda c: c["profiles"][0]["rates"].update(nmd="-0.01")),
            ("FUTURE_POLICY", lambda c: c["profiles"][0].update(effectiveDate="2024-02-29")),
            ("DUPLICATE_RUNOFF_PROFILE", lambda c: c["profiles"][1].update(id="baseline")),
            ("UNKNOWN_RUNOFF_BASELINE", lambda c: c.update(baselineId="unknown")),
            ("OUTSIDE_LADDER_HORIZON", lambda c: c["cohorts"][0].update(settlementDate="2024-03-03")),
            ("PROFILE_LIMIT", lambda c: c.update(profiles=c["profiles"] * 6)),
            ("COHORT_LIMIT", lambda c: c.update(cohorts=[])),
        ]
        for code, apply in examples:
            with self.subTest(code=code):
                candidate = funding_input()
                apply(candidate)
                with self.assertRaisesRegex(NumericalError, code):
                    funding_runoff_sensitivity(candidate)

    def test_proof_required_is_blocked(self):
        candidate = funding_input()
        candidate["requestedAssurance"] = "proof_required"
        output = funding_runoff_sensitivity(candidate)
        self.assertEqual(output["computationStatus"], "blocked")
        self.assertEqual(output["code"], "UNSUPPORTED_CAPABILITY")
        self.assertNotIn("profiles", output)
