# Project draw availability, synthetic numerical component

Refs #1560. The standard-library entry point is
`gefi_quant.project_draw_availability.project_draw_availability`. It calculates
capacity at one supplied evidence snapshot for up to 20 facilities in the same
currency, expressed as exact signed int64 minor-unit strings. It does not
post a draw, create an entitlement, select a provider or grant access to cash.

## Terms and timing

Each facility supplies the approved terms reference, the draw window, the
commitment, current outstanding principal and lifetime draws, the draw policy,
the draw-condition reference, and the requested principal and fixed fee.
The snapshot and settlement dates use ISO calendar dates. The snapshot must
be on or after the terms effective date, and proposed settlement must precede
maturity. A missing condition reference withholds capacity. The simulation
uses references supplied by its caller. A configured service would still
have to verify their current authority and completeness.

- **Redrawable** contractual headroom is the commitment less outstanding
  principal, floored at zero.
- **Non-redrawable** contractual headroom subtracts the greater of outstanding
  principal and cumulative draws. Repayment cannot restore exhausted capacity.
- **Collateral** headroom is the borrowing base less outstanding principal,
  floored at zero. The borrowing base rounds eligible collateral × advance
  fraction down to a whole minor unit before deducting the stated reserve.
  A certificate must cover both the snapshot and the requested settlement.
  Each pool ID and certificate reference may occur once across the supplied
  facilities. The upstream owner must normalize pool IDs and verify that
  different pools do not contain the same underlying assets.
- Conditional drawable principal is the lesser of contractual and applicable
  collateral headroom, or zero when a term, condition or certificate blocks
  the draw. A shortfall is measured against requested principal. A fixed
  draw fee is shown separately. Net cash after that fee is hypothetical and
  appears only when the full positive request fits. Settled cash is zero.
  An uncovered request does not silently become a partial instruction.

For USD 800,000 eligible collateral at a 70% advance, a USD 60,000 reserve
and USD 400,000 drawn, the net borrowing base is USD 500,000. The result
reports USD 100,000 drawable and a USD 100,000 shortfall against the
USD 200,000 request. A USD 100,000 request with a USD 250 fixed fee would
yield USD 99,750 if it settled. A USD 100,000.01 request is one cent short.

## Reproduce

From this directory, run:

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p test_project_draw_availability.py -v
```

Six tests cover the borrowing-base example, the one-cent boundary, separately
accounted fees, a repaid non-redrawable loan, condition and date refusals,
duplicate collateral and a 24-case independent Fraction envelope. The
component neither changes model versions GF-M42/GF-M48 nor replaces their
cash schedules. Approved workflow selection, authenticated evidence lookup,
atomic collateral allocation, successive deficit schedules, durable settlement
and the draft export remain #1560 integration requirements.
