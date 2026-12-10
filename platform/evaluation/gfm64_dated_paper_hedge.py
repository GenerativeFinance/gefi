"""Run the registered GF-M64 paper hedge and retain a dated reconciliation."""

from __future__ import annotations

import argparse
import csv
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, ROUND_HALF_EVEN, localcontext
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import platform
import subprocess

from gefi_quant.black76_greeks import black76_greeks
from gfm64_paper_hedge_reference import reference_rows


PLATFORM = Path(__file__).resolve().parents[1]
PROTOCOL = PLATFORM / "evaluation/protocols/gfm64-dated-paper-hedge-v1.json"
HEADER = ["path", "date", "spot", "volatility", "spotHalfSpread", "optionHalfSpread"]
ZERO, YEAR = Decimal(0), Decimal(365)
ATTRIBUTION = (
    "optionMarkPnlUsd", "spotMarkPnlUsd", "carryUsd", "optionSpreadUsd",
    "spotSpreadUsd", "optionFeeUsd", "spotFeeUsd",
)


@dataclass(frozen=True)
class Close:
    date: date
    expiry_days: int
    spot: Decimal
    volatility: Decimal
    spot_half_spread: Decimal
    option_half_spread: Decimal


def load_paths(data: bytes, protocol: dict) -> dict[str, list[Close]]:
    definition = protocol["population"]
    if sha256(data).hexdigest() != definition["sha256"]:
        raise ValueError("registered path bytes differ")
    paths: dict[str, list[Close]] = {name: [] for name in definition["paths"]}
    expiry = date.fromisoformat(protocol["book"]["expiryDate"])
    rows = csv.DictReader(StringIO(data.decode("utf-8")))
    if rows.fieldnames != HEADER:
        raise ValueError("unexpected close fields")
    for index, row in enumerate(rows):
        if index >= definition["maximumRows"] or set(row) != set(HEADER) or row["path"] not in paths:
            raise ValueError("unexpected path membership or row count")
        stamp = date.fromisoformat(row["date"])
        days = (expiry - stamp).days
        spot, vol, spot_spread, option_spread = (Decimal(row[key]) for key in HEADER[2:])
        if (days <= 0 or not all(value.is_finite() for value in (spot, vol, spot_spread, option_spread))
                or not (0 < spot <= 100_000 and 0 < vol <= 5 and 0 <= spot_spread < spot and option_spread >= 0)):
            raise ValueError("invalid paper quote or date at or after expiry")
        paths[row["path"]].append(Close(stamp, days, spot, vol, spot_spread, option_spread))
    for closes in paths.values():
        if [row.date.isoformat() for row in closes] != definition["dates"]:
            raise ValueError("registered observation dates differ")
    return paths


def option_mark(protocol: dict, close: Close) -> dict:
    book = protocol["book"]
    time = Decimal(close.expiry_days) / YEAR
    forward_factor = (Decimal(book["pricingRateContinuousAnnual"]) * time).exp()
    config = {
        "currency": book["currency"], "forward": format(close.spot * forward_factor, ".12f"),
        "strike": book["strike"], "discountFactor": format(1 / forward_factor, ".12f"),
        "yearFraction": format(time, ".12f"), "volatility": format(close.volatility, "f"), "optionType": "call",
        "contractMultiplier": book["underlyingUnitsPerContract"], "quantity": book["quantityContracts"],
        "scenarios": [], "requestedAssurance": "none",
    }
    result = black76_greeks(config)
    forward_delta = result["greeksPerUnit"]["deltaForward"]
    if result["modelVersion"] != protocol["producer"]["version"] or forward_delta is None:
        raise ValueError("registered Greek or producer unavailable")
    price = Decimal(str(result["pricePerUnit"]))
    if price <= close.option_half_spread:
        raise ValueError("option bid must be positive in the declared two-sided quote")
    return {
        "optionMid": price, "forward": config["forward"], "discountFactor": config["discountFactor"],
        "yearFraction": config["yearFraction"], "forwardPvDeltaPerUnit": Decimal(str(forward_delta)),
        "spotDeltaPerUnit": Decimal(str(forward_delta)) * forward_factor,
        "greekConfigurationSha256": result["configurationSha256"],
    }


def paper_ledger(protocol: dict, closes: list[Close], marks: list[dict], *, hedged: bool) -> list[dict]:
    book, terms = protocol["book"], protocol["costs"]
    multiplier = Decimal(book["underlyingUnitsPerContract"])
    signed_position = Decimal(book["quantityContracts"]) * multiplier
    cash = equity = Decimal(book["initialCash"])
    previous_stock = previous_option = previous_spot = previous_option_mid = ZERO
    ledger = []
    for i, (close, mark) in enumerate(zip(closes, marks, strict=True)):
        opening_cash = cash
        elapsed = (close.date - closes[i - 1].date).days if i else 0
        annual_rate = Decimal(terms["debitAnnualRate"] if opening_cash < 0 else terms["creditAnnualRate"])
        carry = opening_cash * annual_rate * elapsed / YEAR
        option_units = signed_position if i < len(closes) - 1 else ZERO
        stock_units = -option_units * mark["spotDeltaPerUnit"] if hedged else ZERO
        option_trade = option_units - previous_option
        stock_trade = stock_units - previous_stock
        mid = mark["optionMid"]
        option_spread = abs(option_trade) * close.option_half_spread
        stock_spread = abs(stock_trade) * close.spot_half_spread
        option_fee = abs(option_trade) / multiplier * Decimal(terms["optionFeeUsdPerContractPerFill"])
        stock_fee = abs(stock_trade) * Decimal(terms["spotFeeUsdPerUnitPerFill"])
        costs = option_spread + stock_spread + option_fee + stock_fee
        cash = opening_cash + carry - option_trade * mid - stock_trade * close.spot - costs
        new_equity = cash + option_units * mid + stock_units * close.spot
        option_pnl = previous_option * (mid - previous_option_mid)
        stock_pnl = previous_stock * (close.spot - previous_spot)
        net_change = option_pnl + stock_pnl + carry - costs
        ledger.append({
            "date": close.date.isoformat(), "elapsedDays": elapsed, "expiryDays": close.expiry_days,
            "spot": close.spot, "volatility": close.volatility,
            "spotHalfSpread": close.spot_half_spread, "optionHalfSpread": close.option_half_spread,
            **mark, "openingCashUsd": opening_cash, "annualCashRate": annual_rate,
            "cashUsd": cash, "equityUsd": new_equity, "optionUnits": option_units, "spotUnits": stock_units,
            "optionTradeUnits": option_trade, "spotTradeUnits": stock_trade,
            "optionMarkPnlUsd": option_pnl, "spotMarkPnlUsd": stock_pnl, "carryUsd": carry,
            "optionSpreadUsd": option_spread, "spotSpreadUsd": stock_spread,
            "optionFeeUsd": option_fee, "spotFeeUsd": stock_fee, "costsUsd": costs, "netChangeUsd": net_change,
            "reconciliationResidualUsd": new_equity - equity - net_change,
        })
        equity, previous_stock, previous_option = new_equity, stock_units, option_units
        previous_spot, previous_option_mid = close.spot, mid
    return ledger


def compare_ledgers(actual: list[dict], independent: list[dict]) -> dict:
    def maximum(fields):
        return max(abs(row[field] - Decimal(str(reference[field])))
                   for row, reference in zip(actual, independent, strict=True) for field in fields)
    return {
        "independent-mark-max": maximum(("optionMid",)),
        "independent-spot-position-max": maximum(("spotUnits",)),
        "independent-cash-equity-max": maximum(("cashUsd", "equityUsd")),
        "independent-attribution-max": maximum(ATTRIBUTION),
        "ledger-reconciliation-max": max(abs(row["reconciliationResidualUsd"]) for row in actual),
        "unclosed-position-max": max(abs(actual[-1][key]) for key in ("optionUnits", "spotUnits")),
    }


def evaluate(protocol: dict, paths: dict[str, list[Close]]) -> dict:
    with localcontext() as context:
        context.prec = 40
        context.rounding = ROUND_HALF_EVEN
        measurements: dict[str, Decimal] = {}
        results = {}
        for name, closes in paths.items():
            marks = [option_mark(protocol, close) for close in closes]
            books = {}
            for hedge_mode in ("hedged", "unhedged"):
                hedged = hedge_mode == "hedged"
                rows = paper_ledger(protocol, closes, marks, hedged=hedged)
                maxima = compare_ledgers(rows, reference_rows(protocol, closes, hedged))
                for metric, value in maxima.items():
                    measurements[metric] = max(measurements.get(metric, ZERO), value)
                totals = {field: sum((row[field] for row in rows), ZERO) for field in (*ATTRIBUTION, "costsUsd")}
                totals["netPnlUsd"] = rows[-1]["equityUsd"] - Decimal(protocol["book"]["initialCash"])
                totals["grossMarkPnlUsd"] = totals["optionMarkPnlUsd"] + totals["spotMarkPnlUsd"]
                total_residual = totals["netPnlUsd"] - totals["grossMarkPnlUsd"] - totals["carryUsd"] + totals["costsUsd"]
                measurements["ledger-reconciliation-max"] = max(measurements["ledger-reconciliation-max"], abs(total_residual))
                books[hedge_mode] = {"rows": rows, "totals": totals, "verificationMaxima": maxima, "totalResidualUsd": total_residual}
            results[name] = books
        matched = {}
        for mode in ("hedged", "unhedged"):
            wide, narrow = (results[case][mode]["totals"] for case in ("gap-wide", "gap"))
            matched[mode] = {field: wide[field] - narrow[field]
                             for field in ("grossMarkPnlUsd", "costsUsd", "carryUsd", "netPnlUsd")}
        measurements["matched-gross-difference-max"] = max(abs(row["grossMarkPnlUsd"]) for row in matched.values())
        measurements["matched-spread-cost-increase-min"] = min(row["costsUsd"] for row in matched.values())
        rules = {"eq": lambda value, threshold: value == threshold,
                 "le": lambda value, threshold: value <= threshold,
                 "gt": lambda value, threshold: value > threshold}
        criteria = []
        for rule in protocol["criteria"]:
            observed = measurements[rule["id"]]
            passed = rules[rule["operator"]](observed, Decimal(str(rule["threshold"])))
            criteria.append({**rule, "observed": observed, "status": "passed" if passed else "failed"})
        return {"status": "passed" if all(row["status"] == "passed" for row in criteria) else "failed",
                "criteria": criteria, "paths": results, "matchedWideMinusNarrow": matched}


def git(*args: str) -> bytes:
    return subprocess.check_output(["git", *args], cwd=PLATFORM)


def registration_revision(data: Path) -> str:
    source = git("log", "-1", "--format=%H", "--", str(PROTOCOL)).decode().strip()
    if not source:
        raise ValueError("protocol has no registration commit")
    root = Path(git("rev-parse", "--show-toplevel").decode().strip())
    for path in (PROTOCOL, data):
        if git("show", f"{source}:{path.relative_to(root)}") != path.read_bytes():
            raise ValueError("registration bytes differ")
    return source


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.exists() or git("status", "--porcelain"):
        parser.error("use a new output path and a clean committed source tree")
    protocol = json.loads(PROTOCOL.read_bytes())
    producer = protocol["producer"]
    if sha256((PLATFORM / producer["path"]).read_bytes()).hexdigest() != producer["sha256"]:
        raise ValueError("producer bytes differ from registration")
    path = PLATFORM / protocol["population"]["path"]
    registration = registration_revision(path)
    result = evaluate(protocol, load_paths(path.read_bytes(), protocol))
    result.update({
        "experimentId": protocol["experimentId"], "version": protocol["version"], "attemptId": protocol["attemptId"],
        "registrationRevision": registration, "sourceRevision": git("rev-parse", "HEAD").decode().strip(),
        "protocolSha256": sha256(PROTOCOL.read_bytes()).hexdigest(), "producer": producer,
        "population": protocol["population"], "book": protocol["book"], "costs": protocol["costs"],
        "environment": {"python": platform.python_version(), "platform": platform.system(), "architecture": platform.machine()},
        "sources": {name: sha256(Path(__file__).with_name(name).read_bytes()).hexdigest()
                    for name in ("gfm64_dated_paper_hedge.py", "gfm64_paper_hedge_reference.py")},
        "uncertainty": None, "limitations": protocol["limitations"],
    })
    with args.output.open("x", encoding="utf-8") as output:
        json.dump(result, output, sort_keys=True, indent=2, default=lambda value: format(value, "f"))
        output.write("\n")
    return 0 if result["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
