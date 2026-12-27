"""GF-M33's declaration, and GF-M40's registered evidence, held to engines, frozen studies and hand arithmetic (#146, #152). Made-up inputs only."""
import json
import unittest

from jsonschema import Draft202012Validator

from test_venture_declarations import DECLARATIONS, Declared, exact
import build_fund_declarations  # its folder is on the path since the import above
from wrong_engine import report_with


class PortfolioDeclaration(Declared, unittest.TestCase):
    NAME = "vc-portfolio-1.0.0"
    BUILDER = build_fund_declarations

    def test_files_pins_and_codes(self):
        self.check_files()
        self.check_pins()
        self.check_codes("vc_portfolio", {"LEDGER_ID"})

    def test_every_frozen_case_conforms_or_is_a_declared_refusal(self):
        self.check_frozen_cases(7, 3)

    def test_every_registered_grid_case_conforms(self):
        self.check_registered_grid()

    def test_example_by_hand(self):
        out = self.published["output"]
        a, b, c = out["positions"]
        # Company A: 600,000 of 10 million shares are left. $3 million went in, $2.4 million came back and $4.5 million is still held.
        self.assertEqual((exact(a["ownership"]), a["navMinor"], exact(a["metrics"]["tvpi"])), (0.06, "450000000", 2.3))
        # Company B: EUR 2.5 million at 1.04 is $2.6 million, and the mark of EUR 3 million at 1.10 is $3.3 million. It is 184 days old.
        self.assertEqual((b["paidInMinor"], b["navMinor"], b["markAgeDays"], b["stale"]), ("260000000", "330000000", 184, True))
        # Company C came back with nothing, so no rate explains its payments.
        self.assertEqual((c["units"], exact(c["metrics"]["tvpi"]), c["metrics"]["irr"]["status"]), ("0", 0, "undefined"))
        # Cash: 6 - 3 - 1 + 4 - 2.6 + 2.4 - 2 = 3.8 million dollars. With holdings of 7.8 million the fund is worth 11.6 million.
        self.assertEqual([point["cashMinor"][:-6] for point in out["cashPoints"]], ["", "600", "300", "200", "600", "340", "340", "580", "380"])
        self.assertEqual((out["holdingNavMinor"], out["fundNavMinor"]), ("780000000", "1160000000"))
        self.assertEqual([exact(out["fundMetrics"][key]) for key in ("dpi", "rvpi", "tvpi")], [0.2, 1.16, 1.36])
        self.assertEqual(exact(out["staleHoldingNavShare"]), 330 / 780)

    def test_structural_refusals_agree_between_schema_and_engine(self):
        position = lambda **new: lambda x: x["positions"][0].update(new)
        event = lambda **new: lambda x: x["positions"][0]["events"][0].update(new)
        self.check_structural({
            "accounting": lambda x: x.update(accountingPolicy="net_of_fees"), "stale rule": lambda x: x.update(stalePolicy="ignore"), "age": lambda x: x.update(maxMarkAgeDays=3661),
            "negative cash": lambda x: x.update(openingCashMinor="-1"), "no such date": lambda x: x.update(startDate="1 January"), "position id": position(id="A Person"),
            "vintage": position(vintage=1899), "sector": position(sector=""), "position currency": position(currency="usd"), "kind of event": event(kind="split"),
            "shares as a number": event(shares=1), "extra event field": event(note="x"), "rate of zero": lambda x: x["fxQuotes"][0].update(baseMinorPerForeignMinorNumerator="0"),
        })

    def test_refusals_that_compare_two_inputs_are_declared_codes(self):
        first = lambda x: x["positions"][0]
        self.check_compared({
            "PORTFOLIO_POLICY": lambda x: x.update(asOfDate="2023-12-31"), "STALE_MARK": lambda x: x.update(stalePolicy="block"), "DATED_FX_REQUIRED": lambda x: x["fxQuotes"].pop(),
            "DUPLICATE_POSITION": lambda x: x["positions"].append(first(x)), "FUND_FLOW_ID_OR_DATE": lambda x: x["fundingEvents"][1].update(id="call-1"),
            "POSITION_EVENT_ORDER": lambda x: first(x)["events"][1].update(date="2024-01-31"), "EXIT_UNITS_OR_WRITEOFF": lambda x: first(x)["events"][1].update(shares="1000001"),
            "MARK_UNITS_OR_DATE": lambda x: first(x)["mark"].update(companyFullyDilutedUnits="599999"), "POSITIVE_UNITS_REQUIRED": lambda x: first(x)["events"][0].update(shares="0"),
            "DUPLICATE_FX_ID": lambda x: x["fxQuotes"][1].update(id="eur-2025-02-01"), "FX_QUOTE_DOMAIN": lambda x: x["fxQuotes"][1].update(date="2025-02-01"),
        })


class PerformanceEvidence(unittest.TestCase):
    """The rules of fund-performance-1.0.1 have their own test (#1247). This one holds the evidence that was added to them."""

    def test_the_file_and_what_it_pins(self):
        declaration = DECLARATIONS / "fund-performance-1.0.1.json"
        document = build_fund_declarations.performance_declaration()
        self.assertEqual(declaration.read_text(), build_fund_declarations.written(declaration.name, document))
        check = Declared()
        check.declaration, check.assertEqual = document, self.assertEqual
        check.check_pins()
        self.assertNotIn("experimentStatus", document["evidence"])
        self.assertFalse(set(build_fund_declarations.OLD_LIMITS) & set(document["limitations"]))

    def test_the_schemas_hold_for_the_registered_grid(self):
        schemas = json.loads((DECLARATIONS / "fund-performance-1.0.1.json").read_text())
        supplied, returned = (Draft202012Validator(schemas[key]) for key in ("inputSchema", "outputSchema"))
        computed = []

        def look(data, observed):
            if "errorCode" not in observed:
                supplied.validate(data)
                returned.validate(observed)
                computed.append(data)
            return observed
        self.assertEqual(report_with("GF-M40", look)["status"], "passed")
        self.assertGreater(len(computed), 40)


if __name__ == "__main__":
    unittest.main()
