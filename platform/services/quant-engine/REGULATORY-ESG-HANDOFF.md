# GF-M17 and GF-M18 bounded engine slices (Session 03)

Refs #130, #131. These are pure `quant-engine` functions. Each returns
`experimentStatus:not_run` and `assurance:unsupported_complete_workload`.
`requestedAssurance:proof_required` returns `blocked`/`UNSUPPORTED_CAPABILITY`.
Neither generates text or extracts from documents, and neither makes a legal
applicability or sustainability certification claim. The shared #81 contract,
#73 evidence ingestion, #67 tiers and the API/UI are not touched.

## #130 GF-M17 — `regulatory_change` (`regulatory-change-1.0.0`)

- **Snapshot comparison.** The engine compares a source snapshot with its
  predecessor passage by passage. It reports `passage_added`, `passage_removed`
  and `passage_modified` with the exact before/after text and UTF-8 SHA-256.
  Identical text under a new identifier is `passage_renumbered`
  (non-substantive).
- **Dates and status.** Publication, adoption and effective dates and the
  document status (consultation/final/withdrawn/superseded) stay separate. Each
  change is its own event; `effective_date_changed` is critical.
- **Ordering rules.** Publication must not be after retrieval, adoption must not
  precede publication, a consultation has no adoption date, snapshot order is
  checked, and a withdrawn or superseded document cannot move back to
  consultation. The engine records retroactive effective dates and other date
  anomalies as `dateFindings`.
- **Duplicate suppression.** An event key is a domain digest of
  (source, kind, subject, before, after). Keys that were already emitted are
  suppressed, so re-capturing the same content yields no new events or tasks.
- **Review tasks.** Mapped passages become `policy_review`, or
  `monitor_consultation` while the document is still a consultation, with
  `applicability: unconfirmed_human_review_required`. Unmapped changes go to the
  catalogue owner. A withdrawn consultation requires no policy update.
- **Scorer.** `score_change_summary` scores any candidate summariser against
  this reference. It returns change-detection recall, exact-substring citation
  precision, unsupported impact claims and missed effective-date events, as
  exact ratios. Reviewer acceptance by topic still needs reviewer records.

## #131 GF-M18 — `esg_materiality` (`esg-materiality-1.0.0`)

- **Versions and scope.** The taxonomy and framework versions are pinned.
  Applicable topics follow from the industry, and evidence outside the topic
  scope or the reporting boundary is excluded with a reason.
- **Units.** Measurements are checked against the taxonomy's canonical unit,
  using supplied conversion factors only. A unit mismatch is a recorded error,
  and the measurement is excluded.
- **Separate axes.** Financial and impact materiality stay separate. They are
  combined by the framework rule (`either_axis`, `both_axes`, `financial_only`,
  `impact_only`) with three-valued logic.
- **Missing evidence.** A topic with no evidence is `insufficient_evidence` and
  `undetermined`, never immaterial.
- **Reviewer scores.** A score must cite in-scope evidence of the same topic and
  axis. The consensus is the median.
- **Agreement and coverage.** Inter-reviewer agreement is reported as the exact
  share and Cohen's kappa per reviewer pair, alongside source coverage per axis.
- **Flags.** Flags cover cross-source conflicting measurements and claims whose
  direction disagrees with the measured trend. Conflicting endpoint
  measurements make a claim check ambiguous rather than picking a side. Every
  flag is labelled not conclusive.
- **Composite.** An optional weighted composite is reported with its
  rank-change sensitivity to the weights at ±δ, labelled framework-dependent.

## Evidence

- 10 test methods across 2 suites; the full quant-engine suite collects
  408 methods.
- `tests/regulatory-change-observed.json` and
  `tests/esg-materiality-observed.json` hold the actual fixture outputs.

## Not established

No historical paired regulatory sources or expert-annotated reports were used.
There is no preregistered split, baseline or thresholds, no topic F1,
calibration or reviewer acceptance, no text extraction or summary generation,
and no legal applicability or ESG certification. Both experiments stay
`not_run`.
