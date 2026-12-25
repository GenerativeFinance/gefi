"""Boundaries and refusals of the depeg monitor and wallet risk models (#1236).

Expected values follow from the inputs and are explained in the comments.
"""

import unittest

import depeg_monitor_cases as peg
import wallet_risk_cases as wallet
from gefi_quant.cash import NumericalError
from gefi_quant.depeg_monitor import depeg_monitor
from gefi_quant.wallet_risk import wallet_risk
from wallet_risk_cases import I, M, S, X, Y, label, t


class Limits(unittest.TestCase):
    def refused(self, code, run, config):
        with self.assertRaises(NumericalError) as caught:
            run(config)
        self.assertEqual(caught.exception.code, code)


class DepegLimits(Limits):
    def prices(self, *mids, **policy):
        """One venue for each price, with no spread."""
        c = peg.config()
        c["quotes"] = [
            peg.q(f"V{i}", "2026-12-01T11:59:30Z", mid, mid)
            for i, mid in enumerate(mids)
        ]
        c["policy"].update(policy)
        return c

    def decision(self, config, venue):
        rows = depeg_monitor(config)["venueDecisions"]
        return next(r["decision"] for r in rows if r["venueId"] == venue)

    def test_prices(self):
        # The two middle prices are 1 and 1.001, so the price is 1.0005.
        r = depeg_monitor(self.prices("1", "1", "1.001", "1.001"))
        self.assertEqual(r["deviationBpsPosted"], "5.00")
        # 0.375 rounds to the even 0.38. Rounding down would give 0.37.
        r = depeg_monitor(self.prices(*["1.0000375"] * 3))
        self.assertEqual(r["deviationBpsPosted"], "0.38")
        # 0.495 against a reference of 0.5 is 1% low.
        c = self.prices(*["0.495"] * 3)
        c["pegHistory"][0]["referenceValue"] = "0.5"
        self.assertEqual(depeg_monitor(c)["deviationBpsPosted"], "-100.00")

    def test_peg_history(self):
        c = self.prices("2", "2", "2")
        new = {**c["pegHistory"][0], "effectiveFrom": c["asOf"], "referenceValue": "2"}
        c["pegHistory"].append(new)
        self.assertEqual(depeg_monitor(c)["deviationBpsPosted"], "0.00")
        c["pegHistory"].reverse()
        self.refused("PEG_HISTORY_ORDER", depeg_monitor, c)

    def test_exchange_rate(self):
        c = peg.config()
        older = {**c["fxRates"][0], "observedAt": "2026-12-01T11:58:00Z"}
        c["fxRates"].append({**older, "rate": "1", "sourceId": "older"})
        c["policy"]["maxFxAgeSeconds"] = 60  # the newest rate is 60 seconds old
        row = depeg_monitor(c)["venueDecisions"][2]
        self.assertEqual(row["fx"]["sourceId"], "fx-feed")
        self.assertEqual(row["decision"], "eligible")

    def test_quotes(self):
        c = self.prices("1", "1", "1", maxQuoteAgeSeconds=30, minDepthPeg="2000000")
        self.assertEqual(self.decision(c, "V0"), "eligible")
        c["quotes"][0].update(bid="0.9975", ask="1.0025")  # 50 basis points
        self.assertEqual(self.decision(c, "V0"), "eligible")
        c["quotes"][0]["observedAt"] = "2026-12-01T12:00:01Z"
        self.assertEqual(self.decision(c, "V0"), "excluded_after_cutoff")

    def test_outliers(self):
        c = self.prices("1", "1", "1.01")  # exactly the band of 100 basis points
        self.assertEqual(self.decision(c, "V2"), "eligible")
        c = self.prices("1", "1", "1", "1.02")
        self.assertEqual(self.decision(c, "V3"), "excluded_outlier")

    def test_reserve_documents(self):
        c = peg.config()
        first = c["reserveDocuments"][0]
        c["policy"]["maxReserveAgeDays"] = 31
        first["publishedAt"] = "2026-10-31T23:00:00Z"
        older = {"documentId": "D3", "periodEnd": "2026-09-30"}
        c["reserveDocuments"].append(
            {**first, **older, "publishedAt": "2026-11-25T09:00:00Z"}
        )
        c["reserveDocuments"][1]["publishedAt"] = "2026-12-01T12:00:01Z"
        reserve = depeg_monitor(c)["reserve"]
        self.assertEqual((reserve["latestDocumentId"], reserve["status"]), ("D1", "fresh"))
        self.assertEqual(reserve["notYetPublishedAtCutoff"], ["D2"])
        first["kind"] = "blog_post"
        self.refused("RESERVE_DOCUMENT_KIND", depeg_monitor, c)

    def test_redemption_that_is_not_available(self):
        c = peg.config()
        self.assertFalse(depeg_monitor(c)["redemption"]["impaired"])
        c["redemption"]["available"] = False
        self.assertTrue(depeg_monitor(c)["redemption"]["impaired"])

    def test_alert_levels(self):
        def alert(mid, previous=None):
            c = self.prices(mid, mid, mid)
            c["previousAlert"] = previous
            row = depeg_monitor(c)["alert"]
            return row["action"], row["state"]

        # The limits are 10, 25 and 100 basis points, above or below the peg.
        self.assertEqual(alert("1.0025"), ("open", "warning"))
        self.assertEqual(alert("1.01"), ("open", "alert"))
        self.assertEqual(alert("0.99"), ("open", "alert"))
        held = ("continue_held_by_hysteresis", "warning")
        self.assertEqual(alert("1.001", peg.warning()), held)
        self.assertEqual(alert("1.0009", peg.warning()), ("resolve", "normal"))
        # The last reminder was exactly 3,600 seconds ago.
        due = peg.warning("2026-12-01T11:00:00Z")
        self.assertEqual(alert("1.003", due), ("renotify", "warning"))
        easing = {**peg.warning(), "state": "alert"}
        self.assertEqual(alert("1.003", easing), ("continue_suppressed", "warning"))

    def test_previous_alert(self):
        c = peg.config()
        c["previousAlert"] = {**peg.warning(), "state": "normal"}
        self.refused("ALERT_STATE", depeg_monitor, c)
        c["previousAlert"] = peg.warning("2026-12-01T09:59:59Z")
        self.refused("ALERT_CHRONOLOGY", depeg_monitor, c)


class WalletLimits(Limits):
    def graph(self, *transfers, labels=()):
        c = wallet.config()
        c.update(transfers=list(transfers), labels=list(labels))
        c.update(clusters=[], retractions=[])
        return c

    def exposure(self, *transfers, direction="inbound", **changes):
        """The sanctions exposure when X is a sanctioned wallet."""
        listed = label("L", X, "sanctions", "verified_identity", "2026-11-01")
        result = wallet_risk({**self.graph(*transfers, labels=[listed]), **changes})
        return result["dimensions"][0][direction]

    def status(self, config, name):
        rows = wallet_risk(config)["labelDecisions"]
        return next(r["status"] for r in rows if r["labelId"] == name)

    def test_transfers(self):
        for row, code in (
            (t("a", M, S, 2**256, 105), "INVALID_BASE_UNITS"),
            (t("a", M, S, 1, 105, "bridge_in", "ethereum"), "BRIDGE_CONTEXT"),
            (t("a", M, S, 1, 105, "mint", "polygon"), "TRANSFER_KIND"),
            (t("a", S, S, 1, 105), "SELF_TRANSFER"),
        ):
            with self.subTest(code):
                self.refused(code, wallet_risk, self.graph(row))

    def test_first_block_and_dust(self):
        # The dust limit is 10 and the first block is 100.
        result = wallet_risk(
            self.graph(
                t("first", M, S, 10, 100), t("in", M, S, 3, 105), t("out", S, M, 5, 105)
            )
        )
        totals = result["inboundReconciliation"]
        self.assertEqual(totals["finalizedInboundBaseUnits"], "10")
        self.assertEqual(totals["dustExcludedBaseUnits"], "3")

    def test_labels_and_clusters_are_unique_and_consistent(self):
        for key, code in (
            ("clusters", "CLUSTER_CONTEXT"),
            ("retractions", "RETRACTION_CONTEXT"),
            ("labels", "LABEL_CONTEXT"),
        ):
            c = wallet.config()
            c[key].append(dict(c[key][0]))
            with self.subTest(key):
                self.refused(code, wallet_risk, c)
        c = wallet.config()
        c["clusters"][0]["members"] = [Y, Y]
        self.refused("CLUSTER_MEMBERS", wallet_risk, c)
        c = wallet.config()
        c["labels"][2]["chain"] = "polygon"  # its cluster is on ethereum
        self.refused("LABEL_BASIS", wallet_risk, c)

    def test_label_dates(self):
        c = wallet.config()  # as of 2026-12-01, labels last 365 days
        c["labels"][0]["observedOn"] = "2026-12-01"
        c["labels"][1]["observedOn"] = "2025-12-01"
        c["retractions"][0]["retractedOn"] = "2026-12-01"
        c["clusters"][0]["observedOn"] = "2026-12-02"
        for name, status in (
            ("L1", "applied"),
            ("L2", "applied"),
            ("L3", "excluded_after_cutoff"),
            ("L7", "excluded_retracted"),
        ):
            with self.subTest(name):
                self.assertEqual(self.status(c, name), status)

    def test_the_newest_of_two_equal_labels(self):
        rows = [
            label(name, M, "mixer", "observed_attribution", date)
            for name, date in (("old", "2026-06-01"), ("new", "2026-07-01"))
        ]
        result = wallet_risk(self.graph(t("a", M, S, 100, 105), labels=rows))
        source = result["dimensions"][1]["inbound"]["sources"][0]
        self.assertEqual(source["attribution"]["labelId"], "new")
        self.assertTrue(result["manualReviewRequired"])

    def test_money_moves_forward_in_time(self):
        def path(first, second):
            into = self.exposure(t("a", X, I, 50, first), t("b", I, S, 50, second))
            out = self.exposure(
                t("a", S, I, 50, first), t("b", I, X, 50, second), direction="outbound"
            )
            return into["nearestHops"], out["nearestHops"]

        self.assertEqual(path(104, 105), (2, 2))
        self.assertEqual(path(105, 105), (2, 2))  # the order in a block is unknown
        self.assertEqual(path(110, 105), (None, None))

    def test_path_length(self):
        steps = [t("a", X, Y, 50, 101), t("b", Y, I, 50, 102), t("c", I, S, 50, 103)]
        self.assertEqual(self.exposure(*steps)["nearestHops"], 3)
        policy = {**wallet.config()["policy"], "maxHops": 2}
        self.assertIsNone(self.exposure(*steps, policy=policy)["nearestHops"])

    def test_a_path_does_not_return_to_the_wallet(self):
        own = label("own", S, "scam", "observed_attribution", "2026-11-01")
        result = wallet_risk(
            self.graph(t("a", S, M, 50, 104), t("b", M, S, 50, 105), labels=[own])
        )
        self.assertEqual(result["reasonCodes"], ["SUBJECT_LABELED_SCAM_OBSERVED_ATTRIBUTION"])

    def test_a_path_stops_at_a_bridge(self):
        found = self.exposure(
            t("a", X, Y, 50, 101), t("b", Y, S, 50, 105, "bridge_in", "polygon")
        )
        self.assertIsNone(found["nearestHops"])

    def test_a_larger_indirect_path_is_kept(self):
        found = self.exposure(
            t("direct", X, S, 100, 102), t("a", X, I, 900, 101), t("b", I, S, 900, 103)
        )
        source = found["sources"][0]
        self.assertEqual(source["evidencePath"], ["direct"])
        self.assertEqual(source["largestSinglePathUpperBoundBaseUnits"], "900")

    def test_money_sent_to_a_listed_wallet(self):
        listed = label("L", X, "sanctions", "verified_identity", "2026-11-01")
        result = wallet_risk(self.graph(t("a", S, X, 50, 105), labels=[listed]))
        self.assertEqual(result["dimensions"][0]["exposureState"], "direct")


if __name__ == "__main__":
    unittest.main()
