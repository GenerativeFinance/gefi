# Dated recapitalization result review — #140

The existing #805 funding-contract change is retained and extended with a public synthetic result view in the canonical workspace, at `/evaluation/recapitalization-reference`, linked from Evaluation. This is partial acceptance, `Refs #140`. It does not activate a project model or close the issue.

## Identity and dates

The original #716 rate/sweep receipt remains byte-identical. The recorded-base result is reproduced from its exact input using unchanged `recapitalization_funding_priority`, version `recapitalization-1.1.0`, and equals its baseline output. The protocol `evaluation/fixtures/recap-dated-comparison-v1.json` was committed at `d8ba5035b37bc631b1125a5ec5bbb86fa1159706` before the four fixed probes. No fitting, holdout scoring, empirical result or new experiment admission is claimed.

Closing comparisons use 2026-01-01 cash/principal, not forecast-end cash. Accrual ends exclusively at 2027-01-01; debt service posted at that boundary is included. Both supplied net-debt/EBITDA columns use the same period EBITDA and cap. Old-facility maturity is independently supplied synthetic review metadata in the fixture protocol, since the existing producer accepts principal/payoff terms without that date. It is not silently added to the producer or treated as an approved agreement. Current old reserve and draw terms remain unavailable.

## Independently expected results

All amounts below are **USD integer minor units**. The view scales them by 100 for dollars. Exact ratios remain rational multiples; covenant compliance is always unassessed without approved definitions.

- Closing bridge in all four cases: sources220 = payoff110 + fees5 + distribution100 + retained5. Before principal100/cash20 gives leverage8/5 and distance below supplied4x cap12/5; after principal200/cash5 gives39/10 and1/10. After cash above supplied zero reserve is5, not forecast-end10/35/235. Additional draws are prohibited by the supplied policy, even though commitment balances may exist.
- Recorded base: operating cash25, interest20, forecast-end cash10/debt200, maturity2030-01-01.
- Boundary maturity: operating cash250, interest20 and principal200 paid at2027-01-01; cash35/debt0.
- Moved maturity: same inputs except maturity2030-01-01. Cash235/debt200. Cash less principal remains35; the liability did not disappear. No post-horizon interest, refinancing or terminal value is inferred.
- Nonpositive EBITDA: both leverage and distance-to-cap columns unavailable, output ratios null with `undefined_nonpositive_ebitda`; never zero or a covenant pass. Other monetary observations remain inspectable.

The archive contains exact protocol/input/output JSON strings and SHA-256 identities, original owner/primary study digests and numerical module hashes. The reader verifies the pinned full artifact identity before decoding; unknown/duplicate scenario selection withholds tables and download. The public download contains all four named cases, not just the selected one. The displayed selected scenario and inner digests identify its exact record. This public fixture archive is not an authorized tenant result receipt and never replaces an unavailable project result.

## Replay and checks

```sh
python platform/evaluation/recap_dated_comparison.py --output /tmp/recap-dated-replay.json
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p 'test_recap*.py' -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest test_recapitalization test_recapitalization_scenarios test_debt test_corporate_owner_acceptance -v
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web lint
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web build
# With local Next demo server on3256 and installed Chrome:
WEB_TEST_URL=http://127.0.0.1:3256 CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node platform/apps/web/scripts/recap-dated-browser-check.mjs
```

These standard test locations are already collected; no shared CI wiring is changed. Exact source, commands, counts, screenshots, digests and retained local setup failures are indexed in `evidence/recap-dated-comparison-2026-12-08/verification.json`. Browser checks cover1440/1024/390, selected values, downloaded bytes, unknown/ambiguous selection, reset recovery, Back/Forward, real keyboard submit, adjacent-case links, disclosure and scrolling. Native select popup selection and screen-reader behavior are not established by headless automation. No deployed or authenticated tenant acceptance is claimed.

## Original criterion / owner handoff

| #140 criterion | Observed evidence and remaining requirement |
| --- | --- |
| Version/schema/units/horizon/missing values | #805's existing1.1.0 declaration and7 collected contract tests retained. UI dates, exact monetary scale and null ratio shown. Approved lender covenant/addback/net-debt observation definitions, old financing costs and ownership conversion remain absent. |
| Authorized versioned runs and provenance | Public fixture source/input/output identities verified. S01 must activate the approved model and bind scoped snapshots, configuration, environment, attempts and durable result artifacts. Current main runtime allowlist has no recapitalization entry. |
| Meaningful GF-M27 checks | Original6-case/23-check/9-execution primary study remains passed within its frozen scope; #716 rate/sweep and #805 sources/uses and blocked-funding tests remain intact. New fixed4-case display checks are additive, not predictive evidence. |
| Shared result envelope and retained attempts | Historical result/envelope unchanged. Public comparison is not an admitted new tenant attempt. S01/shared evidence owner must supply authorized per-attempt admission, retry retention and runtime statuses. Revised1.1.0 qualification remains distinct from original1.0.0 primary. |
| PR invariants / broader tier | Existing collectors execute new standard tests. Hosted required checks need their actual returned result. Arithmetic agreement makes no market or investment-utility claim. |
| Shared UI / availability | Canonical Evaluation link and model-specific dated comparison; unavailable project run explicit. Full authorized end-to-end execution, deployed preview and assistive-technology acceptance remain open with S01/S03. |

No numerical producer, rate-sweep implementation, existing funding declaration/check, original receipt/protocol, API/database, activation or shared CI file is changed by this added slice. No legal/compliance, empirical performance or live financing claim.
