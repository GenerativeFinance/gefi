"""GF-M84 risk-weighted assets and capital ratios under a supplied rule pack.

The engine holds no regulatory parameters. A dated, versioned rule pack supplies
risk-weight tables, credit conversion factors, collateral haircuts, foundation
IRB settings and capital minimums, each with a paragraph reference. The rule pack
must be effective on the reporting date; its digest is pinned in the output.

Standardised: EAD = on-balance + sum(CCF x off-balance). Financial collateral
(comprehensive approach with He = 0): E* = max(0, EAD - C(1 - Hc - Hfx)). A
guarantee substitutes the guarantor's risk weight on the covered part of E* when
it is lower. Residential mortgages use LTV bands; defaulted exposures use the
pack's defaulted weight. Foundation IRB (corporate) is computed only for an
exposure class with an explicit approach authorisation; otherwise rejected.
An exposure whose grade or band is absent from the pack is an unresolved
classification: excluded from totals, and ratios are then unavailable.

basel-rwa-1.0.1 is basel-rwa-1.0.0 (gefi_quant.basel_rwa, left unchanged) with one
correction: a rule pack whose ltvBands has a null maxLtv before the last band is refused
as LTV_BANDS instead of raising an unmapped TypeError. Every input 1.0.0 computes or
refuses gives the same result here apart from modelVersion.
"""

from __future__ import annotations

from fractions import Fraction
from hashlib import sha256
import json
import math
from statistics import NormalDist

from .cash import NumericalError, amount, day, format_money
from .grounding import gid
from .reference_common import blocked, decimal, fields, identity, metadata, posted, ratio

VERSION = "basel-rwa-1.0.1"
SA_CLASSES = ("sovereign", "bank", "corporate", "retail_regulatory", "residential_mortgage")
N = NormalDist()


def _rate(value, field, upper=Fraction(5)):
    v = decimal(value, field)
    if not 0 <= v <= upper:
        raise NumericalError("PARAMETER_RANGE", field)
    return v


def _pack(p, reporting):
    fields(p, "id version jurisdiction effectiveFrom effectiveUntil references saRiskWeights ltvBands defaultedRiskWeight ccf collateralHaircuts fxHaircut irbFoundationCorporate capitalMinimums", "rulePack")
    gid(p["id"], "rulePack.id"), identity(p["version"], "rulePack.version"), gid(p["jurisdiction"], "rulePack.jurisdiction")
    start = day(p["effectiveFrom"], "rulePack.effectiveFrom")
    end = None if p["effectiveUntil"] is None else day(p["effectiveUntil"], "rulePack.effectiveUntil")
    if reporting < start or (end is not None and reporting >= end):
        raise NumericalError("RULE_PACK_NOT_EFFECTIVE", "rulePack")
    if not isinstance(p["references"], dict) or not all(isinstance(v, str) and 0 < len(v) <= 128 for v in p["references"].values()):
        raise NumericalError("REFERENCES", "rulePack.references")
    weights = {}
    if not isinstance(p["saRiskWeights"], dict) or set(p["saRiskWeights"]) - set(SA_CLASSES) - {"residential_mortgage"}:
        raise NumericalError("SA_CLASSES", "saRiskWeights")
    for cls, table in p["saRiskWeights"].items():
        if not isinstance(table, dict) or not table:
            raise NumericalError("SA_TABLE", cls)
        weights[cls] = {gid(g, f"{cls}.grade"): _rate(w, f"{cls}.{g}") for g, w in table.items()}
    bands = []
    for b in p["ltvBands"]:
        fields(b, "maxLtv riskWeight", "ltvBand")
        bands.append((None if b["maxLtv"] is None else _rate(b["maxLtv"], "maxLtv"), _rate(b["riskWeight"], "ltvRiskWeight")))
    edges = [x for x, _ in bands[:-1]]
    # 1.0.1: a null edge before the last band is refused here; 1.0.0 compared it with sorted() and raised TypeError.
    if not bands or bands[-1][0] is not None or None in edges or edges != sorted(set(edges)):
        raise NumericalError("LTV_BANDS", "ltvBands")
    irb = p["irbFoundationCorporate"]
    fields(irb, "lgdSeniorUnsecured maturityYears pdFloor scalingFactor", "irbFoundationCorporate")
    caps = p["capitalMinimums"]
    fields(caps, "cet1 tier1 total", "capitalMinimums")
    return {
        **p,
        "weights": weights,
        "bands": bands,
        "defaulted": _rate(p["defaultedRiskWeight"], "defaultedRiskWeight"),
        "ccf": {gid(k, "ccf"): _rate(v, f"ccf.{k}", Fraction(1)) for k, v in p["ccf"].items()},
        "haircuts": {gid(k, "haircut"): _rate(v, f"haircut.{k}", Fraction(1)) for k, v in p["collateralHaircuts"].items()},
        "fx": _rate(p["fxHaircut"], "fxHaircut", Fraction(1)),
        "irb": {k: _rate(irb[k], k, Fraction(10)) for k in irb},
        "minimums": {k: _rate(caps[k], k, Fraction(1)) for k in caps},
    }


def irb_corporate_risk_weight(pd: float, lgd: float, maturity: float, scaling: float = 1.0) -> float:
    """Basel ASRF corporate risk weight (K x 12.5), float arithmetic."""
    e = math.exp(-50 * pd) if pd < 1 else 0.0
    w = (1 - e) / (1 - math.exp(-50))
    r = 0.12 * w + 0.24 * (1 - w)
    b = (0.11852 - 0.05478 * math.log(pd)) ** 2
    k = lgd * N.cdf((N.inv_cdf(pd) + math.sqrt(r) * N.inv_cdf(0.999)) / math.sqrt(1 - r)) - pd * lgd
    k *= (1 + (maturity - 2.5) * b) / (1 - 1.5 * b)
    return k * 12.5 * scaling


def basel_rwa(c: dict) -> dict:
    fields(c, "requestedAssurance currency minorDigits reportingDate rulePack approvals exposures capital", "baselRwa")
    meta = metadata(c, "GF-M84", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    format_money("0", c["currency"], c["minorDigits"])
    reporting = day(c["reportingDate"], "reportingDate")
    pack = _pack(c["rulePack"], reporting)
    pack_digest = sha256(json.dumps(c["rulePack"], sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    approved = set()
    for a in c["approvals"]:
        fields(a, "approach exposureClass approvalId", "approval")
        if a["approach"] != "irb_foundation" or a["exposureClass"] != "corporate":
            raise NumericalError("APPROVAL_SCOPE_UNSUPPORTED", "approvals")
        gid(a["approvalId"], "approvalId")
        approved.add((a["approach"], a["exposureClass"]))

    used = set()

    def use(key):
        used.add(key)

    def sa_weight(cls, grade):
        use(f"saRiskWeights.{cls}")
        return pack["weights"].get(cls, {}).get(grade)

    if not isinstance(c["exposures"], list) or not 1 <= len(c["exposures"]) <= 5000:
        raise NumericalError("EXPOSURE_LIMIT", "exposures")
    rows, unresolved, exceptions, ids = [], [], [], set()
    for e in c["exposures"]:
        fields(e, "id exposureClass approach grade ltv defaulted onBalanceMinor offBalance collateral guarantee pd", "exposure")
        eid = gid(e["id"], "exposure.id")
        if eid in ids:
            raise NumericalError("DUPLICATE_EXPOSURE", eid)
        ids.add(eid)
        cls, approach = e["exposureClass"], e["approach"]
        if cls not in SA_CLASSES or approach not in ("sa", "irb_foundation") or type(e["defaulted"]) is not bool:
            raise NumericalError("EXPOSURE_TERMS", eid)
        on = amount(e["onBalanceMinor"], eid)
        if on < 0:
            raise NumericalError("NEGATIVE_DOMAIN", eid)
        ead = Fraction(on)
        for o in e["offBalance"]:
            fields(o, "type amountMinor", "offBalance")
            if o["type"] not in pack["ccf"]:
                raise NumericalError("CCF_MISSING", f"{eid}.{o['type']}")
            use(f"ccf.{o['type']}")
            notional = amount(o["amountMinor"], eid)
            if notional < 0:
                raise NumericalError("NEGATIVE_DOMAIN", eid)
            ead += pack["ccf"][o["type"]] * notional
        row = {"id": eid, "exposureClass": cls, "approach": approach, "eadMinor": str(posted(ead))}

        if approach == "irb_foundation":
            if (approach, cls) not in approved:
                raise NumericalError("APPROACH_NOT_AUTHORISED", eid)
            if e["collateral"] or e["guarantee"] is not None or e["ltv"] is not None or e["defaulted"]:
                raise NumericalError("IRB_SCOPE_UNSUPPORTED", eid)
            pd = decimal(e["pd"], f"{eid}.pd")
            if not 0 < pd < 1:
                raise NumericalError("PD_RANGE", eid)
            use("irbFoundationCorporate")
            pd_used = max(pd, pack["irb"]["pdFloor"])
            rw = irb_corporate_risk_weight(float(pd_used), float(pack["irb"]["lgdSeniorUnsecured"]),
                                           float(pack["irb"]["maturityYears"]), float(pack["irb"]["scalingFactor"]))
            rwa = posted(Fraction(rw) * ead)
            rows.append({**row, "pdUsed": ratio(pd_used), "riskWeightFloat": rw, "rwaMinor": str(rwa),
                         "arithmetic": "float_normal_cdf"})
            continue
        if e["pd"] is not None:
            raise NumericalError("SA_HAS_NO_PD", eid)

        # Financial collateral, comprehensive approach (He = 0).
        adjusted = Fraction(0)
        for col in e["collateral"]:
            fields(col, "type valueMinor currencyMismatch", "collateral")
            value = amount(col["valueMinor"], eid)
            if value < 0 or type(col["currencyMismatch"]) is not bool:
                raise NumericalError("COLLATERAL_TERMS", eid)
            if col["type"] not in pack["haircuts"]:
                exceptions.append({"exposureId": eid, "code": "INELIGIBLE_COLLATERAL_NOT_RECOGNISED", "type": col["type"]})
                continue
            use(f"collateralHaircuts.{col['type']}")
            haircut = pack["haircuts"][col["type"]] + (pack["fx"] if col["currencyMismatch"] else 0)
            if col["currencyMismatch"]:
                use("fxHaircut")
            adjusted += value * max(Fraction(0), 1 - haircut)
        exposure = max(Fraction(0), ead - adjusted)

        if e["defaulted"]:
            use("defaultedRiskWeight")
            obligor_rw, why = pack["defaulted"], None
        elif cls == "residential_mortgage":
            ltv = None if e["ltv"] is None else decimal(e["ltv"], f"{eid}.ltv")
            use("ltvBands")
            obligor_rw = None if ltv is None else next(w for x, w in pack["bands"] if x is None or ltv <= x)
            why = "ltv_missing" if ltv is None else None
        else:
            if e["ltv"] is not None:
                raise NumericalError("LTV_NOT_APPLICABLE", eid)
            obligor_rw = sa_weight(cls, e["grade"]) if isinstance(e["grade"], str) else None
            why = None if obligor_rw is not None else "grade_not_in_rule_pack"
        if obligor_rw is None:
            unresolved.append({"exposureId": eid, "exposureClass": cls, "reason": why})
            continue

        covered, guar_rw = Fraction(0), None
        if e["guarantee"] is not None:
            g = e["guarantee"]
            fields(g, "guarantorClass guarantorGrade coveredMinor", "guarantee")
            if g["guarantorClass"] not in ("sovereign", "bank", "corporate"):
                raise NumericalError("GUARANTOR_CLASS", eid)
            guar_rw = sa_weight(g["guarantorClass"], g["guarantorGrade"])
            if guar_rw is None:
                unresolved.append({"exposureId": eid, "exposureClass": cls, "reason": "guarantor_grade_not_in_rule_pack"})
                continue
            if guar_rw < obligor_rw:
                covered = min(exposure, Fraction(amount(g["coveredMinor"], eid)))
            else:
                exceptions.append({"exposureId": eid, "code": "GUARANTEE_NOT_BENEFICIAL"})
        rwa_exact = covered * (guar_rw or 0) + (exposure - covered) * obligor_rw
        rows.append({**row, "exposureAfterCollateral": ratio(exposure), "coveredByGuarantee": ratio(covered),
                     "obligorRiskWeight": ratio(obligor_rw),
                     "guarantorRiskWeight": None if guar_rw is None else ratio(guar_rw),
                     "rwaExact": ratio(rwa_exact), "rwaMinor": str(posted(rwa_exact))})

    by_class = {}
    for r in rows:
        by_class[r["exposureClass"]] = by_class.get(r["exposureClass"], 0) + int(r["rwaMinor"])
    total = sum(int(r["rwaMinor"]) for r in rows)
    allocation_residual = total - sum(by_class.values())

    cap = c["capital"]
    fields(cap, "cet1GrossMinor at1Minor tier2Minor deductions", "capital")
    cet1_gross, at1, t2 = (amount(cap[k], k) for k in ("cet1GrossMinor", "at1Minor", "tier2Minor"))
    deductions = []
    for d in cap["deductions"]:
        fields(d, "id amountMinor", "deduction")
        deductions.append((gid(d["id"], "deduction.id"), amount(d["amountMinor"], "deduction")))
    cet1 = cet1_gross - sum(v for _, v in deductions)
    tier1, total_cap = cet1 + at1, cet1 + at1 + t2
    complete = not unresolved
    ratios = {}
    for name, num in (("cet1", cet1), ("tier1", tier1), ("total", total_cap)):
        use(f"capitalMinimums.{name}")
        if not complete or total == 0:
            ratios[name] = {"status": "unavailable",
                            "reason": "unresolved_classifications" if not complete else "zero_rwa"}
        else:
            value = Fraction(num, total)
            ratios[name] = {"status": "computed", "numeratorMinor": str(num), "denominatorRwaMinor": str(total),
                            "ratio": ratio(value), "minimum": ratio(pack["minimums"][name]),
                            "meetsMinimum": value >= pack["minimums"][name]}
    references = pack["references"]
    missing_refs = sorted(k for k in used if k not in references)
    return {
        **meta,
        "computationStatus": "computed" if complete else "incomplete_unresolved_classifications",
        "currency": c["currency"],
        "minorDigits": c["minorDigits"],
        "rulePack": {"id": pack["id"], "version": pack["version"], "jurisdiction": pack["jurisdiction"],
                     "sha256": pack_digest, "effectiveFrom": pack["effectiveFrom"], "effectiveUntil": pack["effectiveUntil"]},
        "exposures": rows,
        "rwaByClassMinor": {k: str(v) for k, v in sorted(by_class.items())},
        "totalRwaMinor": str(total),
        "allocationResidualMinor": str(allocation_residual),
        "unresolvedClassifications": unresolved,
        "dataExceptions": exceptions,
        "capitalBridgeMinor": {"cet1Gross": str(cet1_gross),
                               "deductions": [{"id": i, "amountMinor": str(v)} for i, v in deductions],
                               "cet1": str(cet1), "at1": str(at1), "tier1": str(tier1), "tier2": str(t2), "total": str(total_cap)},
        "capitalRatios": ratios,
        "sourceReferences": {"rulesUsed": sorted(used), "missing": missing_refs,
                             "completeness": ratio(Fraction(len(used) - len(missing_refs), len(used))) if used else None,
                             "citations": {k: references[k] for k in sorted(used) if k in references}},
        "approachAuthorisations": sorted(f"{a}:{b}" for a, b in approved),
        "regulatoryStatus": "rule_pack_supplied_not_reviewed",
        "comparativeScenarios": "analytical_only",
    }
