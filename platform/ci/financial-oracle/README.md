# INT-08 financial scientific oracle index

This index is a review handoff for independent synthetic reference evidence.
A passing synthetic check supports only the formula, assumptions and input
scope in its methodology. Product admission, empirical validity, customer use
and release authority require separate evidence. Keep the producer revision
and the oracle revision distinct, and retain original failures when a producer
comparison changes.

| Issue | Reference scope | Source and review state |
| --- | --- | --- |
| [#1639](https://github.com/GenerativeFinance/gefi/issues/1639) | Exact money, rounding, units, and working precision | [#1687](https://github.com/GenerativeFinance/gefi/pull/1687) owns the open main-targeted candidate, including the explicit rounding-mode correction [#1704](https://github.com/GenerativeFinance/gefi/pull/1704). |
| [#1640](https://github.com/GenerativeFinance/gefi/issues/1640) | Valuation, IRR, runway, and working capital | [#1695](https://github.com/GenerativeFinance/gefi/pull/1695) merged into the open #1687 branch. |
| [#1641](https://github.com/GenerativeFinance/gefi/issues/1641) | Debt waterfalls, arrears, and double-entry reconciliation | [#1698](https://github.com/GenerativeFinance/gefi/pull/1698) merged into the open #1687 branch. |
| [#1642](https://github.com/GenerativeFinance/gefi/issues/1642) | Black-76 and tree limits, finite-grid call and put quotes | [#1681](https://github.com/GenerativeFinance/gefi/pull/1681) is in main. The [quote-band follow-up](https://github.com/GenerativeFinance/gefi/pull/1771) checks exact bid/ask feasibility on the declared grid. |
| [#1643](https://github.com/GenerativeFinance/gefi/issues/1643) | Constrained portfolios, covariance, weighted and unweighted loss tails, and expected credit loss | [#1680](https://github.com/GenerativeFinance/gefi/pull/1680) is in main. The [weighted-tail follow-up](https://github.com/GenerativeFinance/gefi/pull/1770) handles partial mass at VaR. |
| [#1644](https://github.com/GenerativeFinance/gefi/issues/1644) | Vintages, walk-forward ranks, costs, and exact single-factor regression | [#1690](https://github.com/GenerativeFinance/gefi/pull/1690) is in main. The [regression follow-up](https://github.com/GenerativeFinance/gefi/pull/1768) pins both visibility clocks and preserves selected training revisions. |
| [#1645](https://github.com/GenerativeFinance/gefi/issues/1645) | Federation prototype fixtures and public synthetic privacy budgeting | [#1682](https://github.com/GenerativeFinance/gefi/pull/1682) is in main. The [Gaussian accounting follow-up](https://github.com/GenerativeFinance/gefi/pull/1773) covers declared, unsampled sequential Gaussian arithmetic only. |
| [#1646](https://github.com/GenerativeFinance/gefi/issues/1646) | Report revision, input, evidence, currency and outcome binding | [#1688](https://github.com/GenerativeFinance/gefi/pull/1688) is in main. The existing [#1703](https://github.com/GenerativeFinance/gefi/pull/1703) owns the additional report checks. |

The [qualification receipt](evidence/session-26/receipt.json) binds the four
follow-up fixture profiles to their GitHub PR heads and SHA-256 file identities.
It records 122 evaluation test methods, including 25 new methods, and 19
report-binding methods on one clean integrated test tree from the stated base.
The retained logs record each collected method and its outcome. The money,
valuation, debt, federation prototype, and open report follow-up were outside
this run. Report binding here uses the existing #1688 tests. The receipt is
pending independent review and has not been submitted to knowledge admission.

## Reproduce and adopt

In an isolated checkout of the receipt's base, cherry-pick the four profile
heads in their listed order and compare `git rev-parse HEAD^{tree}` with the
receipt's `testedTree`. Run both recorded commands from the repository root
with the declared Python and NumPy versions. Inspect each profile's module and
test file against the recorded SHA-256. For the retained outcomes, calculate
SHA-256 on the two log files in the receipt directory and compare against
`suites[].retainedLog`. Fresh test logs can have different timings.

- Session 02 can carry the profile ID, fixture digest, and source revision
  into an evidence record through an existing approved admission path.
- Sessions 12–19 can use the individual methodology and test cases as
  expected values for separately pinned financial model runs. Keep actual
  observations and differences in the producer receipt. Currency per
  underlying, probability ratios, portfolio loss units, and revision
  timestamps remain distinct.
- Keep missing or out-of-scope evidence visible. This index does not change
  historical model attempts, register state, or the CI gate.
