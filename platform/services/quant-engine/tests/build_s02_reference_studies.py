"""Write the Session 02 GF-M85/86/87/91 reference-study inputs with hand-derived expectations.

Expected values are written here from the independent derivations in each *_cases.py module
and test file; no producer output is copied. Existing inputs are never overwritten.
"""
import json
import sys
from pathlib import Path

import defi_protocol_risk_cases as defi
import depeg_monitor_cases as depeg
import underwriting_pricing_cases as uw
import wallet_risk_cases as wallet

FOLDER = Path(__file__).parent / 'reference_studies'
DATE = '2026-12-04'


def case(cid, data, reference, **checks):
    return {'id': cid, 'input': data, 'reference': reference,
            'checks': [{'path': path.replace('__', '.'), 'expected': value} for path, value in checks.items()]}


def mutate(make, change):
    data = make()
    change(data)
    return data


def error(code, field):
    return {'errorCode': code, 'field': field}


def wallet_cases():
    reasons = ['SANCTIONS_INDIRECT_INBOUND_VERIFIED_IDENTITY', 'MIXER_DIRECT_INBOUND_OBSERVED_ATTRIBUTION',
               'MIXER_DIRECT_OUTBOUND_OBSERVED_ATTRIBUTION', 'SCAM_DIRECT_INBOUND_INFERRED_CLUSTER']
    return [
        case('reference-graph', wallet.config(),
             'X->I 1000@101, X->I 200@104, I->S 300@103, I->S 700@110: time-ordered single-path bottlenecks 300/700/200; '
             'largest 700 via t2,t5. Direct mixer 500 in, 100 out; C1 inferred scam 400. Inbound finalized 2200 = 900 '
             'attributed + 1300 unattributed; dust 1, unfinalized t10, reorg t11 and out-of-range t13 excluded.',
             dimensions__0__inbound__indirectLargestSinglePathUpperBoundBaseUnits='700',
             dimensions__0__inbound__sources__0__evidencePath=['t2', 't5'],
             dimensions__1__inbound__directObservedBaseUnitsByAttributionBasis__observed_attribution='500',
             dimensions__1__outbound__directObservedBaseUnitsByAttributionBasis__observed_attribution='100',
             dimensions__3__inbound__directObservedBaseUnitsByAttributionBasis__inferred_cluster='400',
             inboundReconciliation__unattributedCounterpartyBaseUnits='1300', reasonCodes=reasons,
             labelDecisions__4__status='excluded_other_chain_address_reuse', labelDecisions__5__status='excluded_stale',
             labelDecisions__6__status='excluded_retracted', labelDecisions__7__status='excluded_after_cutoff',
             uncertainClusterLinks__0__clusterId='C2', excludedTransfers__2__reason='orphaned_reorg',
             unresolvedBridgeBoundaries__0__transferId='t12', compositeScore=None),
        case('reorg-removes-path', mutate(wallet.config, lambda c: c['canonicalBlocks'].update({'110': wallet.h(9999)})),
             'Canonical hash change at block 110 orphans I->S 700; remaining path X->I->S bottleneck min(1000,300)=300.',
             dimensions__0__inbound__indirectLargestSinglePathUpperBoundBaseUnits='300',
             dimensions__0__inbound__sources__0__evidencePath=['t2', 't3']),
        case('finality-depth', mutate(wallet.config, lambda c: c['finality'].update(confirmations=30)),
             'Head 130 with 30 confirmations finalizes blocks <=101 only; no subject edge remains.', reasonCodes=[]),
        case('hop-limit', mutate(wallet.config, lambda c: c['policy'].update(maxHops=1)),
             'Sanctions source is two hops away and outside a one-hop policy.', dimensions__0__exposureState='none'),
        case('lowered-cluster-floor', mutate(wallet.config, lambda c: c['policy'].update(minClusterConfidencePpm=500000)),
             'C2 confidence 500000 meets a 500000 floor, so its darknet label is applied as an inferred cluster link.',
             dimensions__2__inbound__sources__0__attribution__clusterId='C2'),
        case('bitcoin-bech32', wallet.bitcoin(),
             'BIP173 v0 subject (bech32 1.2.0 encoding); Base58Check source (base58 2.1.1) carries two dated labels.',
             addressValidation='bitcoin_bech32_bip173_bip350',
             reasonCodes=['MIXER_DIRECT_INBOUND_OBSERVED_ATTRIBUTION', 'RANSOMWARE_DIRECT_INBOUND_OBSERVED_ATTRIBUTION']),
        case('bitcoin-v1-bech32-constant', wallet.bitcoin(subject=wallet.BITCOIN_INVALID[2]),
             'Witness v1 with the BIP173 checksum constant is invalid under BIP350.',
             errorCode='ADDRESS_CHAIN_MISMATCH', field='subjectAddress'),
        case('evm-mixed-case', mutate(wallet.config, lambda c: c.update(subjectAddress='0x' + 'AB' * 20)),
             'Mixed/upper-case EVM checksum addresses are unsupported without Keccak verification.',
             errorCode='ADDRESS_CASE_UNSUPPORTED', field='subjectAddress'),
        case('missing-canonical-block', mutate(wallet.config, lambda c: c['canonicalBlocks'].pop('105')),
             'Every in-range transfer block needs a declared canonical hash.', errorCode='MISSING_CANONICAL_BLOCK', field='canonicalBlocks'),
        case('proof-required-blocked', mutate(wallet.config, lambda c: c.update(requestedAssurance='proof_required')),
             'Complete-workload proof is unsupported.', computationStatus='blocked', code='UNSUPPORTED_CAPABILITY'),
    ]


def depeg_cases():
    flat, deep, near = ('0.9969', '0.9971'), ('0.9849', '0.9851'), ('0.9994', '0.9996')

    def with_previous(make, last='2026-12-01T11:50:00Z'):
        data = make()
        data['previousAlert'] = depeg.warning(last)
        return data

    def outage(previous):
        data = depeg.config()
        del data['quotes'][0:2]
        if previous:
            data['previousAlert'] = depeg.warning()
        return data

    def peg_change(data):
        data['pegHistory'].append(dict(effectiveFrom='2026-12-01T00:00:00Z', pegCurrency='EUR', referenceValue='1', sourceId='issuer-terms-v2'))

    return [
        case('reference-venues', depeg.config(),
             'Retained mids 0.9992, 0.9983 and EUR 0.9202*1.085=0.998417; median 0.998417 -> -15.83 bp; '
             'dispersion 9 bp; depth 1500000+1000000+868000. V6 0.9701 is 282.585 bp from preliminary median 0.9983585.',
             deviationBps={'numerator': '-1583', 'denominator': '100'}, deviationBpsPosted='-15.83',
             crossVenueDispersionBpsPosted='9.00', retainedDepthPegPosted='3368000.00',
             venueDecisions__3__decision='excluded_thin_depth', venueDecisions__4__decision='excluded_stale_quote',
             venueDecisions__5__decision='excluded_outlier', venueDecisions__2__fx__sourceId='fx-feed',
             reserve__ageDays=31, reserve__notYetPublishedAtCutoff=['D2'], alert__action='none', stressForecast=None),
        case('open-warning', depeg.usd(flat, flat, flat), 'Mid 0.997 -> -30 bp >= warn 25 with no prior alert.',
             deviationBpsPosted='-30.00', alert__action='open', alert__alertId='USDX-2026-12-01T12:00:00Z'),
        case('deduplicated-warning', with_previous(lambda: depeg.usd(flat, flat, flat)),
             'Same warning level, last notified 600 s ago < 3600 s.', alert__action='continue_suppressed', alert__notify=False),
        case('renotify-warning', with_previous(lambda: depeg.usd(flat, flat, flat), '2026-12-01T10:30:00Z'),
             'Same warning level, last notified 5400 s ago.', alert__action='renotify'),
        case('escalate-alert', with_previous(lambda: depeg.usd(deep, deep, deep)), 'Mid 0.985 -> -150 bp >= alert 100.',
             deviationBpsPosted='-150.00', alert__state='alert', alert__action='escalate'),
        case('hysteresis-hold', with_previous(depeg.config), '|-15.83| bp is below warn 25 but not below clear 10.',
             alert__action='continue_held_by_hysteresis', alert__state='warning'),
        case('resolve', with_previous(lambda: depeg.usd(near, near, near)), 'Mid 0.9995 -> -5 bp < clear 10.',
             alert__action='resolve'),
        case('venue-outage', outage(False), 'Only V3 and the V6 outlier remain; fewer than three eligible venues.',
             computationStatus='insufficient_coverage', alert__state='data_unavailable', deviationBps=None),
        case('venue-outage-active-alert', outage(True), 'Missing coverage never resolves an active alert.',
             alert__action='data_unavailable_alert_held'),
        case('peg-currency-change', mutate(depeg.config, peg_change),
             'EUR peg effective before the cutoff; USD quotes need an unavailable USD->EUR rate.',
             peg__pegCurrency='EUR', venueDecisions__0__decision='excluded_no_fx_rate', computationStatus='insufficient_coverage'),
        case('stale-fx', mutate(depeg.config, lambda c: c['policy'].update(maxFxAgeSeconds=30)),
             'EUR rate is 60 s old against a 30 s limit.', venueDecisions__2__decision='excluded_stale_fx_rate'),
        case('stale-reserve-document', mutate(depeg.config, lambda c: c['policy'].update(maxReserveAgeDays=30)),
             'Latest visible attestation period ended 31 days before the cutoff.', reserve__status='stale'),
        case('duplicate-venue', mutate(depeg.config, lambda c: c['quotes'].append(dict(c['quotes'][0]))),
             'One quote per venue.', errorCode='DUPLICATE_VENUE', field='quotes.venueId'),
        case('proof-required-blocked', mutate(depeg.config, lambda c: c.update(requestedAssurance='proof_required')),
             'Complete-workload proof is unsupported.', computationStatus='blocked', code='UNSUPPORTED_CAPABILITY'),
    ]


def defi_cases():
    def floor(c):
        c['oracle']['design'] = 'single_dex_spot'
        c['assessments'][1]['openFindings'] = dict(critical=0, high=0, medium=0)
        c['assessments'][2]['completedOn'] = '2026-10-01'
        c['incidents'] = []
        c['dependencies'] = [dict(dependencyId=f'd{i}', kind='protocol', exposureMinor='100') for i in range(10)]
        c['stress']['scenarios'] = [dict(scenarioId='flat', priceShockPpm=0)]

    return [
        case('reference-protocol', defi.config(),
             'AU1 scope hash H1 differs from deployed H2 (invalidated); AU2 high finding -> high; IR1 stale. TWAP 900<1800 -> high; '
             'fixed exploit with loss inside lookback -> high; HHI .36+.09+.01=23/50 -> high; bad debt 10000/90000 at 20%/50% shocks; '
             'worst share 9/1000 >= 5000 ppm -> high. Points (2,0,2,2,2,2) at weights (.25,.15,.15,.15,.10,.20) -> 170/3.',
             dimensions__smart_contract__tier='high', dimensions__smart_contract__assessments__0__status='invalidated_code_changed_requires_review',
             dimensions__smart_contract__assessments__2__status='stale', dimensions__governance__tier='low',
             dimensions__oracle__tier='high', dimensions__incidents__tier='high',
             dimensions__dependencies__hhi={'numerator': '23', 'denominator': '50'},
             dimensions__economic__scenarios__0__badDebtMinor='10000', dimensions__economic__scenarios__1__badDebtMinor='90000',
             composite__score0To100={'numerator': '170', 'denominator': '3'}, composite__tier='high'),
        case('upgrade-invalidation', defi.upgraded(),
             'Upgrade H2->H4 invalidates AU2; pool code is uncovered so smart-contract risk is unresolved. Resolved weight .75 -> 160/3.',
             dimensions__smart_contract__tier='unresolved', unresolvedDimensions=['smart_contract'],
             composite__score0To100={'numerator': '160', 'denominator': '3'},
             computationStatus='computed_partial_unresolved_evidence'),
        case('critical-floor', mutate(defi.config, floor),
             'Only the single-DEX spot oracle is non-low: score .15*3/3*100=15 but the composite tier is critical.',
             composite__score0To100={'numerator': '15', 'denominator': '1'}, composite__tier='critical',
             composite__criticalFloorApplied=True),
        case('unfixed-exploit', mutate(defi.config, lambda c: c['incidents'][0].update(rootCauseFixed=False)),
             'An exploit with loss and an unfixed root cause inside the lookback is critical.', dimensions__incidents__tier='critical'),
        case('upgrade-history-mismatch', mutate(defi.config, lambda c: c['contracts'][0].update(codeHash=defi.H4)),
             'Deployed hash must equal the last recorded upgrade target.', errorCode='UPGRADE_HISTORY_MISMATCH', field='upgrades'),
        case('proof-required-blocked', mutate(defi.config, lambda c: c.update(requestedAssurance='proof_required')),
             'Complete-workload proof is unsupported.', computationStatus='blocked', code='UNSUPPORTED_CAPABILITY'),
    ]


def underwriting_cases():
    def zero_claim_cell(c):
        c['cells'].append(dict(cellId='C', factors=dict(territory='coastal')))
        c['policies'].append(uw.policy('P5', 'C', '2025-01-01', '2026-01-01', 1))
        c['quote']['cellId'] = 'C'

    return [
        case('reference-experience', uw.config(),
             'Exposure A 2+73/365=11/5, B 3+73/365=16/5. Ultimate 1.25x incurred; C2 50000 capped 20000; load 30000/50000. '
             'Portfolio pp 50000/(27/5)=250000/27. A: Z=1/2, cred pp 3737500/297, rate (x1.6+1000)/0.8=7846250/297. '
             'B: Z=1/4, rate 629375/36. Quote 181/365 year of A -> 284034250/21681 -> 13101 half-even.',
             cells__0__earnedExposureYears={'numerator': '11', 'denominator': '5'},
             cells__0__credibility={'numerator': '1', 'denominator': '2'},
             cells__0__technicalRatePerExposureYearMinor={'numerator': '7846250', 'denominator': '297'},
             cells__1__technicalRatePerExposureYearMinor={'numerator': '629375', 'denominator': '36'},
             portfolio__largeLossLoadRatio={'numerator': '3', 'denominator': '5'},
             quote__rawPremiumMinor={'numerator': '284034250', 'denominator': '21681'}, quote__premiumMinor='13101',
             excludedClaims__0__claimId='C5'),
        case('zero-claim-cell', mutate(uw.config, zero_claim_cell),
             'Cell C has one exposure year and no claims: Z=0, pp is the portfolio 50000/(32/5)=15625/2; rate (15625/2*1.6+1000)/0.8=16875.',
             cells__2__credibility={'numerator': '0', 'denominator': '1'},
             cells__2__technicalRatePerExposureYearMinor={'numerator': '16875', 'denominator': '1'}, quote__premiumMinor='8368'),
        case('no-losses', mutate(uw.config, lambda c: c.update(claims=[])), 'No portfolio losses: rates unavailable, not zero.',
             computationStatus='unavailable', quote__premiumMinor=None),
        case('forbidden-factor', mutate(uw.config, lambda c: c['ratingPolicy']['ratingFactors'].append('gender')),
             'A reviewed forbidden factor cannot be a rating factor.', errorCode='FORBIDDEN_RATING_FACTOR', field='ratingPolicy.ratingFactors'),
        case('coverage-mismatch', mutate(uw.config, lambda c: c['policies'][0].update(deductibleMinor='0')),
             'One declared coverage form only.', errorCode='UNSUPPORTED_COVERAGE', field='policies'),
        case('proof-required-blocked', mutate(uw.config, lambda c: c.update(requestedAssurance='proof_required')),
             'Complete-workload proof is unsupported.', computationStatus='blocked', code='UNSUPPORTED_CAPABILITY'),
    ]


def monte_carlo_cases():
    base = dict(process='correlated_geometric_index', currency=None, stateUnit='dimensionless_index_level', timeBasis='ACT/365F',
                startDate='2026-01-01', stepDays=365, steps=1, paths=8192, rng='pcg32-xsh-rr-64-32-box-muller-v1', seed='42',
                stream='54', driftConvention='arithmetic_sde_drift', correlation=[[1]], samplePaths=2,
                states=[dict(id='index', initialLevel=100, annualDriftPpm=50000, annualVolatilityPpm=200000)])

    def make(**changes):
        data = json.loads(json.dumps(base))
        data.update(changes)
        return data

    def state(mu, sigma, sid='index'):
        return dict(id=sid, initialLevel=100, annualDriftPpm=mu, annualVolatilityPpm=sigma)

    def tol(path, expected, tolerance):
        return {'path': path, 'expected': expected, 'absoluteTolerance': tolerance}

    # mpmath 1.3.0 at 50 digits: 100e^0.05, 100e^0.07, 100e^0.08, 10^4 e^0.14 and the
    # monte-carlo-reference-protocol.json bounds 5*SE+1e-10 and 5*SE2+1e-8 for n=8192.
    e05, e07, e08, second = 105.12710963760240397, 107.25081812542164791, 108.32870676749585544, 11502.737988572272681
    cases = [
        case('zero-volatility-constant', make(paths=4, samplePaths=1, states=[state(0, 0)]),
             'exp(0)=1 exactly: every level stays 100; one annual step ends 2027-01-01.',
             terminal__0__terminalMean=100, terminal__0__terminalSampleVariance=0, meanPath=[[100]],
             samplePaths__0__levels__1__0=100, failedSampleCount=0, endDate='2027-01-01'),
        case('zero-volatility-four-steps', make(paths=2, steps=4, stepDays=73, states=[state(100000, 0)]),
             'Four 73/365 steps at 10% drift: 100*exp(0.08); 292 days after 2026-01-01 is 2026-10-20.', endDate='2026-10-20'),
        case('arithmetic-drift-sampled', make(),
             'Pre-registered protocol: arithmetic drift analytic mean 100e^0.05, second moment 10^4 e^0.14; sampled mean error '
             'within 5 analytic SE+1e-10 and second moment within 5 SE+1e-8 for seed 42 stream 54, 8192 paths.',
             terminal__0__quantileStandardErrorMethod='16_equal_nonoverlapping_batch_quantiles', terminal__0__batchPathsUsed=8192),
        case('log-return-mean-single-path', make(paths=1, samplePaths=1, driftConvention='log_return_mean'),
             'Log-return-mean convention adds sigma^2/2: analytic mean 100e^(0.05+0.02); one path has no variance or batch SE.',
             terminal__0__terminalSampleVariance=None, terminal__0__meanStandardError=None,
             terminal__0__quantileStandardErrorMethod='unavailable_requires_256_paths'),
        case('singular-perfect-correlation', make(paths=4, states=[state(50000, 200000, 'a'), state(50000, 200000, 'b')], correlation=[[1, 1], [1, 1]]),
             'A PSD singular correlation is supported; each state keeps the arithmetic analytic mean.', failedSampleCount=0),
        case('non-psd-correlation', make(paths=4, states=[state(0, 0, 'a'), state(0, 0, 'b'), state(0, 0, 'c')],
                                         correlation=[[1, 0.9, -0.9], [0.9, 1, 0.9], [-0.9, 0.9, 1]]),
             'Pairwise-valid but indefinite matrix (determinant 1-3*0.81-2*0.729<0).', errorCode='CORRELATION_NOT_PSD', field='correlation'),
        case('resource-limit', make(paths=20000, steps=120), '20000*120*1 exceeds 250000 state updates.',
             errorCode='SIMULATION_RESOURCE_LIMIT', field='paths_steps_states'),
        case('currency-rejected', make(currency='USD'), 'Index paths are dimensionless; no currency is inferred.',
             errorCode='UNSUPPORTED_SIMULATION_POLICY', field='policy'),
    ]
    cases[1]['checks'].append(tol('terminal.0.terminalMean', e08, 1e-9))
    cases[2]['checks'] += [tol('terminal.0.analyticMean', e05, 1e-9), tol('terminal.0.analyticSecondMoment', second, 1e-7),
                           tol('terminal.0.meanErrorFromDeclaredProcess', 0, 1.1732138288262121),
                           tol('terminal.0.terminalSecondMoment', second, 264.69126221271842)]
    cases[3]['checks'].append(tol('terminal.0.analyticMean', e07, 1e-9))
    cases[4]['checks'] += [tol('terminal.0.analyticMean', e05, 1e-9), tol('terminal.1.analyticMean', e05, 1e-9)]
    return cases


STUDIES = {
    'wallet-risk': ('wallet_risk', 'wallet_risk', wallet_cases),
    'depeg-monitor': ('depeg_monitor', 'depeg_monitor', depeg_cases),
    'defi-protocol-risk': ('defi_protocol_risk', 'defi_protocol_risk', defi_cases),
    'underwriting-pricing': ('underwriting_pricing', 'underwriting_pricing', underwriting_cases),
}
# Added separately for the Session 03 GF-M88 producer; run explicitly by name.
EXPLICIT = {'monte-carlo': ('monte_carlo', 'monte_carlo', monte_carlo_cases)}

if __name__ == '__main__':
    for name in sys.argv[1:] or STUDIES:
        module, entry, make = {**STUDIES, **EXPLICIT}[name]
        profile = f'{name}-{DATE}'
        path = FOLDER / f'{profile}-inputs.json'
        if path.exists():
            raise ValueError(f'{path.name} exists; version the next study instead')
        path.write_text(json.dumps({'profile': profile, 'module': module, 'entry': entry, 'cases': make()}, indent=2) + '\n')
        print(path.name)
