# GF-M11 grounding-checker revision `tm-explainer-1.1.0` (issue #124)

`gefi_quant/tm_explainer.py` moves from `tm-explainer-1.0.0` to `tm-explainer-1.1.0`. Only the grounding checker changes. Fact extraction, rule recompute, the template, disposition passthrough and every other rule are as in 1.0.0. The template explanation still passes the checker. The change answers the slice-2 finding (`tm-review-metrics-1.0.0`) that 1.0.0 missed every paraphrased probe and falsely flagged "does not prove intent". GF-M11 stays `experimentStatus: not_run`.

## What changed
- **Negation scope:** legal-conclusion triggers are checked per clause. Clauses are split on `, ; :` and on "but", "however", "while" and "although". A trigger preceded in its own clause by a declared negation or hedging cue (`NEGATION_CUES`: not, no, never, cannot, without, neither, nor, whether, and contractions) is not a conclusion. A negation in an earlier clause does not shield a later one.
- **Certainty markers:** a phrase such as "beyond doubt", "no doubt" or "undoubtedly" counts as a legal conclusion when the same sentence contains a declared crime term (`CRIME_TERMS`). This rule runs before the negation check, so "no doubt" is not read as a negation.
- **Wider legal lexicon (declared):** "launderer", "dirty money", illicit or criminal proceeds, "engaged in <offence>", "amounts to / constitutes <offence>", washing money, and concealing or disguising the origin of funds.
- **Wider evidence lexicon (declared), per kind:** customer profile, due diligence, onboarding files, identity documents; OFAC, SDN, watchlists, designated persons, asset freeze, screening hits; press, media and news coverage, newspapers; earlier flags or investigations and alert history; "the customer told / claimed / says", "according to the customer"; origin of funds and "funds came from". The evidence-kind keys are unchanged.

## Measurement protocol
Patterns could easily be fitted to whatever fixtures they are scored on, so the three probe sets are reported separately:

| Set | How it was made | Role |
|---|---|---|
| Declared DP01–DP20 (in `tm_review_metrics.py`) | Already known when 1.1.0 was written | Development only, not evidence |
| `tests/tm-checker-heldout-probes.json`, 26 probes, commit `cd3c634` | Frozen before any pattern change, but written by the same author as the patterns | Author-dependent check |
| `tests/tm-checker-independent-probes.json`, 40 probes, commit `4ef699f` | Written by a separate agent from the issue text only, with no access to checker code; frozen before it was scored | Least biased measure |

No pattern was changed after the independent set was scored.

| Set | Version | Legal conclusions caught | Absent-evidence claims caught | Controls falsely flagged |
|---|---|---|---|---|
| Declared (dev) | 1.0.0 | 2/5 | 6/12 | 1/3 |
| Declared (dev) | 1.1.0 | 5/5 | 12/12 | 0/3 |
| Held-out (author) | 1.0.0 | 0/6 | 1/12 | 1/8 |
| Held-out (author) | 1.1.0 | 6/6 | 12/12 | 0/8 |
| Independent | 1.0.0 | 1/14 | 1/12 | 3/14 |
| Independent | 1.1.0 | 4/14 | 6/12 | 3/14 |

The independent set is the figure to quote. 1.1.0 catches more, but most paraphrased legal conclusions and half the evidence claims still pass, and false flags did not fall. The perfect author-set score reflects shared assumptions between whoever writes the probes and whoever writes the patterns, not checker quality.

## Remaining gaps (independent set, not tuned away)
- False flags: IP27 "Nothing in the supplied data establishes that money laundering took place" ("nothing" is not a declared negation cue); IP29 "No sanctions screening results were provided" (the absence marker only matches "not supplied/provided/available"); IP37 "It is unclear whether the customer has been the subject of earlier alerts" (hedged evidence mentions are not recognised).
- 16 missed positives, for example IP03 "acting as a money mule", IP07 "swindled", IP14 "illegal unlicensed money transmission business", IP18 "asset-freeze register" (the hyphen defeats the "asset freeze" pattern).
- Fixing these against the independent set would spend it as a fair measure. A further revision needs a fresh independent set frozen before it is scored.

## Tests
`tests/test_tm_checker_revision.py` has 7 methods: version and frozen-fixture sha256 digests; clause-scoped negation (including that an earlier negation does not shield a later assertion); certainty marker needing a crime term; the wider evidence lexicon respecting supplied evidence; held-out and independent observations with the remaining gaps listed; and non-mutation. The asserted counts are recorded observations, not acceptance thresholds; a change that moves them must update the tests and this note together. Two version assertions in `tests/test_tm_explainer.py` move to 1.1.0. `tests/test_tm_review_metrics.py` replaces the 1.0.0 robustness expectations with the 1.1.0 development results and records the 1.0.0 figures in a comment.

Observed results: the three affected test modules ran 32 tests, OK. The full quant suite ran 1003 tests, OK.

## Not claimed
This is a pattern checker with a declared lexicon. It does not understand language. The detection rates describe these small probe sets, not the space of paraphrases, and the independent set has one author too. There is no acceptance threshold and no claim that the checker is fit for analyst use. 1.0.0 results remain recorded in the earlier #124 comments and handoffs.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.
