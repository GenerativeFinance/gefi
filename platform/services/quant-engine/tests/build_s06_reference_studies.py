"""Write the Session 06 reference-study inputs with hand-derived expectations.

The cases are the hand-computed reference cases already kept beside each owner
test (`cases()` in tests/test_m4[2-5]_* and tests/test_m6[1-8]_*). No producer
output is copied. Each case's `reference` text gives the independent derivation.
Existing inputs are never overwritten: version the next study instead.

UNITS maps every checked result path to its unit. The financial-tier gate
requires that the set of check paths equals this map exactly, so a new check
without a declared unit fails admission.
"""
import importlib
import json
import re
import sys
from pathlib import Path

FOLDER = Path(__file__).parent / 'reference_studies'
DATE = '2026-12-04'

# Ordered (regex, unit) rules; the first full match wins. Paths are the dotted check paths.
UNIT_RULES = [
    (r'errorCode', 'controlled outcome code'),
    (r'(.*\.)?computationStatus', 'tagged computation outcome'),
    # GF-M42 project finance sensitivity
    (r'(base|scenarios\.\d+)(\.delta)?\.minimumOperationDscr', 'dimensionless exact rational DSCR'),
    (r'scenarios\.\d+\.(delta\.)?(sponsorDistributionsMinor|totalFundingShortfallMinor|debtTailMinor)', 'USD minor units'),
    (r'scenarios\.\d+\.(delta\.newBreachDates|breachDates)', 'ISO covenant test dates'),
    (r'scenarios\.\d+\.cashResidualsZero', 'cash conservation flag'),
    (r'scenarios\.\d+\.(operatingDriversDroppedBeyondHorizon|periodsComputed|trappedPeriods)', 'period count'),
    # GF-M43 tariff escalation
    (r'periods\.\d+\.(contractual|assumed|applied)TariffMinorPerUnit|periods\.\d+\.capMinorPerUnit', 'USD minor units per quantity unit'),
    (r'periods\.\d+\.(cumulativeContractualFactor|rawIndexedGrowth|periodGrowth)', 'dimensionless exact rational factor'),
    (r'periods\.\d+\.realAppliedTariffBasePeriodMinorPerUnit\.(numerator|denominator)', 'period-0 USD minor units per quantity unit (rational part)'),
    (r'periods\.\d+\.(growthBounded|capBinding)', 'boolean bound flag'),
    # GF-M44 PPA settlement
    (r'periods\.\d+\.(totalRevenueMinor)', 'USD posted minor units'),
    (r'periods\.\d+\.(marketRevenueMinorExact|baseloadShortfallPurchaseMinorExact|roundingAdjustmentMinor)', 'USD exact rational minor units'),
    (r'periods\.\d+\.(suspendedContractMwh|baseloadShortfallMwh)\.numerator', 'MWh exact rational numerator'),
    (r'periods\.\d+\.negativePriceBlocks', 'block count'),
    # GF-M45 appraisal
    (r'appraised\.inventoryMarkMinorExact', 'USD exact rational minor units'),
    (r'(appraised|realised)\.(terminalValueMinor|appraisedProfitMinor|developerProfitMinor)', 'USD minor units'),
    (r'appraised\.appraisedMoic', 'dimensionless exact rational multiple'),
    (r'appraised\.label', 'tagged appraisal label'),
    # GF-M61 merger arbitrage
    (r'spread\.(considerationPerShare|spreadPerShare)\.exact|scenarios\.\d+\.downsidePerShare\.exact', 'quote currency per target share exact rational'),
    (r'spread\.(spreadPercent|annualisedSpreadToExpectedClose)\.exact', 'decimal fraction exact rational'),
    (r'spread\.daysToExpectedClose', 'calendar days'),
    (r'spread', 'absent spread when suspended'),
    (r'acquirerExposure\.acquirerSharesPerTargetShare\.exact', 'acquirer shares per target share exact rational'),
    (r'acquirerExposure\.considerationSensitivityPerAcquirerPriceUnit\.exact', 'consideration per acquirer price unit exact rational'),
    (r'scenarios\.\d+\.breakevenCompletionLevel\.exact', 'dimensionless breakeven level, not a probability'),
    (r'considerationRegime|signalStatus|suspensionReasons|outcome\.visibility', 'tagged signal state'),
    (r'activeTermsId|timeline\.\d+\.id', 'terms or event identity'),
    (r'futureTermsExcluded|eventsAfterCutoffExcluded', 'excluded record count'),
    (r'outcome\.usedInSignal', 'label leakage flag'),
    # GF-M62 FX triangular
    (r'cycles\.\d+\.path', 'ordered ISO 4217 currency cycle'),
    (r'cycles\.\d+\.grossFactorAfterFees\.exact', 'dimensionless exact rational factor'),
    (r'cycles\.\d+\.netBps\.exact', 'basis points exact rational'),
    (r'cycles\.\d+\.(limitingStartNotional|finalAmount|netPnLStartCurrency)\.exact|cycles\.\d+\.partialFills\.\d+\.(finalStartCurrencyAmount|startCurrencyPnLExcludingResidual)\.exact', 'start currency units exact rational'),
    (r'cycles\.\d+\.partialFills\.\d+\.residualInventory\.[A-Z]{3}\.exact', 'residual currency units exact rational'),
    (r'cycles\.\d+\.status', 'tagged cycle status'),
    (r'cycles\.\d+\.staleQuoteIds', 'quote identities'),
    (r'opportunityCount|staleRejectionCount', 'cycle count'),
    # GF-M63 calendar spread
    (r'(spreadPerUnit|positionValue|carry\.seasonalAdjustmentSpread)\.exact', 'price units exact rational'),
    (r'carry\.netCarryRate\.exact', 'continuous annual rate exact rational'),
    (r'carry\.fairSpreadPerUnit|modelLegValuesPerUnit\.(near|far)|modelPositionValue', 'price units (float)'),
    (r'carry\.impliedCarryRateBetweenExpiries', 'continuous annual rate (float)'),
    (r'sensitivities\.spotDeltaCurrencyPerSpotUnit', 'currency per spot unit (float)'),
    (r'scenarios\.\d+\.pnl\.exact', 'currency exact rational'),
    (r'rollSchedule\.rollDate', 'ISO roll date'),
    # GF-M64 vol arb
    (r'quotes\.\d+\.(modelPrice|priceResidualMidMinusModel|grossEdgePerUnit|netEdgePerUnit)', 'option price units (float)'),
    (r'quotes\.\d+\.volPointResidual', 'volatility points (float)'),
    (r'quotes\.\d+\.(role|classification)', 'tagged quote state'),
    (r'fit\.(holdoutCount|calibrationCount)', 'quote count'),
    (r'arbitrageDiagnostics(\.\d+\.type)?', 'tagged arbitrage diagnostic'),
    # GF-M65 market making
    (r'variants\.\d+\.quotes\.\d+\.price\.value', 'price units on tick (float view)'),
    (r'variants\.\d+\.finalInventory', 'instrument units'),
    (r'variants\.\d+\.(finalCash|pnl\.(total|spreadCapture|inventory|adverseSelectionCost))\.exact', 'currency exact rational'),
    (r'variants\.\d+\.fills', 'ordered simulated fill records'),
    # GF-M66 HFT signal
    (r'signalByDelay\.\d+\.samples\.\d+\.imbalance\.exact', 'dimensionless depth imbalance exact rational'),
    (r'signalByDelay\.\d+\.samples\.\d+\.(mid|microprice|label\.midChange)\.exact', 'price units exact rational'),
    (r'signalByDelay\.\d+\.(meanSquaredError|zeroForecastMeanSquaredError)\.exact', 'squared price units exact rational'),
    (r'replayDiagnostics\.(duplicates|gaps|missingMessages|outOfOrder)', 'message count'),
    (r'signalByDelay\.\d+\.samples\.\d+\.status', 'tagged sample status'),
    (r'signalByDelay\.\d+\.emittedCount', 'sample count'),
    # GF-M67 multifactor ranking
    (r'rankedOrder|tieGroups|excluded\.\d+\.id|ranking\.\d+\.id', 'ordered security identities'),
    (r'ranking\.\d+\.(score|contributions\.[a-z]+)', 'dimensionless weighted z-score (float)'),
    (r'ranking\.\d+\.rank', 'competition rank'),
    (r'ranking\.\d+\.effectiveWeights', 'dimensionless exact rational weights'),
    (r'ranking\.\d+\.coverage|coverage\.(ranked|lookAheadObservationsExcluded)|normalisation\.\d+\.clippedCount', 'count'),
    (r'normalisation\.\d+\.upperClip', 'factor units (float)'),
    # GF-M68 momentum screener
    (r'securities\.\d+\.(priceMomentum|earningsSurprise)\.exact', 'decimal return or standardised surprise exact rational'),
    (r'securities\.\d+\.(priceWindow\.(start|end)PriceDate|surpriseSource\.expectationSnapshotDate)', 'ISO observation date'),
    (r'securities\.\d+\.surpriseSource\.fiscalPeriod', 'fiscal period identity'),
    (r'securities\.\d+\.combinedPercentile\.exact|topBucket\.maxSectorShare\.exact', 'dimensionless exact rational share'),
    (r'securities\.\d+\.agreement|crashRegime\.flag', 'tagged screen state'),
    (r'rankings\.(priceOnly|surpriseOnly|combined)|topBucket\.ids', 'ordered security identities'),
    (r'coverage\.postAnnouncementSnapshotsExcluded', 'excluded snapshot count'),
    (r'excluded\.\d+', 'tagged exclusion record'),
]


def unit(path):
    for pattern, label in UNIT_RULES:
        if re.fullmatch(pattern, path):
            return label
    raise ValueError(f'no declared unit for check path {path}')


def study(experiment, test_module, module, entry, universe, costs, horizon):
    return {'experiment': experiment, 'test_module': test_module, 'module': module, 'entry': entry, 'universe': universe,
            'costs': costs, 'horizon': horizon, 'baseline': f'session06-independent-{module.replace("_", "-")}-hand-reference'}


STUDIES = {
    'project-finance-sensitivity': study('GF-M42', 'test_m42_project_finance_sensitivity', 'project_finance_sensitivity', 'project_finance_sensitivity',
                                         'Synthetic project-finance base case with declared driver shocks and construction delays.',
                                         'Kernel cash drivers only; no probability weighting.', 'Contractual operating periods of the base case'),
    'tariff-escalation': study('GF-M43', 'test_m43_tariff_escalation', 'tariff_escalation', 'tariff_escalation',
                               'Synthetic tariff, cap, index and deflator paths.', 'No costs; contractual escalation only.',
                               'Declared escalation periods'),
    'ppa-settlement': study('GF-M44', 'test_m44_ppa_settlement', 'ppa_settlement', 'ppa_settlement',
                            'Synthetic generation and reference-price blocks under one declared contract.',
                            'Baseload shortfall bought at reference price; no imbalance penalty or fees.', 'Settlement periods of supplied blocks'),
    're-development-appraisal': study('GF-M45', 'test_m45_re_development_appraisal', 're_development_appraisal', 're_development_appraisal',
                                      'Synthetic development schemes with supplied unit appraisals.',
                                      'Supplied haircut, selling cost and collection fraction; no holding cost.', 'Forecast horizon end'),
    'merger-arbitrage': study('GF-M61', 'test_m61_merger_arbitrage', 'merger_arbitrage', 'merger_arbitrage',
                              'Synthetic announced deals with versioned terms, quotes and timeline events.',
                              'No financing, borrow or transaction costs.', 'Information cutoff to expected close and outside date'),
    'fx-triangular': study('GF-M62', 'test_m62_fx_triangular', 'fx_triangular', 'fx_triangular',
                           'Synthetic top-of-book quotes for three currency pairs.', 'Declared per-leg fee in basis points.',
                           'Single as-of instant with declared latency'),
    'calendar-spread': study('GF-M63', 'test_m63_calendar_spread', 'calendar_spread', 'calendar_spread',
                             'Synthetic futures and option calendar spreads with declared expiries.', 'No margin, delivery or transaction costs.',
                             'Valuation date to far expiry'),
    'vol-arb': study('GF-M64', 'test_m64_vol_arb', 'vol_arb', 'vol_arb',
                     'Synthetic option quotes priced from a declared Black76 surface.', 'Declared transaction and simple financing cost.',
                     'Valuation instant to quote expiries'),
    'market-making': study('GF-M65', 'test_m65_market_making', 'market_making', 'market_making',
                           'Synthetic mid and trade event streams.', 'No exchange fees; deterministic touch/through fills.',
                           'Declared simulation horizon in seconds'),
    'hft-signal': study('GF-M66', 'test_m66_hft_signal', 'hft_signal', 'hft_signal',
                        'Synthetic L2 message streams with snapshots, gaps, duplicates and trades.', 'No execution or costs.',
                        'Declared observation delays and label horizon in nanoseconds'),
    'multifactor-ranking': study('GF-M67', 'test_m67_multifactor_ranking', 'multifactor_ranking', 'multifactor_ranking',
                                 'Synthetic five-security universe with dated factor observations.', 'No costs; ranking only.',
                                 'Point-in-time as-of date'),
    'momentum-screener': study('GF-M68', 'test_m68_momentum_screener', 'momentum_screener', 'momentum_screener',
                               'Synthetic prices, splits, earnings and consensus snapshots.', 'No costs; screening only.',
                               'Lookback and skip window ending at the as-of date'),
}


def cases(name):
    return importlib.import_module(STUDIES[name]['test_module']).cases()


def units(name):
    paths = {check['path'] for case in cases(name) for check in case['checks']}
    return {path: unit(path) for path in sorted(paths)}


if __name__ == '__main__':
    for name in sys.argv[1:] or STUDIES:
        s = STUDIES[name]
        profile = f'{name}-{DATE}'
        path = FOLDER / f'{profile}-inputs.json'
        if path.exists():
            raise ValueError(f'{path.name} exists; version the next study instead')
        units(name)  # fail before writing if a check path lacks a declared unit
        spec = {'profile': profile, 'module': s['module'], 'entry': s['entry'], 'cases': cases(name)}
        path.write_text(json.dumps(spec, indent=2, allow_nan=False) + '\n')
        print(path.name)
