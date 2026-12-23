"""GF-M70 realised evaluation that stops at the first capital breach."""

from fractions import Fraction as F
import math

from .portfolio_math import dot, variance
from .reference_common import NumericalError, blocked, day, fields, metadata, ratio
from .risk_parity import risk_parity
from .risk_parity_realised import WEIGHT_POLICY, _evaluate, _fraction, _returns


VERSION = "risk-parity-realised-1.1.0"


def _evaluate_until_breach(weights, rows, covariance, dates):
    equity, peak = F(1), F(1)
    portfolio = []
    for when, row in zip(dates, rows):
        value = dot(weights, row)
        portfolio.append(ratio(value))
        equity *= 1 + value
        if equity <= 0:
            predicted = variance(weights, covariance)
            return {
                "status": "capital_exhausted",
                "periods": len(portfolio),
                "portfolioReturns": portfolio,
                "cumulativeReturn": ratio(equity - 1),
                "maxDrawdown": ratio(1 - equity / peak),
                "predictedVariance": ratio(predicted),
                "predictedVolatility": math.sqrt(float(predicted)),
                "realisedVariance": None,
                "realisedVolatility": None,
                "realisedToPredictedVolatility": None,
                "realisedRiskShares": None,
                "capitalExhaustion": {
                    "date": when,
                    "equityFractionOfInitialCapital": ratio(equity),
                    "shortfallFractionOfInitialCapital": ratio(-equity),
                },
            }
        peak = max(peak, equity)
    return _evaluate(weights, rows, covariance)


def risk_parity_realised(config):
    fields(config, "allocation realisedReturns requestedAssurance", "riskParityRealised")
    meta = metadata(config, "GF-M70", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    allocation = config["allocation"]
    if not isinstance(allocation, dict) or allocation.get("requestedAssurance") != "none":
        raise NumericalError("ALLOCATION_ASSURANCE", "allocation.requestedAssurance")
    base = risk_parity(allocation)
    market = allocation["market"]
    ids = market["assetIds"]
    realised = config["realisedReturns"]
    # Date-only observations cannot establish after-decision ordering on the same day.
    decision = day(market["asOfDate"], "market.asOfDate")
    try:
        rows = _returns(realised, ids, decision)
    except NumericalError as error:
        if error.code == "LOOK_AHEAD":
            raise NumericalError("EVALUATION_NOT_AFTER_ALLOCATION", "realisedReturns.dates") from error
        raise
    dates = realised["dates"][:]
    covariance = [[F(value) for value in row] for row in market["covariance"]]
    equal = [F(1, len(ids))] * len(ids)
    minimum = base["comparisons"]["constrainedMinimumVariance"]
    proposer_weights = base["weights"]
    minimum_weights = minimum.get("weights")

    proposal = None
    status = "proposal_not_available_baselines_only"
    if proposer_weights is not None:
        weights = [_fraction(item["weight"]) for item in proposer_weights]
        proposal = {"weights": proposer_weights, **_evaluate_until_breach(weights, rows, covariance, dates)}
        status = "capital_exhausted" if proposal["status"] == "capital_exhausted" else "computed_provisional"
    minimum_result = None
    if minimum_weights:
        weights = [_fraction(item["weight"]) for item in minimum_weights]
        minimum_result = _evaluate_until_breach(weights, rows, covariance, dates)

    return {
        **meta,
        "baseModelVersion": base["modelVersion"],
        "baseConfigurationSha256": base["configurationSha256"],
        "baseComputationStatus": base["computationStatus"],
        "computationStatus": status,
        "weightPolicy": WEIGHT_POLICY,
        "covarianceForPrediction": "original_before_ridge",
        "returnsSourceId": realised["sourceId"],
        "evaluationDates": dates,
        "units": {
            "returns": "decimal simple return per covariance period",
            "variance": "period return squared",
            "volatility": "period return standard deviation (not annualised)",
            "maxDrawdown": "fraction of running peak wealth",
            "realisedRiskShares": "share of sample variance (may be negative)",
        },
        "proposal": proposal,
        "baselines": {
            "equalWeight": {"weights": [ratio(value) for value in equal],
                            **_evaluate_until_breach(equal, rows, covariance, dates)},
            "constrainedMinimumVariance": {"status": minimum["computationStatus"], "evaluation": minimum_result},
        },
        "limitations": [
            "Gross weights are evaluated without financing or rebalancing costs (see risk-parity-costs-1.0.0)",
            "Synthetic or caller-supplied returns; no permitted-data study or superiority claim",
        ],
    }
