"""Independently authored exposure identities; vintage evaluation stays upstream."""
from copy import deepcopy
from fractions import Fraction as F
import unittest

from gfm55_theme_exposure import build, project


class MacroThemeExposureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases = {c["id"]: c for c in build()["cases"]}

    def remake(self, row):
        return project(row["input"], row["artifact"]["nativeOutput"], row["definition"])

    def test_hand_positions_and_two_theme_totals(self):
        p = self.cases["base"]["artifact"]["projection"]
        self.assertEqual(p["positions"], {"usd": "1/4", "bonds": "-1/4", "equities": "1/10"})
        self.assertEqual(p["themes"], {"growth": {"knownPartial": "7/20", "full": "7/20"},
                                       "inflation": {"knownPartial": "1/2", "full": "1/2"}})
        self.assertEqual(p["nativeThemes"], {"growth": "7/20", "inflation": "1/2"})

    def test_signed_issuer_country_capital_and_theme_contributions_reconcile(self):
        p = self.cases["base"]["artifact"]["projection"]
        countries = p["countries"]["knownGroups"]
        self.assertEqual({k: v["netCapitalKnown"] for k, v in countries.items()}, {"CA": "1/8", "DE": "-1/4", "US": "9/40"})
        self.assertEqual(countries["US"]["themeKnownPartial"], {"growth": "1/10", "inflation": "3/16"})
        self.assertEqual(p["issuers"]["knownGroups"]["SYN-B"]["themeKnownPartial"], {"growth": "1/8", "inflation": "1/16"})
        for c in self.cases.values():
            p = c["artifact"]["projection"]
            for axis in ("issuers", "countries"):
                g = p[axis]
                self.assertEqual(sum((F(v["netCapitalKnown"]) for v in g["knownGroups"].values()), F(0)) + F(g["unresolvedNetCapital"]), F(p["net"]))
                self.assertEqual(sum((F(v["grossCapitalKnown"]) for v in g["knownGroups"].values()), F(0)) + F(g["unresolvedGrossCapital"]), F(p["gross"]))

    def test_zero_theme_is_measured_zero_with_nonzero_book(self):
        p = self.cases["zero-inflation"]["artifact"]["projection"]
        self.assertEqual((p["gross"], p["themes"]["growth"]["full"], p["themes"]["inflation"]["full"]), ("1/5", "3/20", "0"))
        self.assertEqual(p["availability"], "complete")

    def test_zero_book_has_no_coverage_denominator_but_known_zero_amounts(self):
        p = self.cases["zero-book"]["artifact"]["projection"]
        self.assertEqual(p["gross"], "0")
        self.assertIsNone(p["resolvedGrossFraction"])
        self.assertEqual(p["themes"]["inflation"]["full"], "0")
        self.assertEqual(p["availability"], "no_active_exposure")

    def test_unresolved_is_not_zero_or_renormalized_into_known_constituents(self):
        c = self.cases["unresolved"]; p = c["artifact"]["projection"]
        self.assertEqual(c["status"], "inconclusive")
        self.assertEqual((p["unresolvedActiveGross"], p["resolvedActiveGross"], p["resolvedGrossFraction"]), ("1/8", "19/40", "19/24"))
        self.assertEqual(p["themes"]["growth"], {"knownPartial": "9/40", "full": None})
        self.assertEqual(p["themes"]["inflation"], {"knownPartial": "7/16", "full": None})
        self.assertEqual(p["nativeThemes"]["inflation"], "1/2")
        self.assertNotIn("CA", p["countries"]["knownGroups"])
        self.assertEqual(p["countries"]["unresolvedNetCapital"], "1/8")

    def test_revised_definition_is_dated_and_does_not_relabel_first_result(self):
        old = deepcopy(self.cases["base"])
        revised = self.cases["revised"]; p = revised["artifact"]["projection"]
        self.assertEqual((p["definitionVersion"], p["signalOn"]), ("v2", "2026-02-14"))
        self.assertEqual(p["themes"]["growth"]["full"], "-3/8")
        self.assertNotEqual(p["definitionSha256"], old["artifact"]["projection"]["definitionSha256"])
        self.assertNotEqual(revised["artifact"]["configurationSha256"], old["artifact"]["configurationSha256"])
        with self.assertRaisesRegex(ValueError, "definition_not_effective"):
            project(old["input"], old["artifact"]["nativeOutput"], revised["definition"])
        self.assertEqual(self.remake(old), old["artifact"]["projection"])

    def test_bad_weights_missing_assets_and_duplicate_constituents_are_refused(self):
        for mutate in (lambda d: d["constituents"][0].update(weight="0.6"),
                       lambda d: d["constituents"][0].update(weight="-0.5"),
                       lambda d: d["constituents"][0].update(weight="1.5"),
                       lambda d: d["constituents"][0].update(assetId="UNKNOWN"),
                       lambda d: d["constituents"].append(deepcopy(d["constituents"][0]))):
            c = deepcopy(self.cases["base"]); mutate(c["definition"])
            with self.assertRaises(ValueError): self.remake(c)

    def test_full_mapping_cannot_disagree_with_native_asset_loading(self):
        c = deepcopy(self.cases["base"])
        c["definition"]["constituents"][0]["loadings"]["inflation"] = "2"
        with self.assertRaisesRegex(ValueError, "constituent_loading_mismatch"): self.remake(c)
        c = deepcopy(self.cases["base"]); c["definition"]["constituents"][0]["loadings"].pop("growth")
        with self.assertRaisesRegex(ValueError, "constituent_loading"): self.remake(c)

    def test_changed_native_config_version_position_and_totals_are_refused(self):
        for mutate in (lambda o: o.update(modelVersion="macro-signal-2.0.0"),
                       lambda o: o.update(configurationSha256="0" * 64),
                       lambda o: o["events"][0]["positions"].update(usd=0.3),
                       lambda o: o["events"][0].update(grossExposure=0.7),
                       lambda o: o["events"][0].update(signalOn="2026-01-16")):
            c = deepcopy(self.cases["base"]); mutate(c["artifact"]["nativeOutput"])
            with self.assertRaises(ValueError): self.remake(c)

    def test_inputs_are_immutable_and_all_five_authored_references_repeat(self):
        for c in self.cases.values():
            before = deepcopy(c)
            self.assertEqual(self.remake(c), c["artifact"]["projection"])
            self.assertEqual(c, before)


if __name__ == "__main__":
    unittest.main()
