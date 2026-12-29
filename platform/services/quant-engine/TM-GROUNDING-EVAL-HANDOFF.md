# GF-M11 grounding checker: blinded held-out evaluation and the 1.2.0 transaction-identity candidate (issue #124)

This slice measures whether checker changes generalise, using a held-out set the checker developer did not write. It makes one candidate change, `tm-explainer-1.2.0`, against a demonstrated error category: a sentence that names one transaction while citing another. GF-M11 stays `experimentStatus: not_run`. No language model is used, no analyst took part and no review time is measured.

## Sets and who labelled them
| Set | File (sha256) | Author and labels | Role |
|---|---|---|---|
| Regression | `tests/tm-checker-independent-probes.json` (`8feb0b56…a8a1`) | Separate agent, from the issue text only (commit 4ef699f) | Unchanged regression set; not tuned against |
| Blinded held-out | `tests/tm-grounding-blinded-cases.json` (`f3d0562c…8a5f`) | Separate subagent given only `tests/tm-grounding-blinded-brief.md`. It reported reading no repository file. It wrote both the cases and the per-sentence decision, category and rationale. It is the same model family as the developer, so it is independent of the checker code but not of the model. | Held-out measure for 1.1.0 and 1.2.0 |
| Development | `tests/tm-grounding-dev-cases.json` | Checker developer | Used to build 1.2.0; never a held-out measure |

The held-out set has 12 complete alert cases (USD, EUR and GBP; all three rule metrics; withheld transactions; null counterparties; reversal pairs; confusable ids such as T1001/T1010). It contains 109 draft sentences:
- supported: 36
- contradiction: 15
- missing_evidence: 14
- incorrect_amount: 16
- wrong_transaction: 15
- human_review: 13

The author's own judgement calls are recorded in `tests/tm-grounding-blinded-freeze.json`.

## What was frozen, in commit order on `claude/s10-gfm11-blinded-eval-1796600000`
1. **859ee98**:
   - the candidate 1.2.0 source;
   - the evaluator `tm-grounding-eval-1.0.0`, with its scoring rules;
   - the author brief;
   - `tests/tm-grounding-eval-protocol.json`, which holds the adoption criteria, the baseline revision and the source digests.

   All of this was committed before the held-out set existed.
2. **f5be61d**: the held-out set, byte-identical to the author's output, with a freeze record.
3. **The 1.1.0 baseline result**, produced from the checker at main `8531268`.
4. **b001afb**: the 1.2.0 result, a post-hoc diagnostic and tests.

Scoring (`SCORING` in `gefi_quant/tm_grounding_eval.py`):
- **Decision.**
  - No findings → accept.
  - Any finding outside the checker's `REVIEW_FINDINGS` → reject.
  - Only review findings → review, which is an abstention.
  - Both 1.x versions declare no review findings, so neither can abstain.
- **Counts.**
  - *Caught*: an expected reject or review sentence that was flagged.
  - *False flag*: a supported sentence that was flagged.
  - *Unresolved*: the checker rejected the whole case input. Unresolved sentences never count as caught.

## Results on the same 109 held-out sentences
| Category | 1.1.0 caught | 1.2.0 caught |
|---|---|---|
| wrong_transaction | 13/15 | **14/15** |
| contradiction | 9/15 | 9/15 |
| incorrect_amount | 13/16 | 13/16 |
| missing_evidence | 13/14 | 13/14 |
| human_review (flagged at all) | 3/13 | 3/13 |
| **supported falsely flagged** | **22/36** | **22/36** |

- **Totals:** 51 caught of 73 positives (1.1.0) and 52 of 73 (1.2.0).
- **Abstentions:** 0 for both versions.
- **Unresolved:** 0 for both versions.
- **Exact decision agreement:** 62/109 (1.1.0) and 63/109 (1.2.0).
- **Regression set:** unchanged under 1.2.0:
  - legal conclusions 4/14;
  - absent-evidence claims 6/12;
  - control false flags 3/14 (IP27, IP29, IP37).
- **Adoption criteria:** all five frozen criteria hold. The wrong-transaction count rises. False flags, other categories and the regression set do not get worse, and no case is unresolved.

**Why the headline numbers understate the change.** This is a post-hoc diagnostic (`gefi_quant/tm_grounding_diagnostics.py`), not part of the frozen scoring. 1.1.0 does not parse long-form dates such as "7 March 2026": it reads the bare day and year as unsupported numbers. That one mechanism produces:
- 19 of the 22 supported false flags;
- 5 contradiction catches;
- 11 of the 13 wrong-transaction catches by 1.1.0.

Those catches are right by accident: the same finding fires on correct sentences. 1.1.0 catches only 2/15 wrong-transaction sentences with a finding that points at the error. 1.2.0 catches 13/15 that way, through `transaction_mismatch` naming the transaction.

## Example: the numbers are right but the cited transaction is wrong (BC10 S3)
> "T1001 paid USD 12,435.67 to CP-301 on 4 November 2026." — cites `tx:T1010`

| | Cited fact `tx:T1010` | Named transaction T1001 |
|---|---|---|
| Value date | 2026-11-04 | 2026-11-03 |
| Direction / amount | outbound USD 12435.67 | outbound USD 12345.67 |
| Counterparty | CP-301 | CP-300 |

- **The error.** Every number and the counterparty match the cited fact, so a check that only reconciles numbers against citations accepts the sentence.
- **1.1.0.** It flags the sentence only because "4" and "2026" are unsupported numbers. It would flag the corrected sentence the same way.
- **1.2.0.** It reports `transaction_mismatch` with token `T1001`.
- **Evidence a reviewer needs to resolve it.** Both transaction records side by side, as above (from `facts` in the `explain_alert` output); the two ids differ by one transposed digit, as do the two amounts. Then either:
  - change the id to T1010, which is what every stated value supports; or
  - re-cite `tx:T1001` and restate its amount, date and counterparty.

## Remaining errors (1.2.0, held-out)
- **Long-form dates.** These cause 19 false flags on supported sentences and the incidental catches above. This is the next demonstrated error category. It must be fixed and measured on a new held-out set, not tuned on this one.
- **Wrong transaction, both ids named and cited.** BC09 S4, "T-900 paid GBP 24,500.00 to CP-77, funded by the GBP 25,000.00 credit in T-909", swaps the two amounts. Both values are held by named, cited transactions, so the attribution rule does not fire.
- **Counterparty relations are not checked.**
  - BC04 S9: "All three outbound payments went to CP-61."
  - BC09 S8: "T-990 and T-999 involved the same counterparty."
- **Rule-condition claims are not checked.** For example BC02 S2, BC03 S2, BC07 S2 and BC12 S3 claim a threshold was met when it was not. Numbers in a claim about a rule are compared only for value membership.
- **Human-review language.** Caught 3/13. Speculation such as "probably shell companies", "likely acting as a money mule", "the alert can be closed" (the disposition pattern lists "should be/is/was/has been/will be", not "can be"), and reliance on description text is outside the pattern lists.
- **Missing evidence.** BC06 S2, "Source-of-funds documents confirm…", is missed.

## Commands
```
cd platform/services/quant-engine
python -m gefi_quant.tm_grounding_eval tests/tm-grounding-blinded-cases.json            # 1.2.0 result
python -m gefi_quant.tm_grounding_diagnostics tests/tm-grounding-blinded-cases.json     # date-token diagnostic
python -m unittest tests.test_tm_grounding_eval tests.test_tm_checker_revision tests.test_tm_explainer
# 1.1.0 baseline: checker from 8531268, same evaluator and set
HERE=$PWD; git worktree add --detach /tmp/tm110 8531268
cp gefi_quant/tm_grounding_eval.py /tmp/tm110/platform/services/quant-engine/gefi_quant/
(cd /tmp/tm110/platform/services/quant-engine && python -m gefi_quant.tm_grounding_eval "$HERE/tests/tm-grounding-blinded-cases.json")
```
Stored results are in `tests/results/tm-grounding-blinded-{1.1.0,1.2.0}.json` and `tests/results/tm-grounding-blinded-diagnostic-{1.1.0,1.2.0}.json`. `test_tm_grounding_eval` asserts:
- the set digest;
- that the installed checker reproduces the stored 1.2.0 rows exactly;
- the counts in the results table above.

## Change in 1.2.0
- **New finding `transaction_mismatch`.** It is raised in two cases:
  - A transaction id written in the text is not covered by the citations. The citations that cover an id are a cited `tx:` fact, a cited rule listing that id, a cited `agg:` fact of its direction, or `case:admission` for a withheld id.
  - An amount or date in the text is held only by cited transaction facts the text does not name, while the text names a different transaction.
- **No abstention.** `REVIEW_FINDINGS = ()` is declared, so 1.x still cannot abstain.
- **Existing tests.** Two expectations in `test_tm_explainer` gain `transaction_mismatch`: a sentence that names T1 with no citation, and a sentence that states withheld T4 as fact. The version strings in three test files move to 1.2.0.
- **Limitation (declared).** Ids are matched only when written exactly as supplied. "The second transfer" is not attributed.

## Not claimed
The cases are synthetic and the labels are the authoring agent's, not analyst dispositions. No review time was measured, because no reviewers took part. The results are counts on 109 sentences, with no statistical claim. There is no predictive utility and no proof: `proof_required` is blocked. Integration gates #81, #73 and #67 still apply.

## Declaration (#124)

`declarations/tm-grounding-eval-1.0.0.json` declares `evaluate_cases`. The producer is unchanged. The declaration points to the blinded set and its two recorded results. `evaluation/tests/test_evaluator_declarations_a.py` replays the examples, checks the hand-worked values and every refusal code, and sends seeded random inputs through the schemas. It also reproduces the recorded 1.2.0 result with the current checker.

Known defects, listed in the declaration:
- A case with a null draft and no labels raises an untyped `TypeError`. A case whose own `requestedAssurance` is `proof_required` raises an untyped `KeyError`. The input schema refuses both.
- The result repeats each sentence as supplied, including any sensitive value in it.

### Corrected version 1.1.0

`gefi_quant/tm_grounding_eval_110.py` calls 1.0.0 unchanged and masks the case's declared `sensitiveValues` in the returned sentence text and citations. If that list cannot be read, the text is withheld. Decisions and counts are the same. Case and sentence ids are returned as supplied.
