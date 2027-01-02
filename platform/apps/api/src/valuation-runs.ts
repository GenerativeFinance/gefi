import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore, Repository, TenantReads } from "@gefi/db";
import { CONTRACT_VERSION } from "@gefi/schemas";
import { authorize, bytesDigest, canonical, Digest, digest, Id, type Scope } from "@gefi/schemas/domain/common";
import { ExperimentPlan, ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, RunManifest, MANIFEST_V2, buildManifestV2, verifyManifest } from "@gefi/schemas/domain/manifests";
import { refusalNote } from "@gefi/schemas/domain/model-contract";
import { ModelVersion, type ModelDefinition } from "@gefi/schemas/domain/models";
import { z } from "zod";
import { snapshotAssumptions } from "./cash-explanations.js";
import type { Principal } from "./authorization.js";
import { bindFinancialSnapshotInput, snapshotAsOf } from "./dataset-rights.js";
import { createDomainAccess, scopedDomainId } from "./domain-access.js";
import { versionActivations } from "./model-activations.js";
import { versionUseStop } from "./model-use.js";
import { resolveProjectGrants } from "./project-admission.js";
import { fundCashObservations } from "./fund-cash-contract.js";
import { checkLeaseBuyOutput } from "./lease-buy-candidate.js";
import { admitNewRunManifest, requireDataBinding } from "./run-input-origin.js";
import { supportsValuationVersion, valuationArtifactBytes, type ValuationProducers } from "./valuation-producer.js";

export const valuationExecution = "catalogue_valuation_v1";
export const ValuationRequest = z.object({
  datasetSnapshotId: Id.optional(),
  modelId: z.uuid(), modelVersion: z.number().int().positive().safe(),
  input: z.record(z.string(), z.json()), proofRequired: z.boolean(), scenarioId: z.uuid().optional(),
}).strict();
const moneyContext = z.object({ currency: z.string(), minorDigits: z.number() });
const outputIdentity = moneyContext.extend({ modelVersion: z.string(),
  // Recapitalization reports an unfunded refinancing or debt schedule as a blocked outcome, not an error.
  // Spin-off and carve-out report funding, unmapped-ledger and open-diligence outcomes the same way.
  computationStatus: z.enum(["computed", "blocked_unresolved_priorities", "blocked_insufficient_refinancing", "blocked_debt_funding",
    "blocked_funding", "blocked_unmapped_ledger", "computed_with_diligence_gaps",
    // Growth equity without enough new cash, and project finance after a missed payment whose terms are not given.
    "blocked_issuer_funding", "blocked_default_terms_required",
    // Infrastructure debt left at handback, and an acquisition whose sources do not cover it. A covered one is "funded_scenario".
    "blocked_terminal_debt", "funded_scenario", "unfunded_scenario",
    // A purchase price allocation is provisional until its supplied values are reviewed. Without all of them, or with a
    // bargain amount, it stops for a person. A treasury plan that breaks its own limits is infeasible.
    "computed_provisional", "bargain_review_required", "blocked_unresolved_valuations", "infeasible_scenario_constraints",
    // A deal whose price allocation still needs a person, or whose funding does not cover it, and a buyout without entry funding.
    "blocked_purchase_accounting_review", "blocked_insufficient_funding", "blocked_entry_funding",
    // Option prices of which some, or none, have a volatility that fits. The result says why for each.
    "computed_with_exclusions", "unavailable_no_identifiable_quotes"]) });
const runwayIdentity = z.object({
  model: z.literal("GF-M38"),
  modelVersion: z.string(),
  projection: moneyContext,
  experimentStatus: z.literal("not_run"),
  alertDeliveryStatus: z.literal("not_measured"),
  assurance: z.literal("unsupported_complete_workload"),
});
const versionIdentity = moneyContext.extend({ modelVersion: z.string() });
const vcOutput = z.discriminatedUnion("computationStatus", [
  z.object({ computationStatus: z.literal("computed"), feasibility: z.enum(["feasible", "infeasible_ownership_above_one"]) }),
  z.object({ computationStatus: z.literal("undefined"), reason: z.enum(["no_exit_equity", "full_future_dilution"]) }),
]);

// GF-M31 projects startup statements; it reports no computation status and must never read as GF-M38 runway.
const startupIdentity = moneyContext.extend({
  model: z.literal("GF-M31"),
  modelVersion: z.string(),
  scenarioId: z.string(),
  experimentStatus: z.literal("not_run"),
  assurance: z.literal("unsupported_complete_workload"),
});

// GF-M48 stops at the first missed mandatory payment and says which terms it would need to go on.
const debtOutput = z.discriminatedUnion("computationStatus", [
  z.object({ computationStatus: z.literal("computed"), fundingStatus: z.enum(["covered", "shortfall"]) }),
  z.object({ computationStatus: z.literal("blocked"), fundingStatus: z.literal("shortfall"), reason: z.literal("DEFAULT_OR_ARREARS_TERMS_REQUIRED") }),
]);

// GF-M30 reports a status for each indicative price, and none for the offering.
const ipoOutput = z.object({ model: z.literal("GF-M30"),
  priceSensitivity: z.array(z.object({ computationStatus: z.enum(["computed", "blocked_fee_funding"]) })).min(1) });

// GF-M49 names the currency in each period, and none for the whole forecast.
const workingCapitalOutput = z.object({ model: z.literal("GF-M49"), modelVersion: z.string(),
  periods: z.array(moneyContext.extend({ modelVersion: z.string(), startDate: z.string(), endExclusive: z.string() })).min(1) });
const workingCapitalInput = z.object({ periods: z.array(z.object({ startDate: z.string(), endExclusive: z.string() })) });
// GF-M83, GF-M89 and GF-M90 answer an input that asks for a proof with this result, which names no currency.
const proofRefusal = z.object({ modelVersion: z.string(), computationStatus: z.literal("blocked"), code: z.literal("UNSUPPORTED_CAPABILITY") });

// GF-M02 and GF-M70 give one weight for each supplied asset, in the same order, or no weights and a reason.
const portfolioOutput = moneyContext.extend({ model: z.enum(["GF-M02", "GF-M70"]), modelVersion: z.string(), period: z.record(z.string(), z.json()),
  weights: z.array(z.looseObject({ assetId: z.string() })).nullable(),
  computationStatus: z.enum(["optimal", "infeasible", "computed_provisional", "infeasible_exact_risk_budgets_under_limits", "infeasible_target_volatility_leverage",
    "unavailable_zero_target_risk_budget", "unavailable_original_zero_risk", "unavailable_zero_risk", "unavailable_singular_covariance", "solver_failed"]) });
const portfolioInput = moneyContext.extend({ period: z.json(), assetIds: z.array(z.string()) });

// GF-M07 names each day it played and each asset it was given. It stops on the day of the first payment that cannot be met.
const liquidityOutput = moneyContext.extend({ model: z.literal("GF-M07"), modelVersion: z.string(), scenario: z.json(), settlementOrder: z.string(),
  daysCovered: z.number(), periods: z.array(z.looseObject({ date: z.string() })).min(1), collateral: z.unknown(),
  computationStatus: z.enum(["computed_provisional", "truncated_first_unmet_obligation"]), firstUnmetObligation: z.looseObject({ date: z.string() }).nullable() });

// GF-M61 and GF-M65 return the input they used, and no currency exponent or no currency at all.
const tradingOutput = z.object({ modelVersion: z.string(), input: z.record(z.string(), z.json()),
  permittedUse: z.enum(["research_signal_only_no_execution", "research_simulation_only"]) }).and(z.union([
  z.object({ model: z.literal("GF-M61"), signalStatus: z.enum(["computed_provisional", "suspended"]) }),
  z.object({ model: z.literal("GF-M65"), computationStatus: z.literal("computed_provisional"), executionStatus: z.literal("simulated_no_orders_transmitted") })]));

// GF-M77 lists the figures that a credit memo may cite. It writes no memo and judges no credit.
const memoPeriod = z.looseObject({ start: z.string(), end: z.string() });
const memoRequest = z.looseObject({ currency: z.string(), minorDigits: z.number(), reportingPeriod: memoPeriod, identities: z.array(z.looseObject({ id: z.string() })), covenants: z.array(z.looseObject({ id: z.string(), threshold: z.string() })),
  documents: z.array(z.looseObject({ id: z.string(), period: memoPeriod, lines: z.array(z.looseObject({ metric: z.string() })) })) });
const memoFacts = z.looseObject({ model: z.literal("GF-M77"), modelVersion: z.string(), computationStatus: z.literal("computed"), currency: z.string(), minorDigits: z.number(), judgment: z.literal("professional_review_required"),
  reconciliationStatus: z.enum(["engine_reconciled", "failed", "unavailable"]), identities: z.array(z.looseObject({ id: z.string() })), suppliedCovenantDefinitions: z.array(z.unknown()),
  covenants: z.array(z.looseObject({ id: z.string(), status: z.enum(["passed", "breached", "undetermined"]), headroom: z.object({ numerator: z.string(), denominator: z.string() }).optional() })),
  groundingPayload: z.looseObject({ period: memoPeriod, facts: z.array(z.looseObject({ id: z.string(), value: z.string().nullable(), basis: z.string() })) }) });
// GF-M24 adds the managers of the company to the buyout of GF-M23. The dates of their awards decide what they have earned at the exit.
const buyoutRequest = z.looseObject({ incentivePoolPpm: z.number(), incentiveHurdleMinor: z.string(), vestingSchedule: z.array(z.looseObject({ vestDate: z.string(), awardPpm: z.number() })),
  transaction: z.looseObject({ exitPeriodCount: z.number(), debt: z.looseObject({ ...moneyContext.shape, periods: z.array(z.looseObject({ endExclusive: z.string() })) }) }) });
const buyoutResult = z.looseObject({ ...moneyContext.shape, model: z.literal("GF-M24"), modelVersion: z.string(), computationStatus: z.enum(["computed", "blocked_entry_funding", "blocked_debt_funding"]),
  incentivePoolPpm: z.number(), incentiveHurdleMinor: z.string(), vestedPpm: z.number(), vestingAsOfDate: z.string(), vestingSchedule: z.array(z.unknown()),
  lbo: z.looseObject({ equityProceedsMinor: z.string().nullable() }), stakeholderPayouts: z.object({ sponsor: z.string(), managementCommon: z.string(), managementIncentive: z.string() }).nullable() });
// GF-M66 replays the messages of one order book. Times are text, because JSON numbers lose digits above 2^53.
const clockText = z.string().regex(/^(0|[1-9][0-9]{0,18})$/);
const bookRequest = z.looseObject({ venueId: z.string(), clockSource: z.string(), dataCoverageEndNs: clockText, labelHorizonNs: clockText, observationDelaysNs: z.array(clockText), sampleTimesNs: z.array(clockText) });
const bookSignals = z.looseObject({ model: z.literal("GF-M66"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), venueId: z.string(), clockSource: z.string(), dataCoverageEndNs: clockText, input: z.unknown(),
  signalByDelay: z.array(z.looseObject({ observationDelayNs: clockText, emittedCount: z.number(), labelledCount: z.number(), meanSquaredError: z.unknown(),
    samples: z.array(z.looseObject({ sampleTimeNs: clockText, status: z.string(), label: z.unknown().optional() })) })) });
// GF-M17 compares two versions of a document. A person confirms that a rule applies, so the result may not say that it does.
const ruleDocument = z.looseObject({ documentVersion: z.string(), status: z.string(), publicationDate: z.string().nullable(), adoptionDate: z.string().nullable(), effectiveDate: z.string().nullable(),
  passages: z.array(z.object({ id: z.string(), text: z.string() })) });
const ruleRequest = z.looseObject({ sourceId: z.string(), jurisdiction: z.string(), asOfDate: z.string(), predecessor: ruleDocument.nullable(), current: ruleDocument, emittedEventKeys: z.array(z.string()),
  obligationCatalogue: z.object({ version: z.string(), entries: z.array(z.object({ obligationId: z.string(), passageId: z.string(), policyId: z.string(), policyOwner: z.string() })) }) });
const ruleTask = z.looseObject({ eventKey: z.string(), assignee: z.string(), obligationId: z.string().optional(), policyId: z.string().optional(), applicability: z.enum(["unconfirmed_human_review_required", "unassessed"]) });
const ruleChanges = z.looseObject({ model: z.literal("GF-M17"), modelVersion: z.string(), computationStatus: z.literal("computed"), legalApplicability: z.literal("human_confirmation_required"), summaryText: z.literal("not_generated"),
  sourceId: z.string(), jurisdiction: z.string(), documentVersion: z.string(), status: z.string(), dates: z.unknown(), daysUntilEffective: z.number().nullable(), comparison: z.string(), obligationCatalogueVersion: z.string(),
  events: z.array(z.looseObject({ eventKey: z.string(), kind: z.string(), passageId: z.string().optional(), previousPassageId: z.string().optional(), beforeText: z.string().optional(), afterText: z.string().optional() })),
  suppressedDuplicateEventKeys: z.array(z.string()), reviewTasks: z.array(ruleTask), passagesWithoutObligation: z.array(z.string()), obligationsWithoutPassage: z.array(z.looseObject({ passageId: z.string() })) });
// GF-M88 draws random paths of made-up indices. The levels are binary numbers, and no amount of money occurs.
const randomLevel = z.number().positive(), randomSpread = z.number().nonnegative().nullable();
const randomPathRequest = z.looseObject({ rng: z.string(), seed: z.string(), stream: z.string(), startDate: z.string(), stepDays: z.number(), steps: z.number(), paths: z.number(), samplePaths: z.number(),
  driftConvention: z.enum(["arithmetic_sde_drift", "log_return_mean"]), states: z.array(z.object({ id: z.string(), initialLevel: randomLevel, annualDriftPpm: z.number(), annualVolatilityPpm: z.number() })) });
const randomPaths = z.looseObject({ model: z.literal("GF-M88"), modelVersion: z.string(), computationStatus: z.literal("computed"), calibrationStatus: z.literal("not_calibrated"), trainedGenerativeModel: z.literal(false), failedSampleCount: z.literal(0),
  rng: z.string(), seed: z.string(), stream: z.string(), startDate: z.string(), endDate: z.string(), paths: z.number(), steps: z.number(), driftConvention: z.string(),
  terminal: z.array(z.looseObject({ id: z.string(), terminalMean: randomLevel, terminalSampleVariance: randomSpread, meanStandardError: randomSpread, analyticMean: randomLevel, meanErrorFromDeclaredProcess: z.number(),
    quantiles: z.array(z.object({ probability: z.number(), level: randomLevel, standardError: randomSpread })).length(5) })),
  meanPath: z.array(z.array(randomLevel)).min(1), samplePaths: z.array(z.object({ pathIndex: z.number(), levels: z.array(z.array(randomLevel)) })) });
// GF-M92 projects supplied claims. Nothing in it is an opinion of an actuary, and the amounts have no range.
const claimsBalances = z.array(z.string().nullable()), claimsRatio = z.object({ numerator: z.string(), denominator: z.string() });
const claimsTriangle = moneyContext.extend({ valuationDate: z.string(), basis: z.enum(["paid", "incurred"]), method: z.enum(["chain_ladder", "bornhuetter_ferguson"]), representation: z.string(),
  accidentYears: z.array(z.number()), developmentMonths: z.array(z.number()), paidToDateMinor: claimsBalances, reportedToDateMinor: claimsBalances, aPrioriUltimateMinor: claimsBalances,
  tail: z.unknown(), overrides: z.unknown(), recoveries: z.unknown() });
const claimsYear = { accidentYear: z.number(), latestDevelopmentMonth: z.number().nullable(), aPrioriUltimateMinor: z.string().nullable() };
const claimsReserves = moneyContext.extend({ model: z.literal("GF-M92"), modelVersion: z.string(), computationStatus: z.string(), valuationDate: z.string(), basis: z.string(), method: z.string(), representation: z.string(),
  tail: z.unknown(), overrides: z.unknown(), recoveries: z.unknown(), intervalCoverage: z.literal("not_run"),
  factors: z.array(z.looseObject({ fromMonth: z.number(), status: z.string(), pairedAccidentYears: z.array(z.number()) })),
  cohorts: z.array(z.discriminatedUnion("status", [
    z.looseObject({ ...claimsYear, status: z.literal("computed_provisional"), paidToDateMinor: z.string(), reportedToDateMinor: z.string(), ultimateMinor: z.string(), outstandingMinor: z.string(), ibnrMinor: z.string(), caseReserveMinor: z.string(),
      developmentToUltimate: claimsRatio, rawUltimateMinor: claimsRatio }),
    z.looseObject({ ...claimsYear, status: z.enum(["unavailable_no_observed_maturity", "unavailable_incremental_gap", "unavailable_paid_or_reported_balance", "unavailable_tail_assumption", "unavailable_development_factor", "unavailable_prior_or_bf_cdf_below_one"]),
      paidToDateMinor: z.string().nullable(), reportedToDateMinor: z.string().nullable(), ultimateMinor: z.null(), outstandingMinor: z.null(), ibnrMinor: z.null() })])),
  totals: z.object({ ultimateMinor: z.string(), paidToDateMinor: z.string(), reportedToDateMinor: z.string(), outstandingMinor: z.string(), ibnrMinor: z.string(), caseReserveMinor: z.string(), bridgeResidualMinor: z.literal("0") }).nullable(),
  cohortsBehindValuationDate: z.array(z.unknown()), factorsFromOneYear: z.array(z.number()) });
// GF-M63 compares two supplied contract prices. An old price is used and marked, as the owner decided, and a result is no forecast.
const pricedLegs = <T extends z.ZodType>(leg: T) => z.looseObject({ near: leg, far: leg });
const calendarRequest = z.looseObject({ contractType: z.string(), currency: z.string(), valuationDate: z.string(), maxPriceAgeDays: z.number(), priceDates: pricedLegs(z.string()),
  near: z.looseObject({ quantity: z.number() }), far: z.looseObject({ quantity: z.number() }) });
const calendarResult = z.looseObject({ model: z.literal("GF-M63"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), contractType: z.string(), currency: z.string(),
  contracts: pricedLegs(z.number()), warnings: z.array(z.string()), varianceOrder: z.looseObject({ status: z.string() }),
  priceFreshness: z.looseObject({ status: z.string(), maxPriceAgeDays: z.number(), legs: pricedLegs(z.looseObject({ status: z.string(), priceDate: z.string(), ageDays: z.number() })) }) });
// GF-M62 follows money through three supplied currency quotes. It sends no order, and a gain that rounded prices could explain is no gain.
const exactNumber = z.looseObject({ exact: z.object({ numerator: z.string(), denominator: z.string() }) });
const roundTripRequest = z.looseObject({ startCurrency: z.string(), minNetBps: z.string(), quotes: z.array(z.looseObject({ id: z.string() })) });
const roundTrips = z.looseObject({ model: z.literal("GF-M62"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), executionStatus: z.string(), startCurrency: z.string(),
  cycles: z.array(z.looseObject({ path: z.array(z.string()).length(4), status: z.enum(["opportunity", "no_opportunity", "rejected_stale_quote", "rejected_within_rounding"]),
    legs: z.array(z.looseObject({ quoteId: z.string() })).length(3), staleQuoteIds: z.array(z.string()), netBps: exactNumber, leastFavourableNetBps: exactNumber })).min(1),
  opportunityCount: z.number(), staleRejectionCount: z.number(), roundingRejectionCount: z.number() });
// GF-M69 screens supplied companies by value and by movement. Neither screen says what a company will earn.
const companyScreenRequest = z.looseObject({ asOf: z.string(), currency: z.string(), securities: z.array(z.looseObject({ id: z.string(), filings: z.array(z.looseObject({ publishedOn: z.string(), periodEnd: z.string() })) })) });
const screenSummary = z.looseObject({ eligible: z.number(), wanted: z.number(), selected: z.number(), excluded: z.number() });
const companyScreen = z.looseObject({ model: z.literal("GF-M69"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), asOf: z.string(), currency: z.string(),
  screens: z.strictObject({ value: screenSummary, lowVolatility: screenSummary }), staleSecurities: z.array(z.string()),
  securities: z.array(z.looseObject({ id: z.string(), filing: z.looseObject({ publishedOn: z.string(), periodEnd: z.string() }).nullable(), bookToPrice: z.looseObject({ numerator: z.string(), denominator: z.string() }).nullable(),
    screenVolatility: z.looseObject({ decimal: z.string() }).nullable(), priceFreshness: z.looseObject({ status: z.string() }), valueStatus: z.string(), lowVolStatus: z.string(),
    valueRank: z.number().nullable(), valueSelected: z.boolean(), lowVolRank: z.number().nullable(), lowVolSelected: z.boolean(), agreement: z.string() })).min(1) });
// GF-M67 ranks supplied companies by supplied figures. A place is no probability, and the comparison with later returns covers one date.
const companyRankingRequest = z.looseObject({ asOfDate: z.string(), universe: z.array(z.looseObject({ id: z.string() })), observations: z.array(z.looseObject({ securityId: z.string(), factor: z.string(), publishedDate: z.string(), sourceId: z.string() })),
  evaluation: z.looseObject({ forwardReturns: z.record(z.string(), z.string()), buckets: z.number() }).nullable() });
const companyRanking = z.looseObject({ model: z.literal("GF-M67"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), probabilityInterpretation: z.literal("none"), permittedUse: z.literal("research_screen_only"),
  asOfDate: z.string(), rankedOrder: z.array(z.string()), excluded: z.array(z.looseObject({ id: z.string(), reason: z.string() })), coverage: z.looseObject({ ranked: z.number() }),
  ranking: z.array(z.looseObject({ id: z.string(), rank: z.number(), score: z.string(), contributions: z.record(z.string(), z.string()), sources: z.record(z.string(), z.string()) })).min(2),
  evaluation: z.looseObject({ outcomeCoverage: z.number(), withoutOutcome: z.array(z.string()), quantiles: z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("withheld_equal_scores_across_buckets") }), z.looseObject({ status: z.literal("computed"), bucketSizes: z.array(z.number()) })]) }).nullable() });
// GF-M52 follows a paper portfolio on supplied returns. It buys names behind their group, sells names ahead of it, and sends no order.
const reversalRule = z.object({ lookbackDates: z.number(), holdingDates: z.number() });
const groupReversalRequest = z.looseObject({ panel: z.array(z.object({ date: z.string(), assets: z.array(z.looseObject({ id: z.string(), status: z.string(), borrowable: z.boolean() })) })).min(3),
  lookbackDates: z.number(), holdingDates: z.number(), signalToTradeLagDates: z.number(), halfLife: z.looseObject({}).nullable(),
  walkForward: z.object({ candidates: z.array(reversalRule), folds: z.array(z.object({ id: z.string(), trainEndIndex: z.number(), testEndIndex: z.number() })) }).nullable() });
const groupReversal = z.looseObject({ model: z.literal("GF-M52"), modelVersion: z.string(), computationStatus: z.literal("computed"), output: z.literal("research_simulation_no_orders"),
  rebalances: z.array(z.looseObject({ formationDate: z.string(), tradeDate: z.string(), weights: z.record(z.string(), z.string()) })),
  dated: z.array(z.looseObject({ date: z.string(), netReturn: z.string(), researchEquity: z.string(), notTraded: z.array(z.string()), notBorrowable: z.array(z.string()) })).min(1),
  strategy: z.looseObject({ netReturn: z.string() }), halfLife: z.looseObject({ status: z.string() }),
  walkForward: z.looseObject({ status: z.string(), folds: z.array(z.looseObject({ id: z.string(), selected: reversalRule, trainEnd: z.string(), testEnd: z.string() })).optional() }) });
// GF-M54 checks supplied signals against turning points in supplied prices. It predicts nothing, and a result needs training days that share nothing with a test day.
const turningPeriod = { id: z.string(), role: z.enum(["train", "test"]), start: z.number(), end: z.number() };
const turningSignalsRequest = z.looseObject({ prices: z.array(z.string()), event: z.object({ minimumMove: z.string(), priorBars: z.number(), horizonBars: z.number() }), partitions: z.array(z.object(turningPeriod)),
  signals: z.array(z.object({ direction: z.string(), probability: z.string() }).nullable()), evaluation: z.looseObject({ threshold: z.string(), matchToleranceBars: z.number() }) });
const turningCommon = { model: z.literal("GF-M54"), modelVersion: z.string(), eventDefinition: z.looseObject({ minimumMove: z.number(), priorBars: z.number(), horizonBars: z.number() }),
  separation: z.looseObject({ overlappingTargetWindows: z.literal(0), labelFeatureSeparation: z.literal("passed") }),
  resolvedWindow: z.looseObject({ firstBar: z.number(), lastBar: z.number(), unresolvedBarsByPartition: z.record(z.string(), z.number()) }) };
const turningSignals = z.discriminatedUnion("computationStatus", [
  z.looseObject({ ...turningCommon, computationStatus: z.enum(["abstained_insufficient_data", "unavailable_no_resolved_bars"]), evaluation: z.null() }),
  z.looseObject({ ...turningCommon, computationStatus: z.literal("computed_provisional"), scoredBars: z.number().min(1), abstainedBars: z.number(),
    labels: z.array(z.looseObject({ bar: z.number(), direction: z.string(), confirmationBar: z.number() })), partitions: z.array(z.looseObject({ ...turningPeriod, usableBars: z.number() })),
    evaluation: z.looseObject({ overall: z.looseObject({ signals: z.number(), turningPoints: z.number(), missedReversals: z.number(), completeTrades: z.number(), incompleteTrades: z.number() }),
      trades: z.array(z.looseObject({ signalBar: z.number(), direction: z.string(), status: z.enum(["complete", "incomplete_beyond_series"]) })), calibration: z.array(z.looseObject({ count: z.number() })),
      leadLag: z.looseObject({ values: z.array(z.number()) }) }) }),
]);
// GF-M05 adds up ship records by week. It adds nothing for ships that were not seen, and gives no price.
const weeklyFlowsRequest = z.looseObject({ asOf: z.string(), canonicalUnits: z.record(z.string(), z.string()), weeks: z.array(z.string()), corridors: z.array(z.looseObject({ id: z.string() })),
  observations: z.array(z.looseObject({ recordId: z.string(), receivedAt: z.string() })) });
const weeklyFlows = z.looseObject({ model: z.literal("GF-M05"), modelVersion: z.string(), computationStatus: z.literal("completed"), asOf: z.string(), priceImpact: z.looseObject({ status: z.literal("unavailable") }),
  cells: z.array(z.looseObject({ corridorId: z.string(), week: z.string(), cargoClass: z.string(), unit: z.string(), coverageFlag: z.enum(["sufficient", "insufficient_coverage", "coverage_unavailable"]),
    observedQuantity: z.string(), estimate: z.string().nullable(), interval: z.looseObject({}).nullable() })),
  voyages: z.array(z.looseObject({ voyageId: z.string(), mergedRecordIds: z.array(z.string()) })),
  counts: z.object({ notYetReceived: z.number(), supersededRevisions: z.number(), provisionalArrival: z.number(), unmappedLane: z.number(), mergedDuplicates: z.number() }) });
// GF-M03 counts the words of a supplied list in filing texts. It gives no probability and no forecast.
const filingWordsRequest = z.looseObject({ filing: z.looseObject({ issuerId: z.string(), publishedAt: z.string(), sections: z.array(z.looseObject({ id: z.string(), text: z.string() })) }),
  lexicon: z.looseObject({ id: z.string(), version: z.string() }), previousFilings: z.array(z.looseObject({ id: z.string(), issuerId: z.string(), version: z.number(), publishedAt: z.string() })) });
const filingWordsPlace = z.looseObject({ start: z.number(), end: z.number(), quote: z.string() });
const filingWords = z.looseObject({ model: z.literal("GF-M03"), modelVersion: z.string(), computationStatus: z.literal("completed"), measurementStatus: z.enum(["measured", "abstained"]), classProbabilities: z.null(),
  filing: z.looseObject({}), lexicon: z.looseObject({ id: z.string(), version: z.string() }), sections: z.array(z.looseObject({ sectionId: z.string(), status: z.enum(["measured", "abstained"]) })),
  spans: z.array(filingWordsPlace.extend({ sectionId: z.string(), evidence: z.array(filingWordsPlace) })), previousComparison: z.looseObject({ filingId: z.string(), version: z.number() }).nullable(),
  previousExcluded: z.looseObject({ futureOrSimultaneous: z.number(), otherIssuer: z.number() }) });
// GF-M13 compares document texts for a person. It never approves an export and makes no statement about compliance.
const tradeComparisonRequest = z.looseObject({ bundleId: z.string(), informationCutoff: z.string(), ruleSet: z.looseObject({ ruleSetId: z.string(), version: z.string(), checks: z.array(z.looseObject({ ruleId: z.string() })) }),
  documents: z.array(z.looseObject({ documentId: z.string(), receivedDate: z.string() })) });
const tradeComparison = z.looseObject({ model: z.literal("GF-M13"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), exportStatus: z.literal("requires_reviewer_approval"),
  complianceDetermination: z.literal("not_made_rule_ids_are_declared_configuration"), bundleId: z.string(), informationCutoff: z.string(), ruleSet: z.looseObject({ ruleSetId: z.string(), version: z.string() }), bundleStatus: z.string(),
  documents: z.array(z.looseObject({ documentId: z.string() })), missingDocuments: z.array(z.string()), fields: z.array(z.looseObject({ documentId: z.string() })),
  checks: z.array(z.looseObject({ ruleId: z.string(), status: z.enum(["consistent", "discrepancy", "review_required"]), reasons: z.array(z.string()) })), discrepancies: z.array(z.unknown()), reviewQueue: z.array(z.unknown()) });
// GF-M09 scores vendors for a person. Without a current list of incidents there is no incident score, and a large change is not published.
const vendorRiskRequest = z.looseObject({ asOf: z.string(), currency: z.string(), minorDigits: z.number(), ruleSet: z.looseObject({ version: z.string() }),
  vendors: z.array(z.looseObject({ id: z.string(), approvalStatus: z.string() })), incidentCoverage: z.array(z.looseObject({ vendorId: z.string() })) });
const exactShare = z.strictObject({ numerator: z.string().regex(/^[0-9]+$/), denominator: z.string().regex(/^[1-9][0-9]*$/) });
const atMost = (a: z.infer<typeof exactShare>, b: z.infer<typeof exactShare>) => BigInt(a.numerator) * BigInt(b.denominator) <= BigInt(b.numerator) * BigInt(a.denominator);
// GF-M18 puts the supplied scores of reviewers together. It judges no topic itself, and a topic without evidence stays open.
const topicAxis = z.enum(["financial", "impact"]), topicText = z.object({ id: z.string(), version: z.string() });
const topicRequest = z.looseObject({ taxonomy: z.looseObject({ ...topicText.shape, topics: z.array(z.object({ id: z.string(), industries: z.array(z.string()) })) }),
  framework: z.looseObject({ ...topicText.shape, combination: z.string(), scaleMax: z.number(), materialityThreshold: z.number(), weights: z.unknown() }), boundary: z.looseObject({ industry: z.string() }),
  evidence: z.array(z.looseObject({ id: z.string(), topic: z.string(), axis: topicAxis })) });
const topicSide = z.looseObject({ status: z.enum(["assessed", "awaiting_review", "insufficient_evidence"]), material: z.boolean().nullable(), evidenceIds: z.array(z.string()) });
const topicResult = z.looseObject({ model: z.literal("GF-M18"), modelVersion: z.string(), computationStatus: z.literal("computed"), certification: z.literal("not_established"), taxonomy: z.unknown(), framework: z.unknown(), boundary: z.unknown(),
  applicableTopics: z.array(z.string()), excludedEvidence: z.array(z.looseObject({ evidenceId: z.string() })),
  topics: z.array(z.object({ topic: z.string(), financial: topicSide, impact: topicSide, material: z.boolean().nullable(), determination: z.string() })),
  compositeScore: z.looseObject({ scores: z.record(z.string(), exactShare), ranks: z.record(z.string(), z.number()) }).nullable() });
const vendorRisk = z.looseObject({ model: z.literal("GF-M09"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), asOf: z.string(), currency: z.string(), minorDigits: z.number(), ruleVersion: z.string(),
  assuranceStatements: z.string().startsWith("none_generated"), excludedNotApprovedVendors: z.array(z.string()), reviewQueue: z.array(z.string()), materialChangeCases: z.array(z.looseObject({ vendorId: z.string() })),
  vendors: z.array(z.looseObject({ vendorId: z.string(), actions: z.array(z.string()), caseOpened: z.boolean(), incidentCoverage: z.looseObject({ status: z.string() }),
    components: z.looseObject({ operational: z.looseObject({ score: exactShare.nullable() }) }), compositeBounds: z.looseObject({ lower: exactShare, upper: exactShare }),
    compositeScore: exactShare.nullable(), publishedScore: exactShare.nullable(), priorScore: exactShare.nullable() })) });
// GF-M14 recommends a route for a person. It may never say that a payment was started, and it may use only steps that are open and allowed.
const paymentRequest = z.looseObject({ objective: z.string(), search: z.looseObject({ maxHops: z.number(), maxPaths: z.number() }),
  payment: z.looseObject({ paymentId: z.string(), sourceCurrency: z.string(), destinationCurrency: z.string(), amountMinor: z.string(), requestTime: z.string(), deadline: z.string().nullable() }),
  hops: z.array(z.looseObject({ hopId: z.string(), available: z.boolean(), complianceEligible: z.boolean(), sanctionsCleared: z.boolean() })) });
const paymentRoute = z.looseObject({ model: z.literal("GF-M14"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), paymentInitiation: z.literal("not_supported_recommendation_only"),
  paymentId: z.string(), objective: z.string(), sourceCurrency: z.string(), destinationCurrency: z.string(), amountMinor: z.string(), requestTime: z.string(), deadline: z.string().nullable(),
  search: z.looseObject({ maxHops: z.number(), maxPaths: z.number(), candidatesEvaluated: z.number(), searchExhaustive: z.boolean() }), result: z.enum(["route_recommended", "no_feasible_route"]), recommendedRoute: z.unknown(),
  feasibleRoutes: z.array(z.looseObject({ rank: z.number(), landedAmountMinor: z.string(), hops: z.array(z.looseObject({ hopId: z.string(), amountOutMinor: z.string() })) })), rejectedRoutes: z.array(z.unknown()) });
// GF-M55 answers every signal of the request and may use only numbers of that day or earlier.
const macroInput = z.looseObject({ series: z.array(z.looseObject({ id: z.string() })), assets: z.array(z.looseObject({ id: z.string() })), policy: z.looseObject({ tradeLagDays: z.number() }),
  events: z.array(z.looseObject({ id: z.string(), signalOn: z.string(), tradeOn: z.string() })) });
const macroOutput = z.looseObject({ model: z.literal("GF-M55"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), permittedUse: z.literal("research_replay_only_not_investment_advice"), tradeLagDays: z.number(),
  events: z.array(z.looseObject({ id: z.string(), signalOn: z.string(), tradeOn: z.string(), positions: z.record(z.string(), z.number()),
    inputsUsed: z.array(z.looseObject({ series: z.string(), firstPublishedOn: z.string(), latestVintageOn: z.string() })) })), summary: z.looseObject({ events: z.number() }) });
// GF-M53 may name only days that were in use, and must mark an old last price.
const breakoutInput = z.looseObject({ bars: z.array(z.looseObject({ date: z.string() })), asOfIndex: z.number().nullable(), decisionDate: z.string(), maxAgeDays: z.number() });
const breakoutOutput = z.looseObject({ model: z.literal("GF-M53"), modelVersion: z.string(), computationStatus: z.literal("computed"), output: z.literal("research_event_replay_no_orders"), asOf: z.string(),
  events: z.array(z.looseObject({ eventDate: z.string(), stateObservedAt: z.string().nullable(), outcome: z.looseObject({ availableAt: z.string() }).nullable() })), metrics: z.looseObject({ all: z.looseObject({ events: z.number() }) }),
  dataFreshness: z.looseObject({ status: z.enum(["fresh", "stale"]), newestBar: z.string(), decisionDate: z.string(), ageDays: z.number().min(0), maxAgeDays: z.number() }), warnings: z.array(z.literal("stale_source_observation")) });
// GF-M04 lists one row for each term of the last supplied curve.
const curveForecastInput = z.looseObject({ curves: z.array(z.looseObject({ curveId: z.string(), geography: z.string(), asOf: z.string(), period: z.string(), constructionVersion: z.string(), compounding: z.string(),
  points: z.array(z.looseObject({ tenorMonths: z.number() })) })).min(1), horizonMonths: z.number() });
const curveForecastOutput = z.looseObject({ model: z.literal("GF-M04"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), geography: z.string(), constructionVersion: z.string(), compounding: z.string(),
  originCurveId: z.string(), originPeriod: z.string(), originPublishedAt: z.string(), targetPeriod: z.string(), horizonMonths: z.number(), historyCurves: z.number(), points: z.array(z.looseObject({ tenorMonths: z.number() })) });
// GF-M08 lists one row for each month of the supplied path.
const mortgagePathInput = z.looseObject({ loan: z.looseObject({ id: z.string(), servicerId: z.string(), vintage: z.string(), currency: z.string(), remainingTermMonths: z.number(), loanAgeMonths: z.number() }),
  scenario: z.looseObject({ id: z.string(), sourceId: z.string(), asOfDate: z.string(), months: z.array(z.looseObject({ month: z.string() })) }), horizonMonths: z.number() });
const mortgagePathOutput = z.looseObject({ model: z.literal("GF-M08"), modelVersion: z.string(), computationStatus: z.literal("completed"), loanId: z.string(), servicerId: z.string(), vintage: z.string(), currency: z.string(),
  scenario: z.unknown(), periods: z.array(z.looseObject({ month: z.number(), calendarMonth: z.string(), loanAgeMonths: z.number() })), terminal: z.looseObject({ massConserved: z.literal(true), survivorsMatured: z.boolean() }) });
// GF-M50 lists one row for each payment date, with every note by rank and every test in the supplied order.
const noteWaterfallInput = z.looseObject({ currency: z.string(), minorDigits: z.number(), closingDate: z.string(), waterfallVersion: z.string(),
  tranches: z.array(z.looseObject({ id: z.string(), priority: z.number(), openingBalanceMinor: z.string() })), triggers: z.array(z.looseObject({ id: z.string() })),
  pool: z.discriminatedUnion("kind", [z.looseObject({ kind: z.literal("explicit_schedule"), openingBalanceMinor: z.string(), periods: z.array(z.looseObject({ date: z.string() })) }),
    z.looseObject({ kind: z.literal("constant_rate_projection"), openingBalanceMinor: z.string(), periodCount: z.number(), periodDays: z.number() })]) });
const noteWaterfallOutput = z.looseObject({ model: z.literal("GF-M50"), modelVersion: z.string(), computationStatus: z.literal("computed"), currency: z.string(), minorDigits: z.number(), waterfallVersion: z.string(),
  poolModel: z.string(), poolSummary: z.looseObject({ openingBalanceMinor: z.string() }), tranches: z.array(z.looseObject({ trancheId: z.string(), openingBalanceMinor: z.string() })),
  periods: z.array(z.looseObject({ date: z.string(), conservationResidualMinor: z.literal("0"), triggerTests: z.array(z.looseObject({ id: z.string() })), tranches: z.array(z.looseObject({ trancheId: z.string() })) })) });
// GF-M57 lists one row for each bar of every test range, and the limit that the training bars chose for it.
const barRange = z.looseObject({ start: z.number(), end: z.number() });
const basketReplayInput = z.looseObject({ currency: z.string(), folds: z.array(z.looseObject({ train: barRange, test: barRange })), fillDelayBars: z.number(), annualizationPeriods: z.number(), thresholdCandidates: z.array(z.string()) });
const basketReplayOutput = z.looseObject({ model: z.literal("GF-M57"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), executionStatus: z.literal("simulated_only"), currency: z.string(),
  separation: z.looseObject({ fillDelayBars: z.number(), annualizationPeriods: z.number() }), summary: z.looseObject({ observations: z.number() }),
  folds: z.array(z.looseObject({ train: z.array(z.number()), test: z.array(z.number()), selectedThreshold: z.number(), candidateScores: z.array(z.looseObject({ threshold: z.number() })),
    rows: z.array(z.looseObject({ fillBar: z.number(), returnEndBar: z.number() })) })) });
// GF-M58 lists every decision, trade and bar of the replayed range, in the order of the bars.
const pairReplayInput = z.looseObject({ currency: z.string(), signal: z.looseObject({ evaluation: z.looseObject({ start: z.number(), end: z.number() }), fillDelayBars: z.number(),
  adfCriticalValue: z.string(), controlPairs: z.array(z.looseObject({ id: z.string() })) }) });
const pairReplayOutput = z.looseObject({ model: z.literal("GF-M58"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), executionStatus: z.literal("simulated_only"), currency: z.string(),
  formation: z.looseObject({ declaredCriticalValue: z.string() }), falseDiscovery: z.looseObject({ controls: z.array(z.looseObject({ id: z.string() })) }),
  decisions: z.array(z.looseObject({ bar: z.number() })), trades: z.array(z.looseObject({ status: z.enum(["simulated_closed", "refused_borrow", "refused_exposure"]) })), rows: z.array(z.looseObject({ bar: z.number() })),
  summary: z.looseObject({ scheduledTrades: z.number(), acceptedTrades: z.number(), refusedTrades: z.number() }) });
// GF-M73 replays three plans at each supplied delay, sorted by delay.
const orderReplayInput = z.looseObject({ order: z.looseObject({ side: z.string(), quantity: z.number(), currency: z.string(), minorDigits: z.number() }), book: z.array(z.unknown()),
  schedule: z.array(z.number()), latencyBuckets: z.array(z.number()), bucketDurationMs: z.number(), position: z.json() });
const replayedPlan = z.looseObject({ schedule: z.array(z.number()), buckets: z.array(z.unknown()), filledShares: z.number(), unfilledShares: z.number() });
const orderReplayOutput = z.looseObject({ model: z.literal("GF-M73"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"), currency: z.string(), minorDigits: z.number(),
  side: z.string(), orderQuantity: z.number(), horizonBuckets: z.number(), bucketDurationMs: z.number(), positionLimits: z.json(),
  runs: z.array(z.looseObject({ latencyBuckets: z.number(), latencyMs: z.number(), schedules: z.strictObject({ supplied: replayedPlan, twap: replayedPlan, vwap: replayedPlan }) })) });
// GF-M75 returns its assets sorted by name. Targets are absent when nothing is proposed.
const jointLotsInput = z.looseObject({ covarianceModel: z.looseObject({ modelId: z.string(), version: z.string() }), jointPolicy: z.looseObject({ maxJointCandidates: z.number() }),
  construction: z.looseObject({ portfolio: z.looseObject({ currency: z.string(), navMinor: z.string(), positions: z.array(z.looseObject({ assetId: z.string(), currentShares: z.string() })) }) }) });
const jointLotsOutput = z.looseObject({ model: z.literal("GF-M75"), modelVersion: z.string(), computationStatus: z.enum(["computed", "infeasible", "unavailable"]), reason: z.string().nullable(),
  currency: z.string(), navMinor: z.json(), riskModel: z.looseObject({ modelId: z.string(), version: z.string() }), search: z.looseObject({ maxJointCandidates: z.number() }), signalEligibility: z.unknown(),
  targets: z.array(z.object({ assetId: z.string(), currentShares: z.number() })).nullable() });
// GF-M60 names no currency. It returns both bonds, and each path with its dates, in the order they were sent.
const datedPaths = z.array(z.looseObject({ id: z.string(), marks: z.unknown() })).transform(rows => rows.map(({ id, marks }) => ({ id, dates: idsOf(marks, "date") })));
const named = z.looseObject({ id: z.string() });
const bondPairInput = z.looseObject({ long: named, short: named, entry: z.looseObject({ targetSpreadBps: z.string() }), paths: datedPaths });
const bondPairOutput = z.looseObject({ model: z.literal("GF-M60"), modelVersion: z.string(), computationStatus: z.literal("computed_provisional"),
  legs: z.looseObject({ long: named, short: named }), targetSpreadBps: z.number(), paths: datedPaths });

// GF-M86 measures a price against its reference value, so it names a coin and a moment and no currency exponent.
const depegOutput = z.object({ model: z.literal("GF-M86"), modelVersion: z.string(), stablecoin: z.string(), asOf: z.string(),
  computationStatus: z.enum(["computed_observed", "insufficient_coverage"]) });

// These versions either treat every row they were sent or refuse the input, so they state no computation status.
// `sent` is the input list, `rows` the result list that has to name the same ids in the same order.
// With `cash` the result says whether the supplied records spend money that is not there.
type CompleteResult = { model: string; sent: string; rows: string; id: string; sorted?: true; clauses?: true; cash?: true };
const completeResults: Record<string, CompleteResult> = {
  "vc-portfolio-1_0_0": { model: "GF-M33", sent: "positions", rows: "positions", id: "id", cash: true },
  "cap-table-1_0_0": { model: "GF-M34", sent: "events", rows: "trace", id: "id" },
  // The result lists the classes in the order of their ids.
  "waterfall-1_0_0": { model: "GF-M35", sent: "classes", rows: "classes", id: "classId", sorted: true, clauses: true },
  "conversion-1_0_0": { model: "GF-M36", sent: "instruments", rows: "instruments", id: "id", clauses: true },
  "follow-on-1_0_0": { model: "GF-M37", sent: "companies", rows: "comparisons", id: "companyId" },
  "capital-budgeting-1_0_1": { model: "GF-M41", sent: "projects", rows: "projects", id: "id" },
};
const completeOutput = z.looseObject({ ...moneyContext.shape, model: z.string(), modelVersion: z.string() });
const cashOutput = z.object({ fundingStatus: z.enum(["funded", "unfunded"]) });
// GF-M40 has two lists of payments, and lists the ids of each in alphabetical order.
const performanceOutput = z.object({ ...moneyContext.shape, model: z.literal("GF-M40"), modelVersion: z.string(), asOfDate: z.string(),
  gross: z.object({ sourceFlowIds: z.array(z.string()) }), net: z.object({ sourceFlowIds: z.array(z.string()) }) });
const idsOf = (rows: unknown, key: string) => z.array(z.looseObject({ [key]: z.string() })).parse(rows).map(row => row[key] as string);

// Where a version's input holds its currency and exponent, when that is not the top level.
const moneyInputs: Record<string, string> = { "fund-cash-model-1_0_0": "plan", "carve-out-1_0_0": "separation",
  "infrastructure-1_0_0": "project", "renewable-1_1_0": "project", "re-development-1_0_0": "debt", "accretion-dilution-1_0_0": "transaction", "lbo-1_0_0": "debt" };

/** The outcome of a producer's output. It throws when the output is of another version, money or input. */
export function checkedOutput(versionId: string, tag: string, input: Record<string, unknown>, output: unknown) {
  if (versionId === "runway-1_0_0") {
    const expected = moneyContext.parse(input.cash);
    const summary = runwayIdentity.parse(output);
    if (summary.modelVersion !== tag || summary.projection.currency !== expected.currency ||
        summary.projection.minorDigits !== expected.minorDigits) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "lease-buy-1_0_0") {
    checkLeaseBuyOutput(tag, input, output);
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (tag === "vc-valuation-1.0.0") {
    const summary = versionIdentity.parse(output);
    if (summary.modelVersion !== tag || summary.currency !== input.currency || summary.minorDigits !== input.minorDigits) {
      throw new Error("valuation_output_identity_mismatch");
    }
    const observed = vcOutput.parse(output);
    if (observed.computationStatus === "undefined") return { status: "inconclusive", reason: observed.reason } as const;
    if (observed.feasibility === "infeasible_ownership_above_one") {
      return { status: "blocked", reason: observed.feasibility } as const;
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "credit-memo-facts-1_1_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const { groundingPayload, ...result } = memoFacts.parse(output), request = memoRequest.parse(input), facts = new Map(groundingPayload.facts.map(row => [row.id, row]));
    const limits = groundingPayload.facts.slice(groundingPayload.facts.length - request.covenants.length), inside = new Set(request.documents.filter(({ period }) => isDeepStrictEqual(period, request.reportingPeriod)).map(({ id }) => id));
    if (result.modelVersion !== tag || result.currency !== request.currency || result.minorDigits !== request.minorDigits || facts.size !== groundingPayload.facts.length
        || !isDeepStrictEqual(groundingPayload.period, request.reportingPeriod) || !isDeepStrictEqual(result.suppliedCovenantDefinitions, request.covenants)
        || !isDeepStrictEqual(result.covenants.map(({ id }) => id), request.covenants.map(({ id }) => id)) || !isDeepStrictEqual(result.identities.map(({ id }) => id), request.identities.map(({ id }) => id))
        // Every supplied limit is a fact of its own, as a requirement and with its exact value.
        || limits.some((row, index) => { const { id, threshold } = request.covenants[index]!; return row.id !== `covenant-${id}-limit` || row.basis !== "requirement" || row.value !== (threshold.includes(".") ? threshold.replace(/\.?0+$/, "") : threshold).replace(/^-0$/, "0"); })
        // A broken covenant may not be called passed: a limit of at most x is broken above x, and one of at least x below it.
        || result.covenants.some(({ status, headroom }) => (status === "undetermined") !== (headroom === undefined) || (headroom !== undefined && (status === "breached") !== headroom.numerator.startsWith("-")))
        // A document of another period may not give a figure.
        || request.documents.some(({ id, lines }) => inside.has(id) ? lines.some(({ metric }) => !facts.has(`${id}-${metric}`)) : !facts.has(`excluded-${id}`) || lines.some(({ metric }) => facts.has(`${id}-${metric}`)))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    if (result.reconciliationStatus === "unavailable") return { status: "inconclusive", reason: "accounts_cannot_be_reconciled" } as const;
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "l2-replay-exact-clock-1_0_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = bookSignals.parse(output), sent = bookRequest.parse(input), end = BigInt(sent.dataCoverageEndNs), horizon = BigInt(sent.labelHorizonNs);
    if (result.modelVersion !== tag || result.venueId !== sent.venueId || result.clockSource !== sent.clockSource || result.dataCoverageEndNs !== sent.dataCoverageEndNs || !isDeepStrictEqual(result.input, input)
        || !isDeepStrictEqual(result.signalByDelay.map(row => row.observationDelayNs), sent.observationDelaysNs)
        || result.signalByDelay.some(({ samples, emittedCount, labelledCount, meanSquaredError }) => !isDeepStrictEqual(samples.map(row => row.sampleTimeNs), sent.sampleTimesNs)
          || emittedCount !== samples.filter(row => row.status === "emitted").length || labelledCount !== samples.filter(row => row.label).length || (labelledCount === 0) !== (meanSquaredError === null)
          // What happened after the end of the records is not known, so it may not count as no change.
          || samples.some(row => row.label && BigInt(row.sampleTimeNs) + horizon > end))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    if (result.signalByDelay.every(row => row.emittedCount === 0)) return { status: "inconclusive", reason: "no_sample_has_a_reliable_book" } as const;
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "esg-materiality-1_2_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = topicResult.parse(output), request = topicRequest.parse(input), { taxonomy, framework, boundary } = request;
    const applicable = taxonomy.topics.filter(({ industries }) => industries.includes("*") || industries.includes(boundary.industry)).map(({ id }) => id).sort();
    const leftOut = new Set(result.excludedEvidence.map(({ evidenceId }) => evidenceId)), supplied = new Map(request.evidence.map(row => [row.id, row]));
    const { id, version, combination, scaleMax, materialityThreshold } = framework, composite = result.compositeScore;
    const scores = composite ? Object.entries(composite.scores) : [];
    if (result.modelVersion !== tag || !isDeepStrictEqual(result.taxonomy, { id: taxonomy.id, version: taxonomy.version }) || !isDeepStrictEqual(result.boundary, boundary)
        || !isDeepStrictEqual(result.framework, { id, version, combination, scaleMax, materialityThreshold })
        || !isDeepStrictEqual([...result.applicableTopics].sort(), applicable) || !isDeepStrictEqual(result.topics.map(({ topic }) => topic).sort(), applicable)
        || result.topics.some(({ topic, material, determination, ...sides }) =>
          // What is not known may not be called unimportant.
          determination !== (material === null ? "undetermined" : material ? "material" : "not_material")
          || (["financial", "impact"] as const).some(axis => (sides[axis].material === null) !== (sides[axis].status !== "assessed")
            || sides[axis].evidenceIds.some(source => leftOut.has(source) || supplied.get(source)?.topic !== topic || supplied.get(source)?.axis !== axis)))
        || (composite === null) !== (framework.weights === null)
        // Equal scores share a place, whatever the names are.
        || (composite && !isDeepStrictEqual(composite.ranks, Object.fromEntries(scores.map(([topic, score]) => [topic, 1 + scores.filter(([, other]) => !atMost(other, score)).length]))))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    if (result.topics.every(({ determination }) => determination === "undetermined")) return { status: "inconclusive", reason: "no_topic_could_be_judged" } as const;
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "regulatory-change-1_2_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = ruleChanges.parse(output), { current, predecessor, obligationCatalogue, emittedEventKeys, ...request } = ruleRequest.parse(input);
    const after = new Map(current.passages.map(({ id, text }) => [id, text])), before = new Map(predecessor?.passages.map(({ id, text }) => [id, text]));
    const { publicationDate, adoptionDate, effectiveDate } = current, returned = new Set(result.events.map(({ eventKey }) => eventKey));
    const days = effectiveDate && (Date.parse(effectiveDate) - Date.parse(request.asOfDate)) / 86_400_000;
    if (result.modelVersion !== tag || result.sourceId !== request.sourceId || result.jurisdiction !== request.jurisdiction || result.documentVersion !== current.documentVersion
        || result.status !== current.status || !isDeepStrictEqual(result.dates, { publicationDate, adoptionDate, effectiveDate }) || result.daysUntilEffective !== days
        || result.comparison !== (predecessor ? "predecessor_compared" : "initial_capture") || result.obligationCatalogueVersion !== obligationCatalogue.version
        // A change is reported once, and with the words of the two documents.
        || returned.size !== result.events.length || emittedEventKeys.some(key => returned.has(key)) || result.suppressedDuplicateEventKeys.some(key => !emittedEventKeys.includes(key))
        || result.events.some(({ kind, passageId, previousPassageId, beforeText, afterText }) => passageId !== undefined && (kind === "passage_renumbered"
          ? !after.has(passageId) || after.get(passageId) !== before.get(previousPassageId ?? "")
          : afterText !== after.get(passageId) || beforeText !== before.get(passageId) || afterText === beforeText))
        // A task is about a returned change, and goes to the owner that the list names.
        || result.reviewTasks.some(({ eventKey, obligationId, policyId, assignee }) => !returned.has(eventKey)
          || (obligationId !== undefined && !obligationCatalogue.entries.some(entry => entry.obligationId === obligationId && entry.policyId === policyId && entry.policyOwner === assignee)))
        || result.passagesWithoutObligation.some(id => !after.has(id)) || result.obligationsWithoutPassage.some(({ passageId }) => after.has(passageId) || before.has(passageId))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "monte-carlo-1_1_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = randomPaths.parse(output), request = randomPathRequest.parse(input), { states, steps, stepDays, paths, samplePaths, driftConvention } = request;
    const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b)), years = steps * stepDays / 365;
    const start = states.map(({ initialLevel }) => initialLevel), enough = paths >= 256;
    if (result.modelVersion !== tag || (["rng", "seed", "stream", "startDate", "paths", "steps", "driftConvention"] as const).some(name => result[name] !== request[name])
        || Date.parse(result.endDate) - Date.parse(request.startDate) !== steps * stepDays * 86_400_000
        || !isDeepStrictEqual(result.terminal.map(({ id }) => id), states.map(({ id }) => id))
        || result.meanPath.length !== steps || result.meanPath.some(row => row.length !== states.length) || result.samplePaths.length !== samplePaths
        || result.samplePaths.some(({ pathIndex, levels }, place) => pathIndex !== place || levels.length !== steps + 1 || levels.some(row => row.length !== states.length) || !isDeepStrictEqual(levels[0], start))
        || result.terminal.some((row, place) => {
          const { initialLevel, annualDriftPpm, annualVolatilityPpm } = states[place]!, variance = (annualVolatilityPpm / 1e6) ** 2;
          // The expected level of the declared process, from the formula.
          const expected = initialLevel * Math.exp((annualDriftPpm / 1e6 + (driftConvention === "log_return_mean" ? variance / 2 : 0)) * years);
          return !close(row.analyticMean, expected) || !close(row.terminalMean, row.analyticMean + row.meanErrorFromDeclaredProcess) || !close(row.terminalMean, result.meanPath.at(-1)![place]!)
            || (row.terminalSampleVariance === null) !== (paths === 1) || (row.meanStandardError === null) !== (paths === 1)
            || row.quantiles.some(({ level, standardError }, k) => (standardError === null) === enough || (k > 0 && level < row.quantiles[k - 1]!.level));
        })) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "reserving-1_1_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = claimsReserves.parse(output), request = claimsTriangle.parse(input), { cohorts, factors, totals } = result, { accidentYears: years, developmentMonths: ages } = request;
    const done = cohorts.flatMap(row => row.status === "computed_provisional" ? [row] : []), complete = done.length === years.length;
    const sum = (name: "ultimateMinor" | "paidToDateMinor" | "reportedToDateMinor" | "outstandingMinor" | "ibnrMinor" | "caseReserveMinor") => String(done.reduce((total, row) => total + BigInt(row[name]), 0n));
    const full = Number(request.valuationDate.slice(0, 4)) - (request.valuationDate.endsWith("-12-31") ? 0 : 1);
    // A year is behind when its newest cell that was due is missing.
    const behind = cohorts.flatMap(({ accidentYear, latestDevelopmentMonth }) => {
      const dueDevelopmentMonth = ages.filter(age => accidentYear + age / 12 - 1 <= full).at(-1);
      return dueDevelopmentMonth && (latestDevelopmentMonth ?? 0) < dueDevelopmentMonth ? [{ accidentYear, latestDevelopmentMonth, dueDevelopmentMonth }] : [];
    });
    if (result.modelVersion !== tag || (["currency", "minorDigits", "valuationDate", "basis", "method", "representation", "tail", "overrides", "recoveries"] as const).some(name => !isDeepStrictEqual(result[name], request[name]))
        || !isDeepStrictEqual(cohorts.map(({ accidentYear }) => accidentYear), years) || !isDeepStrictEqual(factors.map(({ fromMonth }) => fromMonth), ages.slice(0, -1))
        || result.computationStatus !== (complete ? "computed_provisional" : done.length ? "computed_partial" : "unavailable") || (totals !== null) !== complete
        || (["paidToDateMinor", "reportedToDateMinor", "aPrioriUltimateMinor"] as const).some(name => !isDeepStrictEqual(cohorts.map(row => row[name]), request[name]))
        || !isDeepStrictEqual(result.cohortsBehindValuationDate, behind)
        || !isDeepStrictEqual(result.factorsFromOneYear, factors.filter(({ status, pairedAccidentYears }) => status === "observed" && pairedAccidentYears.length === 1).map(({ fromMonth }) => fromMonth))
        || done.some(row => {
          const paid = BigInt(row.paidToDateMinor), reported = BigInt(row.reportedToDateMinor), ultimate = BigInt(row.ultimateMinor), latest = request.basis === "paid" ? paid : reported;
          const [top, bottom] = [BigInt(row.rawUltimateMinor.numerator), BigInt(row.rawUltimateMinor.denominator)], [up, down] = [BigInt(row.developmentToUltimate.numerator), BigInt(row.developmentToUltimate.denominator)];
          const away = 2n * (top - ultimate * bottom);
          return (request.method === "chain_ladder" ? top * down !== latest * up * bottom : top * up !== (latest * up + BigInt(row.aPrioriUltimateMinor!) * (up - down)) * bottom)
            || away > bottom || away < -bottom || BigInt(row.outstandingMinor) !== ultimate - paid || BigInt(row.ibnrMinor) !== ultimate - reported || BigInt(row.caseReserveMinor) !== reported - paid;
        })
        || (totals && (["ultimateMinor", "paidToDateMinor", "reportedToDateMinor", "outstandingMinor", "ibnrMinor", "caseReserveMinor"] as const).some(name => totals[name] !== sum(name)))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    if (!complete) return { status: "inconclusive", reason: "an_accident_year_has_no_result" } as const;
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "calendar-spread-1_3_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = calendarResult.parse(output), request = calendarRequest.parse(input), { priceFreshness } = result;
    const ages = (["near", "far"] as const).map(leg => ({ ...priceFreshness.legs[leg], sent: request.priceDates[leg] }));
    const stale = ages.some(({ ageDays }) => ageDays > request.maxPriceAgeDays);
    if (result.modelVersion !== tag || result.contractType !== request.contractType || result.currency !== request.currency || priceFreshness.maxPriceAgeDays !== request.maxPriceAgeDays
        || result.contracts.near !== request.near.quantity || result.contracts.far !== request.far.quantity || (result.varianceOrder.status === "not_applicable") !== (request.contractType === "futures")
        || ages.some(({ status, priceDate, ageDays, sent }) => priceDate !== sent || ageDays !== (Date.parse(request.valuationDate) - Date.parse(sent)) / 86_400_000 || ageDays < 0
          || (status === "stale") !== (ageDays > request.maxPriceAgeDays))
        || (priceFreshness.status === "stale") !== stale || result.warnings.includes("stale_source_observation") !== stale) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "fx-triangular-cycle-1_1_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const { cycles, ...result } = roundTrips.parse(output), request = roundTripRequest.parse(input);
    const ids = new Set(request.quotes.map(({ id }) => id)), count = (status: string) => cycles.filter(cycle => cycle.status === status).length;
    const [whole, decimals = ""] = request.minNetBps.split("."), scale = 10n ** BigInt(decimals.length), minimum = BigInt(whole! + decimals);
    const above = ({ exact }: z.infer<typeof exactNumber>) => BigInt(exact.numerator) * scale > minimum * BigInt(exact.denominator);
    if (result.modelVersion !== tag || result.executionStatus !== "simulated_only" || result.startCurrency !== request.startCurrency || new Set(cycles.map(({ path }) => path.join())).size !== cycles.length
        || result.opportunityCount !== count("opportunity") || result.staleRejectionCount !== count("rejected_stale_quote") || result.roundingRejectionCount !== count("rejected_within_rounding")
        || cycles.some(({ path, legs, status, staleQuoteIds, netBps, leastFavourableNetBps }) => path[0] !== request.startCurrency || path[3] !== request.startCurrency || legs.some(({ quoteId }) => !ids.has(quoteId))
          // An old quote is named first. A gain counts only if the worst prices behind the rounded ones still give it.
          || (status === "rejected_stale_quote") !== (staleQuoteIds.length > 0) || (status === "opportunity" && !above(leastFavourableNetBps))
          || (status === "rejected_within_rounding" && (!above(netBps) || above(leastFavourableNetBps))))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    if (count("rejected_stale_quote") === cycles.length) return { status: "inconclusive", reason: "every_round_trip_has_an_old_price" } as const;
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "merger-arbitrage-spread-1_0_0" || versionId === "avellaneda-stoikov-replay-1_0_0") {
    const refusal = proofRefusal.safeParse(output), summary = refusal.success ? refusal.data : tradingOutput.parse(output);
    if (summary.modelVersion !== tag || "input" in summary && canonical(summary.input) !== canonical(input)) throw new Error("valuation_output_identity_mismatch");
    if ("code" in summary) return { status: "blocked", reason: summary.code } as const;
    // A stale quote, missing terms or a known outcome suspends the signal. The result lists which.
    return "signalStatus" in summary && summary.signalStatus === "suspended" ? { status: "blocked", reason: "signal_suspended" } as const
      : { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "portfolio-optimiser-1_0_0" || versionId === "risk-parity-1_0_1") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = portfolioOutput.parse(output), market = portfolioInput.parse(input.market);
    const found = result.computationStatus === "optimal" || result.computationStatus === "computed_provisional";
    if (result.model !== (versionId === "risk-parity-1_0_1" ? "GF-M70" : "GF-M02") || result.modelVersion !== tag || result.currency !== market.currency
        || result.minorDigits !== market.minorDigits || canonical(result.period) !== canonical(market.period)
        || canonical(result.weights && idsOf(result.weights, "assetId")) !== canonical(found ? market.assetIds : null)) {
      throw new Error("valuation_output_identity_mismatch");
    }
    // A search that ends before it is close enough says nothing about the portfolio. Limits that cannot be met do.
    return found ? { status: "passed", reason: "valuation_output_recorded" } as const
      : { status: result.computationStatus === "solver_failed" ? "inconclusive" : "blocked", reason: result.computationStatus } as const;
  }
  if (versionId === "liquidity-stress-1_0_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = liquidityOutput.parse(output), expected = moneyContext.parse(input), unmet = result.firstUnmetObligation;
    const horizon = (Date.parse(String(input.horizonEndExclusive)) - Date.parse(String(input.asOfDate))) / 86_400_000;
    if (result.modelVersion !== tag || result.currency !== expected.currency || result.minorDigits !== expected.minorDigits
        || canonical(result.scenario) !== canonical(input.scenario) || result.settlementOrder !== input.settlementOrder
        || canonical(idsOf(result.collateral, "id")) !== canonical(idsOf(input.collateral, "id"))
        || (unmet === null) !== (result.computationStatus === "computed_provisional") || result.periods[0]!.date !== input.asOfDate
        || (unmet ? result.periods.at(-1)!.date !== unmet.date || result.periods.length !== result.daysCovered + 1 || result.daysCovered >= horizon
          : result.periods.length !== horizon || result.daysCovered !== horizon)) {
      throw new Error("valuation_output_identity_mismatch");
    }
    // The days after a payment that cannot be met are not calculated, so the run did not reach the end of the horizon.
    return unmet ? { status: "blocked", reason: result.computationStatus } as const : { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "value-low-vol-1_2_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = companyScreen.parse(output), request = companyScreenRequest.parse(input), rows = result.securities;
    const fraction = ({ numerator, denominator }: { numerator: string; denominator: string }) => [BigInt(numerator), BigInt(denominator)] as const;
    // Each screen compares its companies by one number. Above zero means that the first company is better.
    const screens = [
      { ...result.screens.value, rows: rows.map(({ valueRank, valueSelected, valueStatus }) => ({ place: valueRank, selected: valueSelected, status: valueStatus })),
        better: (left: number, right: number) => { const [a, b] = fraction(rows[left]!.bookToPrice!), [c, d] = fraction(rows[right]!.bookToPrice!); return a * d > c * b; } },
      { ...result.screens.lowVolatility, rows: rows.map(({ lowVolRank, lowVolSelected, lowVolStatus }) => ({ place: lowVolRank, selected: lowVolSelected, status: lowVolStatus })),
        better: (left: number, right: number) => Number(rows[left]!.screenVolatility!.decimal) < Number(rows[right]!.screenVolatility!.decimal) },
    ];
    const agreement = { truetrue: "both", truefalse: "value_only", falsetrue: "low_vol_only", falsefalse: "neither" } as Record<string, string>;
    if (result.modelVersion !== tag || result.asOf !== request.asOf || result.currency !== request.currency || !isDeepStrictEqual(rows.map(({ id }) => id), request.securities.map(({ id }) => id))
        || !isDeepStrictEqual(result.staleSecurities, rows.filter(({ priceFreshness }) => priceFreshness.status === "stale").map(({ id }) => id).sort())
        // A company has a place if and only if it has the number that the screen compares.
        || rows.some(row => (row.valueRank === null) !== (row.bookToPrice === null) || (row.lowVolRank === null) !== (row.screenVolatility === null)
          || row.agreement !== (row.valueRank === null || row.lowVolRank === null ? "not_comparable" : agreement[`${row.valueSelected}${row.lowVolSelected}`]))
        // The accounts were published by the date of the screen and belong to the company.
        || rows.some(({ filing }, index) => filing !== null && !request.securities[index]!.filings.some(own => own.publishedOn === filing.publishedOn && own.periodEnd === filing.periodEnd && own.publishedOn <= request.asOf))
        || screens.some(({ eligible, wanted, selected, excluded, better, ...screen }) => {
          const placed = screen.rows.flatMap(({ place }, index) => place === null ? [] : [index]);
          // Equal companies share a place, a place counts the better companies, and every place up to the wanted number is selected.
          return eligible !== placed.length || excluded !== rows.length - placed.length || selected !== screen.rows.filter(row => row.selected).length || wanted > eligible || (wanted === 0) !== (eligible === 0)
            || screen.rows.some(({ place, selected: chosen, status }) => chosen !== (place !== null && place <= wanted) || (status === "eligible") !== (place !== null))
            || placed.some(index => screen.rows[index]!.place !== 1 + placed.filter(other => better(other, index)).length);
        })) {
      throw new Error("valuation_output_identity_mismatch");
    }
    if (screens.every(({ eligible }) => eligible === 0)) return { status: "inconclusive", reason: "no_company_could_be_ranked" } as const;
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "multifactor-ranking-1_2_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = companyRanking.parse(output), request = companyRankingRequest.parse(input), { ranking, excluded, evaluation } = result, names = ranking.map(({ id }) => id);
    const below = (left: number, right: number) => left < right, scores = ranking.map(({ score }) => Number(score));
    if (result.modelVersion !== tag || result.asOfDate !== request.asOfDate || !isDeepStrictEqual(result.rankedOrder, names) || result.coverage.ranked !== names.length
        || !isDeepStrictEqual([...names, ...excluded.map(({ id }) => id)].sort(), request.universe.map(({ id }) => id).sort())
        // Equal scores share a place, and a place counts the companies with a higher score.
        || ranking.some(({ rank }, index) => rank !== 1 + scores.filter(score => below(scores[index]!, score)).length)
        || ranking.some(({ contributions }, index) => Math.abs(Object.values(contributions).reduce((sum, part) => sum + Number(part), 0) - scores[index]!) > 1e-10)
        // Every used report belongs to the company and the factor, and was published by the date of the ranking.
        || ranking.some(({ id, contributions, sources }) => !isDeepStrictEqual(Object.keys(sources).sort(), Object.keys(contributions).sort()) || Object.entries(sources).some(([factor, source]) =>
          !request.observations.some(report => report.securityId === id && report.factor === factor && report.sourceId === source && report.publishedDate <= request.asOfDate)))
        || (evaluation === null) !== (request.evaluation === null)) {
      throw new Error("valuation_output_identity_mismatch");
    }
    if (evaluation !== null) {
      const withReturn = names.filter(id => Object.hasOwn(request.evaluation!.forwardReturns, id));
      if (evaluation.outcomeCoverage !== withReturn.length || !isDeepStrictEqual(evaluation.withoutOutcome, names.filter(id => !withReturn.includes(id)).sort())
          || (evaluation.quantiles.status === "computed" && (evaluation.quantiles.bucketSizes.length !== request.evaluation!.buckets || evaluation.quantiles.bucketSizes.reduce((sum, size) => sum + size, 0) !== withReturn.length))) {
        throw new Error("valuation_output_identity_mismatch");
      }
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "cross-sectional-reversion-1_2_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = groupReversal.parse(output), request = groupReversalRequest.parse(input), { panel, lookbackDates: back, holdingDates: hold, signalToTradeLagDates: lag, walkForward: wanted } = request;
    const dates = panel.map(({ date }) => date), assetOn = (day: number, id: string) => panel[day]!.assets.find(asset => asset.id === id);
    const near = (left: number, right: number) => Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(left), Math.abs(right)), sum = (values: string[]) => values.reduce((total, value) => total + Number(value), 0);
    const formedOn = dates.map((_, day) => day).filter(day => day >= back && (day - back) % hold === 0 && day + lag < dates.length - 1);
    if (result.modelVersion !== tag || !isDeepStrictEqual(result.dated.map(({ date }) => date), dates.slice(1))
        || !isDeepStrictEqual(result.rebalances.map(({ formationDate, tradeDate }) => [formationDate, tradeDate]), formedOn.map(day => [dates[day], dates[day + lag]]))
        // Both sides of a portfolio are equal, and only a name that can be borrowed is sold short.
        || result.rebalances.some(({ weights }, index) => Object.keys(weights).length > 0 && (!near(sum(Object.values(weights)), 0) || !near(Object.values(weights).reduce((total, value) => total + Math.abs(Number(value)), 0), 1)
          || Object.entries(weights).some(([id, weight]) => Number(weight) < 0 && assetOn(formedOn[index]!, id)?.borrowable !== true)))
        // The trades of a row happen at the close of the day before it.
        || result.dated.some(({ notBorrowable, notTraded }, day) => notBorrowable.some(id => assetOn(day, id)?.borrowable !== false) || notTraded.some(id => assetOn(day, id)?.status === "active"))
        || result.dated.some(({ researchEquity, netReturn }, day) => !near(Number(researchEquity), (day ? Number(result.dated[day - 1]!.researchEquity) : 1) * (1 + Number(netReturn))))
        || !near(Number(result.dated.at(-1)!.researchEquity) - 1, Number(result.strategy.netReturn))
        || (result.halfLife.status === "not_requested") !== (request.halfLife === null)
        || !isDeepStrictEqual(result.walkForward.folds?.map(({ id, trainEnd, testEnd }) => [id, trainEnd, testEnd]), wanted?.folds.map(({ id, trainEndIndex, testEndIndex }) => [id, dates[trainEndIndex], dates[testEndIndex]]))
        || result.walkForward.folds?.some(({ selected }) => !wanted!.candidates.some(rule => isDeepStrictEqual(rule, selected)))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    // Without a portfolio the result is zero because nothing was held.
    if (result.rebalances.every(({ weights }) => Object.keys(weights).length === 0)) return { status: "inconclusive", reason: "no_portfolio_was_formed" } as const;
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "reversal-detector-1_2_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = turningSignals.parse(output), request = turningSignalsRequest.parse(input), { event } = request, { firstBar, lastBar } = result.resolvedWindow;
    if (result.modelVersion !== tag || result.eventDefinition.priorBars !== event.priorBars || result.eventDefinition.horizonBars !== event.horizonBars || result.eventDefinition.minimumMove !== Number(event.minimumMove)
        || firstBar !== event.priorBars || lastBar !== request.prices.length - 1 - event.horizonBars || !isDeepStrictEqual(Object.keys(result.resolvedWindow.unresolvedBarsByPartition).sort(), request.partitions.map(({ id }) => id).sort())) {
      throw new Error("valuation_output_identity_mismatch");
    }
    if (result.computationStatus !== "computed_provisional") return { status: "inconclusive", reason: result.computationStatus } as const;
    const { labels, partitions, scoredBars, abstainedBars, evaluation: { overall, trades, calibration, leadLag } } = result;
    // A test day has a full window inside the prices and inside a test period.
    const testDay = (bar: number) => bar >= firstBar && bar <= lastBar && request.partitions.some(({ role, start, end }) => role === "test" && bar >= start && bar < end);
    if (!isDeepStrictEqual(partitions.map(({ id, role, start, end }) => ({ id, role, start, end })), request.partitions)
        || partitions.reduce((sum, { role, usableBars }) => sum + (role === "test" ? usableBars : 0), 0) !== scoredBars + abstainedBars || calibration.reduce((sum, { count }) => sum + count, 0) !== scoredBars
        // A turn is only known on a later day of its own window.
        || labels.some(({ bar, confirmationBar }) => bar < firstBar || confirmationBar <= bar || confirmationBar > bar + event.horizonBars || confirmationBar >= request.prices.length)
        || overall.turningPoints !== labels.filter(({ bar }) => testDay(bar)).length || overall.missedReversals > overall.turningPoints
        || trades.length !== overall.signals || trades.filter(({ status }) => status === "complete").length !== overall.completeTrades || overall.completeTrades + overall.incompleteTrades !== overall.signals
        || trades.some(({ signalBar, direction }, index) => !testDay(signalBar) || (index > 0 && signalBar <= trades[index - 1]!.signalBar) || request.signals[signalBar]?.direction !== direction
          || Number(request.signals[signalBar]!.probability) < Number(request.evaluation.threshold))
        || leadLag.values.length > overall.signals || leadLag.values.some(value => Math.abs(value) > request.evaluation.matchToleranceBars)) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "commodity-flow-interface-1_1_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = weeklyFlows.parse(output), request = weeklyFlowsRequest.parse(input), { cells, voyages, counts } = result;
    const received = new Set(request.observations.filter(({ receivedAt }) => receivedAt <= request.asOf).map(({ recordId }) => recordId)), merged = voyages.flatMap(({ mergedRecordIds }) => mergedRecordIds);
    const places = request.corridors.flatMap(({ id }) => request.weeks.flatMap(week => Object.keys(request.canonicalUnits).sort().map(cargo => [id, week, cargo, request.canonicalUnits[cargo]])));
    if (result.modelVersion !== tag || result.asOf !== request.asOf || !isDeepStrictEqual(cells.map(cell => [cell.corridorId, cell.week, cell.cargoClass, cell.unit]), places)
        || cells.some(({ coverageFlag, estimate, interval, observedQuantity }) => estimate !== (coverageFlag === "sufficient" ? observedQuantity : null) || (interval === null) !== (estimate === null))
        || new Set(merged).size !== merged.length || merged.some(id => !received.has(id)) || voyages.some(({ voyageId, mergedRecordIds }) => !mergedRecordIds.includes(voyageId))
        || counts.notYetReceived !== request.observations.length - received.size || counts.mergedDuplicates !== merged.length - voyages.length
        // Every record is somewhere: in a voyage, or counted as left out.
        || counts.notYetReceived + counts.supersededRevisions + counts.provisionalArrival + counts.unmappedLane + merged.length !== request.observations.length) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return cells.some(({ estimate }) => estimate !== null) ? { status: "passed", reason: "valuation_output_recorded" } as const : { status: "inconclusive", reason: "no_week_with_enough_coverage" } as const;
  }
  if (versionId === "filing-sentiment-1_1_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = filingWords.parse(output), { filing: { sections, ...filing }, lexicon, previousFilings } = filingWordsRequest.parse(input);
    // The model counts places in Unicode code points, and a JavaScript text does not.
    const texts = new Map(sections.map(({ id, text }) => [id, [...text]])), quoted = (id: string, at: { start: number; end: number; quote: string }) => texts.get(id)?.slice(at.start, at.end).join("") === at.quote;
    const earlier = previousFilings.filter(({ issuerId, publishedAt }) => issuerId === filing.issuerId && publishedAt < filing.publishedAt).map(({ id, version }) => `${id} ${version}`);
    const compared = result.previousComparison, excluded = result.previousExcluded;
    if (result.modelVersion !== tag || !isDeepStrictEqual(result.filing, filing) || result.lexicon.id !== lexicon.id || result.lexicon.version !== lexicon.version
        || !isDeepStrictEqual(result.sections.map(({ sectionId }) => sectionId), sections.map(({ id }) => id))
        || (result.measurementStatus === "measured") !== result.sections.some(({ status }) => status === "measured")
        || result.spans.some(span => !quoted(span.sectionId, span) || span.evidence.some(term => term.start < span.start || term.end > span.end || !quoted(span.sectionId, term)))
        || (compared === null ? earlier.length > 0 : !earlier.includes(`${compared.filingId} ${compared.version}`))
        || excluded.futureOrSimultaneous + excluded.otherIssuer !== previousFilings.length - earlier.length) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return result.measurementStatus === "measured" ? { status: "passed", reason: "valuation_output_recorded" } as const : { status: "inconclusive", reason: "no_section_could_be_read" } as const;
  }
  if (versionId === "trade-doc-recon-1_2_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = tradeComparison.parse(output), request = tradeComparisonRequest.parse(input);
    const used = result.documents.map(({ documentId }) => documentId), differences = result.checks.filter(({ status }) => status === "discrepancy").length + result.missingDocuments.length;
    const state = differences ? "discrepancies_found" : result.reviewQueue.length ? "review_required" : "no_discrepancy_detected";
    if (result.modelVersion !== tag || result.bundleId !== request.bundleId || result.informationCutoff !== request.informationCutoff
        || result.ruleSet.ruleSetId !== request.ruleSet.ruleSetId || result.ruleSet.version !== request.ruleSet.version
        || !isDeepStrictEqual(result.checks.map(({ ruleId }) => ruleId), request.ruleSet.checks.map(({ ruleId }) => ruleId))
        || !isDeepStrictEqual([...used].sort(), request.documents.filter(({ receivedDate }) => receivedDate <= request.informationCutoff).map(({ documentId }) => documentId).sort())
        || result.fields.some(({ documentId }) => !used.includes(documentId))
        || result.checks.some(({ status, reasons }) => (status === "consistent") !== (reasons.length === 0))
        || result.discrepancies.length !== differences || result.bundleStatus !== state) {
      throw new Error("valuation_output_identity_mismatch");
    }
    // Nothing was found, but not everything could be compared.
    return state === "review_required" ? { status: "inconclusive", reason: "documents_need_review" } as const : { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "vendor-risk-1_2_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = vendorRisk.parse(output), request = vendorRiskRequest.parse(input);
    const ids = (approved: boolean) => request.vendors.filter(vendor => (vendor.approvalStatus === "approved") === approved).map(({ id }) => id).sort();
    const listed = (rows: typeof result.vendors) => rows.map(({ vendorId }) => vendorId), feeds = new Set(request.incidentCoverage.map(({ vendorId }) => vendorId));
    if (result.modelVersion !== tag || (["asOf", "currency", "minorDigits"] as const).some(key => result[key] !== request[key]) || result.ruleVersion !== request.ruleSet.version
        || !isDeepStrictEqual(listed(result.vendors), ids(true)) || !isDeepStrictEqual(result.excludedNotApprovedVendors, ids(false))
        || !isDeepStrictEqual(result.reviewQueue, listed(result.vendors.filter(({ actions }) => actions.join() !== "monitor")))
        || !isDeepStrictEqual(listed(result.vendors.filter(({ caseOpened }) => caseOpened)), result.materialChangeCases.map(({ vendorId }) => vendorId))
        || result.vendors.some(({ vendorId, components, incidentCoverage, compositeScore, compositeBounds, publishedScore, priorScore, caseOpened }) =>
          (incidentCoverage.status === "missing") === feeds.has(vendorId) || (components.operational.score !== null) !== (incidentCoverage.status === "current")
          || (compositeScore !== null && !(atMost(compositeBounds.lower, compositeScore) && atMost(compositeScore, compositeBounds.upper)))
          || !isDeepStrictEqual(publishedScore, caseOpened ? priorScore : compositeScore))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "payment-router-1_0_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = paymentRoute.parse(output), { payment, search, objective, hops } = paymentRequest.parse(input);
    const steps = new Map(hops.map(hop => [hop.hopId, hop])), [best = null] = result.feasibleRoutes;
    if (result.modelVersion !== tag || result.objective !== objective || result.search.maxHops !== search.maxHops || result.search.maxPaths !== search.maxPaths
        || (["paymentId", "sourceCurrency", "destinationCurrency", "amountMinor", "requestTime", "deadline"] as const).some(key => result[key] !== payment[key])
        || result.feasibleRoutes.length + result.rejectedRoutes.length !== result.search.candidatesEvaluated
        || !isDeepStrictEqual(result.recommendedRoute, best) || (result.result === "route_recommended") !== (best !== null)
        || result.feasibleRoutes.some((route, place) => route.rank !== place + 1 || route.landedAmountMinor !== route.hops.at(-1)?.amountOutMinor
          || route.hops.some(({ hopId }) => { const step = steps.get(hopId); return !step?.available || !step.complianceEligible || !step.sanctionsCleared; }))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    // A search that stopped early may have missed a better route.
    return result.search.searchExhaustive ? { status: "passed", reason: "valuation_output_recorded" } as const : { status: "inconclusive", reason: "route_search_stopped_early" } as const;
  }
  if (versionId === "macro-signal-1_2_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = macroOutput.parse(output), request = macroInput.parse(input);
    const series = new Set(request.series.map(({ id }) => id)), assets = request.assets.map(({ id }) => id).sort().join();
    if (result.modelVersion !== tag || result.tradeLagDays !== request.policy.tradeLagDays || result.events.length !== request.events.length || result.summary.events !== request.events.length
        || result.events.some((row, place) => {
          const asked = request.events[place];
          return row.id !== asked?.id || row.signalOn !== asked.signalOn || row.tradeOn !== asked.tradeOn || Object.keys(row.positions).sort().join() !== assets
            || row.inputsUsed.some(used => !series.has(used.series) || used.firstPublishedOn > row.signalOn || used.latestVintageOn > row.signalOn);
        })) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "breakout-1_1_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = breakoutOutput.parse(output), request = breakoutInput.parse(input), { dataFreshness: mark, events, metrics } = result;
    const last = request.bars[request.asOfIndex ?? request.bars.length - 1]?.date;
    const known = new Set(request.bars.map(({ date }) => date).filter(date => last !== undefined && date <= last));
    if (result.modelVersion !== tag || result.asOf !== last || mark.newestBar !== last || mark.decisionDate !== request.decisionDate || mark.maxAgeDays !== request.maxAgeDays
        || mark.status !== (mark.ageDays > mark.maxAgeDays ? "stale" : "fresh") || (result.warnings.length > 0) !== (mark.status === "stale") || metrics.all.events !== events.length
        || events.some(row => !known.has(row.eventDate) || row.stateObservedAt !== null && !known.has(row.stateObservedAt) || row.outcome !== null && !known.has(row.outcome.availableAt))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "yield-curve-forecast-1_0_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = curveForecastOutput.parse(output), { curves, horizonMonths } = curveForecastInput.parse(input), last = curves.at(-1)!;
    const month = Number(last.period.slice(0, 4)) * 12 + Number(last.period.slice(5)) - 1 + horizonMonths;
    const target = `${String(Math.floor(month / 12)).padStart(4, "0")}-${String(month % 12 + 1).padStart(2, "0")}`;
    if (result.modelVersion !== tag || result.historyCurves !== curves.length || result.horizonMonths !== horizonMonths || result.targetPeriod !== target
        || canonical([result.originCurveId, result.originPeriod, result.originPublishedAt, result.geography, result.constructionVersion, result.compounding])
          !== canonical([last.curveId, last.period, last.asOf, last.geography, last.constructionVersion, last.compounding])
        || canonical(result.points.map(({ tenorMonths }) => tenorMonths)) !== canonical(last.points.map(({ tenorMonths }) => tenorMonths))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "mortgage-hazard-1_1_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = mortgagePathOutput.parse(output), { loan, scenario, horizonMonths } = mortgagePathInput.parse(input), months = scenario.months.map(({ month }) => month);
    if (result.modelVersion !== tag || canonical([result.loanId, result.servicerId, result.vintage, result.currency]) !== canonical([loan.id, loan.servicerId, loan.vintage, loan.currency])
        || canonical(result.scenario) !== canonical({ id: scenario.id, sourceId: scenario.sourceId, asOfDate: scenario.asOfDate, firstMonth: months[0], lastMonth: months.at(-1) })
        || horizonMonths !== months.length || result.periods.length !== horizonMonths || result.terminal.survivorsMatured !== (horizonMonths === loan.remainingTermMonths)
        || result.periods.some((row, index) => row.month !== index + 1 || row.calendarMonth !== months[index] || row.loanAgeMonths !== loan.loanAgeMonths + index + 1)) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "securitization-1_2_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = noteWaterfallOutput.parse(output), { closingDate, tranches, triggers, pool, ...terms } = noteWaterfallInput.parse(input);
    const start = Date.parse(closingDate) / 86_400_000, day = (date: string) => Date.parse(date) / 86_400_000;
    const dates = pool.kind === "explicit_schedule" ? pool.periods.map(({ date }) => day(date)) : Array.from({ length: pool.periodCount }, (_, index) => start + (index + 1) * pool.periodDays);
    const notes = [...tranches].sort((a, b) => a.priority - b.priority), names = canonical(notes.map(({ id }) => id)), tests = canonical(triggers.map(({ id }) => id));
    if (result.modelVersion !== tag || result.currency !== terms.currency || result.minorDigits !== terms.minorDigits || result.waterfallVersion !== terms.waterfallVersion || result.poolModel !== pool.kind
        || BigInt(result.poolSummary.openingBalanceMinor) !== BigInt(pool.openingBalanceMinor)
        || canonical(result.periods.map(({ date }) => day(date))) !== canonical(dates)
        || canonical(result.tranches.map(({ trancheId, openingBalanceMinor }) => [trancheId, openingBalanceMinor])) !== canonical(notes.map(({ id, openingBalanceMinor }) => [id, openingBalanceMinor]))
        || result.periods.some(period => canonical(period.tranches.map(({ trancheId }) => trancheId)) !== names || canonical(period.triggerTests.map(({ id }) => id)) !== tests)) {
      throw new Error("valuation_output_identity_mismatch");
    }
    // A loss, a failed test or a note without a yield is a result: its row gives the amount or the reason.
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "stat-arb-causal-1_0_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = basketReplayOutput.parse(output), { currency, folds, fillDelayBars, annualizationPeriods, thresholdCandidates } = basketReplayInput.parse(input);
    const bars = folds.reduce((sum, { test }) => sum + test.end - 1 - test.start, 0), limits = thresholdCandidates.map(Number);
    if (result.modelVersion !== tag || result.currency !== currency || result.separation.fillDelayBars !== fillDelayBars || result.separation.annualizationPeriods !== annualizationPeriods
        || result.folds.length !== folds.length || result.summary.observations !== bars
        || result.folds.some((fold, index) => {
          const { train, test } = folds[index]!;
          return canonical([fold.train, fold.test]) !== canonical([[train.start, train.end], [test.start, test.end]])
            || canonical(fold.candidateScores.map(({ threshold }) => threshold)) !== canonical(limits) || !limits.includes(fold.selectedThreshold)
            || fold.rows.length !== test.end - 1 - test.start || fold.rows.some((row, step) => row.fillBar !== test.start + step || row.returnEndBar !== row.fillBar + 1);
        })) {
      throw new Error("valuation_output_identity_mismatch");
    }
    // A bar without a basket is a result: its row gives the reason.
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "pairs-financing-ledger-1_1_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = pairReplayOutput.parse(output), { currency, signal: { evaluation, fillDelayBars, adfCriticalValue, controlPairs } } = pairReplayInput.parse(input);
    const { decisions, trades, rows, summary } = result, refused = trades.filter(trade => trade.status !== "simulated_closed").length;
    if (result.modelVersion !== tag || result.currency !== currency || Number(result.formation.declaredCriticalValue) !== Number(adfCriticalValue)
        || rows.length !== evaluation.end - evaluation.start || rows.some((row, index) => row.bar !== evaluation.start + index)
        || decisions.some(({ bar }, index) => bar < evaluation.start || bar >= evaluation.end - fillDelayBars || (index > 0 && bar <= decisions[index - 1]!.bar))
        || canonical(result.falseDiscovery.controls.map(({ id }) => id)) !== canonical(controlPairs.map(({ id }) => id))
        || summary.scheduledTrades !== trades.length || summary.refusedTrades !== refused || summary.acceptedTrades !== trades.length - refused) {
      throw new Error("valuation_output_identity_mismatch");
    }
    // A trade that found no loan or was too large is a result: its row says so.
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "paper-book-execution-1_0_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = orderReplayOutput.parse(output), { order, book, schedule, latencyBuckets, bucketDurationMs, position } = orderReplayInput.parse(input);
    const delays = [...latencyBuckets].sort((a, b) => a - b).map(latencyBuckets => ({ latencyBuckets, latencyMs: latencyBuckets * bucketDurationMs }));
    if (result.modelVersion !== tag || result.currency !== order.currency || result.minorDigits !== order.minorDigits || result.side !== order.side || result.orderQuantity !== order.quantity
        || result.horizonBuckets !== book.length || result.bucketDurationMs !== bucketDurationMs || canonical(result.positionLimits) !== canonical(position)
        || canonical(result.runs.map(({ latencyBuckets, latencyMs }) => ({ latencyBuckets, latencyMs }))) !== canonical(delays)
        || result.runs.some(run => canonical(run.schedules.supplied.schedule) !== canonical(schedule)
          || Object.values(run.schedules).some(plan => plan.buckets.length !== book.length || plan.filledShares + plan.unfilledShares !== order.quantity))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    // An order that stays unfinished is a result: each plan says how many shares are missing.
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "strategy-joint-lots-1_0_0") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = jointLotsOutput.parse(output), { construction, covarianceModel, jointPolicy } = jointLotsInput.parse(input), { currency, navMinor, positions } = construction.portfolio;
    const held = positions.map(({ assetId, currentShares }) => ({ assetId, currentShares: Number(currentShares) })).sort((a, b) => a.assetId < b.assetId ? -1 : 1);
    if (result.modelVersion !== tag || result.currency !== currency || canonical(result.navMinor) !== canonical({ numerator: navMinor, denominator: "1" })
        || result.riskModel.modelId !== covarianceModel.modelId || result.riskModel.version !== covarianceModel.version || result.search.maxJointCandidates !== jointPolicy.maxJointCandidates
        || canonical(idsOf(result.signalEligibility, "assetId")) !== canonical(held.map(row => row.assetId))
        || canonical(result.targets) !== canonical(result.computationStatus === "computed" ? held : null)) {
      throw new Error("valuation_output_identity_mismatch");
    }
    // Without an allowed set of positions, or with too many to list, there is no proposal. The result names the reason.
    return result.computationStatus === "computed" ? { status: "passed", reason: "valuation_output_recorded" } as const : { status: "blocked", reason: z.string().parse(result.reason) } as const;
  }
  if (versionId === "fixed-income-arb-1_0_1") {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success && refusal.data.modelVersion === tag) return { status: "blocked", reason: refusal.data.code } as const;
    const result = bondPairOutput.parse(output), sent = bondPairInput.parse(input);
    if (result.modelVersion !== tag || result.legs.long.id !== sent.long.id || result.legs.short.id !== sent.short.id
        || result.targetSpreadBps !== Number(sent.entry.targetSpreadBps) || canonical(result.paths) !== canonical(sent.paths)) {
      throw new Error("valuation_output_identity_mismatch");
    }
    // A path on which the spread does not close is a complete result. The result names it.
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "depeg-monitor-1_0_0") {
    const refusal = proofRefusal.safeParse(output), summary = refusal.success ? refusal.data : depegOutput.parse(output);
    if (summary.modelVersion !== tag || "asOf" in summary && (summary.asOf !== input.asOf || summary.stablecoin !== input.stablecoin)) {
      throw new Error("valuation_output_identity_mismatch");
    }
    if ("code" in summary) return { status: "blocked", reason: summary.code } as const;
    return summary.computationStatus === "computed_observed" ? { status: "passed", reason: "valuation_output_recorded" } as const
      : { status: "inconclusive", reason: summary.computationStatus } as const;
  }
  if (versionId === "mbo-1_1_0") {
    const result = buyoutResult.parse(output), sent = buyoutRequest.parse(input), debt = sent.transaction.debt, exit = debt.periods[sent.transaction.exitPeriodCount - 1]!.endExclusive;
    const awards = [...sent.vestingSchedule].sort((a, b) => a.vestDate < b.vestDate ? -1 : 1).map(row => ({ ...row, vestedAtExit: row.vestDate <= exit }));
    if (result.modelVersion !== tag || result.currency !== debt.currency || result.minorDigits !== debt.minorDigits || result.vestingAsOfDate !== exit || !isDeepStrictEqual(result.vestingSchedule, awards)
        || result.vestedPpm !== awards.reduce((sum, row) => sum + (row.vestedAtExit ? row.awardPpm : 0), 0) || result.incentivePoolPpm !== sent.incentivePoolPpm || result.incentiveHurdleMinor !== sent.incentiveHurdleMinor
        // The payouts are the whole of what the buyout leaves for its owners. Without an exit there are none.
        || (result.computationStatus === "computed") !== (result.stakeholderPayouts !== null)
        || (result.stakeholderPayouts && Object.values(result.stakeholderPayouts).reduce((sum, value) => sum + BigInt(value), 0n) !== BigInt(result.lbo.equityProceedsMinor ?? "-1"))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return result.computationStatus === "computed" ? { status: "passed", reason: "valuation_output_recorded" } as const : { status: "blocked", reason: result.computationStatus } as const;
  }
  const expected = moneyContext.parse(moneyInputs[versionId] ? input[moneyInputs[versionId]] : input);
  if (versionId === "startup-1_0_0") {
    const startup = startupIdentity.parse(output);
    if (startup.modelVersion !== tag || startup.currency !== expected.currency || startup.minorDigits !== expected.minorDigits
        || startup.scenarioId !== input.scenarioId) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  const complete = Object.hasOwn(completeResults, versionId) ? completeResults[versionId] : undefined;
  if (complete) {
    const result = completeOutput.parse(output), sent = idsOf(input[complete.sent], "id");
    if (result.model !== complete.model || result.modelVersion !== tag || result.currency !== expected.currency || result.minorDigits !== expected.minorDigits
        || (complete.clauses && result.unresolvedClauseCount !== 0)
        || canonical(idsOf(result[complete.rows], complete.id)) !== canonical(complete.sorted ? sent.sort() : sent)) {
      throw new Error("valuation_output_identity_mismatch");
    }
    if (complete.cash && cashOutput.parse(output).fundingStatus === "unfunded") return { status: "blocked", reason: "unfunded" } as const;
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "fund-performance-1_0_1") {
    const result = performanceOutput.parse(output);
    if (result.modelVersion !== tag || result.currency !== expected.currency || result.minorDigits !== expected.minorDigits || result.asOfDate !== input.asOfDate
        || (["gross", "net"] as const).some(name =>
          canonical(result[name].sourceFlowIds) !== canonical(idsOf(z.looseObject({ flows: z.unknown() }).parse(input[name]).flows, "id").sort()))) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "debt-1_0_0") {
    const summary = versionIdentity.parse(output);
    if (summary.modelVersion !== tag || summary.currency !== expected.currency || summary.minorDigits !== expected.minorDigits) {
      throw new Error("valuation_output_identity_mismatch");
    }
    const observed = debtOutput.parse(output);
    return observed.computationStatus === "blocked"
      ? { status: "blocked", reason: observed.reason } as const
      : { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "ipo-1_0_0") {
    const summary = versionIdentity.parse(output);
    if (summary.modelVersion !== tag || summary.currency !== expected.currency || summary.minorDigits !== expected.minorDigits) {
      throw new Error("valuation_output_identity_mismatch");
    }
    if (ipoOutput.parse(output).priceSensitivity.every(price => price.computationStatus === "blocked_fee_funding")) {
      return { status: "blocked", reason: "blocked_fee_funding" } as const;
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (versionId === "working-capital-1_0_0") {
    const forecast = workingCapitalOutput.parse(output), sent = workingCapitalInput.parse(input).periods;
    if (forecast.modelVersion !== tag || forecast.periods.length !== sent.length || forecast.periods.some((period, index) =>
      period.modelVersion !== tag || period.currency !== expected.currency || period.minorDigits !== expected.minorDigits
        || period.startDate !== sent[index]!.startDate || period.endExclusive !== sent[index]!.endExclusive)) {
      throw new Error("valuation_output_identity_mismatch");
    }
    return { status: "passed", reason: "valuation_output_recorded" } as const;
  }
  if (["deposit-behavior-1_0_0", "lp-treasury-1_0_0", "quote-iv-black76-1_0_0"].includes(versionId)) {
    const refusal = proofRefusal.safeParse(output);
    if (refusal.success) {
      if (refusal.data.modelVersion !== tag) throw new Error("valuation_output_identity_mismatch");
      return { status: "blocked", reason: refusal.data.code } as const;
    }
  }
  const summary = outputIdentity.parse(output);
  if (summary.modelVersion !== tag || summary.currency !== expected.currency || summary.minorDigits !== expected.minorDigits) {
    throw new Error("valuation_output_identity_mismatch");
  }
  if (summary.computationStatus === "unavailable_no_identifiable_quotes") return { status: "inconclusive", reason: summary.computationStatus } as const;
  return ["computed", "funded_scenario", "computed_provisional", "computed_with_exclusions"].includes(summary.computationStatus)
    ? { status: "passed", reason: "valuation_output_recorded" } as const
    : { status: "blocked", reason: summary.computationStatus } as const;
}

const scenarioInputs = {
  "liquidation-1_0_0": { key: "opening_cash_minor", field: "openingCashMinor" },
  "real-options-1_0_0": { key: "asset_value_minor", field: "assetValueMinor" },
} as const;

function scenarioInput(versionId: string, snapshot: string, scenarioId: string, input: Record<string, unknown>) {
  const expected = scenarioInputs[versionId as keyof typeof scenarioInputs];
  if (!expected) throw new Error("valuation_scenario_binding_unavailable");
  const assumption = snapshotAssumptions(snapshot, scenarioId)?.get(expected.key);
  if (assumption?.unit !== "currency" || typeof assumption.value !== "number" ||
      !Number.isSafeInteger(assumption.value) || assumption.value < 0) throw new Error("valuation_scenario_binding_unavailable");
  const amountMinor = String(assumption.value);
  if (input[expected.field] !== amountMinor) throw new Error("valuation_scenario_input_mismatch");
  return { scenarioId, assumptionKey: expected.key, inputField: expected.field, amountMinor, source: assumption.source ?? null };
}

const historyBinding = z.object({
  modelVersion: z.number().int().positive().safe(),
  modelSnapshotDigest: Digest,
  scenario: z.object({ scenarioId: z.uuid() }).optional(),
});

export function isValuationArtifact(state: MemoryStore, artifactId: string) {
  return state.runOutputs.some(row => {
    const receipt = OutputReceipt.safeParse(row.receipt);
    if (!receipt.success || receipt.data.artifact.id !== artifactId) return false;
    const manifest = RunManifest.safeParse(state.runManifests.find(candidate => candidate.id === row.manifestId)?.manifest);
    return !manifest.success || manifest.data.body.parameters.execution === valuationExecution;
  });
}

export async function valuationAvailability(state: MemoryStore, scope: Scope, version: ModelVersion,
  definition: ModelDefinition | undefined, producers?: ValuationProducers, now = new Date()) {
  if (!supportsValuationVersion(version.id)) return { status: "blocked", reason: "valuation_version_unsupported" } as const;
  const producer = producers?.get(version.id);
  if (!producer) return { status: "blocked", reason: "valuation_runtime_unavailable" } as const;
  if (version.definitionId !== producer.definitionId || version.version !== producer.tag ||
      canonical(version.configuration) !== canonical(producer.configuration) || canonical(version.engine) !== canonical(producer.engine)) {
    return { status: "blocked", reason: "valuation_version_binding_mismatch" } as const;
  }
  const activations = await versionActivations(state, scope, definition, version);
  const active = activations.find(row => row.status === "active" && row.capability === "deterministic");
  if (!active) return { status: "blocked", reason: "valuation_activation_unavailable" } as const;
  // The register of model uses (#1543) can stop a version that is still activated. Stored runs stay readable.
  const stop = versionUseStop(state, scope, version.id, "deterministic", now);
  if (stop) return { status: "blocked", reason: stop } as const;
  return { status: "available", activationId: active.activationId, activationDigest: active.recordDigest,
    configuration: producer.configuration, runtimeEnvironmentDigest: producer.environmentDigest } as const;
}

type HistoryQuery = { modelId: string; scenarioId?: string; limit: number; after?: string };
type HistoryModel = { version: number; contentHash: string | null };
type HistoryRow = { id: string; runId: string; manifestId: string; attempt: unknown; manifest: RunManifest; result: unknown };

/** One line of the history, after its manifest, attempt and stored result are checked against each other. */
async function historyEntry(row: HistoryRow, scope: Scope, model: HistoryModel) {
  const manifest = await verifyManifest(row.manifest);
  const attempt = Attempt.parse(row.attempt);
  if (manifest.manifestId !== row.manifestId || canonical(manifest.body.scope) !== canonical(scope) ||
      attempt.manifestId !== manifest.manifestId || attempt.runId !== row.runId ||
      scopedDomainId(scope.projectId, attempt.id) !== row.id) throw new Error("valuation_history_binding_mismatch");
  const status = row.result ? ExperimentResult.parse(row.result).wire.status : null;
  const binding = historyBinding.parse(manifest.body.parameters);
  const revision = {
    status: model.contentHash === null ? "unavailable" : model.version === binding.modelVersion &&
      model.contentHash === binding.modelSnapshotDigest ? "current" : "stale",
    used: { modelVersion: binding.modelVersion, snapshotDigest: binding.modelSnapshotDigest },
    current: { modelVersion: model.version, snapshotDigest: model.contentHash },
  };
  return { runId: attempt.runId, manifestId: manifest.manifestId, attemptId: attempt.id, createdAt: attempt.createdAt, status,
    scenarioId: binding.scenario?.scenarioId ?? null, revision };
}

/** Reopen a page of retained runs for one workspace model and catalogue version. PostgreSQL reads only that page (#2307). */
export function valuationRunHistory(repository: Repository, principal: Principal, scope: Scope, versionId: string, query: HistoryQuery) {
  const { readAs } = repository;
  if (!readAs) return valuationRunHistoryFromState(repository, principal, scope, versionId, query);
  let reads!: TenantReads;
  const narrow: Repository = { ...repository, transaction: (tenantId, work) => readAs(tenantId, principal.subject, (state, named) => { reads = named; return work(state); }) };
  return createDomainAccess(narrow, principal, resolveProjectGrants)(async (_state, access) => {
    for (const permission of ["models:read", "runs:read"]) authorize(access, scope, permission);
    const { modelId, scenarioId, limit } = query;
    const model = await reads.valuationModel({ projectId: scope.projectId, modelId, versionId, scenarioId });
    if (!model) throw new Error("not_found");
    const found: HistoryRow[] = [];
    // One read, unless a stored manifest cannot be read as one. Those are left out, so another page of rows is needed.
    for (let after = query.after, more = true; more && found.length <= limit;) {
      const rows = await reads.valuationAttempts({ projectId: scope.projectId, modelId, versionId, execution: valuationExecution, scenarioId, after,
        limit: limit + 1, withResult: access.permissions.includes("evidence:read") });
      if (!rows) throw new Error("not_found");
      for (const row of rows) {
        const manifest = RunManifest.safeParse(row.manifest);
        if (manifest.success) found.push({ ...row, manifest: manifest.data });
      }
      more = rows.length > limit;
      after = rows.at(-1)?.runId;
    }
    const page = found.slice(0, limit);
    const runs = await Promise.all(page.map(row => historyEntry(row, scope, model)));
    return { modelId, modelVersionId: versionId, runs, next: found.length > limit ? page.at(-1)!.runId : null };
  }, scope.projectId);
}

/** The same page from the whole state of the organisation: for a store without narrow reads, and to compare against. */
export function valuationRunHistoryFromState(repository: Repository, principal: Principal, scope: Scope, versionId: string, query: HistoryQuery) {
  const transaction = createDomainAccess(repository, principal, resolveProjectGrants);
  return transaction(async (state, access) => {
    for (const permission of ["models:read", "runs:read"]) authorize(access, scope, permission);
    const model = state.models.find(row => row.id === query.modelId && row.projectId === scope.projectId &&
      row.organizationId === scope.tenantId);
    const hasVersion = state.registryModelVersions.some(row => row.projectId === scope.projectId &&
      row.organizationId === scope.tenantId && row.id === scopedDomainId(scope.projectId, versionId));
    if (!model || !hasVersion || (query.scenarioId && !state.scenarios.some(
      row => row.id === query.scenarioId && row.modelId === model.id))) throw new Error("not_found");

    const manifests = new Map<string, RunManifest>();
    for (const row of state.runManifests) {
      if (row.organizationId !== scope.tenantId || row.projectId !== scope.projectId) continue;
      const manifest = RunManifest.safeParse(row.manifest);
      if (manifest.success && manifest.data.body.modelVersionId === versionId &&
          manifest.data.body.parameters.execution === valuationExecution && manifest.data.body.parameters.modelId === query.modelId) {
        const binding = historyBinding.parse(manifest.data.body.parameters);
        if (!query.scenarioId || binding.scenario?.scenarioId === query.scenarioId) manifests.set(row.id, manifest.data);
      }
    }

    // A replay (#1265) is a child attempt of the same run: the history lists the run's own attempt, never a replay.
    const candidates = state.runAttempts.filter(row => row.organizationId === scope.tenantId &&
      row.projectId === scope.projectId && row.parentAttemptId === null && manifests.has(row.manifestId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() ||
        a.runId.localeCompare(b.runId) || a.id.localeCompare(b.id));
    const runs = new Map<string, (typeof candidates)[number]>();
    for (const candidate of candidates) {
      if (!runs.has(candidate.runId)) runs.set(candidate.runId, candidate);
    }
    const ordered = [...runs.values()];
    const cursor = query.after === undefined ? -1 : ordered.findIndex(row => row.runId === query.after);
    if (query.after !== undefined && cursor === -1) throw new Error("not_found");
    const page = ordered.slice(cursor + 1, cursor + 1 + query.limit);
    const results = await Promise.all(page.map(row => historyEntry({ ...row, manifest: manifests.get(row.manifestId)!,
      result: access.permissions.includes("evidence:read") && state.experimentResults.find(result =>
        result.organizationId === scope.tenantId && result.projectId === scope.projectId &&
        result.attemptId === row.id && result.runId === row.runId && result.manifestId === row.manifestId)?.result }, scope, model)));
    const next = cursor + 1 + page.length < ordered.length ? page.at(-1)!.runId : null;
    return { modelId: query.modelId, modelVersionId: versionId, runs: results, next };
  }, scope.projectId);
}

/** One receipt-bearing catalogue valuation over caller-supplied inputs. */
export async function executeValuation(repository: Repository, principal: Principal, scope: Scope,
  versionId: string, key: string, body: unknown, producers: ValuationProducers | undefined,
  resolveDefinition: (id: string) => ModelDefinition | undefined, signal?: AbortSignal) {
  if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required");
  const request = ValuationRequest.parse(body);
  const requestDigest = await digest("valuation-request-v1", { versionId, request });
  const valuationDate = request.datasetSnapshotId ? z.iso.date().parse(request.input.valuationDate) : null;
  const requestInputSha256 = await bytesDigest(Buffer.from(canonical(request.input)));
  const inputSha256 = request.datasetSnapshotId ? requestInputSha256 : null;
  const runId = await digest("valuation-idempotency-v1", { scope, subject: principal.userId, key });
  const tx = createDomainAccess(repository, principal, resolveProjectGrants);
  async function context(state: MemoryStore) {
    const model = state.models.find(row => row.id === request.modelId && row.projectId === scope.projectId && row.organizationId === scope.tenantId);
    const registry = state.registryModelVersions.find(row => row.projectId === scope.projectId && row.id === scopedDomainId(scope.projectId, versionId));
    if (!model || !registry) throw new Error("not_found");
    const modelVersion = state.modelVersions.find(row => row.modelId === model.id && row.version === request.modelVersion);
    const snapshot = modelVersion && state.artifacts.find(row => row.modelId === model.id && row.modelVersion === request.modelVersion &&
      row.kind === "version_snapshot" && modelVersion.artifactUri === `/v1/artifacts/${row.id}`);
    if (!modelVersion || !snapshot || model.version !== request.modelVersion || modelVersion.contentHash !== model.contentHash ||
        snapshot.sha256 !== model.contentHash || await bytesDigest(Buffer.from(snapshot.content)) !== snapshot.sha256) {
      throw new Error("valuation_model_revision_changed");
    }
    if (request.scenarioId && !state.scenarios.some(row => row.id === request.scenarioId && row.modelId === model.id)) {
      throw new Error("not_found");
    }
    const scenario = request.scenarioId ? scenarioInput(versionId, snapshot.content, request.scenarioId, request.input) : null;
    const version = ModelVersion.parse(registry.body);
    const availability = await valuationAvailability(state, scope, version, resolveDefinition(version.definitionId), producers);
    if (availability.status === "blocked") throw new Error(availability.reason);
    return { availability, evidenceEnvironment: version.environment, snapshotDigest: modelVersion.contentHash, scenario };
  }
  async function admittedContext(state: MemoryStore, access: Parameters<typeof authorize>[0]) {
    const modelBinding = await context(state);
    const datasets = [];
    if (request.datasetSnapshotId && inputSha256 && valuationDate) {
      authorize(access, scope, "datasets:read");
      datasets.push(bindFinancialSnapshotInput(state, scope, request.datasetSnapshotId, inputSha256, valuationDate, new Date()));
    }
    return { ...modelBinding, datasets, inputAsOf: datasets[0] ? snapshotAsOf(state, scope, datasets[0].snapshotId) : null };
  }
  async function previous(state: MemoryStore, datasets: Awaited<ReturnType<typeof admittedContext>>["datasets"]) {
    const prior = state.runAttempts.find(row => row.runId === runId && row.projectId === scope.projectId && row.parentAttemptId === null);
    if (!prior) return;
    const manifest = await verifyManifest(state.runManifests.find(row => row.id === prior.manifestId)?.manifest);
    if (manifest.body.parameters.requestDigest !== requestDigest) throw new Error("idempotency_conflict");
    if (canonical(manifest.body.datasets) !== canonical(datasets)) throw new Error("dataset_use_denied");
    const result = ExperimentResult.parse(state.experimentResults.find(row => row.attemptId === prior.id)?.result);
    const stored = state.runOutputs.find(row => row.attemptId === prior.id);
    return { manifest, attempt: Attempt.parse(prior.attempt), result, receipt: stored ? OutputReceipt.parse(stored.receipt) : null };
  }
  function check(access: Parameters<typeof authorize>[0]) {
    if (access.subjectId !== principal.userId) throw new Error("not_found");
    for (const permission of ["models:read", "runs:read", "runs:write"]) authorize(access, scope, permission);
  }
  const admitted = await tx(async (state, access) => {
    check(access);
    const binding = await admittedContext(state, access);
    const existing = await previous(state, binding.datasets);
    // A run stored earlier is returned as it is. A new one for a version that needs a dataset must bind it.
    if (!existing) requireDataBinding(producers!.get(versionId)!.dataRequirement, binding.datasets.length);
    return { binding, existing };
  }, scope.projectId);
  if (admitted.existing) return { ...admitted.existing, replayed: true };
  const producer = producers!.get(versionId)!;
  const { binding } = admitted;
  // Manifest v2 (#1266): the request is one input, taken from the bound snapshot or typed in by the caller. A recorded
  // scenario assumption is caller-supplied too: a project member entered it, and no dataset holds it.
  const [dataset = null] = binding.datasets;
  const inputs = [
    { name: "valuation_input", origin: dataset ? "source_snapshot" : "caller_supplied", sha256: requestInputSha256, asOf: binding.inputAsOf, dataset },
    ...(binding.scenario ? [{ name: "scenario_assumption", origin: "caller_supplied", sha256: await digest("valuation-scenario-assumption-v1", binding.scenario),
      asOf: null, dataset: null }] : []),
  ];
  const manifest = await buildManifestV2({
    manifestVersion: MANIFEST_V2, protocol: null, cutoff: null, split: null, randomness: { kind: "deterministic" },
    dependencies: producer.dependencies, runtimeProfile: producer.runtimeProfile, inputs,
    schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: producer.definitionId, modelVersionId: versionId,
    sourceRevision: producer.sourceRevision, sourceDigest: producer.sourceDigest, environmentDigest: producer.environmentDigest,
    engine: producer.engine, datasets: binding.datasets, transforms: [], numericalSemanticsId: versionId,
    parameters: { execution: valuationExecution, requestDigest, modelId: request.modelId, modelVersion: request.modelVersion,
      modelSnapshotDigest: binding.snapshotDigest, ...(inputSha256 ? { inputSha256, datasetValuationDate: valuationDate } : { input: request.input }),
      configuration: binding.availability.configuration,
      activationId: binding.availability.activationId, admissionEnvironment: binding.evidenceEnvironment,
      ...(binding.scenario && { scenario: binding.scenario }) },
    policies: [binding.availability.activationDigest],
    ceilings: { cpuSeconds: 10, memoryBytes: 134_217_728, wallSeconds: 10, artifactBytes: valuationArtifactBytes, gpuCount: 0, spendingMicros: "0" },
    requestedAssurance: request.proofRequired ? "genuine_proof" : "none",
  }, { datedInputs: dataset ? ["valuation_input"] : [] });
  const attempt = Attempt.parse({ id: randomUUID(), runId, manifestId: manifest.manifestId,
    parentAttemptId: null, createdAt: new Date().toISOString() });
  let status: "blocked" | "failed" | "inconclusive" | "passed" = "blocked";
  let reason = "UNSUPPORTED_CAPABILITY";
  let exitCode: number | null = null;
  let content = "";
  let place: string | null = null;
  let receipt: OutputReceipt | null = null;
  let financialMetrics: ExperimentResult["metrics"] = [];
  if (!request.proofRequired) {
    status = "failed";
    reason = "valuation_producer_or_artifact_validation_failed";
    try {
      const outcome = await producer.produce(request.input, signal);
      exitCode = outcome.exitCode;
      if ("reason" in outcome) { reason = outcome.reason; place = outcome.place ?? null; }
      else {
        const observed = checkedOutput(versionId, producer.tag, request.input, outcome.output);
        if (producer.definitionId === "model-fund-cash-flow-modeler") {
          financialMetrics = fundCashObservations(request.input, outcome.output);
        }
        content = canonical({ runId, attemptId: attempt.id, manifestId: manifest.manifestId, modelVersionId: versionId, output: outcome.output });
        const bytes = Buffer.from(content);
        if (bytes.length > valuationArtifactBytes) throw new Error("valuation_artifact_limit");
        receipt = OutputReceipt.parse({ id: randomUUID(), scope, runId, attemptId: attempt.id, manifestId: manifest.manifestId, modelVersionId: versionId,
          createdAt: new Date().toISOString(), artifact: { id: randomUUID(), bytes: bytes.length, sha256: await bytesDigest(bytes), mediaType: "application/json" } });
        ({ status, reason } = observed);
      }
    } catch {
      // Retain the attempt with its actual process status and no accepted artifact.
    }
  }
  const plan = ExperimentPlan.parse({
    schemaVersion: "gefi.domain.v1", id: runId, version: "valuation-v1", scope, manifestId: manifest.manifestId,
    criteria: [{ id: "valuation_artifact", metricId: "artifact_valid", unit: "boolean", operator: "eq", threshold: 1,
      description: "The pinned producer returned a bounded artifact with matching model and money context." },
      ...(producer.definitionId === "model-fund-cash-flow-modeler" ? ["fund_cash_bridge_violations", "fund_lp_bridge_violations", "fund_recycling_bridge_violations", "fund_nav_bridge_violations"].map(id => ({
        id, metricId: id, unit: "violations", operator: "eq", threshold: 0,
        description: "Exact BigInt conservation readback against supplied assumptions, zero-opening fund and LP commitments; no empirical performance criterion.",
      })) : [])],
    requiredArtifactRoles: ["valuation_result"], requiredSuite: false,
  });
  const configurationDigest = await digest("configuration", manifest.body.parameters);
  const criteriaDigest = await digest("criteria", plan.criteria);
  return tx(async (state, access, actor) => {
    check(access);
    const current = await admittedContext(state, access);
    if (canonical(current.datasets) !== canonical(binding.datasets)) throw new Error("dataset_use_denied");
    if (canonical(current) !== canonical(binding)) throw new Error("valuation_model_revision_changed");
    const existing = await previous(state, current.datasets);
    if (existing) return { ...existing, replayed: true };
    if (!request.proofRequired && signal?.aborted) {
      status = "failed";
      reason = "valuation_request_cancelled";
      receipt = null;
      content = "";
      financialMetrics = [];
    }
    const result = ExperimentResult.parse({
      schemaVersion: "gefi.domain.v1", id: randomUUID(), experimentId: plan.id, experimentVersion: plan.version, scope,
      wire: { schemaVersion: CONTRACT_VERSION, runId, status, reason, sourceRevision: producer.sourceRevision },
      attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId,
      environmentDigest: producer.environmentDigest, dataVersions: binding.datasets.map(dataset => dataset.snapshotId),
      configurationDigest, criteriaDigest,
      metrics: status === "blocked" ? [] : [{ id: "artifact_valid", value: status === "passed" ? 1 : 0,
        unit: "boolean", denominator: null, interval: null }, ...financialMetrics],
      artifacts: receipt ? [{ role: status === "passed" ? "valuation_result" : "valuation_diagnostic", receiptId: receipt.id }] : [],
      suite: null, processExitCode: exitCode,
      startedAt: attempt.createdAt, completedAt: new Date().toISOString(),
      states: { computation: status, proof: request.proofRequired ? "blocked" : "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: [...(place === null || reason === "valuation_request_cancelled" ? [] : [refusalNote(place)]), inputSha256
        ? "The execution input matches a provider-enrolled snapshot commitment. No prediction claim or complete-workload proof."
        : "Caller-supplied inputs only. No external datasets, prediction claim or complete-workload proof.",
        "The adapter enforces a subprocess deadline and output limit. CPU and memory ceilings are declared."],
    });
    const createdAt = new Date(attempt.createdAt);
    const common = { organizationId: scope.tenantId, projectId: scope.projectId, manifestId: manifest.manifestId };
    const attemptId = scopedDomainId(scope.projectId, attempt.id);
    const planId = scopedDomainId(scope.projectId, `${plan.id}:${plan.version}`);
    await admitNewRunManifest(state, manifest, { organizationId: scope.tenantId, projectId: scope.projectId, createdAt });
    state.runAttempts.push({ ...common, id: attemptId, runId, parentAttemptId: null, attempt, createdAt });
    state.experimentPlans.push({ ...common, id: planId, plan, createdAt });
    state.experimentResults.push({ ...common, id: scopedDomainId(scope.projectId, result.id), planId, attemptId, runId, result, createdAt });
    if (receipt) {
      const { artifact } = receipt;
      state.artifacts.push({ id: artifact.id, organizationId: scope.tenantId, modelId: request.modelId, modelVersion: request.modelVersion,
        kind: "export", content, sha256: artifact.sha256, mediaType: artifact.mediaType, createdBy: actor.userId, createdAt });
      state.runOutputs.push({ ...common, id: scopedDomainId(scope.projectId, receipt.id), attemptId, runId, receipt, createdAt: new Date(receipt.createdAt) });
    }
    appendAuditEvent(state, { organizationId: scope.tenantId, actorId: actor.userId, kind: `financial.valuation.${status}`,
      subjectType: "valuation_run", subjectId: runId, payload: { manifestId: manifest.manifestId, receiptId: receipt?.id ?? null }, createdAt });
    return { manifest, attempt, result, receipt, replayed: false };
  }, scope.projectId);
}
