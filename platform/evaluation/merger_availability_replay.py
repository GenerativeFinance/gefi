"""Registered GF-M61 point-in-time signals and evaluation-only terminal scoring."""

import argparse
from copy import deepcopy
from decimal import Decimal, localcontext
from fractions import Fraction as F
import hashlib
import json
from pathlib import Path
import sys


HERE = Path(__file__).resolve().parent
QUANT = HERE.parent / "services/quant-engine"
PROTOCOL = HERE / "protocols/gfm61-merger-availability-v1.json"
RESULT = HERE / "results/gfm61-merger-availability-v1.json"
DECLARATION = QUANT / "declarations/merger-arbitrage-spread-1.0.0.json"
REGISTRATION = "f90354f8d26ea4f48c69d14dc84a2ed0e7dec3e9"
PROTOCOL_SHA256 = "6da379fc2d0cc9b8e7ea4ef8502e52df1d3288c4cfdf33cac7b168dbacae6879"

sys.path.insert(0, str(QUANT))
from gefi_quant.merger_arbitrage import merger_arbitrage
from gefi_quant.merger_outcome_eval import merger_outcome_eval


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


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
        checked_bytes(QUANT / f"tests/reference_studies/merger-arbitrage-2026-12-04-{kind}.json", pins[key])
    checked_bytes(DECLARATION, pins["declarationSha256"])
    return protocol


def exact(value):
    return F(int(value["exact"]["numerator"]), int(value["exact"]["denominator"]))


def number(value):
    value = F(value)
    return {"exact": {"numerator": str(value.numerator), "denominator": str(value.denominator)}, "value": float(value)}


def decimal_string(value):
    with localcontext() as context:
        context.prec = 60
        raw = format(Decimal(value.numerator) / Decimal(value.denominator), "f")
    if F(raw) != value:
        raise ValueError("registered payoff is not a finite decimal")
    return raw


def decode(protocol, kind, values):
    return dict(zip(protocol["rowFormats"][kind], values, strict=True))


def feature_input(protocol, deal):
    cutoff = deal["cutoff"]
    terms = [decode(protocol, "terms", row) for row in deal["terms"]]
    visible = sorted((q for q in terms if q["publishedDate"] <= cutoff), key=lambda q: q["effectiveDate"])
    if not visible:
        return None, "no_public_announcement"
    terminal = decode(protocol, "terminal", deal["terminal"])
    if terminal["publishedDate"] <= cutoff:
        return None, "public_resolution_at_cutoff"
    market = decode(protocol, "market", deal["market"])
    if market["publishedDate"] > cutoff:
        return None, "market_mark_unpublished"
    schedules = [decode(protocol, "schedule", row) for row in deal["schedule"] if row[0] <= cutoff]
    if not schedules:
        return None, "schedule_unpublished"
    current = max(schedules, key=lambda row: row["publishedDate"])
    assumptions = protocol["scenarioAssumptions"]
    versions, events = [], []
    for i, row in enumerate(visible):
        versions.append({"id": row["id"], "effectiveDate": row["effectiveDate"], "publishedDate": row["publishedDate"],
                         "sourceId": f"synthetic-terms-{row['id']}", "cashPerShare": row["cashPerShare"],
                         "stockConsideration": {"type": "fixed_ratio", "exchangeRatio": row["exchangeRatio"]}})
        events.append({"id": f"terms-{row['id']}", "date": row["publishedDate"], "sourceId": f"synthetic-terms-{row['id']}",
                       "kind": "announcement" if i == 0 else "terms_revision"})
    for i, schedule in enumerate(schedules[1:], 1):
        events.append({"id": f"schedule-{i}", "date": schedule["publishedDate"], "kind": "deadline_extension",
                       "sourceId": f"synthetic-schedule-{i}"})
    return {"dealId": deal["id"], "targetId": f"target-{deal['id']}", "acquirerId": f"acquirer-{deal['id']}",
            "currency": assumptions["currency"], "minorDigits": assumptions["minorDigits"], "informationCutoff": cutoff,
            "maxQuoteAgeDays": assumptions["maxQuoteAgeDays"], "maxTermsAgeDays": assumptions["maxTermsAgeDays"],
            "termsVersions": versions, "market": {"targetPrice": market["targetPrice"], "acquirerPrice": market["acquirerPrice"],
                                                 "quoteDate": market["quoteDate"], "sourceId": "synthetic-market-mark"},
            "expectedCloseDate": current["expectedCloseDate"], "outsideDate": current["outsideDate"],
            "discountFactorToClose": assumptions["discountFactor"],
            "failureScenarios": [{"id": "failure-mark", "targetFailurePrice": deal["failureValue"], "sourceId": "synthetic-failure-mark"}],
            "events": events, "outcome": {"status": "pending", "labelDate": None, "sourceId": None}, "requestedAssurance": "none"}, None


def perturb_unavailable(deal):
    alternate = deepcopy(deal)
    cutoff = deal["cutoff"]
    if alternate["terminal"][2] > cutoff:
        alternate["terminal"] = ["withdrawn" if deal["terminal"][0] == "completed" else "completed",
                                 "2028-01-02", "2028-01-03", "1"]
    for term in alternate["terms"]:
        if term[2] > cutoff:
            term[3:] = ["500", "2"]
    for schedule in alternate["schedule"]:
        if schedule[0] > cutoff:
            schedule[1:] = ["2028-03-01", "2028-04-01"]
    return alternate


def spread_audit(protocol, config, observed):
    active = config["termsVersions"][-1]
    cash, shares = F(active["cashPerShare"]), F(active["stockConsideration"]["exchangeRatio"])
    target, acquirer = F(config["market"]["targetPrice"]), F(config["market"]["acquirerPrice"])
    stock = shares * acquirer
    consideration = cash + stock
    spread = consideration - target
    fail = F(config["failureScenarios"][0]["targetFailurePrice"])
    discount = F(config["discountFactorToClose"])
    cost = F(protocol["scenarioAssumptions"]["fixedCostPerShare"])
    expected_spread = {"considerationPerShare": consideration, "cashPerShare": cash, "stockValuePerShare": stock,
                       "targetPrice": target, "spreadPerShare": spread, "spreadPercent": spread / target}
    expected_scenario = {"downsidePerShare": fail - target, "downsidePercent": (fail - target) / target,
                         "breakevenCompletionLevel": (target / discount - fail) / (consideration - fail)}
    scenario, = observed["scenarios"]
    mismatches = sum(exact(observed["spread"][key]) != value for key, value in expected_spread.items())
    mismatches += sum(exact(scenario[key]) != value for key, value in expected_scenario.items())
    mismatches += int(exact(observed["acquirerExposure"]["acquirerSharesPerTargetShare"]) != shares)
    mismatches += int(observed["activeTermsId"] != active["id"])
    close_net, fail_net = discount * consideration - target - cost, discount * fail - target - cost
    sensitivity = {}
    for raw in protocol["baselines"]["staticSensitivity"]:
        p = F(raw)
        haircut = (1 - p) * (consideration - fail)
        drag = (1 - discount) * (p * consideration + (1 - p) * fail)
        expected = spread - haircut - drag - cost
        mismatches += int(expected != p * close_net + (1 - p) * fail_net)
        sensitivity[raw] = {"grossSpread": number(spread), "weightedFailureHaircut": number(haircut),
                            "discountDrag": number(drag), "fixedCost": number(cost), "expectedNetPerShare": number(expected)}
    return {"grossSpread": number(spread), "closeNetPerShare": number(close_net), "failureNetPerShare": number(fail_net),
            "baselineSensitivity": sensitivity, "mismatches": mismatches}


def scoring_input(protocol, deal, signal, terminal):
    if signal is None or signal["signalStatus"] != "computed_provisional":
        return None, "no_signal_at_cutoff"
    if terminal["publishedDate"] > protocol["labelCutoff"]:
        return None, "terminal_label_after_evaluation_cutoff"
    if terminal["publishedDate"] <= deal["cutoff"]:
        return None, "terminal_label_not_after_forecast"
    if deal["forecast"] is None or deal["forecast"][0] > deal["cutoff"]:
        return None, "no_public_forecast_at_cutoff"
    return {"dealId": deal["id"], "forecastDate": deal["cutoff"], "forecast": deal["forecast"][1],
            "entryPrice": deal["market"][2], "completionValue": decimal_string(exact(signal["spread"]["considerationPerShare"])),
            "failureValue": deal["failureValue"], "resolutionDate": terminal["publishedDate"],
            "outcome": "completed" if terminal["status"] == "completed" else "terminated", "sourceId": "synthetic-terminal"}, None


def brier_audit(protocol, rows):
    prior = protocol["baselines"]["walkForwardPrior"]
    evaluation = merger_outcome_eval({"forecastSource": "synthetic-frozen-probabilities", "bins": 5,
                                      "baseRatePrior": prior, "deals": rows, "requestedAssurance": "none"})
    by_deal = {row["dealId"]: row for row in evaluation["deals"]}
    exact_brier, walk_brier, mismatch_count = [], [], 0
    records = []
    for row in rows:
        links = [old for old in rows if old["resolutionDate"] < row["forecastDate"]]
        expected_base = (F(prior["completions"]) + sum(past["outcome"] == "completed" for past in links)) / (
            F(prior["completions"]) + F(prior["terminations"]) + len(links))
        y = int(row["outcome"] == "completed")
        score = (F(row["forecast"]) - y)**2
        baseline_score = (expected_base - y)**2
        result = by_deal[row["dealId"]]
        mismatch_count += sum(exact(result[key]) != value for key, value in (
            ("baselineForecast", expected_base), ("brier", score), ("baselineBrier", baseline_score),
        )) + int(result["baselineHistoryCount"] != len(links))
        records.append({"dealId": row["dealId"], "target": y, "forecast": result["forecast"],
                        "forecastDate": row["forecastDate"], "labelPublishedDate": row["resolutionDate"],
                        "eligibleHistoryDealIds": sorted(link["dealId"] for link in links),
                        "walkForwardProbability": result["baselineForecast"],
                        "walkForwardHistoryCount": result["baselineHistoryCount"],
                        "brier": result["brier"], "walkForwardBrier": result["baselineBrier"]})
        exact_brier.append(score)
        walk_brier.append(baseline_score)
    n = len(rows)
    mismatch_count += int(exact(evaluation["brierScore"]) != sum(exact_brier) / n)
    mismatch_count += int(exact(evaluation["baselineBrierScore"]) != sum(walk_brier) / n)
    fixed = {raw: number(sum((F(raw) - row["target"])**2 for row in records) / n)
             for raw in protocol["baselines"]["staticSensitivity"]}
    return {"resolvedScored": n, "suppliedForecastBrier": evaluation["brierScore"],
            "walkForwardBrier": evaluation["baselineBrierScore"],
            "fixedBaselineBrier": fixed[protocol["baselines"]["staticCloseProbability"]],
            "fixedSensitivityBrier": fixed, "cases": records, "mismatches": mismatch_count}


def report(protocol):
    from jsonschema import Draft202012Validator

    declaration = json.loads(DECLARATION.read_bytes())
    input_schema, output_schema = (Draft202012Validator(declaration[f"{key}Schema"]) for key in ("input", "output"))

    def run(config):
        if config is None:
            return None
        input_schema.validate(config)
        signal = merger_arbitrage(config)
        output_schema.validate(signal)
        if signal["modelVersion"] != protocol["producer"]["version"] or signal["input"] != config:
            raise ValueError("signal version or input binding differs")
        return signal

    rows, records = [], {}
    for deal in protocol["deals"]:
        config, unavailable = feature_input(protocol, deal)
        signal = run(config)
        alternative, alternate_unavailable = feature_input(protocol, perturb_unavailable(deal))
        alternate_signal = run(alternative)
        terminal = decode(protocol, "terminal", deal["terminal"])
        eligible, unscored = scoring_input(protocol, deal, signal, terminal)
        if eligible:
            rows.append(eligible)
        economics = spread_audit(protocol, config, signal) if signal and signal["signalStatus"] == "computed_provisional" else None
        records[deal["id"]] = {"cohort": deal["cohort"], "signalCutoff": deal["cutoff"], "signalUnavailable": unavailable,
                               "signal": signal, "terminalLabel": terminal, "unscoredReason": unscored,
                               "futureInformationChangedSignal": (config, unavailable, signal) != (alternative, alternate_unavailable, alternate_signal),
                               "signalSha256": digest(signal), "futurePerturbationSignalSha256": digest(alternate_signal),
                               "economics": economics}

    brier = brier_audit(protocol, rows)
    cases = list(records.values())
    measured = {"population": len(cases), "signalCount": sum(row["economics"] is not None for row in cases),
                "scoredLabels": len(rows), "retainedUnscored": sum(row["unscoredReason"] is not None for row in cases),
                "futureInformationMismatches": sum(row["futureInformationChangedSignal"] for row in cases),
                "spreadAndScenarioMismatches": sum(row["economics"]["mismatches"] for row in cases if row["economics"]),
                "brierMismatches": brier["mismatches"],
                "sameDayBaselineCount": next(row["walkForwardHistoryCount"] for row in brier["cases"] if row["dealId"] == "withdrawn"),
                "publicationBoundaryChecks": sum((records["pre-public-announcement"]["signal"] is None,
                                                   records["repriced-completed"]["signal"]["activeTermsId"] == "v2",
                                                   records["repriced-withdrawn"]["signal"]["activeTermsId"] == "v1"))}
    outcomes = {key: "passed" if measured[key] == limit else "failed" for key, limit in protocol["criteria"].items()}
    return {"studyId": protocol["studyId"], "attemptId": protocol["attemptId"], "registrationCommit": REGISTRATION,
            "protocolSha256": PROTOCOL_SHA256, "declarationSha256": protocol["producer"]["declarationSha256"],
            "dataClass": protocol["dataClass"], "empiricalStatus": "not_run", "labelCutoff": protocol["labelCutoff"],
            "status": "failed" if "failed" in outcomes.values() else "passed", "measured": measured,
            "criterionOutcomes": outcomes, "unmeasured": protocol["unmeasured"], "deals": records, "brier": brier}


def verify(protocol, retained):
    replay = report(protocol)
    if replay != retained:
        raise ValueError("retained evidence differs from the frozen point-in-time replay")
    return replay


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--out", type=Path, help="Write a new synthetic replay result")
    mode.add_argument("--verify", type=Path, help="Verify the retained result")
    args = parser.parse_args()
    protocol = load_protocol()
    if args.verify:
        result = verify(protocol, json.loads(args.verify.read_bytes()))
    else:
        if args.out.exists():
            parser.error("replay output already exists")
        result = report(protocol)
        with args.out.open("x") as target:
            target.write(json.dumps(result, indent=2) + "\n")
    print(json.dumps({"status": result["status"], "measured": result["measured"],
                      "brier": {key: value for key, value in result["brier"].items() if key != "cases"}}))
    return 0 if result["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
