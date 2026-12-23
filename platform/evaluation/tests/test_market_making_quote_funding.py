from fractions import Fraction
import unittest

from gefi_quant.market_making import market_making
from market_making_quote_funding import BidEvent, BidFunding, check_bid_funding


class WorkingBidFundingTests(unittest.TestCase):
    def test_opening_cash_covers_bid_and_fixed_fee_exactly(self):
        self.assertEqual(
            check_bid_funding(404, 1, [BidEvent("post", "a", 4, 100)]),
            BidFunding(404, 404),
        )
        self.assertEqual(
            check_bid_funding(403, 1, [BidEvent("post", "a", 4, 100)]),
            BidFunding(403, 0, "a", 1),
        )

    def test_cancel_request_does_not_release_cash(self):
        events = [
            BidEvent("post", "a", 4, 100),
            BidEvent("cancel_request", "a"),
            BidEvent("post", "b", 7, 100),
        ]
        self.assertEqual(check_bid_funding(1000, 0, events), BidFunding(1000, 400, "b", 100))

    def test_pending_cancel_allows_fill_then_ack_releases_only_remainder(self):
        events = [
            BidEvent("post", "a", 4, 100),
            BidEvent("cancel_request", "a"),
            BidEvent("fill", "a", 1),
            BidEvent("cancel_confirmed", "a"),
            BidEvent("post", "b", 7, 100),
        ]
        completed = check_bid_funding(1000, 1, events)
        self.assertEqual(completed, BidFunding(899, 707))
        self.assertEqual(completed.free_minor, 192)

    def test_invalid_lifecycle_and_non_integer_money(self):
        post = BidEvent("post", "a", 1, 100)
        for invalid in [
            [post, post],
            [post, BidEvent("fill", "a", 2)],
            [post, BidEvent("cancel_confirmed", "a")],
            [post, BidEvent("cancel_request", "a"), BidEvent("cancel_confirmed", "a"),
             BidEvent("fill", "a", 1)],
            [BidEvent("post", "a", 1, 100.0)],
        ]:
            with self.subTest(events=invalid), self.assertRaises(ValueError):
                check_bid_funding(100, 0, invalid)

    def test_existing_paper_producer_posts_overlapping_bids_above_cash(self):
        report = market_making({
            "instrumentId": "synthetic", "tickSize": "0.01", "quoteSize": 1,
            "inventoryLimit": 2, "riskAversion": "0.1", "volatility": "1",
            "liquidityK": "1.5", "horizonSeconds": "10", "markoutSeconds": "1",
            "initialCash": "150", "initialInventory": 0, "requestedAssurance": "none",
            "events": [
                {"seq": 1, "time": "0", "type": "mid", "price": "100"},
                {"seq": 2, "time": "1", "type": "mid", "price": "100"},
            ],
            "variants": [{"id": "paper", "cancelLatencySeconds": "2", "fillPolicy": "touch"}],
        })["variants"][0]
        self.assertEqual(report["fills"], [])
        bids = [q for q in report["quotes"] if q["side"] == "bid"]
        self.assertEqual([q["state"] for q in bids], ["unfilled_at_end"] * 2)
        cents = [100 * Fraction(int(q["price"]["exact"]["numerator"]),
                                int(q["price"]["exact"]["denominator"])) for q in bids]
        # Independent quote formula at inventory zero: floor cents of
        # 100 - (0.1 * remaining_seconds + 20 * ln(16/15)) / 2.
        self.assertEqual(cents, [9885, 9890])
        a, b = [q["id"] for q in bids]
        events = [BidEvent("post", a, 1, int(cents[0])), BidEvent("cancel_request", a),
                  BidEvent("post", b, 1, int(cents[1]))]
        self.assertEqual(check_bid_funding(15000, 0, events), BidFunding(15000, 9885, b, 4775))


if __name__ == "__main__":
    unittest.main()
