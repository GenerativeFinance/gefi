"""Scenario1.1: bind supplied terms/display precision and label rounded levels.

Reuses the immutable1.0 numeric computation and accepted domain digest. This
configuration commitment does not authenticate upstream runs or prove causality.
"""
from __future__ import annotations
from copy import deepcopy
from fractions import Fraction
from .grounding import decimal_text, domain_digest, payload
from .scenario_comparison import scenario_comparison

VERSION = "scenario-comparison-1.1.0"
LIMITATION = ("The1.1 comparison manifest binds supplied thresholds, contributors and display precision; "
              "this is configuration identity, not upstream authorization or a native proof.")


def scenario_comparison_bound(config: dict) -> dict:
    result = scenario_comparison(config)
    result["modelVersion"] = VERSION
    if result["computationStatus"] != "computed":
        return result
    result["comparisonManifest"] = {
        **result["comparisonManifest"], "algorithmVersion": VERSION,
        "displayPlaces": config["places"],
        "scenarioThresholds": deepcopy(config["scenario"]["thresholds"]),
        "scenarioContributors": deepcopy(config["scenario"]["contributors"]),
    }
    result["comparisonManifestDigest"] = domain_digest("scenario-comparison", result["comparisonManifest"])
    baseline = {r["metric"]: Fraction(r["value"]) for r in config["baseline"]["results"]}
    scenario = {r["metric"]: Fraction(r["value"]) for r in config["scenario"]["results"]}
    contributions = {r["id"]: Fraction(r["contribution"]) for r in (config["scenario"]["contributors"] or [])}
    for role, key in [("baseline", "baselinePayload"), ("scenario", "scenarioPayload")]:
        old = result[key]
        for fact in old["facts"]:
            exact_value = None
            if role + "_level" in fact["qualifiers"]:
                exact_value = (baseline if role == "baseline" else scenario)[fact["metric"]]
            elif any(q in fact["qualifiers"] for q in ("delta_absolute", "delta_percentage_point")):
                exact_value = scenario[fact["metric"]] - baseline[fact["metric"]]
            elif "contributor" in fact["qualifiers"]:
                exact_value = contributions[fact["id"][len("contributor-"):]]
            elif fact["id"] == "attribution-residual":
                residual = result["attribution"]["residual"]
                exact_value = Fraction(int(residual["numerator"]), int(residual["denominator"]))
            if exact_value is not None:
                fact["value"], exact = decimal_text(exact_value, 12)
                if not exact:
                    raise AssertionError("validated source arithmetic lost precision")
                fact["qualifiers"] = sorted(set([q for q in fact["qualifiers"] if not q.startswith("rounded_half_even_")] + ["source_precision_preserved"]))
            elif "relative_change" in fact["qualifiers"] and fact["value"] is not None:
                relative = (scenario[fact["metric"]] - baseline[fact["metric"]]) / baseline[fact["metric"]] * 100
                if relative != 0 and Fraction(fact["value"]) == 0:
                    fact["value"], exact = decimal_text(relative, 32)
                    # Input values have<=18 integer/12 fractional digits: a nonzero
                    # relative percent is>=1e-28, so32 places preserve its sign.
                    if Fraction(fact["value"]) == 0:
                        raise AssertionError("bounded relative direction lost")
                    fact["qualifiers"] = sorted(set([q for q in fact["qualifiers"] if not q.startswith("rounded_half_even_")] +
                        ["precision_extended_to_preserve_direction"] + ([] if exact else ["rounded_half_even_32dp"])))
        result[key] = payload(old["period"], old["facts"], old["paragraphs"], old["limitations"] + [LIMITATION,
            "Source levels, absolute/pp deltas, contributors and residuals retain exact input precision; relative display extends if needed to preserve a nonzero direction."])
    return result
