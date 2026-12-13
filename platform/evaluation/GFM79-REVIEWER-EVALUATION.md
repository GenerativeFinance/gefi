# GF-M79 reviewer evaluation kit v1

This is a deterministic, public-synthetic review fixture for the existing `board`, `specialist`, and `supervisory` scenario registers. It reuses the source verification, scenario policy, and citation-draft assembler. The existing draft is structured in all three registers. The register-specific questions probe what a reader should be able to recover from that structure.

The source projection uses frozen comparison records, with new fixture manifests and receipts to exercise the real grounding checks. The artifact labels distinguish the original synthetic run identity from these fixture receipts. The separate comparison used in the mixing control has its own fixture run and receipt. An incomplete run card discloses its status and identity and withholds preliminary values.

The fixture exercises the quantity semantics in [#613](https://github.com/GenerativeFinance/gefi/pull/613) and runs inside one synthetic project scope. The authorized model-to-project binding was tested on its own path in [#702](https://github.com/GenerativeFinance/gefi/pull/702). The review design follows [#739 at `46358e8e`](https://github.com/GenerativeFinance/gefi/blob/46358e8e89291f57df2732025d26c2ea9872d7ad/platform/docs/generative/scenario-narrative-engine-research.md).

## Cases and independent keys

Each register has seven questions across five cases. The [facilitator key](fixtures/gfm79-review-v1.json) provides register-specific prompts and answers derived from the frozen input run values and their documented units. For example, the sign-reversal key uses `−300.25 − 1,200.50 = −1,500.75 EUR`. The attribution key computes `−2.5 − (−1.8 − 0.5 + 0) = −0.2 percentage points`. The answer key also states which inference each source permits.

| Case | What the reviewer should establish | Deterministic control |
| --- | --- | --- |
| R01 | Net income goes from profit to loss. CET1 falls by 2.5 percentage points, or 17.605634% relative to baseline, and breaches a 12% floor. | Independent value/unit/sign checks. The sign reversal and floor breach survive omission from the plan. A quotation asserting real-world causation is refused. |
| R02 | Provisions rise EUR 450 from a EUR 0 baseline. Relative change stays unavailable. | Explicit `zero_baseline` reason, correct positive direction and EUR units. Critical facts survive the narrower plan. |
| R03 | Supplied contributors sum to −2.3 percentage points against a −2.5-point CET1 move. | `attribution_reconciliation_failed` with no draft. |
| R04 | The incomplete scenario cannot support a comparison. A completed result with a matched receipt is required. | `completed_source_evidence_required` and withheld preliminary values. |
| R05 | The alternate scenario's 12.5% belongs to a different comparison. | Both foreign-run substitution and insertion of a foreign fact citation are refused. |

## Deterministic scoring and commands

Each check is scored pass/fail. Fact values, currency, unit and missing reason are matched against the independent key. Separate checks cover direction qualifiers and policy statements, required warning coverage, immutable source linkage and period, correct comparison/register, same-quantity conflict handling, causal refusals and other explicit refusals. Policy statements must keep `conditional_scenario_output`. The raw scorecard also checks that every case has a question and key for the selected register. A missed check makes the deterministic evaluation fail.

The fixture passed **54/54 checks in each register** across 15 case/register combinations. Each register passed 18 value/unit checks, 7 direction checks, 8 warning checks, 8 grounding checks, 4 causal-safety checks, 4 refusal checks and 5 packet-completeness checks. Six combinations produced a citation draft. Nine produced only refusals. The focused scenario, grounding and reviewer suites passed 22 tests. The deterministic report SHA-256 is `bd525af8375e778cf35a199a8e3937b46ceb02d4d340c0de9851c37538a8bc33`.

Run from the repository root with the existing platform dependencies installed.

```sh
pnpm --dir platform/apps/api exec tsx src/generative/scenario-review-evaluation.fixture.ts
pnpm --dir platform/apps/api exec tsx src/generative/scenario-review-evaluation.fixture.ts --reviewer-packet > reviewer-packet.json
pnpm --dir platform/apps/api exec vitest run src/generative/scenario-review-evaluation.test.ts src/generative/scenario.test.ts src/generative/grounding.test.ts
```

The checked-in API suite collects the evaluator as an ordinary test. The packet command omits the answer keys and deterministic scores. It separates the case worksheet (draft or refusal and questions) from the source cards. The current evaluation performs no provider execution or independent human session. Both results remain `not_run`. The registered GF-M79 result remains the existing 25-of-25 synthetic reference checks across six cases and 12 executions.

## Instructions for an independent review session

1. Lock the packet bytes, version and key before distribution. Assign at least two reviewers independent of the draft authors per register, with board reporting, quantitative risk, or supervisory reporting experience as appropriate. Use anonymized IDs and record the assigned register and experience category. Blind candidate identity and rotate case order if a later study compares systems.
2. Send only the `cases` rows for the assigned register and retain the facilitator key and `sourceCards` separately. First ask the reviewer to answer from the supplied draft or refusal. Then provide the corresponding source cards for a second pass. For refusal cases the source cards provide the evidence needed to verify a discrepancy or run state. Collect the initial answer separately from any correction made after source inspection. Ask the reviewer to cite a fact and run for material claims where available.
3. Grade each answer against the corresponding key. Award **2** for all material elements, **1** for a partial answer with no critical error, and **0** for an incorrect or absent answer. Accept equivalent wording and exactly equivalent units, where explicit. Treat a reversed direction, wrong currency or confounding percent with percentage points, omitted critical warning, guessed unavailable value, mixed or preliminary run result, or unsupported causal claim as a critical error. Record the error and score that answer zero. For refusal answers, the reviewer should withhold the output and identify the needed evidence.
4. Two independent graders record item scores and critical error codes before discussing disagreements. Preserve both assessments and any adjudication separately. Report raw comprehension points out of 14 per reviewer and register, exact item agreement across graders, critical error counts by category, time to answer and material corrections after source inspection. Keep these distinct from machine checks. With a small synthetic sample, report counts and denominators and defer inferential claims.
5. Record packet/file SHA-256, case order, anonymized reviewer and grader IDs, register, session date, duration, exact answers, resolved fact/run identifiers, item scores, critical codes, corrections and adjudication. A future provider study also needs the exact provider, model, configuration, and evaluated output artifact. A new empirical population requires prior registration of baseline and thresholds and a separately permitted sample.

## Remaining issue acceptance

Run the independent human review before reporting comprehension by register. Approved provider runs are still needed for register-specific language quality and claim-level output checks. Authorized upstream stress execution, deployed workspace availability, and full language-model version and per-attempt evidence integration remain separate acceptance work. The fixture covers deterministic citation-draft behavior.
