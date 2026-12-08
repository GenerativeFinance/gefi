"""Bounded arithmetic-input controls over the unchanged supplied-pack RWA kernel.

Nonnegative protected amounts and deduction-only capital lines are explicit
contracts. These controls do not verify legal eligibility, authority or rules.
"""
import math

from .basel_rwa import VERSION as UPSTREAM_VERSION, basel_rwa
from .cash import amount
from .grounding import gid
from .reference_common import NumericalError, decimal, fields

VERSION = "basel-rwa-controls-1.0.0"
MAX_NESTED_ROWS = 20_000


def _rows(value, maximum, field, minimum=0):
    if not isinstance(value, list) or not minimum <= len(value) <= maximum:
        raise NumericalError("COLLECTION_LIMIT", field)
    return value


def _map(value, maximum, field):
    if not isinstance(value, dict) or len(value) > maximum:
        raise NumericalError("MAP_LIMIT", field)
    return value


def basel_rwa_controls(c):
    fields(c, "requestedAssurance currency minorDigits reportingDate rulePack approvals exposures capital", "baselRwaControls")
    if c["requestedAssurance"] != "none":
        raise NumericalError("NUMERICAL_MODE_ONLY", "requestedAssurance")
    exposures = _rows(c["exposures"], 5000, "exposures", 1)
    approvals = _rows(c["approvals"], 8, "approvals")
    cap = c["capital"]
    fields(cap, "cet1GrossMinor at1Minor tier2Minor deductions", "capital")
    deductions = _rows(cap["deductions"], 256, "capital.deductions")
    pack = c["rulePack"]
    fields(pack, "id version jurisdiction effectiveFrom effectiveUntil references saRiskWeights ltvBands defaultedRiskWeight ccf collateralHaircuts fxHaircut irbFoundationCorporate capitalMinimums", "rulePack")
    _map(pack["references"], 2048, "rulePack.references")
    tables = _map(pack["saRiskWeights"], 5, "rulePack.saRiskWeights")
    for cls,table in tables.items():
        _map(table, 256, "rulePack.saRiskWeights."+str(cls))
    _map(pack["ccf"], 64, "rulePack.ccf")
    _map(pack["collateralHaircuts"], 64, "rulePack.collateralHaircuts")
    bands = _rows(pack["ltvBands"], 64, "rulePack.ltvBands", 1)
    # Count nested collections before parsing every monetary record or calling
    # the legacy metadata serialiser. No observations are silently truncated.
    nested = len(deductions)+len(approvals)+len(bands)
    for e in exposures:
        fields(e, "id exposureClass approach grade ltv defaulted onBalanceMinor offBalance collateral guarantee pd", "exposure")
        nested += len(_rows(e["offBalance"], 64, "exposure.offBalance"))
        nested += len(_rows(e["collateral"], 64, "exposure.collateral"))
        nested += e["guarantee"] is not None
        if nested > MAX_NESTED_ROWS:
            raise NumericalError("NESTED_ROW_LIMIT", "exposures")

    amount(cap["cet1GrossMinor"], "capital.cet1GrossMinor") # signed gross/net deficits stay visible
    for key in ("at1Minor", "tier2Minor"):
        if amount(cap[key], "capital."+key) < 0:
            raise NumericalError("NEGATIVE_CAPITAL_COMPONENT", "capital."+key)
    ids = set()
    for d in deductions:
        fields(d, "id amountMinor", "capital.deductions")
        did = gid(d["id"], "deduction.id")
        if did in ids:
            raise NumericalError("DUPLICATE_DEDUCTION", did)
        ids.add(did)
        if amount(d["amountMinor"], "deduction.amountMinor") < 0:
            raise NumericalError("NEGATIVE_DEDUCTION", did)

    last = None
    for index,b in enumerate(bands):
        fields(b, "maxLtv riskWeight", "rulePack.ltvBands")
        edge = None if b["maxLtv"] is None else decimal(b["maxLtv"], "rulePack.ltvBands.maxLtv")
        if (edge is None) != (index == len(bands)-1) or (edge is not None and (edge < 0 or (last is not None and edge <= last))):
            raise NumericalError("LTV_BANDS", "rulePack.ltvBands")
        last = edge
    irb = pack["irbFoundationCorporate"]
    fields(irb, "lgdSeniorUnsecured maturityYears pdFloor scalingFactor", "irbFoundationCorporate")
    floor = decimal(irb["pdFloor"], "irb.pdFloor")
    lgd = decimal(irb["lgdSeniorUnsecured"], "irb.lgdSeniorUnsecured")
    maturity = decimal(irb["maturityYears"], "irb.maturityYears")
    if not 0 <= floor < 1:
        raise NumericalError("IRB_PD_DOMAIN", "irb.pdFloor")
    if not 0 <= lgd <= 1 or maturity <= 0:
        raise NumericalError("IRB_PARAMETER_DOMAIN", "irb")
    for e in exposures:
        # Validate lookup keys before legacy dict membership/get operations.
        for key in ("exposureClass", "approach"):
            gid(e[key], "exposure."+key)
        if e["grade"] is not None:
            gid(e["grade"], "exposure.grade")
        for row in e["offBalance"]:
            fields(row, "type amountMinor", "offBalance")
            gid(row["type"], "offBalance.type")
        for row in e["collateral"]:
            fields(row, "type valueMinor currencyMismatch", "collateral")
            gid(row["type"], "collateral.type")
        if e["ltv"] is not None and decimal(e["ltv"], "exposure.ltv") < 0:
            raise NumericalError("NEGATIVE_LTV", "exposure.ltv")
        if e["guarantee"] is not None:
            g = e["guarantee"]
            fields(g, "guarantorClass guarantorGrade coveredMinor", "guarantee")
            gid(g["guarantorClass"], "guarantee.guarantorClass")
            gid(g["guarantorGrade"], "guarantee.guarantorGrade")
            # Validate even when substitution is non-beneficial or classification
            # unresolved. Invalid supplied protection must not become ignored data.
            if amount(g["coveredMinor"], "guarantee.coveredMinor") < 0:
                raise NumericalError("NEGATIVE_GUARANTEE_COVER", "guarantee.coveredMinor")
        if e["approach"] == "irb_foundation":
            pd = decimal(e["pd"], "exposure.pd")
            if not 0 < pd < 1:
                raise NumericalError("IRB_PD_DOMAIN", "exposure.pd")
            effective = max(pd, floor)
            b = (0.11852-0.05478*math.log(float(effective)))**2
            denominator = 1-1.5*b
            numerator = 1+(float(maturity)-2.5)*b
            if denominator <= 0 or numerator < 0:
                raise NumericalError("IRB_MATURITY_DOMAIN", "irb.maturityYears/pd")
    result = basel_rwa(c)
    for row in result["exposures"]:
        if amount(row["rwaMinor"], "result.rwaMinor") < 0 or ("riskWeightFloat" in row and (not math.isfinite(row["riskWeightFloat"]) or row["riskWeightFloat"] < 0)):
            raise NumericalError("RWA_ARITHMETIC_DOMAIN", row["id"])
    result.update(modelVersion=VERSION, upstreamModelVersion=UPSTREAM_VERSION,
        validationScope="bounded_arithmetic_input_controls_only",
        capitalAdjustmentContract="nonnegative_deduction_lines_no_reversal_or_addition_inference",
        capitalArithmeticStatus="negative_cet1_visible" if int(result["capitalBridgeMinor"]["cet1"]) < 0 else "nonnegative_cet1",
        eligibilityStatus="not_assessed", experimentScope="unregistered_input_controls_supplement",
        controlCounts={"exposures":len(exposures),"nestedRows":nested,"maximumNestedRows":MAX_NESTED_ROWS})
    return result
