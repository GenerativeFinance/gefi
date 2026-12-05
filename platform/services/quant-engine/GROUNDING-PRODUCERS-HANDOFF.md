# GF-M77–M80 engine-side grounding producers (Session 03)

Refs #189, #190, #191, #192. Session 01's unpublished branches
`codex/s01/189-credit-memo` … `codex/s01/192-disclosure-drafter` own the API,
citation planner, durable review and export workflow. Their policies state that
financial figures, reconciliation residuals and delta semantics come from
Session 03 engines. These modules are those engines. They generate no language,
call no model provider and change no API, DB or UI.

Each module returns the existing model metadata (`experimentStatus:not_run`,
`assurance:unsupported_complete_workload`). `requestedAssurance:proof_required`
returns `blocked`/`UNSUPPORTED_CAPABILITY`. Each module also returns one or more
`GroundingPayload` projections (`gefi_quant.grounding`): decimal-string facts
with unit, currency, basis, severity, missing reason and qualifiers.
`domain_digest` is the Python twin of the TypeScript `digest(domain, value)` for
string/integer data.

| Issue | Function | What the engine computes |
|---|---|---|
| #189 GF-M77 | `credit_memo_facts.credit_memo_facts` | Exact minor-unit identities. `reconciliation_residual` is the sum of absolute identity residuals, or null if any input is missing or contradictory. Off-period documents are excluded with `period_mismatch` markers. Contradictory same-basis values are kept side by side as critical. Covenants are exact ratios with headroom; a breach is tagged `adverse`+`covenant_breached` (critical). Forecast basis is never relabelled historical. |
| #190 GF-M78 | `lp_report_facts.lp_report_facts` | Projects `fund_performance` (GF-M40) gross/net series. Investor allocations must reconcile exactly to the net fund totals. `performance_metric` facts carry exactly one gross/net and one realised/unrealised label; TVPI and IRR are `realised_plus_unrealised`. Fact IDs embed the mark snapshot, so citations to superseded marks cannot resolve. A mark correction is a critical fact. Investor scope exposes only that investor. |
| #191 GF-M79 | `scenario_comparison.scenario_comparison` | One comparison manifest digest. Runs must share semantics, period, horizon and currency; incomplete runs are blocked. Deltas: `delta_absolute`, `delta_percentage_point` for percent metrics (never both), and relative `delta_percent`, which is null with `zero_baseline` or `sign_change_or_negative_baseline`. Every non-null delta has a direction qualifier; sign reversals are critical. The engine reports threshold crossings and the contributor `attribution_residual`; a missing decomposition stays unavailable. |
| #192 GF-M80 | `disclosure_facts.disclosure_facts` | Takes the approved head version per period; drafts are never cited. Restatements against the nearest earlier approved version are critical. The engine reports period-over-period changes, SHA-256 digests of prior-filing paragraphs, and stated quantities checked against current comparatives (`restated_since_filing`). A heuristic `instructionLikeText` flag marks hostile text, which is kept as untrusted data and never followed. |

Ratios and relative changes are compared exactly. Their display text is
half-even at the declared places and tagged `rounded_half_even_<n>dp` when
inexact.

## GF-M80 revision: disclosure-facts-1.1.0 (#192)

1.0.0 rejected the chain approved v1 <- draft v2 <- approved v3 with
`APPROVED_HEAD_REQUIRED`. It counted a version as superseded only when an
approved version named it directly, so v1 stayed a second head. 1.1.0 changes
the rule:

- Every version reachable from an approved version is superseded, including
  through drafts. The head is v3 and the restatement base is v1, the nearest
  earlier approved version. The draft is listed in `ignoredDraftVersionIds` and
  cited nowhere.
- A draft still supersedes nothing: drafts above an approved head leave that
  head in place.
- Two unsuperseded approved versions in one period (a fork) remain
  `APPROVED_HEAD_REQUIRED`. Missing, cross-period and self links remain
  `SUPERSESSION_CHAIN`.
- Supersession cycles are rejected as `SUPERSESSION_CYCLE` wherever they occur.
  This includes a cycle among drafts only, which 1.0.0 accepted.

Where 1.0.0 selected a head, 1.1.0 selects the same head and base on every
acyclic input. `tests/test_disclosure_facts_supersession.py` checks this
against a verbatim copy of the 1.0.0 rule on 4000 seeded version forests.
Limitation texts are unchanged, so payload digests are unchanged.

Frozen evidence:
- `disclosure-facts-2026-12-04` (1.0.0) is kept byte-identical. It replays under
  a declared revision (`reference_study.replay(name, revision)`,
  `evaluation/s03_model_references.py` `REVISIONS`): only `modelVersion` may
  differ. The owner gate binds 1.1.0.
- The correction is a new study, `disclosure-facts-supersession-2026-12-04`:
  7 hand-derived cases and 34 checks, recorded at `5369ea9` and admitted to the
  owner gate.
- GF-M80 protocol v1 on #407 takes its producer version from this plan
  (`gfm-experiment-admission.mts` `producerIdentity`). After both changes merge,
  v1 is admitted against the 1.1.0 module bytes as `disclosure-facts-1_1_0`; no new
  protocol version is needed. Running #407's `gfm_experiments.py GF-M80` at
  `5748e9a` with the 1.0.0 and the 1.1.0 module gives identical metrics, criterion
  outcomes and status (`passed`), because its frozen cases and perturbations have
  no draft between approved versions. #407's evidence table still lists 1.0.0 and
  needs that row updated when the two meet.

## Evidence

- 19 Python test methods across 4 suites. The 11 fixture cases have
  hand-computed expectations; the LP IRR is checked against the closed form
  `(100/110)^(365/364)-1`.
- `tests/grounding-payload-crosscheck-observed.json`: all 14 produced payloads
  pass Session 01's actual Zod `GroundingPayload` schema
  (`c9911f9`, copied verbatim into `tests/grounding_payload_crosscheck.mjs`)
  and its memo/report/scenario policy invariants.
- `tests/*-facts-observed.json` / `scenario-comparison-observed.json`: the
  actual outputs, recorded by `record_model_evidence.py`.
  `tests/disclosure-facts-observed.json` (recorded at `329de32`) is now a
  historical disclosure-facts-1.0.0 record. Re-running its two cases on 1.1.0
  differs only in `modelVersion`. It is kept, not re-recorded, and no test
  replays it.

## Not established

There is no language generation or provider, no permitted dataset, no
preregistered split, baseline or thresholds, no reviewer correction rate, and no
human comprehension or legal applicability assessment. These synthetic fixtures
are not memo, report, narrative or disclosure quality evidence. GF-M77–M80 stay
`not_run` and the catalogue entries stay planned. The remaining integration gates
are #81, #73 and #67, wiring the Session 01 source adapters to these functions,
and the shared UI.
