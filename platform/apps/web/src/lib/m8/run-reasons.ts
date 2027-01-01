/** Why a stored model run gives no complete result, in sentences (#1542). The keys are the reasons that the service stores with the run. */
export const RESULT_REASONS: Readonly<Record<string, string>> = {
  every_round_trip_has_an_old_price: "Every round trip uses at least one price that is older than your limit, so none was judged. The result names the old prices.",
  no_company_could_be_ranked: "No company had what one of the two screens needs, so neither made a ranking. The result names the reason for each company.",
  no_portfolio_was_formed: "No group had names on both sides, so nothing was bought or sold. The result is zero for that reason only.",
  abstained_insufficient_data: "No day of a test period has a signal that can be scored. The result shows the period, without a score.",
  unavailable_no_resolved_bars: "No day of a training period or of a test period has enough days before and after it to say whether it was a turn.",
  no_week_with_enough_coverage: "The sources saw too few ships in every requested week, or their share is not known. The result shows what was seen, without an estimate.",
  no_section_could_be_read: "No section of the filing could be read. The result gives the reason for each section.",
  documents_need_review: "No difference was found, but some texts could not be used. A person must read them first.",
  route_search_stopped_early: "The search stopped at its largest number of routes, so a better route may exist.",
  blocked_unresolved_priorities: "At least one claim has no rank, so nothing is paid out.",
  blocked_unresolved_valuations: "At least one asset or debt has no value, so goodwill cannot be calculated.",
  valuation_time_limit_reached: "The calculation was stopped because it took longer than a run may take. Smaller inputs need less time.",
  valuation_size_limit_reached: "The result was larger than a run may store, so nothing was stored. Smaller inputs give a smaller result.",
  valuation_input_invalid: "The input does not have the form that this version takes, so nothing was calculated.",
  valuation_producer_execution_failed: "The calculation ended with an error, so there is no result.",
  valuation_producer_response_invalid: "The result did not have the form that this version promises, so it was not stored.",
};
