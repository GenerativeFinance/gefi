"""GF-M46 re-underwriting-1.0.0 declaration held to its producer, frozen evidence and hand money (#158).

Arithmetic on public synthetic fixtures only: comparable coverage and valuation accuracy remain unmeasured.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.real_estate import underwrite_acquisition

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
NAME = "re-underwriting-1.0.0"


def half_even(value: Fraction) -> int:
    q, r = divmod(value.numerator, value.denominator)
    return q + int(2 * r > value.denominator or (2 * r == value.denominator and q % 2))


class ReUnderwritingDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.example = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))
        for validator in (cls.inputs, cls.outputs):
            validator.check_schema(validator.schema)
        errors = cls.declaration["errors"]
        cls.codes = set(errors["modelCodes"]) | set(errors["debtCodes"]) | set(errors["sharedCodes"])

    def valid(self, validator, value):
        return not list(validator.iter_errors(value))

    def test_declares_every_required_contract_field(self):
        for key in ("units", "horizon", "rounding", "missingValues", "permittedUse", "limitations", "inputSchema",
                    "outputSchema", "errors", "proof"):
            self.assertTrue(self.declaration[key], key)
        self.assertEqual((self.declaration["proof"], self.declaration["capability"]),
                         ("unsupported_complete_workload", "deterministic"))

    def test_producer_protocol_and_frozen_study_bytes_are_pinned(self):
        producer = self.declaration["producer"]
        self.assertEqual(producer["entry"], f"{underwrite_acquisition.__module__}.{underwrite_acquisition.__name__}")
        self.assertEqual(producer["modelVersionId"], producer["version"].replace(".", "_"))
        registered = self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            with self.subTest(path=item["path"]):
                self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"],
                          self.declaration["issue"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (registered["profile"], registered["inputs"]["sha256"]))
        plans = {p["id"]: p for p in json.loads((PLATFORM / "ci/financial-owner-reference-plans.json").read_text())}
        plan = plans[registered["profile"]]
        self.assertEqual((plan["unitBinding"]["algorithmVersion"], plan["producer"]), (producer["version"], producer["entry"]))

    def test_dependencies_are_the_producer_import_closure(self):
        producer = self.declaration["producer"]
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(PLATFORM / "services/quant-engine"),
                                 relative], check=True, capture_output=True, text=True).stdout
        closure = {f"services/quant-engine/{p}" for p in json.loads(report)[relative]}
        self.assertEqual({d["path"] for d in producer["dependencies"]}, closure)

    def test_reused_contracts_are_the_declared_sources(self):
        renewable = json.loads((DECLARATIONS / "renewable-1.1.0.json").read_text())
        self.assertEqual(self.declaration["outputSchema"]["$defs"]["irr"], renewable["outputSchema"]["$defs"]["irr"])
        debt_path = DECLARATIONS / "debt-1.0.0.json"
        if debt_path.exists():  # once #160's declaration shares the tree
            debt = json.loads(debt_path.read_text())
            self.assertEqual(self.declaration["outputSchema"]["$defs"]["debtPeriod"],
                             debt["outputSchema"]["oneOf"][0]["properties"]["periods"]["items"])
            self.assertEqual(self.declaration["inputSchema"]["$defs"]["facility"],
                             debt["inputSchema"]["properties"]["facilities"]["items"])

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        rows = replay(self.declaration["evidence"]["registered"]["profile"])
        self.assertEqual(len(rows), 7)
        statuses = []
        for row in rows:
            with self.subTest(case=row["id"]):
                before = deepcopy(row["input"])
                if "errorCode" in row["observed"]:
                    with self.assertRaises(NumericalError) as error:
                        underwrite_acquisition(row["input"])
                    self.assertEqual(error.exception.code, row["observed"]["errorCode"])
                    self.assertIn(error.exception.code, self.codes)
                else:
                    self.inputs.validate(row["input"])
                    self.outputs.validate(row["observed"])
                    self.assertEqual(underwrite_acquisition(row["input"]), row["observed"])
                    statuses.append(row["observed"]["computationStatus"])
                self.assertEqual(row["input"], before)
        self.assertEqual(sorted(set(statuses)), ["blocked_default_terms_required", "funded_scenario", "unfunded_scenario"])

    def test_hand_worked_example_reconciles_with_independent_integers(self):
        supplied = deepcopy(self.example["input"])
        self.inputs.validate(supplied)
        observed = underwrite_acquisition(supplied)
        self.outputs.validate(observed)
        self.assertEqual(observed, self.example["output"])
        self.assertEqual(supplied, self.example["input"])
        year = observed["periods"][0]
        # Rent: 300 fully let less 20 concessions, plus 200 at 50%; NOI adds 10 other income and deducts 150 opex.
        effective = 300 - 20 + half_even(Fraction(200 * 500_000, 1_000_000))
        noi = effective + 10 - 150
        interest = half_even(Fraction(1200 * 50_000, 1_000_000) * Fraction(365, 365))
        self.assertEqual((year["effectiveRentMinor"], year["noiMinor"], year["debtServiceDueMinor"]), ("380", str(noi), str(interest)))
        frac = lambda r: Fraction(int(r["numerator"]), int(r["denominator"]))
        self.assertEqual(frac(year["dscr"]), Fraction(noi, interest))
        self.assertEqual(frac(year["noiDebtServiceBreakEvenOccupancy"]), Fraction(150 + interest - 10 + 20, 500))
        self.assertEqual(frac(year["cashOnCash"]), Fraction(noi - interest, 900))
        self.assertEqual(frac(observed["entryCapRate"]), Fraction(noi, 2000))
        # Cash: 900 equity - 2100 acquisition + 1200 draw + NOI - interest, all distributed above a zero reserve.
        self.assertEqual((year["investorDistributionMinor"], year["closingCashMinor"]), (str(900 - 2100 + 1200 + noi - interest), "0"))
        # Exit at 8%: 250 / 0.08 = 3125 gross; 2% is 62.5 -> 62 half-even, plus 10 fixed; 1200 loan repaid.
        exit_ = observed["exit"]
        gross = half_even(Fraction(250 * 1_000_000, 80_000))
        selling = half_even(Fraction(gross * 20_000, 1_000_000)) + 10
        self.assertEqual((exit_["grossSaleMinor"], exit_["sellingCostsMinor"], exit_["equityExitAfterPayoffRequirementMinor"]),
                         (str(gross), str(selling), str(gross - selling - 1200)))
        self.assertEqual(observed["exitSensitivities"][0]["equityExitAfterPayoffRequirementMinor"],
                         str(2500 - (half_even(Fraction(2500 * 20_000, 1_000_000)) + 10) - 1200))
        # Exactly one 365-day year, so each IRR is end / start - 1 within the declared bracket.
        investor = (180 + gross - selling - 1200) / 900 - 1
        prop = (noi + gross - selling) / 2100 - 1
        for irr, expected in ((observed["investorIrr"], investor), (observed["propertyIrr"], prop)):
            self.assertEqual(irr["status"], "unique")
            self.assertAlmostEqual(irr["annualRate"], expected, delta=1e-9)
        self.assertEqual(observed["investorCashFlows"], [{"date": "2026-01-01", "amountMinor": "-900"},
                                                         {"date": "2027-01-01", "amountMinor": str(180 + gross - selling - 1200)}])

    def test_unfunded_and_blocked_paths_keep_their_shapes(self):
        unfunded = deepcopy(self.example["input"])
        unfunded["exitCapRatePpm"] = 1_000_000
        self.inputs.validate(unfunded)
        observed = underwrite_acquisition(unfunded)
        self.outputs.validate(observed)
        # 250 / 1.0 = 250 gross, 5 + 10 costs: 235 net against a 1200 payoff leaves a 965 exit gap.
        self.assertEqual((observed["computationStatus"], observed["exit"]["exitFundingGapMinor"], observed["investorIrr"]["reason"]),
                         ("unfunded_scenario", "965", "unfunded_scenario"))
        blocked = deepcopy(self.example["input"])
        blocked["periods"].append(deepcopy(blocked["periods"][0]))
        blocked["periods"][1].update(startDate="2027-01-01", endExclusive="2028-01-01")
        blocked["periods"][1]["debtActions"][0]["drawMinor"] = "0"
        blocked["periods"][0]["propertyOperatingExpensesMinor"] = "1000"
        self.inputs.validate(blocked)
        observed = underwrite_acquisition(blocked)
        self.outputs.validate(observed)
        self.assertEqual((observed["computationStatus"], observed["exit"], observed["investorIrr"]["reason"]),
                         ("blocked_default_terms_required", None, "incomplete_default_path"))
        self.assertNotIn("propertyIrr", observed)
        forged = deepcopy(observed)
        forged["propertyIrr"] = self.example["output"]["propertyIrr"]
        self.assertFalse(self.valid(self.outputs, forged))

    def test_structural_refusals_agree_between_schema_and_producer(self):
        base = self.example["input"]
        cases = []
        def change(label, mutate):
            supplied = deepcopy(base)
            mutate(supplied)
            cases.append((label, supplied))
        for value in (None, 1, "1.5", "-0", "01", "-5"):
            change(f"opex={value!r}", lambda s, v=value: s["periods"][0].update(propertyOperatingExpensesMinor=v))
        change("NOI after interest", lambda s: s.update(noiDefinition="noi_after_interest"))
        change("assumed debt policy", lambda s: s.update(financingPolicy="assume_existing_debt"))
        change("zero price", lambda s: s.update(purchasePriceMinor="0"))
        change("assumed principal", lambda s: s["facilities"][0].update(openingPrincipalMinor="1"))
        change("occupancy above one", lambda s: s["periods"][0]["rentRoll"][0].update(occupancyPpm=1_000_001))
        change("zero exit cap", lambda s: s.update(exitCapRatePpm=0))
        change("too many scenarios", lambda s: s.update(exitCapScenariosPpm=[100_000] * 21))
        change("no periods", lambda s: s.update(periods=[]))
        change("extra key", lambda s: s.update(extra="0"))
        for label, supplied in cases:
            with self.subTest(case=label):
                self.assertFalse(self.valid(self.inputs, supplied))
                with self.assertRaises(NumericalError) as error:
                    underwrite_acquisition(supplied)
                self.assertIn(error.exception.code, self.codes)

    def test_producer_only_refusals_are_declared(self):
        def change(mutate):
            supplied = deepcopy(self.example["input"])
            mutate(supplied)
            return supplied
        cases = (
            ("leap-year 366-day period", change(lambda s: s.update(acquisitionDate="2027-06-01") or s["periods"][0].update(
                startDate="2027-06-01", endExclusive="2028-06-01")), "ANNUAL_365_DAY_GRID_REQUIRED"),
            ("start after acquisition", change(lambda s: s["periods"][0].update(startDate="2026-01-02", endExclusive="2027-01-02")),
             "ANNUAL_365_DAY_GRID_REQUIRED"),
            ("duplicate rent line", change(lambda s: s["periods"][0]["rentRoll"][1].update(id="unit-a")), "DUPLICATE_RENT_LINE"),
            ("concession above occupied rent", change(lambda s: s["periods"][0]["rentRoll"][1].update(concessionsMinor="101")),
             "CONCESSIONS_EXCEED_OCCUPIED_RENT"),
            ("non-prepayable at exit", change(lambda s: s["facilities"][0].update(prepayAllowed=False)), "EXIT_PAYOFF_TERMS_REQUIRED"),
            ("unknown facility action", change(lambda s: s["periods"][0]["debtActions"][0].update(facilityId="other")),
             "FACILITY_ACTION_ID"),
            ("int64 price", change(lambda s: s.update(purchasePriceMinor=str(2**63 - 1))), "AMOUNT_RANGE"),
        )
        for label, supplied, code in cases:
            with self.subTest(case=label):
                self.inputs.validate(supplied)
                with self.assertRaises(NumericalError) as error:
                    underwrite_acquisition(supplied)
                self.assertEqual(error.exception.code, code)
                self.assertIn(code, self.codes)


if __name__ == "__main__":
    unittest.main()
