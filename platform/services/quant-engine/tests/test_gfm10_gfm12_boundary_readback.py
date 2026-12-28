"""GF-M10 (#123) and GF-M12 (#125) boundary readback: current behaviour pinned as observed, nothing changed.

This module reads the pinned producers fraud-graph-transaction-1.0.0 (with its fraud-graph-1.0.0 kernel) and
claim-anomaly-1.0.0 at their equality boundaries. No producer, declaration, protocol, study or retained result
is modified, and no fraud verdict is asserted: every output stays uncalibrated rule points or a human-review
referral.

Historical blocked-version mismatch (#123): a `proof_required` call to `score_transaction` returns the blocked
envelope built by `fraud_graph._common`, so it reports `modelVersion` `fraud-graph-1.0.0`, not
`fraud-graph-transaction-1.0.0`. It does so even for an unknown transactionId, because the blocked return comes
before the transaction lookup. `measure_transaction_latency` builds its own metadata and reports
`fraud-graph-transaction-1.0.0`. The pin applies only to the source bytes asserted below. Correcting it is a
behaviour change to a pinned producer: it needs a successor version approved by the #123 owner (for example a
fraud-graph-transaction-1.0.1 that re-stamps the blocked envelope), with 1.0.0 kept readable. This test must not
be edited to follow an unapproved change.

The retained GF-M10 and GF-M12 studies both failed. The producer digests they recorded are the digests pinned
here, so these boundaries describe the same producers whose failed outcomes stay retained.

Fixtures are fictional and inline, or reuse the committed fraud-graph-1.0.0 example declaration. Standard
library only (this directory also runs under a bare interpreter).
"""
import copy
import hashlib
import json
from pathlib import Path
import unittest

from gefi_quant import fraud_graph as fg
from gefi_quant import fraud_graph_transaction as ft
from gefi_quant import claim_anomaly as ca
from gefi_quant.cash import NumericalError

ENGINE = Path(__file__).resolve().parents[1]
PLATFORM = ENGINE.parents[1]
EXAMPLE = json.loads((ENGINE / "declarations/fraud-graph-1.0.0-example.json").read_text())["input"]

# Bytes these boundaries were read from. The fraud_graph and claim_anomaly digests equal the producerSha256
# recorded by the retained failed final attempts (checked below).
SOURCE_SHA256 = {
    "gefi_quant/fraud_graph_transaction.py": "ba709b827ea4101b246a54ea7c11950c710b6e8e505bf60abce58a6413eb9166",
    "gefi_quant/fraud_graph.py": "0ab2cb204b2b735fbd343d497af39d0faeb6833387d642047c275c3b3dbc05a4",
    "gefi_quant/claim_anomaly.py": "6298bafdb39775c26bf2f50f7e5399d8cee17a5d132ffa51ef68692476d71101",
}
BLOCKED_KEYS = {"model", "modelVersion", "configurationSha256", "experimentStatus", "assurance",
                "sourceIdentityStatus", "computationStatus", "code"}
TENANT = EXAMPLE["tenantId"]


def single(tid, **change):
    c = {k: copy.deepcopy(v) for k, v in EXAMPLE.items() if k != "decisionCutoff"}
    c.update(transactionId=tid, **change)
    return c


def edge(eid, at, kind, src, dst, amount=None):
    return {"id": eid, "tenantId": TENANT, "at": at, "kind": kind, "from": src, "to": dst, "amountMinor": amount}


def scored(c):
    r = ft.score_transaction(c)
    return r["ruleScore"], r["reasonCodes"], r["payerHistory"]


class SourceAndRetainedStudyTests(unittest.TestCase):
    def test_pinned_source_bytes(self):
        for rel, digest in SOURCE_SHA256.items():
            with self.subTest(rel):
                self.assertEqual(hashlib.sha256((ENGINE / rel).read_bytes()).hexdigest(), digest,
                                 "pinned producer bytes changed: a behaviour change needs an owner-approved successor "
                                 "version, and this readback is re-pinned only with that decision")

    def test_failed_studies_stay_failed_and_name_these_producers(self):
        for study, doc, module in (("gfm10-fraud-graph", "GFM10-FRAUD-GRAPH.md", "fraud_graph"),
                                   ("gfm12-claim-image-reuse", "GFM12-CLAIM-IMAGE-REUSE.md", "claim_anomaly")):
            with self.subTest(study):
                final = json.loads((PLATFORM / "evaluation/results" / study / "final-attempt-1.json").read_text())
                self.assertEqual((final["stage"], final["attempt"]), ("final", 1))
                self.assertEqual(final["producerSha256"]["gefi_quant." + module],
                                 SOURCE_SHA256["gefi_quant/%s.py" % module])
                self.assertIn("Final attempt 1 has status `failed`.", (PLATFORM / "evaluation" / doc).read_text())
        gfm12 = json.loads((PLATFORM / "evaluation/results/gfm12-claim-image-reuse/final-attempt-1.json").read_text())
        self.assertEqual(gfm12["selection"]["chosenThreshold"], 0)


class FraudTransactionBlockedVersionTests(unittest.TestCase):
    """(a) The historical blocked-version mismatch, pinned as observed."""

    def test_score_transaction_blocked_reports_the_kernel_version(self):
        for tid in ("e5", "no-such-payment"):  # unknown id: blocked before the lookup, so no UNKNOWN_TRANSACTION
            with self.subTest(tid):
                r = ft.score_transaction(single(tid, requestedAssurance="proof_required"))
                self.assertEqual(set(r), BLOCKED_KEYS)
                self.assertEqual((r["model"], r["computationStatus"], r["code"], r["experimentStatus"]),
                                 ("GF-M10", "blocked", "UNSUPPORTED_CAPABILITY", "not_run"))
                self.assertEqual(r["modelVersion"], "fraud-graph-1.0.0")
                self.assertNotEqual(r["modelVersion"], ft.VERSION)
        with self.assertRaises(NumericalError) as raised:
            ft.score_transaction(single("no-such-payment"))
        self.assertEqual(raised.exception.code, "UNKNOWN_TRANSACTION")
        computed = ft.score_transaction(single("e5"))
        self.assertEqual((computed["modelVersion"], computed["scoringKernelVersion"]),
                         ("fraud-graph-transaction-1.0.0", "fraud-graph-1.0.0"))

    def test_latency_blocked_reports_the_transaction_version(self):
        c = {"tenantId": "T1", "currency": "USD", "minorDigits": 2, "ruleBaseline": copy.deepcopy(EXAMPLE["ruleBaseline"]),
             "alertBudget": 2, "repetitions": 1, "warmup": 0, "requestedAssurance": "proof_required",
             "graphSizes": [{"id": "tiny", "accounts": 3, "devices": 2, "merchants": 2, "accountLinks": 1, "payments": 4}]}
        r = ft.measure_transaction_latency(c)
        self.assertEqual(set(r), BLOCKED_KEYS)
        self.assertEqual((r["modelVersion"], r["computationStatus"], r["code"]),
                         ("fraud-graph-transaction-1.0.0", "blocked", "UNSUPPORTED_CAPABILITY"))


class FraudTransactionPointInTimeTests(unittest.TestCase):
    """(b) the payment instant, (c) an entity unseen before the payment, (d) labels never enter scoring."""

    def test_edge_at_the_payment_instant_is_withheld_and_one_second_earlier_is_admitted(self):
        base = ft.score_transaction(single("e4"))  # e4 at 2027-01-03T00:00:00Z; hand-derived 5 in the existing test
        self.assertEqual((base["ruleScore"], base["admittedEdges"], base["withheldEdgesAtOrAfterPayment"]), (5, 3, 4))
        for at, admitted, withheld, score, links, component in (
                ("2027-01-03T00:00:00Z", 3, 5, 5, 1, 4),   # same instant: withheld, counted, features unchanged
                ("2027-01-02T23:59:59Z", 4, 4, 6, 2, 5)):  # one second earlier: a4 joins, componentSize 5 fires (+1)
            with self.subTest(at):
                c = single("e4")
                c["edges"].append(edge("e9", at, "account_link", "account:a1", "account:a4"))
                r = ft.score_transaction(c)
                self.assertEqual((r["admittedEdges"], r["withheldEdgesAtOrAfterPayment"]), (admitted, withheld))
                self.assertEqual((r["ruleScore"], r["payerFeatures"]["sharedAccountLinks"],
                                  r["payerFeatures"]["componentSize"]), (score, links, component))
        self.assertEqual(ft.score_transaction(single("e4"))["reasonCodes"], ["rule:sharedDevice", "rule:sharedAccount"])

    def test_payer_seen_only_at_or_after_the_payment_is_new(self):
        # e7 (account:a9 -> merchant:m1) is at 2027-01-05T06:00:00Z. a9's only other edges are at that instant
        # and later, so none is admitted: the payer is new, with unseen-entity features.
        c = single("e7")
        c["edges"] += [edge("e9", "2027-01-05T06:00:00Z", "uses_device", "account:a9", "device:d1"),
                       edge("e10", "2027-01-05T07:00:00Z", "account_link", "account:a9", "account:a1")]
        r = ft.score_transaction(c)
        f = r["payerFeatures"]
        self.assertEqual((r["payerHistory"], f["seen"], f["degree"], f["componentSize"], f["sharedDeviceLinks"]),
                         ("new", False, 0, 1, 0))
        self.assertEqual((r["ruleScore"], r["reasonCodes"], r["admittedEdges"], r["withheldEdgesAtOrAfterPayment"]),
                         (0, [], 6, 3))
        # One second earlier the device edge is admitted: a9 shares d1 with a1 and a2 (+3) and joins the
        # component {a1, a2, a3, d1, m1, a9} of size 6 (+1).
        c["edges"][-2]["at"] = "2027-01-05T05:59:59Z"
        r = ft.score_transaction(c)
        f = r["payerFeatures"]
        self.assertEqual((r["payerHistory"], f["seen"], f["degree"], f["sharedDeviceLinks"], f["componentSize"]),
                         ("established", True, 1, 2, 6))
        self.assertEqual((r["ruleScore"], r["reasonCodes"]), (4, ["rule:sharedDevice", "rule:componentSize"]))

    def test_labels_at_or_after_the_payment_do_not_change_the_score(self):
        unlabelled = single("e7")
        expected = scored(unlabelled)
        for labelled_at in ("2027-01-05T06:00:00Z", "2027-01-09T00:00:00Z"):  # at the payment instant, and later
            for label in ("fraud", "legit"):
                with self.subTest(labelled_at=labelled_at, label=label):
                    c = single("e7")
                    c["labels"].append({"transactionId": "e7", "tenantId": TENANT, "label": label,
                                        "labelledAt": labelled_at})
                    self.assertEqual(scored(c), expected)
        flipped = single("e5")
        for lab in flipped["labels"]:
            lab["label"] = "legit" if lab["label"] == "fraud" else "fraud"
        self.assertEqual(scored(flipped), scored(single("e5")))
        self.assertEqual(scored(single("e5", labels=[])), scored(single("e5")))
        early = single("e7")
        early["labels"].append({"transactionId": "e7", "tenantId": TENANT, "label": "fraud",
                                "labelledAt": "2027-01-05T05:59:59Z"})
        with self.assertRaises(NumericalError) as raised:
            ft.score_transaction(early)
        self.assertEqual(raised.exception.code, "LABEL_BEFORE_EVENT")


FULL = "ffffffffffffffff"
AS_OF = "2027-02-01T00:00:00Z"


def claim(cid, who, reported):
    return {"id": cid, "claimantId": who, "peerGroup": "g", "lossDate": "2027-01-01", "reportedAt": reported,
            "amountMinor": "100000", "currency": "EUR"}


def image(iid, cid, h, uploaded):
    return {"id": iid, "claimId": cid, "uploadedAt": uploaded, "captureTimestamp": None, "modifiedAt": None,
            "exifPresent": True, "perceptualHash": h, "byteSize": 1000}


def claims_config(claims, images, threshold):
    # minPeers above the claim count: amount_outlier never fires, so every reason below is an image-reuse reason.
    return {"claims": claims, "images": images, "asOf": AS_OF, "currency": "EUR", "minorDigits": 2, "hashBits": 64,
            "nearDuplicateThreshold": threshold, "maxImageBytes": 10_000, "requestedAssurance": "none",
            "peerGroups": [{"id": "g", "outlierMultiple": "3", "minPeers": 100}]}


def three_claims():
    return [claim("C1", "P1", "2027-01-02T10:00:00Z"), claim("C2", "P2", "2027-01-03T10:00:00Z"),
            claim("C3", "P3", "2027-01-04T10:00:00Z")]


def pairs(r):
    return sorted((tuple(p["imageIds"]), p["hammingDistance"], p["match"]) for p in r["reusePairs"])


class ClaimImageDuplicateBoundaryTests(unittest.TestCase):
    """(e) inclusive near-duplicate threshold, (h) within-claim duplicates are informational only."""

    def test_near_duplicate_match_is_inclusive_at_the_threshold(self):
        imgs = [image("I1", "C1", FULL, "2027-01-02T11:00:00Z"),
                image("I2", "C2", "fffffffffffffff0", "2027-01-03T11:00:00Z")]  # 4 differing bits
        at4 = ca.screen_claims(claims_config(three_claims(), imgs, 4))
        self.assertEqual(pairs(at4), [(("I1", "I2"), 4, "image_reuse_near_duplicate")])
        self.assertEqual([q["claimId"] for q in at4["referralQueue"]], ["C1", "C2"])
        self.assertEqual(at4["reasonCounts"]["image_reuse_near_duplicate"], 2)
        at3 = ca.screen_claims(claims_config(three_claims(), imgs, 3))
        self.assertEqual((at3["reusePairs"], at3["referralQueue"]), ([], []))
        for r in (at4, at3):
            self.assertEqual((r["decisionAuthority"], r["automatedDenial"]), ("human_investigator", "not_supported"))

    def test_threshold_zero_is_exact_only_and_the_range_ends_at_a_quarter_of_the_bits(self):
        imgs = [image("I1", "C1", FULL, "2027-01-02T11:00:00Z"),
                image("I2", "C2", "fffffffffffffffe", "2027-01-03T11:00:00Z"),  # 1 bit from I1 and I3
                image("I3", "C3", FULL, "2027-01-04T11:00:00Z")]
        self.assertEqual(pairs(ca.screen_claims(claims_config(three_claims(), imgs, 0))),
                         [(("I1", "I3"), 0, "image_reuse_exact")])
        self.assertEqual(pairs(ca.screen_claims(claims_config(three_claims(), imgs, 1))),
                         [(("I1", "I2"), 1, "image_reuse_near_duplicate"), (("I1", "I3"), 0, "image_reuse_exact"),
                          (("I2", "I3"), 1, "image_reuse_near_duplicate")])
        self.assertEqual(ca.screen_claims(claims_config(three_claims(), imgs, 16))["nearDuplicateThreshold"], 16)
        for bad in (17, -1):
            with self.subTest(bad):
                with self.assertRaises(NumericalError) as raised:
                    ca.screen_claims(claims_config(three_claims(), imgs, bad))
                self.assertEqual((raised.exception.code, raised.exception.field),
                                 ("INVALID_INTEGER", "nearDuplicateThreshold"))

    def test_within_claim_exact_duplicate_is_never_a_cross_claim_reason(self):
        imgs = [image("I1", "C1", FULL, "2027-01-02T11:00:00Z"), image("I2", "C1", FULL, "2027-01-02T12:00:00Z"),
                image("I3", "C2", "0000000000000000", "2027-01-03T11:00:00Z")]
        r = ca.screen_claims(claims_config(three_claims(), imgs, 4))
        self.assertEqual(r["withinClaimDuplicates"], [{"imageIds": ["I1", "I2"], "claimId": "C1", "hammingDistance": 0}])
        self.assertEqual((r["reusePairs"], r["referralQueue"]), ([], []))
        self.assertEqual(set(r["reasonCounts"].values()), {0})
        self.assertIn({"claimId": "C1", "status": "no_rule_triggered_not_cleared"},
                      [{k: v for k, v in n.items() if k != "abstentions"} for n in r["notReferred"]])


class ClaimImagePointInTimeTests(unittest.TestCase):
    """(f) asOf is inclusive for claims and images; a withheld image never forms a reuse pair."""

    def test_as_of_equality_is_admitted_and_one_second_later_is_withheld(self):
        claims = three_claims()[:2] + [claim("C3", "P3", AS_OF), claim("C4", "P4", "2027-02-01T00:00:01Z")]
        imgs = [image("I1", "C1", FULL, "2027-01-02T11:00:00Z"),
                image("I3", "C3", FULL, AS_OF),                    # claim and upload both at asOf: admitted
                image("I4", "C2", FULL, "2027-02-01T00:00:01Z"),   # upload one second after asOf: withheld
                image("I5", "C4", FULL, "2027-02-01T00:00:01Z")]   # claim reported after asOf: withheld
        r = ca.screen_claims(claims_config(claims, imgs, 0))
        self.assertEqual((r["admission"]["admittedClaims"], r["admission"]["withheldClaimIds"]), (3, ["C4"]))
        self.assertEqual((r["admission"]["admittedImages"], r["admission"]["withheldImageIds"]), (2, ["I4", "I5"]))
        # Exact hashes everywhere, but only the two admitted images pair.
        self.assertEqual(pairs(r), [(("I1", "I3"), 0, "image_reuse_exact")])
        self.assertEqual([q["claimId"] for q in r["referralQueue"]], ["C1", "C3"])
        self.assertNotIn("C2", [q["claimId"] for q in r["referralQueue"]])


class SplitLeakageBoundaryTests(unittest.TestCase):
    """(g) check_split_leakage: distance == threshold leaks, distance == threshold + 1 does not."""

    def test_leak_is_inclusive_at_the_threshold(self):
        def cfg(thr):
            return {"hashBits": 64, "nearDuplicateThreshold": thr, "requestedAssurance": "none",
                    "images": [{"id": "A", "claimantId": "P1", "deviceId": "D1", "perceptualHash": FULL,
                                "partition": "train"},
                               {"id": "B", "claimantId": "P2", "deviceId": "D2", "perceptualHash": "fffffffffffffff0",
                                "partition": "test"}]}
        leak = ca.check_split_leakage(cfg(4))
        self.assertEqual((leak["status"], leak["nearDuplicatePairs"]),
                         ("leakage_detected", [{"trainImageId": "A", "testImageId": "B", "hammingDistance": 4}]))
        clean = ca.check_split_leakage(cfg(3))
        self.assertEqual((clean["status"], clean["nearDuplicatePairs"]), ("clean", []))
        for r in (leak, clean):
            self.assertEqual(r["modelVersion"], "claim-anomaly-1.0.0")


if __name__ == "__main__":
    unittest.main()
