"""Compare the valuation oracle with the product kernels where their contracts overlap.

Python: ``gefi_quant.discounting.npv`` / ``periodic_irrs``, ``gefi_quant.cash.project_cash``
(static runway and zero-cash crossing), ``gefi_quant.working_capital.ratio_days`` /
``working_capital_period``. TypeScript: ``@gefi/calc`` ``projectCash``, ``ratioDays`` and
``workingCapitalPeriod`` through ``ts_probe_valuation.mts``.

There is no product kernel for WACC, Gordon terminal value or a DCF equity bridge (see README);
those oracle functions are checked only against the hand fixture. Each check returns
``pass``/``fail``/``not_run``; a domain the kernel refuses by contract (e.g. negative opening cash)
is counted under ``domainDifferences`` and must be a refusal, never a number.
"""

from __future__ import annotations

import calendar
from datetime import date
from fractions import Fraction
import json
from pathlib import Path
import random
import shutil
import subprocess
import sys
import tempfile

from . import valuation as v
from .money import OracleError
from .valuation_cases import load

HERE = Path(__file__).resolve().parent
QUANT = HERE.parents[2] / "services" / "quant-engine"
START = date(2027, 1, 1)
WC_FLOWS = {"creditSales": "creditSalesMinor", "collections": "collectionsMinor", "writeoffs": "receivableWriteoffsMinor",
            "purchases": "inventoryPurchasesMinor", "costOfSales": "costOfSalesMinor", "writedowns": "inventoryWritedownsMinor",
            "creditPurchases": "creditPurchasesMinor", "supplierPayments": "supplierPaymentsMinor"}
WC_BALANCES = {"receivables": "receivablesMinor", "inventory": "inventoryMinor", "payables": "payablesMinor"}


def _ratio(row):
    return None if row is None or row.get("numerator") is None else Fraction(int(row["numerator"]), int(row["denominator"]))


# ---- generated inputs (seeded; shared by the Python and TypeScript comparisons) -----------------


def npv_requests(seed: int = 1640) -> list[tuple[list[int], int]]:
    rng = random.Random(seed)
    rows = [(case["args"]["flows"], int(Fraction(case["args"]["rate"]) * 10**6)) for case in load()["cases"]
            if case["op"] == "npv" and "expect" in case and (Fraction(case["args"]["rate"]) * 10**6).denominator == 1]
    for _ in range(400):
        flows = [rng.randint(-(10**12), 10**12) for _ in range(rng.randint(1, 30))]
        rows.append((flows, rng.choice([0, 1, -999_999, 10_000_000, rng.randint(-999_999, 10_000_000)])))
    return rows


def irr_requests(seed: int = 16400) -> list[list[int]]:
    rng = random.Random(seed)
    rows = [case["args"]["flows"] for case in load()["cases"] if case["op"] == "irr" and "expect" in case and len(case["args"]["flows"]) <= 13]
    choices = [Fraction(-1, 2), Fraction(0), Fraction(1, 10), Fraction(1, 5), Fraction(1, 2), Fraction(1), Fraction(3), Fraction(-1, 3)]
    for i in range(160):
        if i % 2:  # constructed multiple-root cases: prod((1+r_i) x - 1)
            rates = rng.sample(choices, rng.randint(1, 4))
            poly = [Fraction(rng.choice([-3, -1, 1, 2]))]
            for r in rates:
                poly = [(poly[k - 1] * (1 + r) if k > 0 else 0) - (poly[k] if k < len(poly) else 0) for k in range(len(poly) + 1)]
            scale = 1
            for c in poly:
                scale = scale * c.denominator // _gcd(scale, c.denominator)
            rows.append([int(c * scale) for c in poly])
        else:
            rows.append([rng.randint(-100, 100) for _ in range(rng.randint(2, 9))])
    return rows


def _gcd(a: int, b: int) -> int:
    while b:
        a, b = b, a % b
    return a


def runway_requests(seed: int = 16401) -> list[tuple[int, int, int, int]]:
    rng = random.Random(seed)
    rows = [(c["args"]["cash"], c["args"]["receipts"], c["args"]["payments"], c["args"]["horizon"]) for c in load()["cases"] if c["op"] == "zero_cash_month"]
    rows += [(c["args"]["cash"], c["args"]["receipts"], c["args"]["payments"], 24) for c in load()["cases"] if c["op"] == "static_runway" and "expect" in c]
    for _ in range(200):
        payments = rng.randint(0, 10**6)
        rows.append((rng.choice([0, rng.randint(0, 10**8), payments * rng.randint(1, 30)]), rng.randint(0, 10**6), payments, rng.randint(1, 60)))
    return rows


def working_capital_requests(seed: int = 16402) -> list[dict]:
    rng = random.Random(seed)
    rows = [c["args"] for c in load()["cases"] if c["op"] == "working_capital"]
    for _ in range(300):
        opening = {k: rng.randint(0, 10**7) for k in WC_BALANCES}
        flows = {k: rng.randint(0, 10**7) for k in WC_FLOWS}
        if rng.random() < 0.8:
            flows["creditPurchases"] = rng.randint(0, flows["purchases"])
        if rng.random() < 0.1:
            flows[rng.choice(["creditSales", "costOfSales", "creditPurchases"])] = 0
        rows.append({"opening": opening, "flows": flows, "days": rng.randint(1, 366)})
    return rows


def cash_config(cash: int, receipts: int, payments: int, horizon: int) -> dict:
    return {"currency": "USD", "minorDigits": 2, "startDate": START.isoformat(), "horizonMonths": horizon, "openingCashMinor": str(cash),
            "thresholdMinor": "0", "monthlyReceiptsMinor": str(receipts), "monthlyPaymentsMinor": str(payments), "growthPpm": 0,
            "collectionDelayDays": 0, "events": []}


def wc_config(args: dict) -> dict:
    end = START.toordinal() + args["days"]
    return {"currency": "USD", "minorDigits": 2, "startDate": START.isoformat(), "endExclusive": date.fromordinal(end).isoformat(),
            "opening": {WC_BALANCES[k]: str(x) for k, x in args["opening"].items()}, **{WC_FLOWS[k]: str(x) for k, x in args["flows"].items()}}


def _month_end(k: int) -> str:
    year, month = START.year + (START.month - 1 + k - 1) // 12, (START.month - 1 + k - 1) % 12 + 1
    return date(year, month, calendar.monthrange(year, month)[1]).isoformat()


# ---- comparisons of one kernel answer with the oracle ------------------------------------------


def compare_runway(args: tuple, kernel: dict | str) -> str | None:
    cash, receipts, payments, horizon = args
    if cash < 0:
        return None if isinstance(kernel, str) else "kernel_accepted_negative_opening_cash"
    if isinstance(kernel, str):
        return f"kernel_refused:{kernel}"
    static, crossing = v.static_runway(cash, receipts, payments), v.zero_cash_month(cash, receipts, payments, horizon)
    k_static = kernel["staticRunway"]
    if k_static["status"] != static["status"] or _ratio(k_static) != static["months"]:
        return "static_runway"
    k_cross = kernel["zeroCashCrossing"]
    want_date = None if crossing["month"] is None else (START.isoformat() if crossing["month"] == 0 else _month_end(crossing["month"]))
    if k_cross["status"] != crossing["status"] or k_cross["date"] != want_date:
        return "zero_cash_crossing"
    return None


def compare_working_capital(args: dict, kernel: dict | str) -> str | None:
    try:
        oracle = v.working_capital_period(args["opening"], args["flows"], args["days"])
    except OracleError as error:
        return None if kernel == error.code else f"refusal:{error.code}!={kernel}"
    if isinstance(kernel, str):
        return f"kernel_refused:{kernel}"
    for k, name in WC_BALANCES.items():
        if Fraction(int(kernel["closing"][name])) != oracle["closing"][k]:
            return f"closing:{k}"
    for k, name in (("dso", "dso"), ("dio", "dio"), ("dpo", "dpo"), ("ccc", "cashConversionCycle")):
        row = kernel["ratios"][name]
        if row["status"] != oracle[k]["status"] or _ratio(row) != oracle[k]["days"]:
            return f"ratio:{k}"
    pairs = (("changeWorkingCapitalMinor", "change"), ("cashGeneratedMinor", "cash"), ("operatingIncomeBeforeOtherExpensesMinor", "income"))
    for name, k in pairs:
        if Fraction(int(kernel[name])) != oracle[k]:
            return f"value:{k}"
    if kernel["reconciliationResidualMinor"] != "0":
        return "kernel_residual"
    return None


def compare_irr(flows: list[int], kernel: dict) -> str | None:
    oracle = v.irr(flows)
    if kernel["status"] != oracle["status"]:
        return f"status:{kernel['status']}!={oracle['status']}"
    k_roots = sorted(((_ratio(r["lowerRate"]), _ratio(r["upperRate"])) for r in kernel["roots"]))
    o_roots = [(r["lower"], r["upper"]) for r in oracle["roots"]]
    if len(k_roots) != len(o_roots):
        return "root_count"
    for (klo, khi), (olo, ohi) in zip(k_roots, o_roots):
        if khi < olo or ohi < klo:  # the brackets must intersect
            return "root_bracket"
    return None


# ---- runners ------------------------------------------------------------------------------------


def python_kernels() -> dict:
    if str(QUANT) not in sys.path:
        sys.path.append(str(QUANT))
    from gefi_quant import cash, discounting, working_capital  # product kernels under test

    failures, domain = [], 0

    def record(check, args, problem):
        if problem:
            failures.append({"check": check, "args": args, "problem": problem})

    npvs = npv_requests()
    for flows, ppm in npvs:
        record("npv", [flows, ppm], None if discounting.npv(flows, ppm) == v.npv(flows, Fraction(ppm, 10**6)) else "value")
    irrs = irr_requests()
    for flows in irrs:
        record("periodic_irrs", flows, compare_irr(flows, discounting.periodic_irrs(flows)))
    runways = runway_requests()
    for args in runways:
        try:
            kernel = cash.project_cash(cash_config(*args))
        except cash.NumericalError as error:
            kernel = error.code
        domain += args[0] < 0
        record("project_cash", list(args), compare_runway(args, kernel))
    wcs = working_capital_requests()
    for args in wcs:
        try:
            kernel = working_capital.working_capital_period(wc_config(args))
        except working_capital.NumericalError as error:
            kernel = error.code
        record("working_capital_period", args, compare_working_capital(args, kernel))
    days = [(c["args"]["opening"], c["args"]["closing"], c["args"]["flow"], c["args"]["days"]) for c in load()["cases"] if c["op"] == "days_ratio" and "expect" in c]
    for o, cl, f, d in days:
        kernel = working_capital.ratio_days(*(None if x is None else str(x) for x in (o, cl, f)), d)
        oracle = v.days_ratio(o, cl, f, d)
        record("ratio_days", [o, cl, f, d], None if kernel["status"] == oracle["status"] and _ratio(kernel) == oracle["days"] else "value")
    return {"status": "fail" if failures else "pass", "checks": {"npv": len(npvs), "periodic_irrs": len(irrs), "project_cash": len(runways),
            "working_capital_period": len(wcs), "ratio_days": len(days)}, "domainDifferences": {"negative_opening_cash_refused": domain},
            "failures": failures[:20], "failureCount": len(failures)}


def typescript_kernels(node: str | None = None) -> dict:
    node = shutil.which("node") if node is None else node
    if not node:
        return {"status": "not_run", "reason": "node_not_found"}
    runways, wcs = runway_requests(), working_capital_requests()
    requests = ([{"op": "project_cash", "args": cash_config(*a)} for a in runways]
                + [{"op": "working_capital", "args": wc_config(a)} for a in wcs])
    with tempfile.TemporaryDirectory(prefix="gefi-oracle-ts-") as folder:
        path = Path(folder) / "requests.json"
        path.write_text(json.dumps(requests))
        run = subprocess.run([node, "--experimental-transform-types", "--no-warnings", "--import", "./ts_register.mjs",
                              "ts_probe_valuation.mts", str(path)], capture_output=True, text=True, timeout=300, cwd=HERE)
    if run.returncode != 0:
        return {"status": "fail", "reason": "probe_failed", "stderr": run.stderr[-2000:]}
    answers = json.loads(run.stdout)
    if len(answers) != len(requests):
        return {"status": "fail", "reason": "answer_count"}
    failures = []
    for i, answer in enumerate(answers):
        kernel = answer.get("value", answer.get("error"))
        if i < len(runways):
            problem, args = compare_runway(runways[i], kernel), runways[i]
        else:
            args = wcs[i - len(runways)]
            problem = compare_working_capital(args, kernel)
        if problem:
            failures.append({"args": args, "problem": problem, "kernel": answer})
    return {"status": "fail" if failures else "pass", "checks": {"projectCash": len(runways), "workingCapitalPeriod": len(wcs)},
            "node": subprocess.run([node, "--version"], capture_output=True, text=True).stdout.strip(),
            "failures": failures[:20], "failureCount": len(failures)}
