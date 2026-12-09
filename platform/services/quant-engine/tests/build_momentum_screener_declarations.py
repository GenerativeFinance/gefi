"""Explicit contracts for the unchanged momentum-screener-1.0.0 producer and its momentum-pit-availability-1.0.0 guard
(GF-M68); the examples are observed only."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant import momentum_point_in_time as guard  # noqa: E402
from gefi_quant.momentum_screener import CONVENTIONS, VERSION, momentum_screener  # noqa: E402


def obj(p, closed=True):
    return {'type': 'object', 'additionalProperties': not closed, 'required': list(p), 'properties': p}


def arr(s, lo=0, hi=None):
    out = {'type': 'array', 'items': s, 'minItems': lo}
    return out | ({'maxItems': hi} if hi is not None else {})


def nullable(s):
    return {'oneOf': [{'type': 'null'}, s]}


def keyed(s):
    return {'type': 'object', 'propertyNames': ID, 'additionalProperties': s}


DEC = {'type': 'string', 'pattern': r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
MINOR = {'type': 'string', 'pattern': '^-?[0-9]+$'}
ID = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
DATE = {'type': 'string', 'pattern': '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
UTC = {'type': 'string', 'pattern': r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$'}
HASH = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
INT = lambda lo, hi: {'type': 'integer', 'minimum': lo, 'maximum': hi}  # noqa: E731
NUM = {'type': 'number'}
RATIO = obj({'numerator': MINOR, 'denominator': {'type': 'string', 'pattern': '^[1-9][0-9]*$'}})
EXACT = obj({'exact': RATIO, 'value': NUM})
SCHEMA = 'https://json-schema.org/draft/2020-12/schema'
ENGINE_KEYS = ('lookbackDays', 'skipDays', 'priceToleranceDays', 'announcementLagDays', 'maxAnnouncementAgeDays', 'surpriseConvention', 'topFraction')

PAYLOADS = {
    'securities': obj({'id': ID, 'sector': ID, 'listedFrom': DATE, 'delistDate': nullable(DATE)}),
    'prices': obj({'securityId': {'type': 'string'}, 'date': DATE, 'close': DEC}),
    'marketPrices': obj({'date': DATE, 'close': DEC}),
    'corporateActions': obj({'securityId': {'type': 'string'}, 'exDate': DATE, 'splitRatio': DEC, 'sourceId': ID}),
    'earnings': obj({'securityId': {'type': 'string'}, 'fiscalPeriod': ID, 'announcementDate': DATE, 'actualEps': DEC, 'sourceId': ID}),
    'expectations': obj({'securityId': {'type': 'string'}, 'fiscalPeriod': ID, 'snapshotDate': DATE, 'consensusEps': DEC, 'dispersion': DEC,
                         'sourceId': ID}),
    'delistings': obj({'securityId': {'type': 'string'}, 'delistDate': DATE}),
}


def screener_input():
    return obj({
        'asOfDate': DATE, 'lookbackDays': INT(2, 3660), 'skipDays': INT(0, 3659), 'priceToleranceDays': INT(0, 10),
        'announcementLagDays': INT(0, 30), 'maxAnnouncementAgeDays': INT(1, 730), 'surpriseConvention': {'enum': list(CONVENTIONS)},
        'securities': arr(PAYLOADS['securities'], 2, 5000), 'prices': arr(PAYLOADS['prices']),
        'corporateActions': arr(PAYLOADS['corporateActions']), 'earnings': arr(PAYLOADS['earnings']),
        'expectations': arr(PAYLOADS['expectations']),
        'market': nullable(obj({'indexId': ID, 'prices': arr(PAYLOADS['marketPrices']), 'bearThreshold': DEC})),
        'topFraction': DEC,
        'evaluation': nullable(obj({'forwardReturns': keyed(DEC), 'buckets': INT(2, 10), 'roundTripCost': DEC, 'outcomeStartDate': DATE})),
        'requestedAssurance': {'enum': ['none', 'proof_required']}})


def screener_output(inputs):
    meta = {'model': {'const': 'GF-M68'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': HASH,
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    row = obj({'id': ID, 'sector': ID, 'priceMomentum': nullable(EXACT), 'priceWindow': nullable(obj({'startPriceDate': DATE, 'endPriceDate': DATE})),
               'earningsSurprise': nullable(EXACT),
               'surpriseSource': nullable(obj({'announcementDate': DATE, 'fiscalPeriod': ID, 'expectationSnapshotDate': DATE,
                                               'expectationSourceId': ID, 'earningsSourceId': ID})),
               'pricePercentile': nullable(EXACT), 'surprisePercentile': nullable(EXACT), 'combinedPercentile': nullable(EXACT),
               'agreement': nullable({'enum': ['agree_high', 'agree_low', 'disagree']})})
    reasons = ['delisted_by_as_of', 'insufficient_listing_history', 'missing_boundary_price', 'no_pre_announcement_expectation',
               'zero_dispersion', 'zero_consensus']
    arm = {'oneOf': [obj({'status': {'const': 'insufficient_outcomes'}, 'count': INT(0, 5000)}),
                     obj({'count': INT(3, 5000), 'rankCorrelation': nullable({'type': 'number', 'minimum': -1, 'maximum': 1}),
                          'quantiles': obj({'bucketMeans': arr(NUM, 2, 10), 'topMinusBottom': NUM, 'topMinusBottomAfterCost': NUM,
                                            'bucketSizes': arr(INT(1, 5000), 2, 10)})})]}
    echoed = {k: v for k, v in inputs.items() if k != '$schema'}
    return {'oneOf': [
        obj(meta | {'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
        obj(meta | {
            'artifactType': {'const': 'momentum_screen'}, 'artifactVersion': {'const': 1}, 'asOfDate': DATE,
            'window': obj({'start': DATE, 'endInclusive': DATE, 'lookbackDays': INT(2, 3660), 'skipDays': INT(0, 3659)}),
            'priceMomentumUnit': {'const': 'simple_return_decimal_split_adjusted'}, 'surpriseUnit': {'enum': list(CONVENTIONS)},
            'percentileUnit': {'const': 'average_rank_percentile_in_[0,1]'}, 'holdingHorizon': {'const': 'caller_declared_outside_screen'},
            'computationStatus': {'const': 'computed_provisional'}, 'securities': arr(row, 0, 5000),
            'rankings': obj({'priceOnly': arr(ID, 0, 5000), 'surpriseOnly': arr(ID, 0, 5000), 'combined': arr(ID, 0, 5000)}),
            'topBucket': obj({'ids': arr(ID, 0, 5000), 'sectorCounts': keyed(INT(1, 5000)), 'maxSectorShare': nullable(EXACT)}),
            'coverage': obj({'universe': INT(0, 5000), 'priceMomentum': INT(0, 5000), 'earningsSurprise': INT(0, 5000), 'both': INT(0, 5000),
                             'postAnnouncementSnapshotsExcluded': {'type': 'integer', 'minimum': 0}}),
            'excluded': arr(obj({'id': ID, 'reason': {'enum': reasons}})),
            'crashRegime': nullable({'oneOf': [obj({'status': {'const': 'unavailable_missing_index_boundary'}}),
                                               obj({'status': {'const': 'computed'}, 'marketLookbackReturn': EXACT,
                                                    'flag': {'enum': ['elevated_momentum_crash_exposure_post_bear_market', 'no_bear_market_lookback_flag']}})]}),
            'riskInterpretation': {'const': 'high_rank_is_not_low_risk'}, 'permittedUse': {'const': 'research_screen_only'},
            'limitations': arr({'type': 'string', 'minLength': 1}, 1, 10), 'input': echoed,
            'evaluation': nullable(obj({'priceOnly': arm, 'surpriseOnly': arm, 'combined': arm,
                                        'status': {'const': 'diagnostic_single_cross_section_not_walk_forward_study'}}))})]}


def guard_schemas(screener_in):
    def record(kind):
        p = {'recordId': ID, 'publishedAt': UTC, 'availableAt': UTC, 'payload': PAYLOADS[kind]}
        return obj(p | ({'announcedAt': UTC} if kind == 'earnings' else {}))
    engine = obj({**{k: screener_in['properties'][k] for k in ENGINE_KEYS}, 'marketBearThreshold': DEC}, closed=False)
    inputs = obj({'collections': obj({kind: arr(record(kind), 0, 4096) for kind in guard.FIELDS}), 'cutoff': UTC, 'engine': engine})
    config = copy.deepcopy(screener_in)
    config['properties'] |= {'market': obj({'indexId': {'const': 'synthetic-bear-index'}, 'prices': arr(PAYLOADS['marketPrices']),
                                            'bearThreshold': DEC}),
                             'evaluation': {'type': 'null'}, 'requestedAssurance': {'const': 'none'}}
    config.pop('$schema', None)
    decisions = obj({'adapterVersion': {'const': guard.VERSION}, 'cutoff': UTC, 'includedRecordIds': arr(ID, 0, 4096),
                     'excluded': arr(obj({'recordId': ID, 'reason': {'enum': ['unavailable_at_cutoff', 'superseded_available_revision',
                                                                              'no_available_announcement',
                                                                              'not_available_strictly_before_announcement']}}), 0, 4096),
                     'profile': {'const': 'declared_utc_availability_research_only'}})
    outputs = {'type': 'array', 'prefixItems': [config, decisions], 'items': False, 'minItems': 2, 'maxItems': 2}
    return inputs, outputs


def build():
    spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
    closure = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(closure)

    def pin(p):
        return {'path': p.relative_to(PLATFORM).as_posix(), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
    studies = QUANT / 'tests/reference_studies'
    replay = PLATFORM / 'evaluation/results/gfm68-point-in-time-replay'
    replay_evidence = {
        'replayProtocol': pin(PLATFORM / 'evaluation/protocols/gfm68-point-in-time-replay-v1.json'),
        'replayHarness': pin(PLATFORM / 'evaluation/gfm68_point_in_time_experiment.py'),
        'replayInputs': pin(replay / 'inputs.json'), 'replayManifest': pin(replay / 'manifest.json'),
        'legacyDateOnlyAttempt': pin(replay / 'final-attempt-1.json'), 'availabilityGuardedAttempt': pin(replay / 'final-attempt-2.json'),
        'legacyDateOnlyOutcome': 'failed', 'availabilityGuardedOutcome': 'passed', 'population': 'authored_synthetic_paper_only',
        'productAvailability': 'planned', 'sharedAdmission': 'not_admitted', 'fullModelExperimentStatus': 'not_run'}

    screener_in = screener_input()
    screener_out = screener_output(screener_in)
    producer = QUANT / 'gefi_quant/momentum_screener.py'
    screener = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-momentum-factor-screener', 'experimentId': 'GF-M68', 'issue': 180,
        'producer': pin(producer) | {'version': VERSION, 'modelVersionId': 'momentum-screener-1_0_0', 'module': 'gefi_quant.momentum_screener',
                                     'entry': 'gefi_quant.momentum_screener.momentum_screener',
                                     'dependencies': [pin(QUANT / p) for p in closure.closure(QUANT, producer)]},
        'capability': 'deterministic',
        'operationScope': 'single_as_of_price_and_earnings_surprise_momentum_screen_supplied_dated_inputs_no_portfolio_or_orders',
        'units': {
            'priceMomentum': 'Split-adjusted simple return over [asOf - lookbackDays, asOf - skipDays], as an exact rational and its binary64 value (priceMomentumUnit).',
            'earningsSurprise': 'Either (actual - consensus) / dispersion or (actual - consensus) / |consensus| (surpriseConvention, echoed as surpriseUnit); dimensionless.',
            'percentiles': 'Average-rank percentiles in [0, 1] within each signal, limited to denominators of at most 10^6 before division; combinedPercentile is their mean (percentileUnit).',
            'prices': 'Closes and split ratios are caller-supplied decimals; only split adjustments apply.',
            'evaluation': 'forwardReturns and roundTripCost are fractions of price; rankCorrelation is Spearman in [-1, 1].'},
        'horizon': {
            'window': 'start = asOf - lookbackDays and endInclusive = asOf - skipDays (skipDays < lookbackDays); each boundary uses the last close on or before it within priceToleranceDays.',
            'announcements': 'An earnings announcement is used only if announcementDate + announcementLagDays <= asOf and asOf - announcementDate <= maxAnnouncementAgeDays; the latest such announcement per security is used.',
            'expectations': 'The consensus snapshot is the latest with snapshotDate strictly before the announcement date; later snapshots count as postAnnouncementSnapshotsExcluded.',
            'dateOnly': 'Visibility is by calendar date only. Publication and availability times are not inputs: a revised or late-published record dated before asOf is visible. Callers needing availability-time correctness must prepare inputs with momentum-pit-availability-1.0.0.',
            'holding': 'No holding period is applied inside the screen (holdingHorizon caller_declared_outside_screen); evaluation outcomes must start after asOf.'},
        'rounding': {
            'internal': 'Price momentum, split adjustment and earnings surprise are exact rationals.',
            'percentiles': 'Percentiles are computed from binary64 signal values and rounded to the nearest rational with denominator at most 10^6 before dividing by n - 1.',
            'binary64': 'Every reported value is the binary64 conversion of its exact rational; rankings order by binary64 value, ties by id.'},
        'missingValues': {
            'universe': 'A security delisted on or before asOf is excluded (delisted_by_as_of); one listed after the window start is excluded (insufficient_listing_history).',
            'prices': 'A missing boundary close within tolerance excludes the price signal (missing_boundary_price); the security may still rank on surprise alone.',
            'surprise': 'No pre-announcement snapshot, zero dispersion or zero consensus excludes the surprise signal with that reason; combinedPercentile and agreement are null unless both signals exist.',
            'collections': 'A non-list prices, corporateActions, earnings or expectations value is read by the producer as empty rather than refused; the declared schema requires arrays.',
            'market': 'A null market gives a null crashRegime; a missing index boundary gives status unavailable_missing_index_boundary.',
            'inputs': 'Missing or extra fields, duplicate ids or same-day prices, non-positive closes or split ratios, negative dispersion, out-of-range parameters and outcomes not after asOf are errors (NumericalError), never filled.'},
        'permittedUse': ['Caller-authorized offline research screen only (permittedUse research_screen_only). No portfolio construction, order, investment advice or market-data rights; a high rank is not low risk.'],
        'limitations': [
            'Date-only visibility: in the registered GF-M68 point-in-time replay the legacy date-only arm FAILED eight of fifteen criteria (eligibility, source decisions, forbidden consensus, future canaries, ranking oracle, signal, net spread and turnover); only inputs prepared by momentum-pit-availability-1.0.0 passed.',
            'Earnings and expectation timestamps and sources are caller-declared and not verified; only split adjustments apply, so dividends and other actions are ignored.',
            'High momentum ranks can concentrate in sectors and suffer sharp crash-regime losses; the crash flag is a single lookback-return threshold, not a risk model.',
            'The optional evaluation is one cross-section of supplied outcomes, a research diagnostic and not investment-utility evidence.',
            'The GF-M68 replay is authored synthetic paper-only and not admitted; the full GF-M68 experiment stays not_run. This declaration claims no performance.',
            'No registry version, activation, API producer or UI availability is created.'],
        'runtimeValidation': [
            'Closed schemas define shapes. The unchanged producer enforces identifiers, dates, parameter ranges (lookback 2..3660, skip < lookback, tolerance 0..10, lag 0..30, age 1..730), 0 < topFraction <= 1, positive closes and split ratios and non-negative dispersion.',
            'Decimal inputs are limited to 18 integer and 12 fractional digits and |value| <= 1,000,000 by the producer.'],
        'evidence': {
            'independentInputs': pin(studies / 'momentum-screener-2026-12-04-inputs.json'),
            'archivedObservations': pin(studies / 'momentum-screener-2026-12-04-observed.json'), **replay_evidence},
        'inputSchema': screener_in | {'$schema': SCHEMA}, 'outputSchema': screener_out | {'$schema': SCHEMA}}

    guard_in, guard_out = guard_schemas(screener_in)
    guard_path = QUANT / 'gefi_quant/momentum_point_in_time.py'
    adapter = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-momentum-factor-screener', 'experimentId': 'GF-M68', 'issue': 180,
        'producer': pin(guard_path) | {'version': guard.VERSION, 'modelVersionId': guard.VERSION.replace('.', '_'),
                                       'module': 'gefi_quant.momentum_point_in_time', 'entry': 'gefi_quant.momentum_point_in_time.prepare',
                                       'dependencies': [pin(QUANT / p) for p in closure.closure(QUANT, guard_path)]},
        'capability': 'deterministic',
        'operationScope': 'research_input_adapter_declared_utc_availability_to_momentum_screener_config_no_ingestion_or_rights',
        'callingConvention': 'prepare(collections, cutoff, engine) with the three inputSchema properties as positional arguments; returns the pair (config, decisions) described by outputSchema. config is an input of momentum-screener-1.0.0.',
        'units': {
            'timestamps': 'publishedAt, availableAt, announcedAt and cutoff are complete UTC instants (YYYY-MM-DDTHH:MM:SSZ); payload dates are calendar dates.',
            'payloads': 'Payload values pass through unchanged into the momentum-screener-1.0.0 config and keep its units.'},
        'horizon': {
            'cutoff': 'A record is visible only if publishedAt <= cutoff and availableAt <= cutoff; otherwise it is excluded as unavailable_at_cutoff. config.asOfDate is the cutoff\'s UTC date.',
            'revisions': 'Among visible records with the same key the latest by (publishedAt, availableAt, recordId) is kept; the others are superseded_available_revision.',
            'expectations': 'An expectation is admissible only if a selected announcement for its security and fiscal period has snapshotDate < announcementDate and max(publishedAt, availableAt) of the expectation < announcedAt.',
            'delistings': 'A visible delisting notice overrides the security\'s delistDate; the screener\'s own date rules then apply.'},
        'rounding': {'internal': 'No arithmetic: records are selected and copied unchanged; decision lists are sorted by recordId.'},
        'missingValues': {
            'records': 'Excluded records are listed with a reason (unavailable_at_cutoff, superseded_available_revision, no_available_announcement, not_available_strictly_before_announcement), never dropped silently.',
            'engine': 'engine must carry the seven screener parameters and marketBearThreshold; other keys (such as the protocol\'s baseline or walkForward notes) are ignored.',
            'inputs': 'Unexpected collections or fields, duplicate record ids, a sourceId different from its recordId, availability before publication, an announcement after publication or on another date than announcementDate, an observation dated after its publication and more than 4096 records raise ValueError (not NumericalError).'},
        'permittedUse': ['Versioned research input adapter only (profile declared_utc_availability_research_only). Supplied timestamps and ids are assertions, not authenticated vendor provenance, data rights or authorized ingestion.'],
        'limitations': [
            'Availability timestamps are caller assertions; nothing here verifies a vendor feed, a clock or data rights.',
            'The market index id is fixed to synthetic-bear-index and evaluation is always null in the produced config.',
            'In the registered GF-M68 point-in-time replay the availability-guarded arm passed all fifteen criteria on authored synthetic data, where the date-only arm failed; this is not evidence on market data. The replay is not admitted and GF-M68 stays not_run.',
            'No registry version, activation, API producer or UI availability is created.'],
        'runtimeValidation': ['Closed schemas define shapes for collections and records; engine is open beyond its eight required keys. The unchanged adapter enforces the chronology rules listed under missingValues.inputs.'],
        'evidence': replay_evidence,
        'inputSchema': guard_in | {'$schema': SCHEMA}, 'outputSchema': guard_out | {'$schema': SCHEMA}}

    study = json.loads((studies / 'momentum-screener-2026-12-04-inputs.json').read_text())
    c = copy.deepcopy(next(case['input'] for case in study['cases'] if case['id'] == 'only-leaky-snapshot'))
    screener_example = {'scope': 'Observed public synthetic interface example from the frozen reference study, not an independent oracle, authorized run or investment signal.',
                        'input': c, 'output': momentum_screener(copy.deepcopy(c))}
    population = json.loads((replay / 'inputs.json').read_text())
    protocol = json.loads((PLATFORM / 'evaluation/protocols/gfm68-point-in-time-replay-v1.json').read_text())
    args = {'collections': population['collections'], 'cutoff': population['periods'][0]['cutoff'], 'engine': protocol['engine']}
    config, decisions = guard.prepare(copy.deepcopy(args['collections']), args['cutoff'], copy.deepcopy(args['engine']))
    guard_example = {'scope': 'Observed authored synthetic example from the GF-M68 replay population (first period), not an independent oracle, authorized ingestion or vendor feed.',
                     'input': args, 'output': [config, decisions]}
    for name, value in [(VERSION + '.json', screener), (VERSION + '-example.json', screener_example),
                        (guard.VERSION + '.json', adapter), (guard.VERSION + '-example.json', guard_example)]:
        (QUANT / 'declarations' / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
