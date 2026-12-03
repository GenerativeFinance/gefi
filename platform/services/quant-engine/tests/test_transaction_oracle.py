import hashlib, json, unittest
from pathlib import Path
from gefi_quant.accretion_forecast import accretion_dilution_forecast
from record_transaction_oracle import cached_workbook, compare

ROOT = Path(__file__).parents[1]


class TransactionOracleTests(unittest.TestCase):
    def test_saved_native_workbook_matches_model_and_live_formulas(self):
        record = json.loads(
            (ROOT / "tests/transaction-spreadsheet-observed.json").read_text()
        )
        file = ROOT / "tests/outputs/s03-transaction-oracle/transaction-oracle.xlsx"
        self.assertEqual(
            hashlib.sha256(file.read_bytes()).hexdigest(),
            record["deliveredWorkbookSha256"],
        )
        sheets, formulas = cached_workbook(file)
        self.assertTrue(
            any(
                sheet == "Forecast" and address == "C47"
                for sheet, address, formula in formulas
            )
        )
        source = json.loads((ROOT / "tests/merger-forecast-fixtures.json").read_text())[
            "cases"
        ][0]["input"]
        self.assertEqual(
            len(
                compare(
                    sheets,
                    accretion_dilution_forecast(
                        {"forecast": source, "splitEvents": []}
                    ),
                )
            ),
            30,
        )
        self.assertEqual(sheets["Forecast"]["C5"], 3)

    def test_native_missing_zero_and_bankers_rounding_controls(self):
        records = {
            x["variant"]: x
            for x in json.loads(
                (ROOT / "tests/transaction-spreadsheet-observed.json").read_text()
            )["variants"]
        }
        self.assertEqual(
            records["missing_buyer_income"]["checks"][0]["independentCashPreserved"],
            [481, 454],
        )
        for variant in ("zero_buyer_income", "negative_buyer_income"):
            cells = {
                x["cell"]: x["observedSpreadsheet"] for x in records[variant]["checks"]
            }
            self.assertEqual(cells["Forecast!C48"], "n.a.")
        cells = {
            x["cell"]: x["observedSpreadsheet"]
            for x in records["half_even_ties"]["checks"]
        }
        self.assertEqual(
            [cells[f"Forecast!{col}24"] for col in ("C", "D", "E")], [2, 3, 3]
        )
