"""Explicit contract for the unchanged multifactor-ranking-1.0.0 producer (GF-M67); the example is observed only."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant.multifactor_ranking import VERSION, multifactor_ranking  # noqa: E402


def obj(p):
    return {'type': 'object', 'additionalProperties': False, 'required': list(p), 'properties': p}


def arr(s, lo=0, hi=16):
    return {'type': 'array', 'items': s, 'minItems': lo, 'maxItems': hi}


def nullable(s):
    return {'oneOf': [{'type': 'null'}, s]}


def keyed(s):
    return {'type': 'object', 'propertyNames': ID, 'additionalProperties': s}


DEC = {'type': 'string', 'pattern': r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
MINOR = {'type': 'string', 'pattern': '^-?[0-9]+$'}
ID = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
DATE = {'type': 'string', 'pattern': '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
HASH = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
INT = lambda lo, hi: {'type': 'integer', 'minimum': lo, 'maximum': hi}  # noqa: E731
NUM = {'type': 'number'}
RATIO = obj({'numerator': MINOR, 'denominator': {'type': 'string', 'pattern': '^[1-9][0-9]*$'}})


def build():
    inputs = obj({
        'asOfDate': DATE,
        'universe': arr(obj({'id': ID, 'sector': ID, 'eligibleFrom': DATE, 'eligibleTo': nullable(DATE)}), 2, 5000),
        'factors': arr(obj({'id': ID, 'direction': {'enum': ['higher_better', 'lower_better']}, 'weight': DEC}), 1, 16),
        'weightsApprovedBy': ID,
        'policy': obj({'winsorizeLowerQuantile': DEC, 'winsorizeUpperQuantile': DEC, 'standardization': {'const': 'population_zscore'},
                       'sectorNeutral': {'type': 'boolean'}, 'minimumFactorCoverage': INT(1, 16),
                       'missingPolicy': {'enum': ['renormalize_available_weights', 'exclude_security']},
                       'maxObservationAgeDays': INT(1, 3660)}),
        'observations': arr(obj({'securityId': {'type': 'string'}, 'factor': ID, 'value': DEC, 'periodEnd': DATE,
                                 'publishedDate': DATE, 'sourceId': ID}), 0, 100000),
        'evaluation': nullable(obj({'forwardReturns': keyed(DEC), 'buckets': INT(2, 10), 'roundTripCost': DEC, 'outcomeStartDate': DATE})),
        'requestedAssurance': {'enum': ['none', 'proof_required']}})
    meta = {'model': {'const': 'GF-M67'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': HASH,
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    row = obj({'id': ID, 'sector': ID, 'score': NUM, 'contributions': keyed(NUM), 'effectiveWeights': keyed(RATIO),
               'coverage': obj({'available': INT(1, 16), 'required': INT(1, 16)}), 'sources': keyed(ID), 'rank': INT(1, 5000)})
    excluded = {'oneOf': [
        obj({'id': ID, 'reason': {'const': 'not_in_point_in_time_universe'}}),
        obj({'id': ID, 'reason': {'const': 'insufficient_factor_coverage'}, 'availableFactors': arr(ID, 0, 16)}),
        obj({'id': ID, 'reason': {'const': 'zero_weight_on_available_factors'}})]}
    norm = obj({'group': {'type': 'string', 'minLength': 1}, 'factor': ID, 'count': INT(1, 5000), 'lowerClip': NUM, 'upperClip': NUM,
                'mean': NUM, 'standardDeviation': {'type': 'number', 'minimum': 0}, 'degenerate': {'type': 'boolean'},
                'clippedCount': INT(0, 5000)})
    evaluation = obj({'outcomeCoverage': INT(0, 5000), 'rankInformationCoefficient': nullable({'type': 'number', 'minimum': -1, 'maximum': 1}),
                      'quantiles': obj({'bucketMeans': arr(NUM, 2, 10), 'topMinusBottom': NUM, 'topMinusBottomAfterCost': NUM,
                                        'bucketSizes': arr(INT(1, 5000), 2, 10)}),
                      'status': {'const': 'diagnostic_single_cross_section_not_walk_forward_study'}})
    echoed = {k: v for k, v in inputs.items()}
    outputs = {'oneOf': [
        obj(meta | {'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
        obj(meta | {
            'artifactType': {'const': 'multifactor_ranking'}, 'artifactVersion': {'const': 1}, 'asOfDate': DATE,
            'scoreUnit': {'const': 'dimensionless_weighted_zscore_sum'}, 'rankUnit': {'const': 'ordinal_1_is_highest_score_competition_ties'},
            'probabilityInterpretation': {'const': 'none'}, 'computationStatus': {'const': 'computed_provisional'},
            'ranking': arr(row, 2, 5000), 'rankedOrder': arr(ID, 2, 5000), 'tieGroups': arr(arr(ID, 2, 5000), 0, 5000),
            'excluded': arr(excluded, 0, 5000),
            'coverage': obj({'ranked': INT(2, 5000), 'universe': INT(2, 5000), 'lookAheadObservationsExcluded': INT(0, 100000),
                             'staleObservationsExcluded': INT(0, 100000)}),
            'normalisation': arr(norm, 0, 80000), 'meanFactorContribution': keyed(NUM), 'sectorMeanScore': keyed(NUM),
            'permittedUse': {'const': 'research_screen_only'}, 'limitations': arr({'type': 'string', 'minLength': 1}, 1, 10),
            'input': echoed, 'evaluation': nullable(evaluation)})]}
    for s in (inputs, outputs):
        s['$schema'] = 'https://json-schema.org/draft/2020-12/schema'

    spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
    closure = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(closure)

    def pin(p):
        return {'path': p.relative_to(PLATFORM).as_posix(), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
    producer = QUANT / 'gefi_quant/multifactor_ranking.py'
    studies = QUANT / 'tests/reference_studies'
    results = PLATFORM / 'evaluation/results/gfm67-ranking-walk-forward'
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-multifactor-ranking-engine', 'experimentId': 'GF-M67',
        'issue': 179,
        'producer': pin(producer) | {'version': VERSION, 'modelVersionId': 'multifactor-ranking-1_0_0', 'module': 'gefi_quant.multifactor_ranking',
                                     'entry': 'gefi_quant.multifactor_ranking.multifactor_ranking',
                                     'dependencies': [pin(QUANT / p) for p in closure.closure(QUANT, producer)]},
        'capability': 'deterministic',
        'operationScope': 'single_as_of_cross_sectional_factor_ranking_supplied_observations_no_portfolio_or_orders',
        'units': {
            'factors': 'Factor values are caller-supplied decimals in each factor\'s own unit; only their within-group order and dispersion matter after normalisation.',
            'scores': 'score is a dimensionless weighted sum of signed population z-scores (scoreUnit); contributions are its per-factor terms and sum to it.',
            'ranks': 'rank is an ordinal competition rank, 1 for the highest score, ties sharing the best rank (rankUnit); never a probability (probabilityInterpretation none).',
            'weights': 'Factor weights are non-negative decimals summing exactly to 1; effectiveWeights are the exact renormalised weights over a security\'s available factors.',
            'evaluation': 'forwardReturns and roundTripCost are fractions of price; rankInformationCoefficient is a Spearman correlation in [-1, 1]; quantile means are fractions.'},
        'horizon': {
            'asOf': 'One cross-section at asOfDate. A security is in the point-in-time universe when eligibleFrom <= asOfDate < eligibleTo (eligibleTo null = open).',
            'visibility': 'An observation is visible only if publishedDate <= asOfDate and asOfDate - publishedDate <= maxObservationAgeDays; later ones count as lookAheadObservationsExcluded, older ones as staleObservationsExcluded. The latest (publishedDate, periodEnd) per security and factor is used.',
            'evaluation': 'Optional outcomes must start strictly after asOfDate (outcomeStartDate > asOfDate). They are a single-cross-section diagnostic, not a walk-forward study; GF-M67-WF is the retained walk-forward study.',
            'bounds': '2..5000 securities, 1..16 factors, up to 100000 observations, 2..10 buckets. No network calls.'},
        'rounding': {
            'internal': 'Weights and their renormalisation are exact rationals (effectiveWeights). Factor values are converted to binary64 before winsorisation and z-scoring.',
            'normalisation': 'Winsorisation clips at Hyndman-Fan type 7 quantiles of the group\'s visible values; the population z-score uses math.fsum means; a zero standard deviation gives z = 0 and degenerate true.',
            'binary64': 'score, contributions, normalisation statistics and evaluation outputs are binary64. Ties are exact binary64 equality; display order within ties is by id.'},
        'missingValues': {
            'coverage': 'A security with fewer than minimumFactorCoverage visible factors, or (exclude_security) any missing factor, is excluded with reason insufficient_factor_coverage and its availableFactors.',
            'renormalise': 'Under renormalize_available_weights the weights of available factors are rescaled to sum to 1; a zero available weight excludes the security (zero_weight_on_available_factors).',
            'order': 'Normalisation runs over every visible value per group and factor before coverage exclusion, so an excluded security still shapes the others\' z-scores.',
            'universe': 'Securities outside the point-in-time universe are excluded with reason not_in_point_in_time_universe; their observations are ignored.',
            'inputs': 'Missing or extra fields, unknown factors, duplicate ids, weights not summing to 1, observations published before their period end, ambiguous same-date observations and fewer than two ranked securities are errors (NumericalError), never filled.'},
        'permittedUse': ['Caller-authorized offline research screen only (permittedUse research_screen_only). No portfolio construction, order, investment advice or market-data rights.'],
        'limitations': [
            'Scores are relative to the supplied universe, normalisation policy and approved weights; they are not return probabilities or expected returns.',
            'Publication dates and sources are caller-declared; their authenticity and point-in-time provenance are not verified.',
            'Only population z-scores with type-7 winsorisation are supported; percentile scores, zero-fill and automatic execution are not.',
            'The optional evaluation is one cross-section of supplied outcomes, a research diagnostic and not investment-utility evidence.',
            'GF-M67-WF is retained on public synthetic panels only: development attempt inconclusive, final attempt passed its registered synthetic criteria. It is not admitted and the full GF-M67 experiment stays not_run. This declaration claims no performance.',
            'No registry version, activation, API producer or UI availability is created.'],
        'runtimeValidation': [
            'Closed schemas define shapes. The unchanged producer enforces identifiers, dates, 0 <= lower < upper <= 1 quantiles, population_zscore standardisation, non-negative weights summing exactly to 1, coverage within the factor count and outcomes after asOfDate.',
            'Decimal inputs are limited to 18 integer and 12 fractional digits and |value| <= 1,000,000 by the producer.'],
        'evidence': {
            'independentInputs': pin(studies / 'multifactor-ranking-2026-12-04-inputs.json'),
            'archivedObservations': pin(studies / 'multifactor-ranking-2026-12-04-observed.json'),
            'walkForwardProtocol': pin(PLATFORM / 'evaluation/protocols/gfm67-ranking-walk-forward-v1.json'),
            'walkForwardHarness': pin(PLATFORM / 'evaluation/gfm67_ranking_walk_forward.py'),
            'developmentAttempt': pin(results / 'development-attempt-1.json'),
            'finalAttempt': pin(results / 'final-attempt-1.json'),
            'developmentOutcome': 'inconclusive', 'finalOutcome': 'passed_synthetic_criteria', 'population': 'public_synthetic_walk_forward',
            'productAvailability': 'planned', 'sharedAdmission': 'not_admitted', 'fullModelExperimentStatus': 'not_run'},
        'inputSchema': inputs, 'outputSchema': outputs}
    study = json.loads((studies / 'multifactor-ranking-2026-12-04-inputs.json').read_text())
    c = copy.deepcopy(next(case['input'] for case in study['cases'] if case['id'] == 'missing-factor-renormalised'))
    example = {'scope': 'Observed public synthetic interface example from the frozen reference study, not an independent oracle, authorized run or investment signal.',
               'input': c, 'output': multifactor_ranking(copy.deepcopy(c))}
    for name, value in [(VERSION + '.json', declaration), (VERSION + '-example.json', example)]:
        (QUANT / 'declarations' / name).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


if __name__ == '__main__':
    build()
