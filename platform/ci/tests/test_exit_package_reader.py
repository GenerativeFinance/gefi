"""#1518: the exit package reader's own rules, against JavaScript's numbers and the cash engine it must not share code with."""
import importlib.util
import json
import random
import shutil
import struct
import subprocess
import sys
import unittest
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[2]
SOURCE = PLATFORM / "scripts/read_exit_package.py"
spec = importlib.util.spec_from_file_location("read_exit_package", SOURCE)
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)
sys.path.insert(0, str(PLATFORM / "services/quant-engine"))
from gefi_quant.cash import project_cash  # noqa: E402


class ExitPackageReader(unittest.TestCase):
    def test_uses_the_standard_library_only(self):
        lines = [line.split()[1] for line in SOURCE.read_text().splitlines() if line.startswith(("import ", "from "))]
        self.assertEqual(set(lines) - set(sys.stdlib_module_names), set())

    @unittest.skipUnless(shutil.which("node"), "node is not installed")
    def test_writes_numbers_and_names_as_javascript_does(self):
        rng = random.Random(1518)
        values = [0.0, -0.0, 1.0, 1e20, 1e21, 123456789012345680000.0, 1e-6, 1e-7, 1.5e-7, 5e-324, 1.7976931348623157e308, 0.1, -2.5, 100.0, 1e16, 12345.678]
        while len(values) < 5000:
            value = struct.unpack("<d", rng.randbytes(8))[0] if len(values) % 2 else rng.uniform(-1, 1) * 10 ** rng.randint(-12, 25)
            if value == value and abs(value) != float("inf"):
                values.append(value)
        texts = [repr(value) for value in values]
        # PostgreSQL prints a jsonb number without an exponent.
        texts += [format(__import__("decimal").Decimal(text), "f") for text in texts[:400]]
        script = "const v=JSON.parse(require('fs').readFileSync(0));console.log(JSON.stringify(v.map(x=>JSON.stringify(Number(x)))))"
        expected = json.loads(subprocess.run(["node", "-e", script], input=json.dumps(texts), capture_output=True, text=True, check=True).stdout)
        self.assertEqual([reader.javascript_number(text) for text in texts], expected)
        # JavaScript sorts names by UTF-16 unit, so U+1F600 comes before U+FB01.
        self.assertEqual(reader.canonical(reader.load('{"\ufb01":1.50,"\U0001f600":[true,null,"\u2028\\u0001"],"a":{}}')),
                         '{"a":{},"\U0001f600":[true,null,"\u2028\\u0001"],"\ufb01":1.5}')

    def test_refuses_a_repeated_name(self):
        with self.assertRaisesRegex(reader.Refused, "json_repeated_name"):
            reader.load('{"a":1,"a":2}')

    def test_cash_months_agree_with_the_engine_on_random_terms(self):
        rng = random.Random(1518)
        rounded = delayed = 0
        for case in range(400):
            months = rng.randint(1, 30)
            start = f"{rng.randint(1999, 2101)}-{rng.randint(1, 12):02d}-01"
            terms = {"currency": "USD", "minorDigits": 2, "startDate": start, "horizonMonths": months, "openingCashMinor": str(rng.randint(0, 10**12)),
                     "thresholdMinor": "0", "monthlyReceiptsMinor": str(rng.randint(0, 10**7)), "monthlyPaymentsMinor": str(rng.randint(0, 10**7)),
                     "growthPpm": rng.choice([0, 500_000, -500_000, rng.randint(-1_000_000, 1_000_000 if months < 12 else 50_000)]),
                     "collectionDelayDays": rng.choice([0, 1, 28, 31, rng.randint(0, 400)]), "events": []}
            first = project_cash(terms)["periods"]
            for number in range(rng.randint(0, 5)):
                period = rng.choice(first)
                terms["events"].append({"id": f"e{number}", "date": f"{period['startDate'][:8]}{rng.randint(1, 28):02d}", "currency": "USD", "amountMinor": str(rng.randint(-10**8, 10**8))})
            result = project_cash(terms)
            # The reader sees numbers as text.
            self.assertEqual(reader.cash_months(reader.load(json.dumps(terms))), (result["periods"], result["pendingReceiptsMinor"]), (case, terms))
            rounded += terms["growthPpm"] in (500_000, -500_000)
            delayed += terms["collectionDelayDays"] > 0
        self.assertGreater(min(rounded, delayed), 50)


if __name__ == "__main__":
    unittest.main()
