"""Input-bound GF-M29 payload checks, not authorization or result admission.

Consume the output extracted from the existing valuation_result wrapper. The
caller must verify that wrapper, manifest, receipt and current access first.
This module never assigns a shared run/result identity or accepts new versions.
"""

from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
import re

from .cash import NumericalError, amount
from .growth_equity import growth_equity

VERSION = "growth-equity-result-validation-1.0.0"
MAX_BYTES = 4 * 1024 * 1024


def _require(condition, field):
    if not condition:
        raise NumericalError("GROWTH_RESULT_MISMATCH", field)


def _canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def _pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise NumericalError("GROWTH_RESULT_DUPLICATE_KEY", key)
        result[key] = value
    return result


def _constant(value):
    raise NumericalError("GROWTH_RESULT_NONFINITE", value)


def _ratio(value):
    _require(isinstance(value, dict) and set(value) == {"numerator", "denominator"}, "ratio")
    # Rational numerators can exceed int64 even when each posted amount fits.
    for key in ("numerator", "denominator"):
        _require(isinstance(value[key], str) and
                 re.fullmatch(r"0|-?[1-9][0-9]{0,99}", value[key]) is not None, "ratio." + key)
    _require(int(value["denominator"]) > 0, "ratio.denominator")
    return Fraction(int(value["numerator"]), int(value["denominator"]))


def validate_growth_equity_result(config, payload_bytes):
    """Validate raw JSON output against supplied inputs and the accepted version.

    Independent integer/rational accounting checks precede complete exact-version
    replay. Replay verifies security elections and the existing bounded IRR; it
    is parity evidence, not an independent valuation/IRR oracle. No mutation.
    """
    if not isinstance(payload_bytes, bytes) or not 0 < len(payload_bytes) <= MAX_BYTES:
        raise NumericalError("GROWTH_RESULT_BYTES", "payload")
    try:
        output = json.loads(payload_bytes.decode("utf-8"), object_pairs_hook=_pairs, parse_constant=_constant)
        _require(isinstance(output, dict), "output")
        # Validate the trusted expected configuration using the existing contract.
        expected = growth_equity(deepcopy(config))
        _require(set(output) == set(expected), "output.fields")
        for key in ("model", "modelVersion", "experimentStatus", "assurance", "currency", "minorDigits", "scenarioStatus"):
            _require(_canonical(output[key]) == _canonical(expected[key]), key)

        pre, primary, secondary, price = (int(config[k]) for k in
            ("preRoundCommonUnits", "primaryUnits", "secondaryUnits", "priceMinorPerUnit"))
        opening, issuer_fees, investor_fees = (int(config[k]) for k in
            ("issuerOpeningCashMinor", "issuerFeesMinor", "investorFeesMinor"))
        raised, seller = primary * price, secondary * price
        closing, investment = opening + raised - issuer_fees, raised + seller + investor_fees
        money = {"issuerGrossPrimaryMinor": raised, "secondarySellerProceedsMinor": seller,
                 "issuerClosingCashMinor": closing, "issuerFundingGapMinor": max(0, -closing),
                 "fundingResidualMinor": 0, "postRoundUnits": pre + primary}
        for key, value in money.items():
            _require(amount(output[key], key) == value, key)
        _require(_ratio(output["investorAsConvertedOwnership"]) == Fraction(primary + secondary, pre + primary), "ownership")
        _require(_ratio(output["remainingCommonDilutionFraction"]) == Fraction(primary, pre + primary), "dilution")
        _require(output["computationStatus"] == ("computed" if closing >= 0 else "blocked_issuer_funding"), "funding.status")

        if closing < 0:
            _require(all(output[k] is None for k in
                         ("exitWaterfall", "investorExitProceedsMinor", "investorMoic", "investorIrr")), "blocked.returns")
        else:
            waterfall = output["exitWaterfall"]
            rows = waterfall["classes"]
            classes = {row["classId"]: row for row in rows}
            ids = {"remainingCommon"} | ({"investorPrimary"} if primary else set()) | ({"investorSecondary"} if secondary else set())
            _require(len(rows) == len(classes) and set(classes) == ids, "waterfall.classes")
            payouts = {key: amount(row["payoutMinor"], key) for key, row in classes.items()}
            exact = {key: _ratio(row["payoutExactMinor"]) for key, row in classes.items()}
            exit_value = int(config["exitEquityProceedsMinor"])
            _require(all(value >= 0 for value in payouts.values()) and all(value >= 0 for value in exact.values()), "waterfall.nonnegative")
            _require(sum(payouts.values()) == exit_value and sum(exact.values()) == exit_value, "waterfall.conservation")
            _require(all(abs(exact[key] - payouts[key]) < 1 for key in classes), "waterfall.rounding")
            _require(amount(waterfall["conservationResidualMinor"]) == 0 and
                     _ratio(waterfall["exactConservationResidualMinor"]) == 0, "waterfall.residual")
            proceeds = sum(value for key, value in payouts.items() if key in {"investorPrimary", "investorSecondary"})
            _require(amount(output["investorExitProceedsMinor"]) == proceeds, "investor.proceeds")
            _require(_ratio(output["investorMoic"]) == Fraction(proceeds, investment), "investor.moic")

        # Covers exact class rights, preference/conversion tie policy, nested
        # identity, deterministic rounding and IRR. Never rewrite a bad payload.
        _require(_canonical(output) == _canonical(expected), "accepted_producer_replay")
    except NumericalError:
        raise
    except (UnicodeError, ValueError, TypeError, KeyError, IndexError, AttributeError,
            RecursionError, OverflowError, ZeroDivisionError) as error:
        raise NumericalError("GROWTH_RESULT_STRUCTURE", "payload") from error
    return {"validatorVersion": VERSION, "scope": "synthetic_numerical_conformance_not_admitted_result",
            "configurationSha256": sha256(_canonical(config).encode()).hexdigest(),
            "artifactSha256": sha256(payload_bytes).hexdigest(),
            "accountingChecks": "passed", "acceptedProducerReplay": "passed", "output": output}
