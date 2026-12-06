"""Hand-calculated GF-M44 construction financing and negative-price cash cases."""

from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.renewable import renewable_v1_1


def renewable_input():
    fixture = Path(__file__).with_name("renewable-fixtures.json")
    return json.loads(fixture.read_text())["cases"][0]["input"]


def construction_case():
    config = renewable_input()
    project = config["project"]
    config["commercialOperationDate"] = "2026-01-01"
    project.update(periodDays=30, openingCashMinor="20")
    project["facilities"][0].update(
        commitmentMinor="1200", openingPrincipalMinor="1200", spreadPpm=120_000,
        maturityDate="2026-03-02",
    )
    period = project["periods"][0]
    project["periods"] = [
        {**period, "startDate": "2026-01-01", "endExclusive": "2026-01-31"},
        {**period, "startDate": "2026-01-31", "endExclusive": "2026-03-02"},
    ]
    interval = config["intervals"][0]
    interval.update(capacityFactorPpm=1_000_000, outageHours=0, curtailmentPpm=0,
                    contractSharePpm=0, merchantPriceMinorPerMwh="2", realizedCreditCashMinor="0")
    config["intervals"] = [interval, dict(interval)]
    return config


class RenewableAcceptanceTests(unittest.TestCase):
    def test_delayed_operation_carries_cash_interest_without_changing_financing(self):
        config = construction_case()
        on_time = renewable_v1_1(config)
        delayed = renewable_v1_1({**config, "commercialOperationDate": "2026-01-31"})
        timely_periods = on_time["projectFinance"]["periods"]
        first, second = delayed["projectFinance"]["periods"]

        self.assertEqual(delayed["modelVersion"], "renewable-1.1.0")
        self.assertEqual(delayed["computationStatus"], "computed")
        self.assertEqual(delayed["experimentStatus"], "not_run")
        self.assertEqual((first["phase"], first["covenantStatus"]), ("construction", "not_tested_construction"))
        self.assertEqual((first["cfadsMinor"], second["cfadsMinor"]), ("0", "1440"))
        self.assertEqual(delayed["generation"][0]["activeHours"], 0)
        # 1200 × .12 × 30/360 = 12 each period. The delay moves the first payment into construction.
        self.assertEqual([p["debt"]["facilities"][0]["interestPaidMinor"] for p in [first, second]], ["12", "12"])
        self.assertEqual([p["debt"]["facilities"][0]["interestPaidMinor"] for p in timely_periods], ["12", "12"])
        self.assertEqual((first["closingCashMinor"], second["closingCashMinor"]), ("8", "236"))
        self.assertEqual(timely_periods[1]["closingCashMinor"], "1676")
        self.assertEqual([first["cashResidualMinor"], second["cashResidualMinor"]], ["0", "0"])
        self.assertEqual(delayed["projectFinance"]["debtTailMinor"], "0")

    def test_unfunded_construction_interest_stops_at_the_missing_terms_boundary(self):
        config = construction_case()
        config["commercialOperationDate"] = "2026-01-31"
        config["project"]["openingCashMinor"] = "0"
        result = renewable_v1_1(config)
        self.assertEqual(result["computationStatus"], "blocked_default_terms_required")
        first, = result["projectFinance"]["periods"]
        self.assertEqual(first["debt"]["facilities"][0]["unpaidInterestMinor"], "12")
        self.assertEqual(result["projectFinance"]["sponsorIrr"]["status"], "unavailable")

        config["project"]["facilities"][0]["interestCapitalization"] = "capitalize"
        with self.assertRaisesRegex(NumericalError, "UNSUPPORTED_FACILITY_CLAUSE"):
            renewable_v1_1(config)

    def test_negative_prices_use_supplied_curtailment_and_keep_the_cash_payment(self):
        config = renewable_input()
        project = config["project"]
        project["periodDays"] = 1
        project["periods"][0]["endExclusive"] = "2024-01-02"
        project["facilities"][0]["maturityDate"] = "2024-01-02"
        config["intervals"][0].update(capacityFactorPpm=1_000_000, outageHours=0,
                                     contractSharePpm=0, merchantPriceMinorPerMwh="-5",
                                     realizedCreditCashMinor="0")
        # 1 MW × 24 h at -5 gives -120. Supplied 25% curtailment leaves 18 MWh and -90.
        for curtailment_ppm, mwh, payment in [(0, "24", "120"), (250_000, "18", "90"), (1_000_000, "0", "0")]:
            supplied = deepcopy(config)
            supplied["intervals"][0]["curtailmentPpm"] = curtailment_ppm
            with self.subTest(curtailment_ppm=curtailment_ppm):
                result = renewable_v1_1(supplied)
                generation = result["generation"][0]
                self.assertEqual(generation["generationMwh"], {"numerator": mwh, "denominator": "1"})
                self.assertEqual(generation["negativeSettlementPaymentMinor"], payment)
                row = result["projectFinance"]["periods"][0]
                self.assertEqual(row["cfadsMinor"], str(-int(payment)))
                self.assertEqual(row["cashResidualMinor"], "0")
