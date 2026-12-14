"""GF-M83 (#195): model-local reference values for the second cohort the retained deposit readback stores.

The readback consumer test (packages/db/tests/deposit-retention-evidence.test.ts) retains the declared
example cohort, the frozen balance case and a second cohort built from the same example with a moved
cutoff. The first two already have model-local reference values (declaration example, frozen study); the
second was only checked against a database and only as "different from A". This pins its numbers, derived
by hand, without a database, and with the exact input the readback builds.

Authored synthetic accounts only; no registry admission, runtime dispatch or study attempt is involved.
"""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import re
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.deposit_retention import deposit_retention

PLATFORM = Path(__file__).resolve().parents[2]
DECLARATIONS = PLATFORM / "services/quant-engine/declarations"
READBACK = PLATFORM / "packages/db/tests/deposit-retention-evidence.test.ts"
COHORT_B = {"cohortId": "synthetic-cohort-b", "informationCutoff": "2026-11-20"}


def q(value):
    value = F(value)
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def kaplan_meier(at_risk, events):
    """Survival, Greenwood sum and plug-in variance after one event day, by hand."""
    survival = F(at_risk - events, at_risk)
    greenwood = F(events, at_risk * (at_risk - events))
    return survival, greenwood, survival * survival * greenwood


class DepositReadbackCohortReference(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / "deposit-retention-grouped-1.0.0.json").read_text())
        cls.example = json.loads((DECLARATIONS / "deposit-retention-grouped-1.0.0-example.json").read_text())
        cls.config = {**deepcopy(cls.example["input"]), **COHORT_B}  # as the readback test spreads it

    def test_input_is_the_one_the_readback_retains(self):
        source = READBACK.read_text()
        self.assertRegex(source, r'const cohortB = \{ \.\.\.example\.input, cohortId: "synthetic-cohort-b", '
                                 r'informationCutoff: "2026-11-20" \};')
        self.assertIn('read("services/quant-engine/declarations/deposit-retention-grouped-1.0.0-example.json")', source)
        self.assertTrue(Draft202012Validator(self.declaration["inputSchema"], format_checker=FormatChecker()).is_valid(self.config))
        # The example's accounts all open on 2026-11-07, so the moved cutoff observes 13 days.
        self.assertEqual({a["openDate"] for a in self.config["accounts"]}, {"2026-11-07"})

    def test_hand_derived_cohort_values(self):
        before = deepcopy(self.config)
        out = deposit_retention(self.config)
        self.assertEqual(self.config, before)
        Draft202012Validator(self.declaration["outputSchema"], format_checker=FormatChecker()).validate(out)
        self.assertEqual((out["cohortId"], out["informationCutoff"]), (COHORT_B["cohortId"], COHORT_B["informationCutoff"]))
        # c's closure on 2026-11-27 is after the cutoff: excluded, so c and d are open at day 13.
        self.assertEqual(out["excludedAfterCutoff"], {"accountsOpenedAfterCutoff": 0, "accountEvents": 1})
        (segment,) = out["segments"]
        self.assertEqual(segment["accounts"], {"inCohort": 4, "customerClosures": 1, "internalMigrations": 1, "openAtCutoff": 2})
        self.assertEqual([(r["day"], r["atRisk"], r["customerClosures"], r["internalMigrations"], r["administrativeCensors"],
                           r["remainingAfterDay"]) for r in segment["removalTable"]],
                         [(10, 4, 1, 1, 0, 2), (13, 2, 0, 0, 2, 0)])
        # Day 10, four at risk: one customer closure (b's migration censors); as a sensitivity, two exits.
        for curve, events in (("customerRetention", 1), ("migrationAsExitSensitivity", 2)):
            with self.subTest(curve=curve):
                survival, greenwood, variance = kaplan_meier(4, events)
                rows = segment[curve]
                self.assertEqual([(s["day"], s["atRisk"], s["events"], s["survival"], s["greenwoodSum"], s["variance"])
                                  for s in rows["steps"]],
                                 [(10, 4, events, q(survival), q(greenwood), q(variance))])
                horizons = {h["day"]: h for h in rows["atHorizons"]}
                self.assertEqual(sorted(horizons), self.config["retentionHorizonsDays"])
                self.assertEqual((horizons[1]["survival"], horizons[1]["status"], horizons[1]["uncertaintyStatus"]),
                                 (q(1), "estimated", "no_events_plugin_zero_not_certainty"))
                self.assertEqual((horizons[10]["survival"], horizons[10]["variance"], horizons[10]["atRisk"]),
                                 (q(survival), q(variance), 4))
                for day in (20, 30, 31):  # past the 13 observed days: carried, not forecast
                    self.assertEqual((horizons[day]["status"], horizons[day]["atRisk"], horizons[day]["survival"]),
                                     ("beyond_follow_up", 0, q(survival)))
        self.assertEqual((kaplan_meier(4, 1)[0], kaplan_meier(4, 1)[2], kaplan_meier(4, 2)[0], kaplan_meier(4, 2)[2]),
                         (F(3, 4), F(3, 64), F(1, 2), F(1, 16)))

    def test_differs_from_the_example_cohort_only_by_the_moved_cutoff(self):
        a = deposit_retention(deepcopy(self.example["input"]))
        b = deposit_retention(deepcopy(self.config))
        self.assertEqual(a, self.example["output"])
        self.assertNotEqual(a["segments"], b["segments"])
        # With the example cutoff, c's day-20 closure is observed; at 2026-11-20 it is not, so survival stays 3/4.
        day20 = lambda r: next(h for h in r["segments"][0]["customerRetention"]["atHorizons"] if h["day"] == 20)  # noqa: E731
        self.assertEqual((day20(a)["survival"], day20(a)["status"]), (q(F(3, 8)), "estimated"))
        self.assertEqual((day20(b)["survival"], day20(b)["status"]), (q(F(3, 4)), "beyond_follow_up"))
        self.assertTrue(re.fullmatch("[0-9a-f]{64}", b["configurationSha256"]))
        self.assertNotEqual(a["configurationSha256"], b["configurationSha256"])


if __name__ == "__main__":
    unittest.main()
