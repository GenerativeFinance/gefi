"""Check the Session 02 GF-M85/86/87/88/91 frozen references against their declared cutoffs.

Each case is evaluated at its own information cutoff: the wallet graph and protocol as-of
dates, the depeg monitor as-of timestamp, the end of the underwriting experience window and
the Monte Carlo simulation start date. Monte Carlo floating diagnostics replay only in their
pinned math environment, so that study re-executes every declared exact and tolerance check
instead of requiring byte-identical archived observations.
"""
from datetime import datetime, timedelta

from frozen_owner_study import frozen_report, study_split
from harness import Protocol, Sample


def _instant(value):
    return value if "T" in value else value + "T00:00:00Z"


def _after(value, seconds):
    moment = datetime.fromisoformat(_instant(value).replace("Z", "+00:00")) + timedelta(seconds=seconds)
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


STUDIES = {
    "wallet-risk-2026-12-04": {
        "experiment": "GF-M85", "producer": "gefi_quant.wallet_risk.wallet_risk",
        "input_digest": "40b385ed68030004020f71880fc0662dd865afcbf7ecf53d18ebf179372adb69",
        "archive_digest": "05239cd245bd042d6bd9ff1604917933147689c6f1c7923e0382b8a081b1fc78",
        "universe": "Synthetic chain-scoped transfer graphs with declared block ranges and finality depth.",
        "costs": "No fees or valuation; exposure in integer token base units.",
        "horizon": "As-of graph cutoff with declared head block and confirmations",
        "baseline": "session02-independent-wallet-graph-hand-reference",
        "cutoff": lambda c: c["asOfDate"], "vintage": lambda c: f'{c["chain"]}-{c["blockRange"]["toBlock"]}',
        "units": {
            "dimensions.0.inbound.indirectLargestSinglePathUpperBoundBaseUnits": "token base units single-path upper bound",
            "dimensions.0.inbound.sources.0.evidencePath": "ordered transfer identities",
            "dimensions.0.exposureState": "tagged exposure state",
            "dimensions.1.inbound.directObservedBaseUnitsByAttributionBasis.observed_attribution": "token base units",
            "dimensions.1.outbound.directObservedBaseUnitsByAttributionBasis.observed_attribution": "token base units",
            "dimensions.2.inbound.sources.0.attribution.clusterId": "inferred cluster identity",
            "dimensions.3.inbound.directObservedBaseUnitsByAttributionBasis.inferred_cluster": "token base units",
            "inboundReconciliation.unattributedCounterpartyBaseUnits": "token base units",
            "reasonCodes": "ordered manual-review reason codes",
            "labelDecisions.4.status": "tagged label decision", "labelDecisions.5.status": "tagged label decision",
            "labelDecisions.6.status": "tagged label decision", "labelDecisions.7.status": "tagged label decision",
            "uncertainClusterLinks.0.clusterId": "uncertain cluster identity",
            "excludedTransfers.2.reason": "tagged transfer exclusion",
            "unresolvedBridgeBoundaries.0.transferId": "bridge transfer identity",
            "compositeScore": "absent composite score",
            "addressValidation": "tagged address validation method",
            "errorCode": "controlled outcome code", "field": "input rejection field",
            "computationStatus": "tagged wallet outcome", "code": "capability status code",
        },
    },
    "depeg-monitor-2026-12-04": {
        "experiment": "GF-M86", "producer": "gefi_quant.depeg_monitor.depeg_monitor",
        "input_digest": "8e7f355a39141a0cf478127a2fce059f20f632ebf71287d2e387d5eb96191f40",
        "archive_digest": "13f105809ee1d129e5468339a2b24c90fd7308bb663b154c25ebf3b40782df02",
        "universe": "Synthetic timestamped venue quotes, FX prints, peg history and reserve documents.",
        "costs": "Observed quotes only; no execution, fees or stress forecast.",
        "horizon": "As-of monitor timestamp with declared staleness limits",
        "baseline": "session02-independent-peg-deviation-hand-reference",
        "cutoff": lambda c: c["asOf"], "vintage": lambda c: f'{c["stablecoin"]}-{c["asOf"]}',
        "units": {
            "deviationBps": "rational basis points of reference value or null",
            "deviationBpsPosted": "half-even basis points of reference value",
            "crossVenueDispersionBpsPosted": "half-even basis points of reference value",
            "retainedDepthPegPosted": "peg currency at reporting precision",
            "venueDecisions.0.decision": "tagged venue decision", "venueDecisions.2.decision": "tagged venue decision",
            "venueDecisions.3.decision": "tagged venue decision", "venueDecisions.4.decision": "tagged venue decision",
            "venueDecisions.5.decision": "tagged venue decision", "venueDecisions.2.fx.sourceId": "FX source identity",
            "reserve.ageDays": "calendar days since attestation period end", "reserve.status": "tagged reserve freshness",
            "reserve.notYetPublishedAtCutoff": "document identities", "peg.pegCurrency": "ISO 4217 peg currency",
            "alert.action": "tagged alert transition", "alert.state": "tagged alert state", "alert.alertId": "alert identity",
            "alert.notify": "notification flag", "stressForecast": "absent stress forecast",
            "errorCode": "controlled outcome code", "field": "input rejection field",
            "computationStatus": "tagged monitor outcome", "code": "capability status code",
        },
    },
    "defi-protocol-risk-2026-12-04": {
        "experiment": "GF-M87", "producer": "gefi_quant.defi_protocol_risk.defi_protocol_risk",
        "input_digest": "97054e868466a27ea931f7f2140f0db682b0f9bb37c3f37d5ed26ddc1e5f0e0b",
        "archive_digest": "8dbb9510961e0bf3dfe4d4c6a09221f69604cf0165462489ed767b48a3ec27e0",
        "universe": "Synthetic pinned contract code, dated assessments, incidents, dependencies and stress positions.",
        "costs": "Instantaneous price gap with no liquidation before the shock; no fees.",
        "horizon": "As-of assessment date with declared lookback and maximum assessment age",
        "baseline": "session02-independent-protocol-dimension-hand-reference",
        "cutoff": lambda c: c["asOfDate"], "vintage": lambda c: f'{c["protocolId"]}-{c["asOfDate"]}',
        "units": {
            "dimensions.smart_contract.tier": "tagged dimension tier",
            "dimensions.smart_contract.assessments.0.status": "tagged assessment validity",
            "dimensions.smart_contract.assessments.2.status": "tagged assessment validity",
            "dimensions.governance.tier": "tagged dimension tier", "dimensions.oracle.tier": "tagged dimension tier",
            "dimensions.incidents.tier": "tagged dimension tier",
            "dimensions.dependencies.hhi": "dimensionless rational concentration index",
            "dimensions.economic.scenarios.0.badDebtMinor": "USD posted minor units",
            "dimensions.economic.scenarios.1.badDebtMinor": "USD posted minor units",
            "composite.score0To100": "rational aggregation-policy points 0-100",
            "composite.tier": "tagged composite tier", "composite.criticalFloorApplied": "critical floor flag",
            "unresolvedDimensions": "unresolved dimension names", "computationStatus": "tagged protocol outcome",
            "errorCode": "controlled outcome code", "field": "input rejection field", "code": "capability status code",
        },
    },
    "underwriting-pricing-2026-12-04": {
        "experiment": "GF-M91", "producer": "gefi_quant.underwriting_pricing.underwriting_pricing",
        "input_digest": "7e14c8fd821fd1e1defbd09cf20a8c9102e287cb3c886f07e95b0975b25f25b4",
        "archive_digest": "a2dd9e022a1e772c0d08854b9fead0c682592bda88228321edea35f0b72cc99d",
        "universe": "Synthetic policies, claims and rating cells under one declared coverage form.",
        "costs": "Supplied fixed and variable expense ratios and risk margin.",
        "horizon": "Experience window end; quoted exposure period after the cutoff",
        "baseline": "session02-independent-technical-premium-hand-reference",
        "cutoff": lambda c: c["experienceWindow"]["endExclusive"], "vintage": lambda c: c["ratingPolicy"]["policyId"],
        "units": {
            "cells.0.earnedExposureYears": "rational exposure-unit years ACT/365F",
            "cells.0.credibility": "dimensionless rational credibility",
            "cells.0.technicalRatePerExposureYearMinor": "USD rational minor units per exposure-unit year",
            "cells.1.technicalRatePerExposureYearMinor": "USD rational minor units per exposure-unit year",
            "cells.2.credibility": "dimensionless rational credibility",
            "cells.2.technicalRatePerExposureYearMinor": "USD rational minor units per exposure-unit year",
            "portfolio.largeLossLoadRatio": "dimensionless rational load",
            "quote.rawPremiumMinor": "USD rational minor units", "quote.premiumMinor": "USD posted minor units or null",
            "excludedClaims.0.claimId": "claim identity", "computationStatus": "tagged pricing outcome",
            "errorCode": "controlled outcome code", "field": "input rejection field", "code": "capability status code",
        },
    },
    "monte-carlo-2026-12-04": {
        "experiment": "GF-M88", "producer": "gefi_quant.monte_carlo.monte_carlo", "exact_archive": False,
        "input_digest": "21734403e3c2b08dc7c62ce48f9d0b66e4e838a8b46bb63429bb2cda0de5d1e7",
        "archive_digest": "f255fe2186123c01b36be3bac80deab85c39ec635d6464f33f061f691707eb27",
        "universe": "Synthetic dimensionless geometric index processes with a portable PCG32 seed and stream.",
        "costs": "No cash flows, fees or calibration; synthetic index levels only.",
        "horizon": "Declared ACT/365F step grid from the simulation start date",
        "baseline": "session02-mpmath-analytic-gbm-moment-reference",
        "cutoff": lambda c: c["startDate"], "vintage": lambda c: f'seed{c["seed"]}-stream{c["stream"]}',
        "units": {
            "terminal.0.terminalMean": "dimensionless index level", "terminal.0.terminalSampleVariance": "squared index level or null",
            "terminal.0.meanStandardError": "index level or null", "terminal.0.analyticMean": "dimensionless index level",
            "terminal.1.analyticMean": "dimensionless index level", "terminal.0.analyticSecondMoment": "squared index level",
            "terminal.0.terminalSecondMoment": "squared index level", "terminal.0.meanErrorFromDeclaredProcess": "index level",
            "terminal.0.quantileStandardErrorMethod": "tagged quantile uncertainty method",
            "terminal.0.batchPathsUsed": "path count", "meanPath": "dimensionless index levels by step and state",
            "samplePaths.0.levels.1.0": "dimensionless index level", "failedSampleCount": "path count",
            "endDate": "ISO date", "errorCode": "controlled outcome code", "field": "input rejection field",
        },
    },
}


def _split(profile, study):
    def make(cases):
        protocol = Protocol(
            profile, "v1", "2025-01-01T00:00:00Z", "2025-07-01T00:00:00Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z",
            0, tuple(case["id"] for case in cases), study["universe"], study["costs"], study["horizon"],
            "criterion comparisons", study["baseline"], (0,),
        )
        samples = []
        for case in cases:
            cutoff = _instant(study["cutoff"](case["input"]))
            # The frozen reference is evaluated immediately after its information cutoff.
            samples.append(Sample(case["id"], case["id"], cutoff, cutoff, _after(cutoff, 1), study["vintage"](case["input"]), (0,), 0))
        return study_split(protocol, samples)
    return make


def run_s02_model_reference(profile):
    study = STUDIES[profile]
    return frozen_report(profile, study["input_digest"], study["archive_digest"], study["units"], _split(profile, study),
                         study["experiment"], study["producer"], require_exact_archive=study.get("exact_archive", True))


def run_s02_model_references():
    return [run_s02_model_reference(profile) for profile in STUDIES]
