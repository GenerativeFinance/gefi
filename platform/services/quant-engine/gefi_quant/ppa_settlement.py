"""Sub-period PPA / CfD settlement arithmetic for renewable generation (GF-M44).

Settles supplied generation blocks against supplied reference prices under one
declared contract. Energy is exact rational MWh; prices are signed integer
currency minor units per MWh; each period's money is posted half-even once.

Contract types (contracted volume V, generation G, reference R, strike K):
  fixed_price_physical   contract K*V; merchant R*(G-V) (a shortfall G<V is bought at R)
  financial_cfd_two_way  market R*G; difference payment (K-R)*V, either sign
  one_way_floor          market R*G; difference payment max(K-R, 0)*V
Volume is either a pay-as-produced share of G or a baseload MW profile.
With `suspend_when_reference_negative`, a block with R < 0 has V = 0, so all
of its generation settles at the reference price. No tax, incentive or
calibrated price claim is made.
"""
from copy import deepcopy
from fractions import Fraction

from .cash import NumericalError, amount, round_even
from .reference_common import blocked, decimal, fields, format_money, identity, integer, metadata, ratio

VERSION = "ppa-settlement-1.0.0"
TYPES = ("fixed_price_physical", "financial_cfd_two_way", "one_way_floor")
LIMITATIONS = [
    "generation and reference prices are supplied blocks; no resource or price forecast is made",
    "contract wording, indexation, change-in-law, credit support, tax and incentive rules are not modelled",
    "baseload shortfall purchases settle at the supplied reference price with no imbalance penalty",
]


def _q(value):
    value = Fraction(value)
    return {**ratio(value), "value": float(value)}


def ppa_settlement(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "ppa_settlement")
    meta = metadata(c, "GF-M44", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "currency minorDigits capacityMilliMw contract negativePriceRule periods requestedAssurance", "ppa_settlement")
    format_money("0", c["currency"], c["minorDigits"])
    capacity = Fraction(integer(c["capacityMilliMw"], 1, 10**9, "capacityMilliMw"), 1000)
    k = c["contract"]
    fields(k, "id sourceId type strikeMinorPerMwh volumeType sharePpm baseloadMw", "contract")
    identity(k["id"], "contract.id"); identity(k["sourceId"], "contract.sourceId")
    if k["type"] not in TYPES:
        raise NumericalError("CONTRACT_TYPE", "contract.type")
    strike = amount(k["strikeMinorPerMwh"], "strikeMinorPerMwh")
    if k["volumeType"] == "pay_as_produced_share":
        share = Fraction(integer(k["sharePpm"], 0, 1_000_000, "sharePpm"), 1_000_000)
        if k["baseloadMw"] is not None:
            raise NumericalError("VOLUME_TERMS", "contract.baseloadMw")
    elif k["volumeType"] == "baseload_mw":
        if k["sharePpm"] is not None:
            raise NumericalError("VOLUME_TERMS", "contract.sharePpm")
        baseload = decimal(k["baseloadMw"], "baseloadMw")
        if not 0 <= baseload <= capacity:
            raise NumericalError("BASELOAD_ABOVE_CAPACITY", "contract.baseloadMw")
    else:
        raise NumericalError("VOLUME_TYPE", "contract.volumeType")
    if c["negativePriceRule"] not in ("settle_normally", "suspend_when_reference_negative"):
        raise NumericalError("NEGATIVE_PRICE_RULE", "negativePriceRule")
    if not isinstance(c["periods"], list) or not 1 <= len(c["periods"]) <= 120:
        raise NumericalError("PERIOD_LIMIT", "periods")
    rows, ids = [], set()
    for p in c["periods"]:
        fields(p, "id blocks", "periods")
        identity(p["id"], "periods.id")
        if p["id"] in ids:
            raise NumericalError("DUPLICATE_ID", "periods.id")
        ids.add(p["id"])
        if not isinstance(p["blocks"], list) or not 1 <= len(p["blocks"]) <= 8784:
            raise NumericalError("BLOCK_LIMIT", "blocks")
        g_total = v_total = market = contract = merchant_residual = shortfall_mwh = shortfall_cost = Fraction(0)
        negative_blocks, suspended_mwh = 0, Fraction(0)
        for b in p["blocks"]:
            fields(b, "hours generationMwh referencePriceMinorPerMwh", "blocks")
            hours = integer(b["hours"], 1, 8784, "blocks.hours")
            g = decimal(b["generationMwh"], "blocks.generationMwh")
            r = amount(b["referencePriceMinorPerMwh"], "referencePriceMinorPerMwh")
            if g < 0:
                raise NumericalError("NEGATIVE_GENERATION", "blocks.generationMwh")
            if g > capacity * hours:
                raise NumericalError("GENERATION_ABOVE_ENVELOPE", "blocks.generationMwh")
            v = g * share if k["volumeType"] == "pay_as_produced_share" else baseload * hours
            if r < 0:
                negative_blocks += 1
                if c["negativePriceRule"] == "suspend_when_reference_negative":
                    suspended_mwh += v; v = Fraction(0)
            g_total += g; v_total += v
            if k["type"] == "fixed_price_physical":
                contract += strike * v
                merchant_residual += r * (g - v)
                if g < v:
                    shortfall_mwh += v - g; shortfall_cost += r * (v - g)
            else:
                market += r * g
                diff = strike - r if k["type"] == "financial_cfd_two_way" else max(strike - r, 0)
                contract += diff * v
        exact = contract + market + merchant_residual
        posted = round_even(exact.numerator, exact.denominator)
        rows.append({"id": p["id"], "generationMwh": _q(g_total), "contractedMwh": _q(v_total), "suspendedContractMwh": _q(suspended_mwh),
                     "negativePriceBlocks": negative_blocks, "contractSettlementMinorExact": ratio(contract),
                     "marketRevenueMinorExact": ratio(market), "merchantResidualMinorExact": ratio(merchant_residual),
                     "baseloadShortfallMwh": _q(shortfall_mwh), "baseloadShortfallPurchaseMinorExact": ratio(shortfall_cost),
                     "totalRevenueMinor": str(posted), "roundingAdjustmentMinor": ratio(posted - exact),
                     "effectivePriceMinorPerMwh": _q(exact / g_total) if g_total else None})
    return {**meta, "artifactType": "ppa_settlement", "artifactVersion": 1, "currency": c["currency"], "contractType": k["type"],
            "energyUnit": "MWh_exact_rational", "priceUnit": "signed_integer_minor_per_MWh", "moneyUnit": "integer_minor_units_posted_half_even_per_period",
            "negativePriceRule": c["negativePriceRule"], "computationStatus": "computed_provisional", "periods": rows,
            "integrationNote": "renewable-1.0.0 takes period-blended prices; this settlement is a separate component pending a #81 adapter",
            "permittedUse": "research_analysis_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
