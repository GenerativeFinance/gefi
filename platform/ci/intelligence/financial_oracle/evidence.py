"""Reproducible evidence for the financial oracles.

    cd platform/ci && python3 -m intelligence.financial_oracle.evidence {money,valuation,debt} [--out report.json]

The report binds the result to the git revision, whether the tree was clean, and the SHA-256 of
the fixture and of every oracle source file. ``status`` is ``pass`` only when the oracle matches
every hand-entered fixture case *and* every kernel comparison ran and passed. A comparison that
could not run makes the report ``incomplete`` (exit 2); a comparison with no kernel to compare is
``not_applicable`` and says so; any disagreement makes it ``fail`` (exit 1).
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import platform
import subprocess
import sys

from . import (
    crosscheck,
    crosscheck_debt,
    crosscheck_valuation,
    debt_cases,
    money,
    money_cases,
    valuation,
    valuation_cases,
)

PACKAGE = Path(__file__).resolve().parent
REPORT_VERSION = "gefi.financial-oracle.evidence.v1"


def _git(*args: str) -> str | None:
    try:
        run = subprocess.run(["git", *args], cwd=PACKAGE, capture_output=True, text=True, timeout=30)
    except OSError:
        return None
    return run.stdout.strip() if run.returncode == 0 else None


def sources() -> dict[str, str]:
    files = sorted(p for p in PACKAGE.rglob("*") if p.is_file() and "__pycache__" not in p.parts)
    return {p.relative_to(PACKAGE).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}


def overall(parts: list[str]) -> str:
    if "fail" in parts:
        return "fail"
    if "not_run" in parts:
        return "incomplete"
    return "pass"


ORACLES = {
    "money": (money.CONTRACT, money_cases, crosscheck, [
        "ISO 4217 currency or exponent validation (syntax only)",
        "FX rates or their sources (conversion needs an explicit caller rate)",
        "rounding modes other than half_even in the product kernels (they implement only half_even)",
    ]),
    "valuation": (valuation.CONTRACT, valuation_cases, crosscheck_valuation, [
        "WACC, Gordon terminal value and the DCF equity bridge have no product kernel; they are checked against the hand fixture only",
        "projected runway is compared only for constant, undelayed, event-free cash (growth 0, delay 0)",
        "kernel IRR is compared up to 13 cash flows (its degree limit)",
        "no market data, cost-of-capital estimate or forecast accuracy",
    ]),
    "debt": (debt_cases.CONTRACT, debt_cases, crosscheck_debt, [
        "the GF-M48 kernel has no arrears, grace or default terms; those oracle results are checked against the hand fixture only",
        "kernel comparison covers one term facility at a constant rate (ACT/365F) without draws",
        "no TypeScript debt or ledger kernel exists, so there is no cross-language comparison",
        "no accounting-standard (IFRS/GAAP) classification, tax or legal interpretation",
    ]),
}


def report(name: str) -> dict:
    contract, cases, bridge, not_claimed = ORACLES[name]
    doc = cases.load()
    fixture = cases.check(doc)
    fixture_status = "fail" if fixture["mismatches"] else "pass"
    python = bridge.python_kernels()
    typescript = bridge.typescript_kernels()
    head = _git("rev-parse", "HEAD")
    dirty = _git("status", "--porcelain", "--", ".")
    return {
        "report": REPORT_VERSION,
        "oracle": name,
        "contract": contract,
        "fixtureVersion": doc["fixtureVersion"],
        "fixtureSha256": doc["_sha256"],
        "revision": head or "unknown",
        "treeClean": None if dirty is None else dirty == "",
        "sourceSha256": sources(),
        "python": platform.python_version(),
        "oracleVersusFixture": {"status": fixture_status, **fixture},
        "pythonKernels": python,
        "typescriptKernels": typescript,
        "status": overall([fixture_status, python["status"], typescript["status"]]),
        "notClaimed": not_claimed,
    }


def money_report() -> dict:
    return report("money")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("oracle", choices=sorted(ORACLES))
    parser.add_argument("--out", type=Path)
    args = parser.parse_args(argv)
    result = report(args.oracle)
    text = json.dumps(result, indent=2, sort_keys=True) + "\n"
    if args.out:
        args.out.write_text(text)
    sys.stdout.write(text)
    return {"pass": 0, "fail": 1, "incomplete": 2}[result["status"]]


if __name__ == "__main__":
    raise SystemExit(main())
