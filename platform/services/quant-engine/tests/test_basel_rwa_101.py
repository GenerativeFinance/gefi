"""basel-rwa-1.0.1 (#196): 1.0.0 with the null mid-band LTV edge refused as LTV_BANDS.

1.0.0 (gefi_quant.basel_rwa) stays byte-identical, so its declaration pin, the frozen
basel-rwa-2026-12-04 study and every recorded digest that binds it are unaffected. These tests show
that 1.0.1 returns 1.0.0's result, or its refusal, on every retained case and on band-edge variants,
and differs only where 1.0.0 raised an unmapped TypeError.
"""
import copy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from gefi_quant import basel_rwa as v100
from gefi_quant import basel_rwa_101 as v101
from gefi_quant.cash import NumericalError

HERE = Path(__file__).parent
ENGINE = HERE.parent
FIXTURES = json.loads((HERE / "basel-rwa-fixtures.json").read_text())["cases"]
STUDY = json.loads((HERE / "reference_studies/basel-rwa-2026-12-04-inputs.json").read_text())["cases"]
BOOK = FIXTURES[0]["input"]
PINNED_100 = "86e27bdb07bc2ad3267942c0aa526e56ba482645ac938ac3dc9377efe1e6dc0e"


def outcome(fn, config):
    try:
        return "computed", fn(copy.deepcopy(config))
    except NumericalError as error:
        return "refused", (error.code, error.field)


def same_apart_from_version(test, config):
    kind_a, a = outcome(v100.basel_rwa, config)
    kind_b, b = outcome(v101.basel_rwa, config)
    test.assertEqual(kind_a, kind_b)
    if kind_a == "computed":
        test.assertEqual((a["modelVersion"], b["modelVersion"]), ("basel-rwa-1.0.0", "basel-rwa-1.0.1"))
        test.assertEqual({k: v for k, v in a.items() if k != "modelVersion"},
                         {k: v for k, v in b.items() if k != "modelVersion"})
    else:
        test.assertEqual(a, b)
    return kind_a, a


def with_bands(bands):
    config = copy.deepcopy(BOOK)
    config["rulePack"]["ltvBands"] = bands
    return config


class BaselRwa101Tests(unittest.TestCase):
    def test_historical_version_is_untouched(self):
        self.assertEqual(sha256((ENGINE / "gefi_quant/basel_rwa.py").read_bytes()).hexdigest(), PINNED_100)
        self.assertEqual((v100.VERSION, v101.VERSION), ("basel-rwa-1.0.0", "basel-rwa-1.0.1"))

    def test_every_retained_case_matches_the_historical_version(self):
        cases = [(c["id"], c["input"]) for c in STUDY] + [("fixture-" + str(i), c["input"]) for i, c in enumerate(FIXTURES)]
        self.assertEqual(len(cases), 10)
        kinds = {}
        for cid, config in cases:
            with self.subTest(cid):
                kind, result = same_apart_from_version(self, config)
                kinds[cid] = result.get("computationStatus") if kind == "computed" else result[0]
        # The frozen study includes a computed, a refused and a blocked outcome; all three agree.
        self.assertEqual(kinds["irb-not-authorised"], "APPROACH_NOT_AUTHORISED")
        self.assertEqual(kinds["proof-required-blocked"], "blocked")
        self.assertEqual(kinds["reference-sa-crm-firb"], "computed")

    def test_null_edge_before_the_last_band_is_refused_not_crashed(self):
        for name, bands in (
                ("middle", [{"maxLtv": "0.5", "riskWeight": "0.2"}, {"maxLtv": None, "riskWeight": "0.3"},
                            {"maxLtv": "0.8", "riskWeight": "0.4"}, {"maxLtv": None, "riskWeight": "0.7"}]),
                ("first", [{"maxLtv": None, "riskWeight": "0.2"}, {"maxLtv": "0.8", "riskWeight": "0.4"},
                           {"maxLtv": None, "riskWeight": "0.7"}])):
            with self.subTest(name):
                config = with_bands(bands)
                with self.assertRaises(TypeError):  # the recorded 1.0.0 limitation, unchanged
                    v100.basel_rwa(copy.deepcopy(config))
                with self.assertRaises(NumericalError) as raised:
                    v101.basel_rwa(copy.deepcopy(config))
                self.assertEqual((raised.exception.code, raised.exception.field), ("LTV_BANDS", "ltvBands"))

    def test_other_band_shapes_keep_the_historical_outcome(self):
        variants = {
            "last_edge_not_null": [{"maxLtv": "0.5", "riskWeight": "0.2"}, {"maxLtv": "1", "riskWeight": "0.5"}],
            "duplicate_edge": [{"maxLtv": "0.5", "riskWeight": "0.2"}, {"maxLtv": "0.5", "riskWeight": "0.3"},
                               {"maxLtv": None, "riskWeight": "0.7"}],
            "decreasing_edge": [{"maxLtv": "0.8", "riskWeight": "0.2"}, {"maxLtv": "0.5", "riskWeight": "0.3"},
                                {"maxLtv": None, "riskWeight": "0.7"}],
            "empty": [],
            "single_open_band": [{"maxLtv": None, "riskWeight": "0.35"}],
            "two_bands": [{"maxLtv": "0.8", "riskWeight": "0.3"}, {"maxLtv": None, "riskWeight": "0.5"}],
        }
        expected = {"last_edge_not_null": "LTV_BANDS", "duplicate_edge": "LTV_BANDS", "decreasing_edge": "LTV_BANDS",
                    "empty": "LTV_BANDS", "single_open_band": "computed", "two_bands": "computed"}
        for name, bands in variants.items():
            with self.subTest(name):
                kind, result = same_apart_from_version(self, with_bands(bands))
                self.assertEqual(kind if kind == "computed" else result[0], expected[name])

    def test_band_lookup_on_a_valid_pack_by_hand(self):
        # Two bands: LTV <= 0.8 -> 30%, else 50%. The fixture mortgage (800,000 at LTV 0.75) -> 240,000;
        # at LTV 0.81 it falls in the open band -> 400,000. 1.0.0 gives the same numbers.
        for ltv, rwa in (("0.75", "240000"), ("0.8", "240000"), ("0.81", "400000")):
            with self.subTest(ltv=ltv):
                config = with_bands([{"maxLtv": "0.8", "riskWeight": "0.3"}, {"maxLtv": None, "riskWeight": "0.5"}])
                mortgage = next(e for e in config["exposures"] if e["exposureClass"] == "residential_mortgage")
                mortgage["ltv"] = ltv
                _, result = same_apart_from_version(self, config)
                row = next(r for r in result["exposures"] if r["id"] == mortgage["id"])
                self.assertEqual(row["rwaMinor"], rwa)

    def test_rule_pack_currency_and_approach_identity_is_kept(self):
        # The fields a capital-context reader binds (rule-pack identity and digest, book currency and minor
        # digits, per-exposure approach) come back from 1.0.1 exactly as supplied; only modelVersion differs.
        config = copy.deepcopy(BOOK)
        result = v101.basel_rwa(copy.deepcopy(config))
        pack = config["rulePack"]
        self.assertEqual(result["rulePack"], {
            "id": pack["id"], "version": pack["version"], "jurisdiction": pack["jurisdiction"],
            "sha256": sha256(json.dumps(pack, sort_keys=True, separators=(",", ":")).encode()).hexdigest(),
            "effectiveFrom": pack["effectiveFrom"], "effectiveUntil": pack["effectiveUntil"]})
        self.assertEqual((result["modelVersion"], result["currency"], result["minorDigits"]),
                         ("basel-rwa-1.0.1", config["currency"], config["minorDigits"]))
        self.assertEqual({r["id"]: r["approach"] for r in result["exposures"]},
                         {e["id"]: e["approach"] for e in config["exposures"]})
        # A refused pack yields no partial result; under proof_required the request is blocked before the
        # pack is read, exactly as in 1.0.0, so the null edge never reaches an output.
        bad = with_bands([{"maxLtv": None, "riskWeight": "0.2"}, {"maxLtv": "0.8", "riskWeight": "0.4"},
                          {"maxLtv": None, "riskWeight": "0.7"}])
        self.assertEqual(outcome(v101.basel_rwa, bad), ("refused", ("LTV_BANDS", "ltvBands")))
        blocked = {**bad, "requestedAssurance": "proof_required"}
        kind_a, a = outcome(v100.basel_rwa, blocked)
        kind_b, b = outcome(v101.basel_rwa, blocked)
        self.assertEqual((kind_a, kind_b, a["computationStatus"], b["computationStatus"]), ("computed", "computed", "blocked", "blocked"))
        self.assertEqual((a["modelVersion"], b["modelVersion"]), ("basel-rwa-1.0.0", "basel-rwa-1.0.1"))


if __name__ == "__main__":
    unittest.main()
