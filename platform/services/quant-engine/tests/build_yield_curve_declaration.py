"""Explicit contract for the unchanged yield-curve-1.0.0 producer (GF-M04 curve_snapshot); the example is observed only."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant.yield_curve import COMPOUNDING, EVALUATION_VERSION, VERSION, curve_snapshot  # noqa: E402


def obj(p):
    return {'type': 'object', 'additionalProperties': False, 'required': list(p), 'properties': p}


def arr(s, lo=0, hi=None):
    return {'type': 'array', 'items': s, 'minItems': lo} | ({'maxItems': hi} if hi is not None else {})


def nullable(s):
    return {'oneOf': [{'type': 'null'}, s]}


NUMBER = {'type': 'string', 'pattern': r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,18})?$'}
ID = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
UTC = {'type': 'string', 'pattern': '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'}
HASH = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
INT = lambda lo, hi: {'type': 'integer', 'minimum': lo, 'maximum': hi}  # noqa: E731
FIXED = lambda places: {'type': 'string', 'pattern': rf'^-?[0-9]+\.[0-9]{{{places}}}$'}  # noqa: E731


def build():
    inputs = obj({
        'curve': obj({'curveId': ID, 'geography': ID, 'asOf': UTC, 'period': {'type': 'string', 'pattern': '^[0-9]{4}-(0[1-9]|1[0-2])$'},
                      'constructionVersion': ID, 'compounding': {'enum': list(COMPOUNDING)}, 'unit': {'enum': ['percent', 'bp']},
                      'regime': {'enum': ['calm', 'stressed', 'unlabelled']},
                      'points': arr(obj({'tenorMonths': INT(1, 600), 'rate': NUMBER}), 4, 60)}),
        'horizonMonths': INT(0, 120), 'lambdaPerMonth': NUMBER, 'requestedAssurance': {'enum': ['none', 'proof_required']}})
    meta = {'model': {'const': 'GF-M04'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': HASH,
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    outputs = {'oneOf': [
        obj(meta | {'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
        obj(meta | {
            'computationStatus': {'const': 'completed'}, 'curveId': ID, 'constructionVersion': ID, 'dayCount': {'const': 'months/12'},
            'compounding': {'enum': list(COMPOUNDING)},
            'points': arr(obj({'tenorMonths': INT(1, 600), 'ratePercent': FIXED(12), 'discountFactor': FIXED(18)}), 4, 60),
            'nelsonSiegel': obj({'lambdaPerMonth': FIXED(12), 'level': FIXED(12), 'slope': FIXED(12), 'curvature': FIXED(12),
                                 'fitRmseBp': {'type': 'string', 'pattern': r'^[0-9]+\.[0-9]{12}$'}}),
            'forwardImplied': obj({'label': {'const': 'forward_implied_comparison_not_a_forecast'}, 'horizonMonths': INT(0, 120),
                                   'ratesPercent': {'type': 'object', 'propertyNames': {'pattern': '^[1-9][0-9]{0,2}$'},
                                                    'additionalProperties': nullable(FIXED(12))}}),
            'limitations': arr({'type': 'string', 'minLength': 1}, 1, 10)})]}
    for s in (inputs, outputs):
        s['$schema'] = 'https://json-schema.org/draft/2020-12/schema'

    spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
    closure = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(closure)

    def pin(p):
        return {'path': p.relative_to(PLATFORM).as_posix(), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
    producer = QUANT / 'gefi_quant/yield_curve.py'
    dependencies = [pin(QUANT / p) for p in closure.closure(QUANT, producer)]
    results = PLATFORM / 'evaluation/results/gfm04-joint-scenarios'
    attempts = {name: json.loads((results / f'{name}-attempt-1.json').read_text()) for name in ('development', 'final')}
    # The retained attempts record their source revision, not per-file digests: confirm here, once, that the producer
    # and its closure are byte-identical at each of those revisions, and record the revisions that were checked.
    unchanged = []
    for attempt in attempts.values():
        revision = attempt['sourceRevision']
        for item in [pin(producer), *dependencies]:
            then = subprocess.run(['git', 'show', f'{revision}:platform/{item["path"]}'], cwd=PLATFORM, capture_output=True, check=True).stdout
            if hashlib.sha256(then).hexdigest() != item['sha256']:
                raise RuntimeError(f'{item["path"]} differs at {revision}')
        unchanged.append(revision)
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-yield-curve-forecaster', 'experimentId': 'GF-M04', 'issue': 117,
        'producer': pin(producer) | {'version': VERSION, 'modelVersionId': 'yield-curve-1_0_0', 'module': 'gefi_quant.yield_curve',
                                     'entry': 'gefi_quant.yield_curve.curve_snapshot', 'dependencies': dependencies},
        'capability': 'deterministic',
        'operationScope': 'single_zero_curve_conventions_nelson_siegel_fit_and_forward_implied_comparison_no_forecast_no_bootstrap',
        'units': {
            'rates': 'Input zero rates are decimal strings in percent or basis points (curve.unit); outputs report ratePercent, Nelson-Siegel level/slope/curvature and forward-implied rates in percent.',
            'tenors': 'tenorMonths are integer months; the year fraction is months/12 (dayCount months/12).',
            'discountFactors': 'discountFactor is the dimensionless discount factor under curve.compounding (annual, semiannual, continuous or simple).',
            'fit': 'fitRmseBp is the root mean square Nelson-Siegel fit residual across the input knots in basis points; lambdaPerMonth is per month.'},
        'horizon': {
            'asOf': 'One curve as of curve.asOf (UTC) for curve.period (YYYY-MM); no information after asOf is used or available.',
            'forwardImplied': 'forwardImplied gives, for each input tenor m, the zero rate from horizonMonths to horizonMonths + m implied by today\'s curve (horizonMonths 0..120). It is labelled forward_implied_comparison_not_a_forecast; a tenor needing a maturity beyond the last knot is null.',
            'interpolation': 'Log-discount-factor interpolation between knots; before the first knot its zero rate is held flat; no extrapolation beyond the last knot.',
            'forecast': f'No forecast is produced. The rolling-origin evaluation (rolling_forecast, {EVALUATION_VERSION}) is a separate entry and is not declared here.'},
        'rounding': {
            'internal': 'Rates are exact rationals; discount factors, logarithms and exponentials use a 40-digit Decimal context. Each knot must round-trip rate -> discount factor -> rate within 1e-25.',
            'posted': 'ratePercent, Nelson-Siegel factors, lambda and forward-implied rates are rounded half-even to 12 decimals; discountFactor to 18; fitRmseBp is a 50-digit square root quantized half-even to 12 decimals.'},
        'missingValues': {
            'forward': 'A forward-implied rate that would need extrapolation is null, never filled.',
            'inputs': 'Missing or extra fields, fewer than 4 knots (INSUFFICIENT_TENORS), non-increasing tenors, rates outside [-20%, 100%], unsupported units or compounding, a non-positive discount base and an invalid timestamp or period are errors (NumericalError), never filled.',
            'negativeRates': 'Negative zero rates are accepted when the discount base stays positive.'},
        'permittedUse': ['Caller-authorized offline research on supplied zero curves only. No market-data, bootstrap, pricing, trading or advice rights; forward-implied rates are a comparison, not a forecast.'],
        'limitations': [
            'Zero-rate inputs only: no bootstrap from coupon instruments, no extrapolation beyond the last knot.',
            'The Nelson-Siegel fit uses a fixed, caller-supplied lambda; it is a descriptive fit, not an arbitrage-free model.',
            'Curve provenance (curveId, constructionVersion, asOf) is caller-declared and not verified; the ECB input mapping in evaluation is not a data-rights decision.',
            'The registered GF-M04 joint-scenario study (GF-M04-JS) passed both its development and final attempts on synthetic curves only. It used this producer\'s curve parsing and forward-implied baseline; its forecaster is the study\'s own conditional joint scenario generator, not a yield-curve-1.0.0 forecast. It is not admitted and the full GF-M04 experiment stays not_run.',
            'No registry version, activation, API producer or UI availability is created.'],
        'runtimeValidation': ['Closed schemas define shapes. The unchanged producer enforces the identifier and timestamp formats, tenor order and range, rate bounds, the discount round-trip, horizon 0..120 and lambda in [0.001, 1].'],
        'evidence': {
            'ownerTests': pin(QUANT / 'tests/test_yield_curve.py'),
            'jointScenarioProtocol': pin(PLATFORM / 'evaluation/protocols/gfm04-joint-scenarios-v1.json'),
            'jointScenarioHarness': pin(PLATFORM / 'evaluation/gfm04_joint_scenarios.py'),
            'developmentAttempt': pin(results / 'development-attempt-1.json'), 'finalAttempt': pin(results / 'final-attempt-1.json'),
            'producerUnchangedAtSourceRevisions': unchanged,
            'developmentOutcome': attempts['development']['status'], 'finalOutcome': attempts['final']['status'],
            'population': 'synthetic_curves', 'productAvailability': 'planned', 'sharedAdmission': 'not_admitted',
            'fullModelExperimentStatus': 'not_run'},
        'inputSchema': inputs, 'outputSchema': outputs}
    c = {'curve': {'curveId': 'ust-zero', 'geography': 'US', 'asOf': '2024-01-28T21:00:00Z', 'period': '2024-01', 'constructionVersion': 'zero-v1',
                   'compounding': 'annual', 'unit': 'percent', 'regime': 'calm',
                   'points': [{'tenorMonths': t, 'rate': r} for t, r in zip((12, 24, 60, 120), ('4', '5', '5.5', '6'))]},
         'horizonMonths': 12, 'lambdaPerMonth': '0.0609', 'requestedAssurance': 'none'}
    example = {'scope': 'Observed synthetic interface example (the owner test snapshot_config), not an independent oracle, authorized run or forecast.',
               'input': c, 'output': curve_snapshot(copy.deepcopy(c))}
    for name, value in [(VERSION + '.json', declaration), (VERSION + '-example.json', example)]:
        (QUANT / 'declarations' / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
