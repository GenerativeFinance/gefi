/** Local help-selection state only, not a model input contract or permission decision. */
export const factorPolicySources = [
  { id: "ranking", label: "Current numerical ranking policy · multifactor-ranking-1.0.0", revision: "d10b11f2f33c22eaadb12027b562d8e110932397", path: "platform/services/quant-engine/gefi_quant/multifactor_ranking.py", sha256: "b793936470d988da2599e5684b6bb72164ed9993dba2416db7b3b47d799da055" },
  { id: "timing", label: "Current offline timing contract · multifactor-walk-forward-1.0.0", revision: "d10b11f2f33c22eaadb12027b562d8e110932397", path: "platform/services/quant-engine/gefi_quant/ranking_walk_forward.py", sha256: "11d3706623d565ca98672f765ba036df05d2db0f680659cce74fff41f57c2809" },
  { id: "study", label: "Registered synthetic normalization and cutoff policy · #801", revision: "d10b11f2f33c22eaadb12027b562d8e110932397", path: "platform/evaluation/protocols/gfm67-ranking-walk-forward-v1.json", sha256: "fca2fefb8b40be9322c6d504d9e81e8bcf8b71c6fd4a96b2a0684898e210920a" },
  { id: "missing", label: "Separate missing-factor policy control · #926", revision: "8b0723004ab03c2ecb9d2e43452bb5b4595997e7", path: "platform/evaluation/fixtures/gfm67-contribution-policy.json", sha256: "ff3e720e38290f125f433953f9bb7d5e873bb9ca8e93ee96b8465a56f8f0b367" },
].map(source => ({ ...source, url: `https://github.com/GenerativeFinance/gefi/blob/${source.revision}/${source.path}` }));

export const normalizationChoices = [
  { id: "global_winsor", label: "Global 10th/90th clipping + population z-score", supported: true,
    explanation: "Clip available observations at type-7 10th/90th percentiles, then use the whole supplied cross-section's population mean and standard deviation." },
  { id: "global_unclipped", label: "Global unclipped population z-score", supported: true,
    explanation: "Use quantiles 0 and 1, so extremes are not clipped, then apply the same population z-score. Outliers can change every name's score." },
  { id: "sector_winsor", label: "Within-sector 10th/90th clipping + population z-score", supported: true,
    explanation: "Clip and standardize separately inside each supplied sector. This does not construct a sector-neutral portfolio." },
  { id: "percentile_rank", label: "Percentile-rank scores · unsupported in 1.0.0", supported: false,
    explanation: "The current producer accepts population_zscore, not percentile-rank score normalization. Ordinal output ranks do not make this transform supported." },
] as const;
export const missingChoices = [
  { id: "renormalize_available_weights", label: "Renormalize available weights", supported: true,
    explanation: "Omit missing factors and rescale available nonnegative weights to sum to one. Exclude a name below minimum coverage or with no positive available weight; missing is not measured zero." },
  { id: "exclude_security", label: "Exclude any security with a missing factor", supported: true,
    explanation: "Exclude a name unless every configured factor is available, including configured zero-weight factors. The accepted implementation normalizes the available population before this security exclusion." },
  { id: "fill_zero", label: "Fill missing observations with zero · unsupported", supported: false,
    explanation: "Zero imputation is not an accepted missingPolicy. A genuinely observed zero is different from an absent, future or stale observation." },
] as const;
export const timingChoices = [
  { id: "explicit_dates", label: "Explicit dated offline periods", supported: true,
    explanation: "Supply strictly increasing rebalance as-of dates. Each forward outcome starts strictly after its own cutoff; the harness flags overlap with the next rebalance. No market calendar or order scheduler is supplied." },
  { id: "same_day_outcome", label: "Outcome starts on its cutoff date · refused", supported: false,
    explanation: "An outcome starting on the as-of date fails OUTCOME_NOT_AFTER_AS_OF. The date-only contract cannot establish an intraday ordering." },
  { id: "automatic_intraday", label: "Automatic intraday rebalance · unavailable", supported: false,
    explanation: "The offline harness does not schedule or execute rebalances and has no intraday publication/receipt or trading-calendar contract." },
] as const;
export type FactorPolicySelection = { normalization: string; missing: string; timing: string };
export const defaultFactorPolicy: FactorPolicySelection = {
  normalization: "global_winsor", missing: "renormalize_available_weights", timing: "explicit_dates",
};
export function factorConfigurationGuidance(selection: FactorPolicySelection) {
  const normalization = normalizationChoices.find(item => item.id === selection.normalization);
  const missing = missingChoices.find(item => item.id === selection.missing);
  const timing = timingChoices.find(item => item.id === selection.timing);
  const reasons = [
    !normalization ? "Unknown normalization choice; no supported default was substituted." : !normalization.supported ? normalization.explanation : null,
    !missing ? "Unknown missing-factor choice; no supported default was substituted." : !missing.supported ? missing.explanation : null,
    !timing ? "Unknown timing choice; no supported default was substituted." : !timing.supported ? timing.explanation : null,
  ].filter((reason): reason is string => reason !== null);
  return { status: reasons.length ? "unsupported_combination" as const : "supported_numerical_options" as const,
    runAvailable: false as const, reasons, explanations: [normalization, missing, timing].flatMap(item => item?.supported ? [item.explanation] : []),
    evidenceNote: reasons.length ? "No published result or production support applies to an unsupported choice. Reset the explanation or select supported numerical options; execution remains unavailable." : selection.missing === "exclude_security"
      ? "Security exclusion is supported by the numerical kernel and #926's separate control. #801's walk-forward used renormalization; its reported results do not evaluate this missing-factor choice."
      : "The three supported normalization variants appear in #801 under renormalization. Its original population, weights, timing and costs stay fixed; selecting help options does not produce a new study result.",
  };
}
