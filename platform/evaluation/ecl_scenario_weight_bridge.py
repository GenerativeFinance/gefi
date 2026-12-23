"""Synthetic GF-M81 scenario-weight attribution using the pinned ECL producer."""

from fractions import Fraction

from gefi_quant.ecl import ecl

VERSION = "ecl-scenario-weight-bridge-1.0.0"


def _fraction(value: dict) -> Fraction:
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def _ratio(value: Fraction) -> dict[str, str]:
    return {"numerator": str(value.numerator), "denominator": str(value.denominator)}


def scenario_weight_bridge(config: dict, alternate_weights: dict[str, str]) -> dict:
    """Reweight a fixed exposure book, then reconcile any stage-induced change.

    Apply the alternate weights first to the original conditional losses, with
    original staging held fixed. Then recompute the same book and attribute
    the remainder to the changed measurement horizon. This is an ordered
    scenario comparison whose attribution depends on the starting weights.
    """
    original = ecl(config)
    if original["computationStatus"] != "computed":
        return original
    if not isinstance(alternate_weights, dict) or alternate_weights.keys() != original["scenarioOnlyEcl"].keys():
        raise ValueError("alternate weights must identify the exact original scenarios")
    alternate = ecl({
        **config,
        "scenarios": [{"id": row["id"], "weight": alternate_weights[row["id"]]}
                      for row in config["scenarios"]],
    })
    weights = {key: Fraction(value) for key, value in alternate_weights.items()}
    rows = []
    mix = Fraction(0)
    horizon = Fraction(0)
    for old, new in zip(original["exposures"], alternate["exposures"], strict=True):
        fixed_stage = sum((weights[key] * _fraction(value)
                           for key, value in old["scenarioEcl"].items()), Fraction(0))
        mix_delta = fixed_stage - _fraction(old["weightedEcl"])
        horizon_delta = _fraction(new["weightedEcl"]) - fixed_stage
        mix += mix_delta
        horizon += horizon_delta
        rows.append({
            "id": old["id"],
            "originalStage": old["stage"],
            "alternateStage": new["stage"],
            "originalHorizonPeriods": old["horizonPeriods"],
            "alternateHorizonPeriods": new["horizonPeriods"],
            "mixDelta": _ratio(mix_delta),
            "horizonDelta": _ratio(horizon_delta),
        })
    rounding = (_fraction(alternate["postingRoundingResidual"])
                - _fraction(original["postingRoundingResidual"]))
    opening, closing = int(original["allowanceMinor"]), int(alternate["allowanceMinor"])
    return {
        "version": VERSION,
        "producerVersion": original["modelVersion"],
        "framework": original["framework"],
        "reportingDate": original["reportingDate"],
        "currency": original["currency"],
        "minorDigits": original["minorDigits"],
        "originalConfigurationSha256": original["configurationSha256"],
        "alternateConfigurationSha256": alternate["configurationSha256"],
        "originalAllowanceMinor": str(opening),
        "alternateAllowanceMinor": str(closing),
        "mixDelta": _ratio(mix),
        "horizonDelta": _ratio(horizon),
        "postingRoundingDelta": _ratio(rounding),
        "bridgeResidual": _ratio(closing - opening - mix - horizon - rounding),
        "exposures": rows,
        "experimentStatus": "not_run",
    }
