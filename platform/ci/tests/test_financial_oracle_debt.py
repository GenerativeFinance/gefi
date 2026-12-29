"""#1641 GEFI-INT-08.03: independent debt-service and double-entry ledger oracles."""

import ast
from fractions import Fraction
import inspect
from pathlib import Path
import random
import sys
import unittest
from unittest import mock

from intelligence.financial_oracle import debt, debt_cases, ledger
from intelligence.financial_oracle.money import Money, OracleError

PACKAGE = Path(debt_cases.__file__).resolve().parent


class FixtureTests(unittest.TestCase):
    def test_every_hand_entered_case_matches(self):
        result = debt_cases.check(debt_cases.load())
        self.assertGreaterEqual(result["cases"], 30)
        self.assertEqual(result["mismatches"], [])

    def test_fixture_covers_the_required_edge_cases(self):
        ids = {c["id"] for c in debt_cases.load()["cases"]}
        for required in ("debt:negative-cfads-then-cure", "debt:multi-period-shortfall-default", "debt:multi-period-shortfall-no-default-clause",
                         "debt:grace-pik-half-even", "ledger:refuse:mixed-currency-unbalanced", "ledger:revalue-rate-missing", "ledger:after-close"):
            self.assertIn(required, ids)

    def test_paying_principal_before_interest_is_detected(self):
        source = (PACKAGE / "debt.py").read_text()
        wrong = source.replace('due = [("fees", overdue["fees"] + fees[k]), ("interest", overdue["interest"] + default_interest + interest),\n               ("principal", overdue["principal"] + scheduled)]',
                               'due = [("fees", overdue["fees"] + fees[k]), ("principal", overdue["principal"] + scheduled),\n               ("interest", overdue["interest"] + default_interest + interest)]')
        self.assertNotEqual(source, wrong)
        namespace = {"__name__": "intelligence.financial_oracle.debt_mutant", "__package__": "intelligence.financial_oracle"}
        exec(compile(wrong, "debt_mutant.py", "exec"), namespace)
        with mock.patch.object(debt, "schedule", namespace["schedule"]):
            self.assertGreater(len(debt_cases.check(debt_cases.load())["mismatches"]), 1)


class DebtPropertyTests(unittest.TestCase):
    def random_schedule(self, rng):
        n = rng.randint(1, 10)
        principal = rng.randint(0, 10**7)
        scheduled = [0] * n
        for k in range(n - 1):
            scheduled[k] = rng.randint(0, (principal - sum(scheduled)) // 2)
        grace = rng.randint(0, 2) if not any(scheduled[:2]) else 0
        return dict(principal=principal, cash=rng.randint(-1000, 10**5), cfads=[rng.randint(-(10**6), 3 * 10**6) for _ in range(n)],
                    rates=[Fraction(rng.randint(0, 3000), 10**4) for _ in range(n)], scheduled_principal=scheduled,
                    fees=[rng.randint(0, 1000) for _ in range(n)], grace_periods=grace, arrears_rate=Fraction(rng.randint(0, 500), 10**4),
                    default_after=rng.choice([None, 1, 2, 3]), sweep=Fraction(rng.randint(0, 10), 10), reserve=rng.randint(0, 10**5),
                    balloon_final=True, rounding=rng.choice(["half_even", "half_up", "floor"]))

    def test_cash_principal_and_buckets_are_conserved_and_default_stops_the_schedule(self):
        rng = random.Random(1641)
        statuses = set()
        for _ in range(800):
            args = self.random_schedule(rng)
            out = debt.schedule(**args)
            statuses.add(out["status"])
            cash, principal = args["cash"], args["principal"]
            for row in out["periods"]:
                self.assertEqual(row["openingCash"], cash)
                self.assertEqual(row["openingPrincipal"], principal)
                self.assertGreaterEqual(min(row["paid"].values()), 0)
                if row["openingCash"] + row["cfads"] <= 0:
                    self.assertEqual(sum(row["paid"].values()), 0)  # negative CFADS never becomes a negative payment
                cash, principal = row["closingCash"], row["closingPrincipal"]
            if out["status"] == "defaulted":
                self.assertEqual(out["periods"][-1]["period"], out["defaultPeriod"])
                last = out["periods"][-1]
                self.assertEqual(out["acceleratedAmount"], last["closingPrincipal"] + last["unpaid"]["interest"] + last["unpaid"]["fees"])
            else:
                self.assertEqual(len(out["periods"]), len(args["cfads"]))
        self.assertLessEqual({"repaid", "arrears", "defaulted"}, statuses)  # every terminal state is exercised

    def test_every_contract_term_must_be_stated(self):
        terms = {"principal": 1000, "cash": 0, "cfads": [2000], "rates": [Fraction(1, 200)], "scheduled_principal": [0], "fees": [0],
                 "balloon_final": True, "grace_periods": 0, "arrears_rate": Fraction(0), "default_after": None,
                 "sweep": Fraction(0), "reserve": 0, "rounding": "half_even"}
        self.assertEqual(debt.schedule(**terms)["periods"][0]["closingPrincipal"], 0)
        self.assertEqual(set(inspect.signature(debt.schedule).parameters), set(terms))
        for name in terms:
            with self.subTest(name), self.assertRaisesRegex(TypeError, f"'{name}'"):
                debt.schedule(**{key: value for key, value in terms.items() if key != name})
        for name, value, code in (("rounding", "", "ROUNDING_MODE"), ("rounding", None, "ROUNDING_MODE"), ("rounding", "HALF_EVEN", "ROUNDING_MODE"),
                                  ("balloon_final", None, "NOT_BOOLEAN"), ("balloon_final", 1, "NOT_BOOLEAN"), ("fees", None, "SCHEDULE_LENGTH")):
            with self.subTest(name, value=value), self.assertRaises(OracleError) as caught:
                debt.schedule(**{**terms, name: value})
            self.assertEqual(caught.exception.code, code)

    def test_grace_periods_never_trigger_default(self):
        out = debt.schedule(principal=1000, cash=0, cfads=[0, 0, 0], rates=[Fraction(1, 10)] * 3, scheduled_principal=[0, 0, 0],
                            fees=[0, 0, 0], balloon_final=True, grace_periods=2, arrears_rate=Fraction(0), default_after=1,
                            sweep=Fraction(0), reserve=0, rounding="half_even")
        self.assertEqual(out["defaultPeriod"], 2)
        self.assertEqual(out["periods"][1]["closingPrincipal"], 1210)  # 1000 -> 1100 -> 1210 capitalised


class LedgerTests(unittest.TestCase):
    CHART = {"cash": "asset", "ar": "asset", "debt": "liability", "equity": "equity", "re": "equity", "revenue": "income", "cost": "expense"}

    def test_random_balanced_books_keep_the_equation_and_reconcile_cash(self):
        rng = random.Random(7)
        accounts = list(self.CHART)
        for _ in range(60):
            book = ledger.Ledger(self.CHART, {"cash"}, "re")
            for _ in range(rng.randint(1, 25)):
                a, b = rng.sample(accounts, 2)
                amount = Money(rng.choice(["USD", "EUR"]), 2, rng.randint(1, 10**6))
                touches_cash = "cash" in (a, b)
                book.post([(a, amount, "debit"), (b, amount, "credit")], rng.choice(ledger.ACTIVITIES) if touches_cash else None)
            for currency in ("USD", "EUR"):
                self.assertTrue(book.equation_holds(currency, 2))
                self.assertTrue(book.cash_flow_statement(currency, 2, 0)["reconciles"])
            book.close_period()
            for currency in ("USD", "EUR"):
                totals = book.by_type(currency, 2)
                self.assertEqual((totals["income"], totals["expense"]), (0, 0))
                self.assertEqual(totals["asset"], totals["liability"] + totals["equity"])

    def test_a_refused_entry_changes_nothing(self):
        book = ledger.Ledger(self.CHART, {"cash"}, "re")
        book.post([("cash", Money("USD", 2, 100), "debit"), ("equity", Money("USD", 2, 100), "credit")], "financing")
        before = dict(book.balances)
        with self.assertRaises(OracleError):
            book.post([("ar", Money("USD", 2, 5), "debit"), ("revenue", Money("USD", 2, 4), "credit")])
        self.assertEqual(book.balances, before)


class IndependenceTests(unittest.TestCase):
    def test_debt_and_ledger_modules_import_only_the_standard_library_and_the_oracle(self):
        stdlib = set(sys.stdlib_module_names) | {"__future__"}
        for name in ("debt.py", "ledger.py", "debt_cases.py"):
            for node in ast.walk(ast.parse((PACKAGE / name).read_text())):
                if isinstance(node, ast.ImportFrom) and node.level:
                    for target in ([node.module] if node.module else [a.name for a in node.names]):
                        self.assertIn(target, ("money", "debt", "ledger"), name)
                elif isinstance(node, ast.ImportFrom):
                    self.assertIn(node.module.split(".")[0], stdlib, name)
                elif isinstance(node, ast.Import):
                    for alias in node.names:
                        self.assertIn(alias.name.split(".")[0], stdlib, name)


if __name__ == "__main__":
    unittest.main()
