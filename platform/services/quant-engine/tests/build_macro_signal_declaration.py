"""Explicit contract for the unchanged macro-signal-1.0.0 producer (GF-M55); the example is observed only."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant.macro_signal import VERSION, macro_signal  # noqa: E402


def obj(p):
    return {'type': 'object', 'additionalProperties': False, 'required': list(p), 'properties': p}


def arr(s, lo=0, hi=16):
    return {'type': 'array', 'items': s, 'minItems': lo, 'maxItems': hi}


def nullable(s):
    return {'oneOf': [s, {'type': 'null'}]}


def keyed(s, lo=1, hi=50):
    return {'type': 'object', 'propertyNames': ID, 'additionalProperties': s, 'minProperties': lo, 'maxProperties': hi}


DEC = {'type': 'string', 'pattern': r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
ID = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
DATE = {'type': 'string', 'pattern': '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
HASH = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
INT = lambda lo, hi: {'type': 'integer', 'minimum': lo, 'maximum': hi}  # noqa: E731
NUM = {'type': 'number'}
MEAN = obj({'count': INT(0, 2000), 'mean': nullable(NUM), 'standardError': nullable(NUM)})
PATH = obj({'total': NUM, 'perEvent': MEAN, 'maxDrawdown': {'type': 'number', 'minimum': 0}})


def build():
    inputs = obj({
        'series': arr(obj({'id': ID, 'theme': ID, 'sign': {'enum': [1, -1]}, 'scale': DEC}), 1, 50),
        'releases': arr(obj({'series': ID, 'period': ID, 'value': DEC, 'publishedOn': DATE}), 1, 5000),
        'consensus': arr(obj({'series': ID, 'period': ID, 'value': DEC, 'snapshotOn': DATE}), 0, 5000),
        'assets': arr(obj({'id': ID, 'exposures': keyed(DEC, 0)}), 1, 50),
        'events': arr(obj({'id': ID, 'signalOn': DATE, 'tradeOn': DATE, 'forwardReturns': keyed(DEC)}), 1, 2000),
        'policy': obj({'tradeLagDays': INT(0, 90), 'maxStalenessDays': INT(0, 400), 'positionScale': DEC, 'maxGrossPosition': DEC,
                       'costPerUnitTurnover': DEC}),
        'baselines': obj({'unchangedExposure': keyed(DEC), 'simpleSurpriseSeries': ID}),
        'requestedAssurance': {'enum': ['none', 'proof_required']}})
    meta = {'model': {'const': 'GF-M55'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': HASH,
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    used = obj({'series': ID, 'period': ID, 'firstReleaseValue': NUM, 'firstPublishedOn': DATE, 'latestVintageOn': DATE,
                'consensus': NUM, 'standardisedSurprise': NUM})
    event = obj({
        'id': ID, 'signalOn': DATE, 'tradeOn': DATE, 'inputsUsed': arr(used, 0, 50), 'coverage': {'type': 'number', 'minimum': 0, 'maximum': 1},
        'themeScores': keyed(NUM), 'grossScaleFactor': {'type': 'number', 'exclusiveMinimum': 0, 'maximum': 1}, 'positions': keyed(NUM),
        'grossExposure': {'type': 'number', 'minimum': 0}, 'netExposure': NUM, 'turnover': {'type': 'number', 'minimum': 0},
        'informationCoefficient': nullable(NUM), 'grossReturn': NUM, 'cost': {'type': 'number', 'minimum': 0}, 'netReturn': NUM,
        'themeAttribution': keyed(NUM), 'baselines': obj({'unchangedExposure': NUM, 'simpleSurprise': NUM})})
    outputs = {'oneOf': [
        obj(meta | {'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
        obj(meta | {
            'computationStatus': {'const': 'computed_provisional'},
            'units': obj({'surprise': {'const': 'consensus_deviation_per_declared_scale'}, 'position': {'const': 'fraction_of_capital'},
                          'returns': {'const': 'fraction_per_event_window'}, 'turnover': {'const': 'sum_abs_position_change'},
                          'tradeLag': {'const': 'calendar_days'}}),
            'vintagePolicy': {'const': 'first_release_vs_pre_release_consensus; vintages_after_signal_invisible'},
            'missingValuePolicy': {'const': 'series_without_visible_release_or_consensus_excluded_and_coverage_reported'},
            'permittedUse': {'const': 'research_replay_only_not_investment_advice'}, 'tradeLagDays': INT(0, 90),
            'events': arr(event, 1, 2000),
            'summary': obj({'events': INT(1, 2000), 'meanInformationCoefficient': nullable(NUM), 'informationCoefficientCount': INT(0, 2000),
                            'turnover': {'type': 'number', 'minimum': 0}, 'signal': PATH, 'unchangedExposure': PATH, 'simpleSurprise': PATH,
                            'themeAttribution': keyed(NUM)}),
            'limitations': arr({'type': 'string', 'minLength': 1}, 1, 10)})]}
    for s in (inputs, outputs):
        s['$schema'] = 'https://json-schema.org/draft/2020-12/schema'

    spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
    closure = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(closure)

    def pin(p):
        return {'path': p.relative_to(PLATFORM).as_posix(), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
    producer = QUANT / 'gefi_quant/macro_signal.py'
    studies = QUANT / 'tests/reference_studies'
    results = PLATFORM / 'evaluation/results/gfm55-release-replay'
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-global-macro-signal-engine', 'experimentId': 'GF-M55',
        'issue': 167,
        'producer': pin(producer) | {'version': VERSION, 'modelVersionId': 'macro-signal-1_0_0', 'module': 'gefi_quant.macro_signal',
                                     'entry': 'gefi_quant.macro_signal.macro_signal',
                                     'dependencies': [pin(QUANT / p) for p in closure.closure(QUANT, producer)]},
        'capability': 'deterministic',
        'operationScope': 'supplied_release_vintages_and_consensus_to_theme_scores_positions_and_replay_ledger_no_data_fetch_no_orders',
        'units': {
            'releases': 'Release and consensus values are caller-declared decimals in each series\' own unit; scale converts a consensus deviation into a standardised surprise (units.surprise = consensus_deviation_per_declared_scale).',
            'positions': 'Positions are fractions of capital (units.position = fraction_of_capital): positionScale x sum(exposure x theme score), scaled down pro rata when gross exceeds maxGrossPosition.',
            'returns': 'forwardReturns are fractions over each event window; grossReturn, cost, netReturn, attribution and baselines are fractions of capital.',
            'costs': 'cost = costPerUnitTurnover x turnover, where turnover is the sum of absolute position changes from the previous event (the first event trades from zero; no exit trade after the last event).',
            'dates': 'All dates are ISO calendar dates; tradeLagDays is in calendar days and must equal tradeOn - signalOn for every event.'},
        'horizon': {
            'vintages': 'At each signalOn only releases published on or before that date are visible. For each series the latest period whose first release is visible is used, if that first release is no older than maxStalenessDays.',
            'surprise': 'The surprise is the first-release value minus a consensus snapshot taken strictly before the first release, divided by scale; later revisions never change the surprise and are reported only as latestVintageOn.',
            'events': 'Events are strictly chronological; each position is held over its own forward-return window. There is no rebalancing between events.',
            'bounds': '1..50 series and assets, 1..5000 releases, 1..2000 events, tradeLagDays 0..90, maxStalenessDays 0..400. No network calls.'},
        'rounding': {
            'binary64': 'Decimal inputs are parsed exactly and evaluated in IEEE binary64; every reported number is an unrounded binary64 value.',
            'ranks': 'informationCoefficient is a Spearman rank correlation on binary64 positions; near-equal positions can rank differently from exact arithmetic (the retained replay attempt failed one of 391 signal checks on such a tie).',
            'display': 'No decimal rounding is applied; consumers must not treat replay returns as posted money.'},
        'missingValues': {
            'series': 'A series with no visible release within maxStalenessDays, or without a consensus for that period, is excluded from the event; coverage reports the included fraction.',
            'themes': 'A theme with no included series scores 0.',
            'statistics': 'informationCoefficient is null with fewer than three assets or a constant ranking; meanInformationCoefficient and standard errors are null when undefined.',
            'inputs': 'Missing or extra fields, unknown series, duplicate vintages or consensus, consensus on or after the first release, non-chronological events, lag mismatches and return-asset mismatches are errors (NumericalError), never filled.'},
        'permittedUse': ['Caller-authorized offline research replay of supplied releases, consensus and returns only (permittedUse research_replay_only_not_investment_advice). No data, order, alert or advice rights.'],
        'limitations': [
            'Releases, consensus and returns are caller-supplied; no vendor, vintage or point-in-time provenance is verified.',
            'Theme mapping is linear in declared signs and exposures; no narrative, positioning federation or forecast is produced.',
            'Costs are a flat rate on turnover; no holiday calendar, latency, fills, borrow, funding or market impact.',
            'The retained GF-M55 release-calendar replay attempt 1 is FAILED (signal-errors: a binary64 rank tie) and not admitted; it is kept as recorded, not rerun or retuned. The full GF-M55 experiment stays not_run. This declaration claims no performance.',
            'No registry version, activation, API producer or UI availability is created.'],
        'runtimeValidation': [
            'Closed schemas define shapes. The unchanged producer enforces identifiers, value ranges (scale and positionScale > 0, maxGrossPosition in (0, 100], cost in [0, 0.1], exposures in [-100, 100], returns in [-1, 10]), sign in {1, -1}, known series, asset/theme consistency and consensus timing.',
            'Decimal inputs are limited to 18 integer and 12 fractional digits and |value| <= 1,000,000 by the producer.'],
        'evidence': {
            'independentInputs': pin(studies / 'macro-signal-2026-12-04-inputs.json'),
            'archivedObservations': pin(studies / 'macro-signal-2026-12-04-observed.json'),
            'protocol': pin(PLATFORM / 'evaluation/protocols/gfm55-release-replay-v1.json'),
            'finalAttempt': pin(results / 'attempt-1.json'),
            'rankDiagnostic': pin(results / 'rank-diagnostic.json'),
            'finalOutcome': 'failed', 'failedCriteria': ['signal-errors'], 'population': 'synthetic', 'productAvailability': 'planned',
            'sharedAdmission': 'not_admitted', 'fullModelExperimentStatus': 'not_run'},
        'inputSchema': inputs, 'outputSchema': outputs}
    study = json.loads((studies / 'macro-signal-2026-12-04-inputs.json').read_text())
    c = copy.deepcopy(next(case['input'] for case in study['cases'] if case['id'] == 'two_event_replay'))
    example = {'scope': 'Observed public synthetic interface example from the frozen reference study, not an independent oracle, authorized run or trading signal.',
               'input': c, 'output': macro_signal(copy.deepcopy(c))}
    for name, value in [(VERSION + '.json', declaration), (VERSION + '-example.json', example)]:
        (QUANT / 'declarations' / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
