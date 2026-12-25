"""GF-M92 reserve intervals against ranks and bounds worked out by hand."""
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.reserving_intervals import reserve_interval

# The largest size is 30, from an error of -30. It is neither first nor last.
TWELVE = (4, -7, 1, -30, 9, 2, -3, 12, 5, -6, 8, 11)


def past(first, errors, maturity=36):
    return [{"accidentYear": first + i, "maturityMonths": maturity, "method": "chain_ladder",
             "resolvedDate": f"{first + i + 3}-12-31", "signedErrorMinor": str(e)} for i, e in enumerate(errors)]


def request(calibration=None, **change):
    return {"currency": "USD", "minorDigits": 2, "method": "chain_ladder", "targetAccidentYear": 2010, "maturityMonths": 36,
            "valuationDate": "2012-12-31", "outstandingMinor": "5", "requestedAssurance": "none",
            "calibration": past(1990, TWELVE) if calibration is None else calibration, **change}


class ReservingIntervalTests(unittest.TestCase):
    def refused(self, code, body):
        with self.assertRaises(NumericalError) as raised:
            reserve_interval(body)
        self.assertEqual(raised.exception.code, code)

    def test_twelve_years_use_the_largest_error(self):
        # 0.9 x (12 + 1) = 11.7, so the 12th smallest size: 5 - 30 and 5 + 30.
        r = reserve_interval(request())
        self.assertEqual((r["orderStatisticRank"], r["lowerMinor"], r["upperMinor"], r["widthMinor"]), (12, "-25", "35", "60"))

    def test_twenty_years_use_the_nineteenth_error(self):
        # 0.9 x (20 + 1) = 18.9, so the 19th of the sizes 1 to 20.
        r = reserve_interval(request(past(1980, range(20, 0, -1))))
        self.assertEqual((r["orderStatisticRank"], r["lowerMinor"], r["upperMinor"], r["widthMinor"]), (19, "-14", "24", "38"))

    def test_eleven_years_are_too_few(self):
        r = reserve_interval(request(past(1990, TWELVE[:11])))
        self.assertEqual((r["computationStatus"], r["reason"], r["calibrationCount"]),
                         ("unavailable", "insufficient_resolved_cohorts", 11))
        self.assertEqual((r["lowerMinor"], r["upperMinor"], r["widthMinor"]), (None, None, None))

    def test_at_most_fifty_years(self):
        self.assertEqual(reserve_interval(request(past(1940, [1] * 50)))["calibrationCount"], 50)
        self.refused("CALIBRATION_LIMIT", request(past(1940, [1] * 51)))

    def test_age_and_valuation_date_agree(self):
        self.refused("INVALID_INTERVAL_MATURITY", request(past(1990, TWELVE, 30), maturityMonths=30, valuationDate="2011-12-31"))
        self.refused("INVALID_INTERVAL_MATURITY", request(valuationDate="2013-12-31"))

    def test_unknown_currency_or_method(self):
        with self.assertRaises(NumericalError):
            reserve_interval(request(currency="usd"))
        rows = [{**row, "method": "average"} for row in past(1990, TWELVE)]
        self.refused("RESERVING_POLICY", request(rows, method="average"))

    def test_unsuitable_past_years_are_refused(self):
        rows = past(1990, TWELVE)
        for change in ({"accidentYear": 1990, "resolvedDate": "1993-12-31"}, {"method": "bornhuetter_ferguson"},
                       {"maturityMonths": 24}, {"resolvedDate": "2003-12-31"},
                       {"accidentYear": 2010, "resolvedDate": "2013-12-31"}):
            with self.subTest(change):
                self.refused("CALIBRATION_CONTEXT", request([*rows[:-1], {**rows[-1], **change}]))

    def test_error_known_only_after_the_valuation(self):
        def at_twelve_months(last):
            return request([*past(1990, TWELVE[:11], 12), *past(last, [1], 12)], maturityMonths=12, valuationDate="2010-12-31")
        self.assertEqual(reserve_interval(at_twelve_months(2007))["calibrationCount"], 12)
        self.refused("CALIBRATION_CONTEXT", at_twelve_months(2008))

    def test_proof_is_not_available(self):
        self.assertEqual(reserve_interval(request(requestedAssurance="proof_required"))["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
