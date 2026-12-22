"""Dated borrowing capacity from explicit terms and synthetic evidence snapshots."""

from __future__ import annotations

import re

from .cash import NumericalError, checked, day, format_money, integer
from .debt import _fields, _nonnegative


CONFIG_FIELDS = {"currency", "minorDigits", "asOfDate", "requestedSettlementDate", "facilities"}
FACILITY_FIELDS = {
    "id", "termsEvidenceId", "effectiveDate", "maturityDate", "drawPolicy",
    "commitmentMinor", "outstandingPrincipalMinor", "cumulativeDrawsMinor",
    "conditionsEvidenceId", "collateral", "requestedDrawMinor", "fixedDrawFeeMinor",
}
COLLATERAL_FIELDS = {
    "poolId", "certificateEvidenceId", "effectiveDate", "expiresExclusive",
    "eligibleCollateralMinor", "advanceRatePpm", "reserveMinor",
}


def _evidence_id(value: object, field: str) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value):
        raise NumericalError("DRAW_EVIDENCE_ID", field)
    return value


def project_draw_availability(config: dict) -> dict:
    """Estimate conditional gross capacity. A modeled draw never posts cash."""
    _fields(config, CONFIG_FIELDS, "drawAvailability")
    format_money("0", config["currency"], config["minorDigits"])
    observed = day(config["asOfDate"], "asOfDate")
    settlement = day(config["requestedSettlementDate"], "requestedSettlementDate")
    if settlement < observed:
        raise NumericalError("DRAW_SETTLEMENT_BEFORE_SNAPSHOT", "requestedSettlementDate")
    facilities = config["facilities"]
    if not isinstance(facilities, list) or not 1 <= len(facilities) <= 20:
        raise NumericalError("FACILITY_LIMIT", "facilities")

    ids, pledged_pools, certificates, results = set(), set(), set(), []
    for facility in facilities:
        _fields(facility, FACILITY_FIELDS, "facility")
        identity = _evidence_id(facility["id"], "id")
        if identity in ids:
            raise NumericalError("DUPLICATE_DRAW_FACILITY", identity)
        ids.add(identity)
        terms = _evidence_id(facility["termsEvidenceId"], "termsEvidenceId")
        conditions = facility["conditionsEvidenceId"]
        if conditions is not None:
            _evidence_id(conditions, "conditionsEvidenceId")
        effective = day(facility["effectiveDate"], "effectiveDate")
        maturity = day(facility["maturityDate"], "maturityDate")
        if maturity <= effective:
            raise NumericalError("DRAW_TERMS_DATE_ORDER", identity)
        policy = facility["drawPolicy"]
        if policy not in ("redrawable", "non_redrawable"):
            raise NumericalError("UNSUPPORTED_DRAW_POLICY", identity)
        commitment = _nonnegative(facility["commitmentMinor"], "commitmentMinor")
        drawn = _nonnegative(facility["outstandingPrincipalMinor"], "outstandingPrincipalMinor")
        lifetime_draws = _nonnegative(facility["cumulativeDrawsMinor"], "cumulativeDrawsMinor")
        requested = _nonnegative(facility["requestedDrawMinor"], "requestedDrawMinor")
        fee = _nonnegative(facility["fixedDrawFeeMinor"], "fixedDrawFeeMinor")
        nominal_undrawn = max(0, commitment - drawn)
        # A capitalized principal balance can exceed cash drawn. Neither measure
        # allows a non-redrawable facility to reopen after a repayment.
        used = drawn if policy == "redrawable" else max(drawn, lifetime_draws)
        contract_headroom = max(0, commitment - used)

        blockers = []
        if observed < effective or settlement >= maturity:
            blockers.append("outside_draw_term")
        if conditions is None:
            blockers.append("draw_conditions_unconfirmed")

        collateral = facility["collateral"]
        collateral_summary = None
        capacity = contract_headroom
        if collateral is not None:
            _fields(collateral, COLLATERAL_FIELDS, "collateral")
            pool = _evidence_id(collateral["poolId"], "poolId")
            if pool in pledged_pools:
                raise NumericalError("DUPLICATE_COLLATERAL_POOL", pool)
            pledged_pools.add(pool)
            certificate = _evidence_id(collateral["certificateEvidenceId"], "certificateEvidenceId")
            if certificate in certificates:
                raise NumericalError("DUPLICATE_COLLATERAL_CERTIFICATE", certificate)
            certificates.add(certificate)
            certified_from = day(collateral["effectiveDate"], "certificateEffectiveDate")
            expires = day(collateral["expiresExclusive"], "certificateExpiresExclusive")
            if expires <= certified_from:
                raise NumericalError("DRAW_CERTIFICATE_DATE_ORDER", pool)
            if not certified_from <= observed <= settlement < expires:
                blockers.append("collateral_certificate_not_current")
            eligible = _nonnegative(collateral["eligibleCollateralMinor"], "eligibleCollateralMinor")
            reserve = _nonnegative(collateral["reserveMinor"], "reserveMinor")
            advance = integer(collateral["advanceRatePpm"], 0, 1_000_000, "advanceRatePpm")
            # Round down at the availability boundary so a fractional cent
            # never becomes a payable whole cent.
            borrowing_base = max(0, eligible * advance // 1_000_000 - reserve)
            collateral_headroom = max(0, borrowing_base - drawn)
            capacity = min(capacity, collateral_headroom)
            collateral_summary = {
                "poolId": pool,
                "certificateEvidenceId": certificate,
                "expiresExclusive": collateral["expiresExclusive"],
                "eligibleCollateralMinor": str(eligible),
                "advanceRatePpm": advance,
                "reserveMinor": str(reserve),
                "netBorrowingBaseMinor": str(borrowing_base),
                "collateralHeadroomMinor": str(collateral_headroom),
            }

        drawable = 0 if blockers else capacity
        shortfall = max(0, requested - drawable)
        results.append({
            "facilityId": identity,
            "termsEvidenceId": terms,
            "conditionsEvidenceId": conditions,
            "effectiveDate": facility["effectiveDate"],
            "maturityDate": facility["maturityDate"],
            "drawPolicy": policy,
            "commitmentMinor": str(commitment),
            "outstandingPrincipalMinor": str(drawn),
            "cumulativeDrawsMinor": str(lifetime_draws),
            "nominalUndrawnMinor": str(nominal_undrawn),
            "contractHeadroomMinor": str(contract_headroom),
            "collateral": collateral_summary,
            "drawBlockers": blockers,
            "drawablePrincipalMinor": str(drawable),
            "requestedDrawMinor": str(requested),
            "requestedDrawShortfallMinor": str(shortfall),
            "fixedDrawFeeMinor": str(fee),
            "netCashIfRequestSettlesMinor": (
                str(checked(requested - fee, "netCashIfRequestSettlesMinor"))
                if requested and not shortfall else None
            ),
            "settledCashMinor": "0",
        })

    return {
        "calculationVersion": "project-draw-availability-1.0.0",
        "experimentStatus": "not_run",
        "currency": config["currency"],
        "minorDigits": config["minorDigits"],
        "asOfDate": config["asOfDate"],
        "requestedSettlementDate": config["requestedSettlementDate"],
        "facilities": results,
        "settledCashMinor": "0",
    }
