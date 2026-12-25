# Single-expiry option quote-band reference

`int08-quote-band-1.1.0` checks a declared snapshot with a currency, as-of date,
expiry, positive forward price `F`, and discount factor `D`. Strikes, forward
and premium bands use exact currency per underlying unit. `D` is dimensionless.
This is a European, common-settlement profile. It accepts at most 64 distinct
strikes, each with at most one call and one put band. It assumes the caller
already selected contemporaneous quotes for the same underlying and contract terms.

At each strike `K`, convert a put band to a call band by adding `D(F-K)`.
Intersect the quoted bands with `[D max(F-K, 0), DF]`. Report an empty
intersection before testing shape. On the quoted grid adjacent secant slopes
must be nondecreasing and in `[-D, 0]`. The grid also has a point that is not a
quote: a call with strike zero is the prepaid forward, so it costs exactly `DF`
(added in 1.1.0; 1.0.0 missed butterflies that use the forward). These constraints enforce vertical
spread bounds and the convexity inequality for nonuniform strike spacing.

For a slope `s` in that interval the highest admissible affine support has
intercept `b(s) = min_i(upper_i - s K_i)`. At each strike the upper envelope of
these supports is the greatest convex candidate obeying the upper bands and
slope limits. Any admissible grid vector has a supporting line at each quoted
strike and therefore cannot exceed this envelope. The envelope is itself convex
and slope-bounded. The maximum at each strike is achieved at the slope endpoints
or an intersection of two affine intercept constraints, so an exact finite
search suffices. An envelope below a lower quote identifies an infeasibility;
an envelope within all bands is a witness for these grid constraints.

The independent synthetic checks use put-call parity, a hand-calculated
nonuniform butterfly, a butterfly that uses the forward, and exact
Fourier-Motzkin elimination on 128 small quote populations. A band can admit a witness even when its midpoints
fail. `feasible_on_grid` covers only the tested grid constraints. It provides
no wing extrapolation or calibration, cross-expiry constraints, quote provenance
or liquidity, trading feasibility, or production qualification.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/evaluation python3 -m unittest discover -s platform/evaluation/tests -p test_int08_quote_band_oracle.py -v
```
