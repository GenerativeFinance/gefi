"""GF-M86 declaration held to its engine, frozen study and hand arithmetic (#198).

Made-up quotes only: nothing here shows how well a real depeg is found.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
DECLARATIONS = QUANT / "declarations"
sys.path.insert(0, str(QUANT / "tests"))

from build_depeg_declaration import documents, text  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.depeg_monitor import depeg_monitor  # noqa: E402

NAME = "depeg-monitor-1.0.0"


class DepegDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration = json.loads((DECLARATIONS / f"{NAME}.json").read_text())
        cls.published = json.loads((DECLARATIONS / f"{NAME}-example.json").read_text())
        for key in ("inputSchema", "outputSchema"):
            Draft202012Validator.check_schema(cls.declaration[key])
        cls.input, cls.output = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker()) for key in ("inputSchema", "outputSchema"))
        cls.codes = {code for key, codes in cls.declaration["errors"].items() if key != "representation" for code in codes}

    def example(self, **changes):
        return {**deepcopy(self.published["input"]), **changes}

    def run_valid(self, supplied):
        self.input.validate(supplied)
        observed = depeg_monitor(deepcopy(supplied))
        self.output.validate(observed)
        return observed

    def refused(self, supplied):
        with self.assertRaises(NumericalError) as error:
            depeg_monitor(supplied)
        self.assertIn(error.exception.code, self.codes)
        return error.exception.code

    def test_files_are_what_the_generator_writes(self):
        written = dict(documents())
        self.assertEqual(len(written), 2)
        for file, document in written.items():
            self.assertEqual((DECLARATIONS / file).read_text(), text(document), file)

    def test_engine_protocol_and_study_are_the_registered_ones(self):
        producer, registered = self.declaration["producer"], self.declaration["evidence"]["registered"]
        for item in (producer, *producer["dependencies"], registered["protocol"], registered["inputs"], registered["observations"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"], item["path"])
        protocol = json.loads((PLATFORM / registered["protocol"]["path"]).read_text())
        self.assertEqual((protocol["experimentId"], protocol["modelDefinitionId"], protocol["engine"], protocol["issue"]),
                         (self.declaration["experimentId"], self.declaration["modelDefinitionId"], producer["module"], self.declaration["issue"]))
        self.assertEqual((protocol["population"]["study"], protocol["population"]["inputSha256"]),
                         (registered["profile"], registered["inputs"]["sha256"]))

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        cases = json.loads((PLATFORM / self.declaration["evidence"]["registered"]["observations"]["path"]).read_text())["cases"]
        seen = {}
        for case in cases:
            with self.subTest(case=case["id"]):
                observed = case["observed"]
                if "errorCode" in observed:
                    self.assertEqual(self.refused(case["input"]), observed["errorCode"])
                else:
                    self.assertEqual(self.run_valid(case["input"]), observed)
                status = observed.get("computationStatus", "refused")
                seen[status] = seen.get(status, 0) + 1
        self.assertEqual(seen, {"computed_observed": 8, "insufficient_coverage": 4, "refused": 1, "blocked": 1})

    def test_example_by_hand(self):
        observed = self.run_valid(self.example())
        self.assertEqual(observed, self.published["output"])
        # Mids 0.994, 0.996 and 0.80 euros at 1.25, so 1.000. The fourth quote is 30 minutes old and the limit is 5.
        self.assertEqual([row["decision"] for row in observed["venueDecisions"]], ["eligible"] * 3 + ["excluded_stale_quote"])
        self.assertEqual(observed["aggregateMidPegDecimal"], "0.99600000")
        self.assertEqual((observed["deviationBpsPosted"], observed["crossVenueDispersionBpsPosted"]), ("-40.00", "60.00"))
        # 400,000 and 300,000 dollars, and 200,000 euros at 1.25.
        self.assertEqual(observed["retainedDepthPegPosted"], "950000.00")
        # 40 is above the warning limit of 30 and below the alert limit of 100. The reserve document is 31 days old.
        self.assertEqual((observed["alert"]["state"], observed["alert"]["action"]), ("warning", "open"))
        self.assertEqual((observed["reserve"]["status"], observed["reserve"]["ageDays"]), ("fresh", 31))

    def test_missing_data_never_reads_as_normal(self):
        opened = {"alertId": "a1", "state": "alert", "openedAt": "2026-12-01T10:00:00Z", "lastNotifiedAt": "2026-12-01T10:00:00Z"}
        for changes, action in (({"quotes": []}, "data_unavailable"), ({"quotes": [], "previousAlert": opened}, "data_unavailable_alert_held"),
                                ({"fxRates": []}, "data_unavailable")):
            observed = self.run_valid(self.example(**changes))
            self.assertEqual((observed["computationStatus"], observed["deviationBps"], observed["alert"]["action"]), ("insufficient_coverage", None, action))
            self.assertFalse(self.output.is_valid({**observed, "computationStatus": "computed_observed"}))
        self.assertEqual(self.run_valid(self.example(reserveDocuments=[], redemption=None))["reserve"]["status"], "missing")

    def test_each_way_to_leave_out_a_quote_is_declared(self):
        def first(**changes):
            supplied = self.example()
            supplied["quotes"][0].update(changes)
            return self.run_valid(supplied)["venueDecisions"][0]["decision"]
        self.assertEqual(first(observedAt="2026-12-01T12:00:01Z"), "excluded_after_cutoff")
        self.assertEqual(first(bid="0.996", ask="0.995"), "excluded_crossed_quote")
        self.assertEqual(first(currency="GBP"), "excluded_no_fx_rate")
        self.assertEqual(first(bid="0.98", ask="1"), "excluded_wide_spread")
        self.assertEqual(first(bidDepth="99999.99"), "excluded_thin_depth")
        far = self.example(quotes=[*self.example()["quotes"][:3], {**self.example()["quotes"][0], "venueId": "far", "bid": "0.95", "ask": "0.951"}])
        self.assertEqual(self.run_valid(far)["venueDecisions"][3]["decision"], "excluded_outlier")
        late = self.example()
        late["fxRates"][0]["observedAt"] = "2026-12-01T11:49:59Z"
        self.assertEqual(self.run_valid(late)["venueDecisions"][2]["decision"], "excluded_stale_fx_rate")

    def test_alert_steps(self):
        def step(state, notified, move):
            supplied = self.example(previousAlert=None if state is None else {"alertId": "a1", "state": state, "openedAt": "2026-12-01T09:00:00Z", "lastNotifiedAt": notified})
            supplied["pegHistory"][0]["referenceValue"] = move
            alert = self.run_valid(supplied)["alert"]
            return alert["action"], alert["state"], alert["notify"]
        recent, old = "2026-12-01T11:30:00Z", "2026-12-01T11:00:00Z"
        # The middle price is 0.996. The reference value sets the distance: 0, about 20, 40 and about 119 basis points.
        self.assertEqual(step(None, None, "0.996"), ("none", "normal", False))
        self.assertEqual(step("warning", recent, "0.996"), ("resolve", "normal", True))
        self.assertEqual(step("warning", recent, "0.998"), ("continue_held_by_hysteresis", "warning", False))
        self.assertEqual(step("warning", recent, "1"), ("continue_suppressed", "warning", False))
        self.assertEqual(step("warning", old, "1"), ("renotify", "warning", True))
        self.assertEqual(step("warning", recent, "1.008"), ("escalate", "alert", True))

    def test_structural_refusals_agree_between_schema_and_engine(self):
        def changed(change):
            supplied = self.example()
            change(supplied)
            return supplied
        cases = {
            "extra key": lambda x: x.update(extra=1), "missing key": lambda x: x.pop("policy"), "coin": lambda x: x.update(stablecoin="usdx"),
            "moment": lambda x: x.update(asOf="2026-12-01"), "zero price": lambda x: x["quotes"][0].update(bid="0.00"),
            "number price": lambda x: x["quotes"][0].update(bid=0.99), "negative depth": lambda x: x["quotes"][0].update(bidDepth="-1"),
            "no peg": lambda x: x.update(pegHistory=[]), "document kind": lambda x: x["reserveDocuments"][0].update(kind="blog"),
            "no venues": lambda x: x["policy"].update(minVenues=0), "clear limit": lambda x: x["policy"].update(clearBps=0),
            "alert state": lambda x: x.update(previousAlert={"alertId": "a", "state": "normal", "openedAt": x["asOf"], "lastNotifiedAt": x["asOf"]}),
            "redemption": lambda x: x["redemption"].update(gated="no"), "assurance": lambda x: x.update(requestedAssurance="full"),
        }
        for name, change in cases.items():
            with self.subTest(case=name):
                supplied = changed(change)
                self.assertFalse(self.input.is_valid(supplied))
                self.refused(supplied)

    def test_refusals_that_compare_two_inputs_are_declared_codes(self):
        def changed(change):
            supplied = self.example()
            change(supplied)
            self.input.validate(supplied)
            return self.refused(supplied)
        self.assertEqual(changed(lambda x: x["quotes"].append(x["quotes"][0])), "DUPLICATE_VENUE")
        self.assertEqual(changed(lambda x: x["policy"].update(warnBps=10)), "INVALID_INTEGER")
        self.assertEqual(changed(lambda x: x["pegHistory"][0].update(effectiveFrom="2027-01-01T00:00:00Z")), "PEG_NOT_EFFECTIVE")
        self.assertEqual(changed(lambda x: x["pegHistory"].append(x["pegHistory"][0])), "PEG_HISTORY_ORDER")
        self.assertEqual(changed(lambda x: x["reserveDocuments"][0].update(publishedAt="2026-10-30T00:00:00Z")), "RESERVE_DOCUMENT_DATES")
        self.assertEqual(changed(lambda x: x["quotes"][0].update(ask="1000001")), "DECIMAL_DOMAIN")
        self.assertEqual(changed(lambda x: x.update(previousAlert={"alertId": "a", "state": "alert", "openedAt": "2026-12-01T12:00:01Z", "lastNotifiedAt": "2026-12-01T12:00:01Z"})), "ALERT_CHRONOLOGY")

    def test_every_code_in_the_engine_is_declared(self):
        import re
        raised = set(re.findall(r"NumericalError\('([A-Z_]+)'", (QUANT / "gefi_quant/depeg_monitor.py").read_text()))
        self.assertEqual(raised, set(self.declaration["errors"]["depegMonitorCodes"]))
        self.assertEqual(Fraction(self.published["output"]["deviationBpsPosted"]), -40)


if __name__ == "__main__":
    unittest.main()
