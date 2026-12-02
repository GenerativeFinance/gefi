"""GF-M20 bounded deterministic CRR valuation under explicit pricing assumptions."""

from math import exp, sqrt, isfinite
from .cash import NumericalError, day, format_money, integer
from .debt import _fields, _nonnegative


def real_options(c):
    _fields(
        c,
        {
            "currency",
            "minorDigits",
            "valuationDate",
            "expiryDate",
            "assetValueMinor",
            "exerciseCostMinor",
            "salvageMinor",
            "expansionMultiplierPpm",
            "annualRiskFreeRatePpm",
            "annualYieldPpm",
            "annualVolatilityPpm",
            "steps",
            "action",
            "exercisePolicy",
            "pricingMeasure",
        },
        "realOptions",
    )
    format_money("0", c["currency"], c["minorDigits"])
    a = day(c["valuationDate"], "valuationDate")
    b = day(c["expiryDate"], "expiryDate")
    days = integer((b - a).days, 1, 3650, "horizonDays")
    n = integer(c["steps"], 1, 512, "steps")
    s = _nonnegative(c["assetValueMinor"], "assetValueMinor")
    cost = _nonnegative(c["exerciseCostMinor"], "exerciseCostMinor")
    salvage = _nonnegative(c["salvageMinor"], "salvageMinor")
    if (
        not s
        or max(s, cost, salvage) > 1000000000
        or c["action"] not in ("delay", "expand", "abandon")
        or c["exercisePolicy"] not in ("terminal_only", "every_lattice_step")
        or c["pricingMeasure"]
        != "assumed_spanned_asset_risk_neutral_not_physical_probability"
    ):
        raise NumericalError("REAL_OPTION_DOMAIN_POLICY", "policy")
    multiplier = (
        integer(
            c["expansionMultiplierPpm"], 1000000, 10000000, "expansionMultiplierPpm"
        )
        / 1000000
    )
    if (
        (c["action"] != "expand" and multiplier != 1)
        or (c["action"] != "abandon" and salvage)
        or (c["action"] == "abandon" and cost)
    ):
        raise NumericalError("AMBIGUOUS_ACTION_TERMS", "action")
    rate = (
        integer(c["annualRiskFreeRatePpm"], -500000, 1000000, "annualRiskFreeRatePpm")
        / 1000000
    )
    yieldrate = integer(c["annualYieldPpm"], 0, 1000000, "annualYieldPpm") / 1000000
    vol = integer(c["annualVolatilityPpm"], 0, 2000000, "annualVolatilityPpm") / 1000000
    t = days / 365
    dt = t / n

    def payoff(value):
        if c["action"] == "delay":
            return max(0.0, value - cost)
        if c["action"] == "expand":
            return max(0.0, (multiplier - 1) * value - cost)
        return max(0.0, salvage - value)

    boundaries = []
    probability = None
    if not vol:
        permitted = range(n + 1) if c["exercisePolicy"] == "every_lattice_step" else [n]
        choices = [
            (exp(-rate * i * dt) * payoff(s * exp((rate - yieldrate) * i * dt)), i)
            for i in permitted
        ]
        option, best = max(choices, key=lambda x: (x[0], -x[1]))
        root_action = c["action"] if best == 0 and option > 0 else "continue"
        boundaries = [
            {
                "step": best,
                "timeYears": best * dt,
                "deterministicExerciseStateMinor": s
                * exp((rate - yieldrate) * best * dt),
            }
        ]
    else:
        up = exp(vol * sqrt(dt))
        down = 1 / up
        probability = (exp((rate - yieldrate) * dt) - down) / (up - down)
        if not 0 <= probability <= 1:
            raise NumericalError("CRR_NO_ARBITRAGE_GRID_REQUIRED", "steps")
        discount = exp(-rate * dt)
        values = [payoff(s * up ** (2 * j - n)) for j in range(n + 1)]
        root_action = "continue"
        for i in range(n - 1, -1, -1):
            nextvalues = []
            exercise_states = []
            for j in range(i + 1):
                continuation = discount * (
                    (1 - probability) * values[j] + probability * values[j + 1]
                )
                state = s * up ** (2 * j - i)
                exercise = payoff(state)
                allowed = c["exercisePolicy"] == "every_lattice_step"
                take = allowed and exercise > continuation
                nextvalues.append(exercise if take else continuation)
                if take:
                    exercise_states.append(state)
                if i == 0:
                    root_action = c["action"] if take else "continue"
            if i in (0, n // 2):
                boundaries.append(
                    {
                        "step": i,
                        "timeYears": i * dt,
                        "minimumExerciseStateMinor": (
                            min(exercise_states) if exercise_states else None
                        ),
                        "maximumExerciseStateMinor": (
                            max(exercise_states) if exercise_states else None
                        ),
                    }
                )
            values = nextvalues
        option = values[0]
    base = 0.0 if c["action"] == "delay" else float(s)
    restricted = payoff(s) if c["action"] == "delay" else base
    flexible = base + option
    # A terminal-only delay does not include initial exercise as a permitted policy.
    comparable = c["exercisePolicy"] == "every_lattice_step" or c["action"] != "delay"
    if not all(isfinite(v) for v in (option, flexible, restricted)):
        raise NumericalError("OPTION_NUMERICAL_RANGE", "value")
    return {
        "model": "GF-M20",
        "modelVersion": "real-options-1.0.0",
        "experimentStatus": "not_run",
        "assurance": "unsupported_complete_workload",
        "currency": c["currency"],
        "minorDigits": c["minorDigits"],
        "computationStatus": "computed",
        "valuationUnit": "currency_minor_approximate_binary64",
        "method": "CRR_binomial" if vol else "deterministic_zero_volatility_limit",
        "steps": n,
        "dayCount": "ACT/365F",
        "pricingMeasure": c["pricingMeasure"],
        "riskNeutralUpWeight": probability,
        "physicalProbability": None,
        "underlyingStaticNpvMinor": (
            float(s - cost) if c["action"] == "delay" else float(s)
        ),
        "optionValueMinor": option,
        "flexiblePolicyValueMinor": flexible,
        "restrictedPolicyValueMinor": restricted,
        "incrementalFlexibilityMinor": flexible - restricted if comparable else None,
        "restrictedComparisonStatus": (
            "comparable"
            if comparable
            else "initial_exercise_not_in_terminal_only_policy"
        ),
        "rootAction": root_action,
        "decisionBoundary": sorted(boundaries, key=lambda x: x["step"]),
        "roundingPolicy": "no_money_posting_approximate_values_only",
        "calibrationStatus": "unavailable_volatility_and_spanning_assumed",
    }
