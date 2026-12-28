"""Write the GF-M70 risk parity declaration and its worked example (#182).

portfolio-optimiser-1.0.0 (GF-M02, #115) is declared already. Stored results are bound to the exact bytes of its file, so nothing here writes it. Only its worked example is new.
Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_portfolio_declarations.py
"""
from copy import deepcopy

from build_deal_model_declarations import CURRENCY, DATE, DECLARATIONS, DIGITS, NONNEGATIVE, NULL, meta, published, ratio, record, text
from build_venture_declarations import BOOLEAN, declared, either, rows, whole
from gefi_quant.portfolio_optimiser import portfolio_optimiser
from gefi_quant.risk_parity import risk_parity

NUMBER = {"type": "number"}
PERIOD = record({"start": DATE, "endExclusive": DATE, "returnType": {"const": "simple"}})


def inlined(schema):
    """A published schema with its shared parts written out, so that it can stand inside another one. Dates also get a pattern."""
    parts = schema.pop("$defs")

    def walk(node):
        if isinstance(node, dict):
            if node.get("format") == "date":
                return DATE
            return walk(parts[node["$ref"].rsplit("/", 1)[1]]) if "$ref" in node else {key: walk(value) for key, value in node.items()}
        return [walk(item) for item in node] if isinstance(node, list) else node
    return walk(schema)


OPTIMISER_IN = inlined(published("portfolio-optimiser-1.0.0", "inputSchema"))["properties"]
LEAST_VARIANCE = inlined(published("portfolio-optimiser-1.0.0", "outputSchema"))["oneOf"][0]
ID = OPTIMISER_IN["market"]["properties"]["covarianceSourceId"]
DECIMAL = OPTIMISER_IN["riskAversion"]
PARITY_IN = record({
    "market": OPTIMISER_IN["market"], "capitalMinor": OPTIMISER_IN["capitalMinor"], "riskBudgets": rows(DECIMAL, 1, 4), "limits": OPTIMISER_IN["limits"],
    "targetVolatility": either(DECIMAL, NULL), "maxLeverage": DECIMAL,
    "solver": record({"maxIterations": whole(1, 20000), "tolerance": DECIMAL}), "requestedAssurance": OPTIMISER_IN["requestedAssurance"]})

NUMBERS = rows(NUMBER, 1, 4)
RISK = record({"variance": NUMBER, "volatility": {"type": "number", "minimum": 0}, "varianceContributions": NUMBERS, "volatilityContributions": either(NUMBERS, NULL), "riskShares": either(NUMBERS, NULL)})
LIMIT_REPORT = rows(record({"id": {"type": "string", "minLength": 1}, "slack": NUMBER, "withinTolerance": BOOLEAN}), 2, 26)
WEIGHTS = rows(record({"assetId": ID, "weight": ratio("nonnegative")}), 1, 4)
EXACT = ratio("nonnegative")
IDENTITY = {key: value for key, value in meta("GF-M70", "risk-parity-1.0.1").items() if key not in ("currency", "minorDigits")}
IDENTITY |= {"configurationSha256": {"type": "string", "pattern": "^[a-f0-9]{64}$"}, "sourceIdentityStatus": {"const": "caller_declared_not_registry_verified"}}
COMMON = {
    **IDENTITY, "currency": CURRENCY, "minorDigits": DIGITS, "period": PERIOD, "covarianceForRiskBudget": {"const": "effective_after_explicit_ridge"}, "regularization": DECIMAL,
    "psdTolerance": {"const": "0"}, "solverTolerance": NUMBER, "constraintTolerance": NUMBER, "riskBudgets": rows(DECIMAL, 1, 4),
    "solver": {"const": "positive_coordinate_descent_quadratic_minus_budget_log"}, "exposurePolicy": {"const": "rationalized_converged_coordinates_continuous_not_posted_trades"},
    "comparisons": record({"equalWeight": record({"weights": NUMBERS, "risk": RISK, "constraintReport": LIMIT_REPORT}), "constrainedMinimumVariance": LEAST_VARIANCE})}
SCALED = ("grossWeights", "grossExposure", "requiredLeverage", "leverageSlack", "achievedVolatility", "exposuresMinor", "borrowingRequiredMinor", "uninvestedCashMinor", "fundingIdentityResidualMinor")


def candidate(**scaled):
    return record({"composition": WEIGHTS, "effectiveRisk": RISK, "originalRisk": RISK, "riskBudgetResiduals": NUMBERS, "maxLeverage": NUMBER, "targetVolatility": either(NUMBER, NULL),
                   "constraintReport": LIMIT_REPORT, "oneWayTurnover": either(NUMBER, NULL), **scaled})


CANDIDATE = candidate(grossWeights=WEIGHTS, grossExposure=EXACT, requiredLeverage=NUMBER, leverageSlack=NUMBER, achievedVolatility=NUMBER, exposuresMinor=rows(EXACT, 1, 4),
                      borrowingRequiredMinor=EXACT, uninvestedCashMinor=EXACT, fundingIdentityResidualMinor={"const": {"numerator": "0", "denominator": "1"}})
CONVERGED = {**COMMON, "solverStatus": {"const": "converged"}, "iterations": whole(1, 20000), "stationarityResidual": NUMBER, "financingCost": {"const": "unavailable_borrowing_terms_required"}}
NOTHING = {**COMMON, "weights": NULL, "candidate": NULL}
PARITY_OUT = either(
    record({**CONVERGED, "computationStatus": {"const": "computed_provisional"}, "weights": WEIGHTS, "candidate": CANDIDATE}),
    record({**CONVERGED, "computationStatus": {"enum": ["infeasible_exact_risk_budgets_under_limits", "infeasible_target_volatility_leverage", "unavailable_zero_target_risk_budget"]},
            "weights": NULL, "candidate": CANDIDATE}),
    record({**CONVERGED, "computationStatus": {"const": "unavailable_original_zero_risk"}, "weights": NULL, "candidate": candidate(**{key: NULL for key in SCALED})}),
    record({**NOTHING, "computationStatus": {"enum": ["unavailable_zero_risk", "unavailable_singular_covariance"]}, "solverStatus": {"const": "not_run_singular"}}),
    record({**NOTHING, "computationStatus": {"const": "solver_failed"}, "solverStatus": {"const": "iteration_limit_or_nonfinite"}, "iterations": whole(1, 20000), "stationarityResidual": NUMBER}),
    record({**NOTHING, "computationStatus": {"const": "solver_failed"}, "solverStatus": {"const": "risk_budget_residual"}, "riskBudgetResiduals": NUMBERS}),
    record({**IDENTITY, "computationStatus": {"const": "blocked"}, "code": {"const": "UNSUPPORTED_CAPABILITY"}}))


def parity_declaration():
    return declared(
        "risk-parity-1.0.1", "GF-M70", 182, "model-risk-parity-allocator", "risk_parity", "risk_parity", "risk-parity-scaled-2026-12-03",
        "The registered experiment worked out the risk shares of the weights with exact fractions, for made-up markets, and found the supplied budgets. It did not test the weights on a real market.",
        PARITY_IN, PARITY_OUT,
        ["ASSET_ALIGNMENT", "ASSET_LIMIT", "ASSURANCE_POLICY", "BOUND_DIMENSION", "COVARIANCE_ASYMMETRIC", "COVARIANCE_DIMENSION", "COVARIANCE_NOT_PSD", "CURRENCY_MISMATCH", "CURRENT_BUDGET",
         "CURRENT_DIMENSION", "DECIMAL_RANGE", "FUTURE_COVARIANCE", "GROUP_ASSETS", "GROUP_ID", "GROUP_LIMIT", "INVALID_DECIMAL", "INVALID_ID", "INVALID_JSON_INPUT", "LEVERAGE_OR_TARGET_RANGE",
         "PERIOD_CONTEXT", "RETURN_DIMENSION", "RETURN_UNITS", "RISK_BUDGET_DIMENSION", "RISK_BUDGET_SUM", "SIMPLE_RETURN_RANGE", "SOLVER_TOLERANCE", "TURNOVER_CONTEXT", "WEIGHT_RANGE"],
        units={
            "money": "capitalMinor is a whole number of minor units of one currency, written as text. Amounts per asset, borrowing and cash are exact fractions of minor units.",
            "weights": "Weights, risk budgets, risk shares and limits are fractions: 0.25 is a quarter. Final weights add up to grossExposure, which is above 1 when money is borrowed.",
            "covariance": "Covariance and variance are squared simple returns for the supplied period, not per year. Volatility is their root, as a fraction: 0.1 is 10 percent in the period.",
            "leverage": "requiredLeverage, grossExposure and maxLeverage are ratios: money invested for each unit of capital.",
            "counts": "iterations is a whole number."},
        horizon="One supplied period from start to endExclusive. Nothing is turned into a yearly number.",
        rounding="The search stops when it is within solver.tolerance, and each risk share is then within ten times that of its budget. The weights that were found are kept as exact fractions, so the amounts add up exactly. Variance, volatility and shares are rounded to about 15 digits.",
        missingValues="Every field is required. targetVolatility null means no scaling. currentWeights and maxTurnover may be null. When no answer exists, weights is null with a state that says why. expectedReturns is required but changes only the comparison's expected return.",
        permittedUse=["Compare the weights that match supplied risk budgets with an equal split and with the least variance, for research and review."],
        prohibitedUses=["Placing orders, borrowing money or advising an investor from this result.", "Reading equal shares of risk as protection against a loss."],
        limitations=[
            "The covariance is typed in. Nobody checked whether it is a good forecast, and small changes in it can move the weights a lot.",
            "One to four assets, long only, one currency.",
            "Limits are checked, not solved for. When the weights that match the budgets break a limit, there are no final weights.",
            "The cost of borrowing, trading costs, taxes and whole lots are not part of the result.",
            "The names of assets are stored with the run."])


def parity_example():
    """Three made-up assets. A target of 8 percent needs a little borrowing."""
    period = {"start": "2027-01-01", "endExclusive": "2027-04-01", "returnType": "simple"}
    ids = ["shares", "bonds", "gold"]
    return {
        "market": {"currency": "USD", "minorDigits": 2, "asOfDate": "2026-12-31", "period": period, "covarianceAsOfDate": "2026-12-31", "covariancePeriod": dict(period),
                   "returnUnit": "decimal_return", "covarianceUnit": "decimal_return_squared", "assetIds": ids, "assetCurrencies": ["USD"] * 3, "expectedReturns": ["0.02", "0.01", "0.01"],
                   "covarianceAssetIds": list(ids), "covariance": [["0.04", "0.002", "0.004"], ["0.002", "0.0025", "0.0005"], ["0.004", "0.0005", "0.01"]],
                   "expectedReturnsSourceId": "made-up-returns", "covarianceSourceId": "made-up-covariance", "ridge": "0"},
        "capitalMinor": "100000000", "riskBudgets": ["0.25", "0.25", "0.5"],
        "limits": {"lower": ["0", "0", "0"], "upper": ["0.5", "0.7", "0.5"], "groups": [{"id": "not-bonds", "assetIds": ["shares", "gold"], "maxWeight": "0.6"}],
                   "currentWeights": ["0.4", "0.4", "0.2"], "maxTurnover": "0.5"},
        "targetVolatility": "0.06", "maxLeverage": "1.5", "solver": {"maxIterations": 10000, "tolerance": "0.00000000001"}, "requestedAssurance": "none"}


def optimiser_example():
    """The same three assets with expected returns, for an investor who wants no more than 10 percent of the capital to move."""
    supplied = parity_example()
    supplied["market"]["expectedReturns"] = ["0.025", "0.01", "0.012"]
    return {"market": supplied["market"], "capitalMinor": supplied["capitalMinor"], "objective": "mean_variance", "riskAversion": "2",
            "limits": {**supplied["limits"], "maxTurnover": "0.1"}, "requestedAssurance": "none"}


VERSIONS = {"risk-parity-1.0.1": (parity_declaration, parity_example, risk_parity)}


def documents():
    yield "portfolio-optimiser-1.0.0-example.json", {"input": optimiser_example(), "output": portfolio_optimiser(deepcopy(optimiser_example()))}
    yield "risk-parity-1.0.1.json", parity_declaration()
    yield "risk-parity-1.0.1-example.json", {"input": parity_example(), "output": risk_parity(deepcopy(parity_example()))}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
