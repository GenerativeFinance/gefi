"""Registered GF-M62 paper quote stress and independent three-currency ledgers."""

import argparse
from fractions import Fraction as F
import hashlib
from itertools import permutations
import json
from pathlib import Path
import sys


HERE = Path(__file__).resolve().parent
QUANT = HERE.parent / "services/quant-engine"
PROTOCOL = HERE / "protocols/gfm62-fx-paper-replay-v1.json"
RESULT = HERE / "results/gfm62-fx-paper-replay-v1.json"
DECLARATION = QUANT / "declarations/fx-triangular-cycle-1.0.0.json"
REGISTRATION = "518dd945379890f936de678902eb60cf6bad36b1"
PROTOCOL_SHA256 = "dd4b01035a68b1a48fb35ce182d5a72e3adf9314a63572ce42d2671568984c64"
BPS = 10_000

sys.path.insert(0, str(QUANT))
from gefi_quant import fx_triangular as producer
from gefi_quant.cash import NumericalError


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def checked_bytes(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"digest mismatch: {path.name}")
    return data


def load_protocol():
    protocol = json.loads(checked_bytes(PROTOCOL, PROTOCOL_SHA256))
    pins = protocol["producer"]
    for name, sha in pins["filesSha256"].items():
        checked_bytes(QUANT / "gefi_quant" / name, sha)
    for kind, key in (("inputs", "legacyInputsSha256"), ("observed", "legacyObservedSha256")):
        checked_bytes(QUANT / f"tests/reference_studies/fx-triangular-2026-12-04-{kind}.json", pins[key])
    checked_bytes(DECLARATION, pins["declarationSha256"])
    return protocol


def number(value):
    value = F(value)
    return {"exact": {"numerator": str(value.numerator), "denominator": str(value.denominator)}, "value": float(value)}


def exact(value):
    return F(int(value["exact"]["numerator"]), int(value["exact"]["denominator"]))


def build_input(protocol, case):
    base = protocol["baseInput"]
    changes = case.get("quotes", {})
    quotes = [{**q, **changes.get(q["id"], {})} for q in base["quotes"] if q["id"] != case.get("removeQuote")]
    if "appendQuote" in case:
        quotes.append(case["appendQuote"])
    return {**base, **case.get("input", {}), "quotes": quotes}


def directed_legs(config, path):
    """Expand each listed bid and ask into an explicit conversion with an input cap."""
    directions = {}
    for quote in config["quotes"]:
        base, terms = quote["base"], quote["quote"]
        bid, ask = F(quote["bid"]), F(quote["ask"])
        bid_size, ask_size = F(quote["bidSize"]), F(quote["askSize"])
        directions[base, terms] = (quote, "sell_base_at_bid", bid, bid_size, bid_size)
        directions[terms, base] = (quote, "buy_base_at_ask", 1 / ask, ask * ask_size, ask_size)
    return [directions.get(pair) for pair in zip(path[:-1], path[1:], strict=True)]


def wallet(path, legs, allocation, fractions):
    """Exact ledger, charging each fee to the received currency before the next leg."""
    currencies = sorted(set(path))
    start_ccy = path[0]
    funding = {ccy: allocation if ccy == start_ccy else F(0) for ccy in currencies}
    balances = funding.copy()
    residual, journal, paper_legs, mismatches = {}, [], [], []
    flow = allocation
    for left, right, leg, take in zip(path[:-1], path[1:], legs, fractions, strict=True):
        quote, side, conversion, _, displayed_base = leg
        debit = flow * take
        gross = debit * conversion
        fee = gross * F(quote["feeBps"]) / BPS
        credit = gross - fee
        if debit != flow:
            residual[left] = residual.get(left, F(0)) + flow - debit
        base_used = debit if side == "sell_base_at_bid" else gross
        if base_used > displayed_base or debit > balances[left]:
            mismatches.append(quote["id"] + ".capacity")
        balances[left] -= debit
        balances[right] += credit
        flow = credit
        identity = {"from": left, "to": right, "quoteId": quote["id"], "side": side}
        journal.append({**identity, "baseCurrency": quote["base"], "baseConsumedBeforeFee": base_used,
                        "displayedBaseSize": displayed_base, "debit": debit, "grossOutput": gross,
                        "feeCurrency": right, "feeInOutputCurrency": fee, "netCredit": credit})
        paper_legs.append({**identity, "inputAmount": number(debit), "outputAmount": number(credit)})

    totals = {}
    for ccy in currencies:
        debits = sum(row["debit"] for row in journal if row["from"] == ccy)
        gross = sum(row["grossOutput"] for row in journal if row["to"] == ccy)
        fees = sum(row["feeInOutputCurrency"] for row in journal if row["feeCurrency"] == ccy)
        reconciled = funding[ccy] + gross - fees - debits
        retained = residual.get(ccy, F(0)) + (flow if ccy == start_ccy else 0)
        if reconciled != balances[ccy] or balances[ccy] != retained:
            mismatches.append(ccy + ".balance")
        totals[ccy] = {key: number(value) for key, value in {
            "allocatedOpening": funding[ccy], "debited": debits, "grossReceived": gross,
            "feesPaid": fees, "closingBalance": balances[ccy],
        }.items()}
    return {"legs": [{key: number(value) if isinstance(value, F) else value for key, value in row.items()} for row in journal],
            "walletByCurrency": totals, "returnedStartCurrency": number(flow),
            "residualInventory": {key: number(value) for key, value in sorted(residual.items())},
            "cashDifferenceExcludingResidual": number(flow - allocation), "ledgerMismatches": mismatches}, paper_legs


def audit_cycle(config, path, legs, observed):
    requested = F(config["startAmount"])
    input_bounds, factor = [], F(1)
    for quote, _, conversion, input_limit, _ in legs:
        input_bounds.append(input_limit / factor)
        factor *= conversion * (1 - F(quote["feeBps"]) / BPS)
    limit = min(input_bounds)
    allocation = min(requested, limit)
    bps = (factor - 1) * BPS

    def ages_at(latency):
        return [config["asOfTimestampMs"] + latency - leg[0]["timestampMs"] for leg in legs]

    def stale_ids(ages):
        return [leg[0]["id"] for leg, age in zip(legs, ages, strict=True) if age > config["maxQuoteAgeMs"]]

    ages = ages_at(config["latencyMs"])
    stale = stale_ids(ages)
    priced = bps > F(config["minNetBps"])
    status = "rejected_stale_quote" if stale else "opportunity" if priced and allocation else "no_opportunity"
    reasons = []
    if stale:
        reasons.append("stale_leg")
    if not priced:
        reasons.append("net_margin_below_or_at_threshold")
    if allocation < requested:
        reasons.append("zero_displayed_capacity" if not allocation else "displayed_capacity_clipped")
    sensitivity = []
    for latency in config["latencyScenariosMs"]:
        late = stale_ids(ages_at(latency))
        sensitivity.append({"latencyMs": latency, "staleQuoteIds": late, "eligible": not late})
    availability = {"status": status, "quoteAgesMs": ages, "staleQuoteIds": stale, "maxQuoteAgeMs": max(ages),
                    "latencySensitivity": sensitivity}
    full, paper_legs = wallet(path, legs, allocation, [F(1)] * 3)
    partial_ledgers, expected_partials = [], []
    for partial in config["partialFillScenarios"]:
        ledger, _ = wallet(path, legs, allocation, list(map(F, partial["legFillFractions"])))
        partial_ledgers.append({"id": partial["id"], "legFillFractions": partial["legFillFractions"], **ledger})
        expected_partials.append({"id": partial["id"], "finalStartCurrencyAmount": ledger["returnedStartCurrency"],
                                  "residualInventory": ledger["residualInventory"],
                                  "startCurrencyPnLExcludingResidual": ledger["cashDifferenceExcludingResidual"],
                                  "residualValuation": "not_marked_requires_separate_quote"})
    arithmetic = {"path": path, "legs": paper_legs, "grossFactorAfterFees": number(factor), "netBps": number(bps),
                  "limitingStartNotional": number(limit), "executedStartNotional": number(allocation),
                  "finalAmount": full["returnedStartCurrency"], "netPnLStartCurrency": full["cashDifferenceExcludingResidual"],
                  "partialFills": expected_partials}
    return {"observed": observed, "quoteFeasibility": {"reasons": reasons, "status": status,
             "diagnosticOnly": status != "opportunity", "requestedButUnallocatedStartCurrency": number(requested - allocation)},
            "fullLedger": full, "partialLedgers": partial_ledgers,
            "arithmeticMismatches": [key for key, value in arithmetic.items() if observed[key] != value],
            "quoteAssessmentMismatches": [key for key, value in availability.items() if observed[key] != value]}


def declined(function, *args):
    try:
        function(*args)
    except NumericalError as error:
        return {"code": error.code, "field": error.field}
    raise ValueError("registered unsupported direction unexpectedly accepted")


def measure(protocol):
    from jsonschema import Draft202012Validator

    declaration = json.loads(DECLARATION.read_bytes())
    input_schema, output_schema = (Draft202012Validator(declaration[f"{key}Schema"]) for key in ("input", "output"))
    records, forwards = {}, {}
    for spec in protocol["cases"]:
        name, config = spec["id"], build_input(protocol, spec)
        input_schema.validate(config)
        if "unsupportedLeg" in spec:
            public_error = declined(producer.fx_triangular, config)
            inverse_error = declined(producer.leg, producer._quotes(config["quotes"]), *spec["unsupportedLeg"])
            records[name] = {"publicError": public_error, "inverseError": inverse_error,
                             "quoteFeasibility": {"status": "refused", "reasons": ["missing_direct_leg"]}}
            continue
        output = producer.fx_triangular(config)
        output_schema.validate(output)
        if output["input"] != config or output["executionStatus"] != "simulated_only" or output["modelVersion"] != protocol["producer"]["version"]:
            raise ValueError(f"input or model binding mismatch: {name}")
        start = config["startCurrency"]
        others = sorted({q[key] for q in config["quotes"] for key in ("base", "quote")} - {start})
        paths = [[start, a, b, start] for a, b in permutations(others, 2)]
        cycles = [audit_cycle(config, path, directed_legs(config, path), row)
                  for path, row in zip(paths, output["cycles"], strict=True)]
        records[name] = {"cycles": cycles, "producerArtifactSha256": hashlib.sha256(canonical(output)).hexdigest()}
        forwards[name] = next(row for path, row in zip(paths, cycles, strict=True) if path == protocol["targetPath"])
    return records, forwards


def report(protocol):
    records, forwards = measure(protocol)
    cycles = [row for case in records.values() for row in case.get("cycles", [])]
    eligibility = {name: cycle["observed"]["status"] for name, cycle in forwards.items()}
    missing = records["unsupported-inverse"]
    partial = forwards["partial-residuals"]["partialLedgers"][0]
    size = forwards["ask-size-cap"]["fullLedger"]["legs"][0]
    control = eligibility["fresh-control"] == "opportunity"
    consistent = records["consistent-round-trip"]["cycles"]
    metrics = {"cases": len(records), "cyclesAudited": len(cycles),
               "arithmeticMismatches": sum(len(row["arithmeticMismatches"]) for row in cycles),
               "currencyLedgerMismatches": sum(len(ledger["ledgerMismatches"]) for row in cycles
                                               for ledger in [row["fullLedger"], *row["partialLedgers"]]),
               "quoteAssessmentMismatches": sum(len(row["quoteAssessmentMismatches"]) for row in cycles),
               "consistentRoundTrip": int(all(exact(row["observed"]["finalAmount"]) == 1000 for row in consistent)),
               "staleOpportunityLost": int(control and eligibility["exact-age-limit"] == "opportunity"
                                           and eligibility["stale-one-leg"] == "rejected_stale_quote"),
               "spreadOpportunityLost": int(control and eligibility["wide-spread"] == "no_opportunity"),
               "askCapacityClip": int(eligibility["fee-control"] == eligibility["ask-size-cap"] == "opportunity"
                                      and exact(size["debit"]) == 375 and exact(size["baseConsumedBeforeFee"]) == 300
                                      and exact(size["netCredit"]) == 297),
               "zeroCapacityOpportunityLost": int(control and eligibility["zero-ask-size"] == "no_opportunity"
                                                  and exact(forwards["zero-ask-size"]["observed"]["executedStartNotional"]) == 0),
               "unsupportedInverseRefused": int(missing["publicError"] == {"code": "NO_SUPPORTED_CYCLE", "field": "quotes"}
                                                and missing["inverseError"] == {"code": "UNSUPPORTED_CONVERSION", "field": "GBP->EUR"}),
               "partialBalancesRetained": int(set(partial["residualInventory"]) == {"EUR", "GBP", "USD"}
                                              and all(exact(value) > 0 for value in partial["residualInventory"].values()))}
    criteria = {key: "passed" if metrics[key] == value else "failed" for key, value in protocol["criteria"].items()}
    return {"studyId": protocol["studyId"], "attemptId": protocol["attemptId"], "registrationCommit": REGISTRATION,
            "protocolSha256": PROTOCOL_SHA256, "declarationSha256": protocol["producer"]["declarationSha256"],
            "dataClass": protocol["dataClass"], "empiricalStatus": "not_run", "unmeasured": protocol["unmeasured"],
            "status": "failed" if "failed" in criteria.values() else "passed", "criterionOutcomes": criteria,
            "measured": metrics, "targetPathStatus": eligibility, "cases": records}


def verify(protocol, retained):
    replay = report(protocol)
    if replay != retained:
        raise ValueError("retained result differs from the pinned replay or independent currency ledger")
    return replay


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--out", type=Path, help="Write a new benchmark result")
    mode.add_argument("--verify", type=Path, help="Verify the retained result on the pinned kernel")
    args = parser.parse_args()
    protocol = load_protocol()
    if args.verify:
        observed = verify(protocol, json.loads(args.verify.read_bytes()))
    else:
        if args.out.exists():
            parser.error("benchmark output already exists")
        observed = report(protocol)
        with args.out.open("x") as target:
            target.write(json.dumps(observed, indent=2) + "\n")
    print(json.dumps({key: observed[key] for key in ("status", "measured", "targetPathStatus")}))
    return 0 if observed["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
