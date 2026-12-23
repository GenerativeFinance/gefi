"""Compare the money oracle with the product money kernels it is meant to check.

This is the only module in the package that touches product code, and only at call time:
``gefi_quant.cash`` / ``gefi_quant.waterfall`` (Python, needs ``services/quant-engine`` on the
path) and ``packages/calc/src/cash-flow.ts`` (TypeScript, through ``ts_probe.mts`` under Node).
The oracle modules never import this one.

Each check returns ``{"status": "pass" | "fail" | "not_run", ...}``. ``not_run`` is reported
when a runtime is absent; it is never folded into ``pass``.
"""

from __future__ import annotations

from fractions import Fraction
import json
from pathlib import Path
import random
import shutil
import subprocess
import tempfile

from . import money as m
from .money_cases import load

PLATFORM = Path(__file__).resolve().parents[3]
QUANT = PLATFORM / "services" / "quant-engine"
PROBE = Path(__file__).with_name("ts_probe.mts")

# The kernels use their own refusal codes for the same conditions.
KERNEL_CODES = {"INVALID_AMOUNT": "MINOR_SYNTAX", "AMOUNT_RANGE": "OVERFLOW"}


def rounding_requests(seed: int = 20261219, count: int = 2000) -> list[tuple[int, int]]:
    """Fixture half_even cases plus seeded pairs that include exact ties and int64-edge values."""
    doc = load()
    pairs = [(int(c["args"]["numerator"]), int(c["args"]["denominator"])) for c in doc["cases"]
             if c["op"] == "round" and c["args"]["mode"] == "half_even"]
    rng = random.Random(seed)
    for i in range(count):
        d = rng.choice([1, 2, 3, 4, 10, 100, 1000, 7, rng.randint(1, 10**12)])
        if i % 4 == 0:  # an exact tie: (2k+1)/2 scaled
            k = rng.randint(-(10**18), 10**18)
            pairs.append(((2 * k + 1) * d, 2 * d))
        else:
            pairs.append((rng.randint(-(2**64), 2**64), d))
    return pairs


def parse_requests() -> list[str]:
    return [c["args"]["text"] for c in load()["cases"] if c["op"] == "parse_minor"]


def display_requests() -> list[tuple[str, int, str]]:
    return [(c["args"]["currency"], c["args"]["scale"], c["args"]["minor"]) for c in load()["cases"] if c["op"] == "display"]


def _oracle_parse(text: str):
    try:
        return ("value", m.Money.parse_minor(text, "USD", 2).minor_text())
    except m.OracleError as error:
        return ("refuse", error.code)


def _oracle_display(currency: str, scale: int, minor: str):
    try:
        return ("value", m.Money.parse_minor(minor, currency, scale).display())
    except m.OracleError as error:
        return ("refuse", error.code)


def python_kernels() -> dict:
    import sys

    if str(QUANT) not in sys.path:
        sys.path.append(str(QUANT))  # after the caller's own roots, so nothing it imports is shadowed
    from gefi_quant import cash, waterfall  # noqa: E402  (product kernels under test)

    failures = []
    pairs = rounding_requests()
    for n, d in pairs:
        if cash.round_even(n, d) != m.round_rational(Fraction(n, d), "half_even"):
            failures.append({"check": "round_even", "numerator": str(n), "denominator": str(d)})
    texts = parse_requests()
    for text in texts:
        try:
            kernel = ("value", str(cash.amount(text)))
        except cash.NumericalError as error:
            kernel = ("refuse", KERNEL_CODES.get(error.code, error.code))
        if kernel != _oracle_parse(text):
            failures.append({"check": "amount", "text": text, "kernel": list(kernel)})
    shown = display_requests()
    for currency, scale, minor in shown:
        oracle = _oracle_display(currency, scale, minor)
        try:
            kernel = ("value", cash.format_money(minor, currency, scale))
        except cash.NumericalError as error:
            kernel = ("refuse", error.code)
        if (kernel[0] == "value") != (oracle[0] == "value") or (kernel[0] == "value" and kernel != oracle):
            failures.append({"check": "format_money", "args": [currency, scale, minor], "kernel": list(kernel), "oracle": list(oracle)})
    rng = random.Random(1639)
    allocations = 0
    for _ in range(500):
        weights = [rng.randint(0, 9) for _ in range(rng.randint(1, 8))]
        if not any(weights):
            continue
        amount = rng.randint(0, 10**15)
        exact = {f"k{i:03d}": Fraction(amount * w, sum(weights)) for i, w in enumerate(weights)}
        kernel = waterfall.largest_remainder(exact, amount)
        oracle = m.allocate(m.Money("USD", 2, amount), weights)
        allocations += 1
        if [kernel[f"k{i:03d}"] for i in range(len(weights))] != [x.minor for x in oracle]:
            failures.append({"check": "largest_remainder", "amount": str(amount), "weights": weights})
    return {"status": "fail" if failures else "pass", "checks": {"round_even": len(pairs), "amount": len(texts),
            "format_money": len(shown), "largest_remainder": allocations}, "failures": failures[:20], "failureCount": len(failures)}


def typescript_kernels(node: str | None = None) -> dict:
    node = node or shutil.which("node")
    if not node:
        return {"status": "not_run", "reason": "node_not_found"}
    pairs, texts, shown = rounding_requests(), parse_requests(), display_requests()
    requests = ([{"op": "round_even", "args": {"numerator": str(n), "denominator": str(d)}} for n, d in pairs]
                + [{"op": "amount", "args": {"text": t}} for t in texts]
                + [{"op": "format", "args": {"currency": c, "scale": s, "minor": v}} for c, s, v in shown])
    with tempfile.TemporaryDirectory(prefix="gefi-oracle-ts-") as folder:
        path = Path(folder) / "requests.json"
        path.write_text(json.dumps(requests))
        run = subprocess.run([node, "--experimental-transform-types", "--no-warnings", str(PROBE), str(path)],
                             capture_output=True, text=True, timeout=120, cwd=PROBE.parent)
    if run.returncode != 0:
        return {"status": "fail", "reason": "probe_failed", "stderr": run.stderr[-2000:]}
    answers = json.loads(run.stdout)
    if len(answers) != len(requests):
        return {"status": "fail", "reason": "answer_count"}
    failures = []
    for request, answer in zip(requests, answers):
        a = request["args"]
        if request["op"] == "round_even":
            want = ("value", str(m.round_rational(Fraction(int(a["numerator"]), int(a["denominator"])), "half_even")))
            got = ("value", answer["value"]) if "value" in answer else ("refuse", answer["error"])
        elif request["op"] == "amount":
            want = _oracle_parse(a["text"])
            got = ("value", answer["value"]) if "value" in answer else ("refuse", KERNEL_CODES.get(answer["error"], answer["error"]))
        else:
            want = _oracle_display(a["currency"], a["scale"], a["minor"])
            got = ("value", answer["value"]) if "value" in answer else ("refuse", answer["error"])
            if want[0] == "refuse" and got[0] == "refuse":
                continue  # both refuse; the codes name different fields of the same condition
        if got != want:
            failures.append({"request": request, "kernel": answer, "oracle": list(want)})
    return {"status": "fail" if failures else "pass", "checks": {"round_even": len(pairs), "amount": len(texts), "formatMoney": len(shown)},
            "node": subprocess.run([node, "--version"], capture_output=True, text=True).stdout.strip(),
            "failures": failures[:20], "failureCount": len(failures)}
