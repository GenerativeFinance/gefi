"""The declaration of reserving-1.1.0 (#204), the first one for the reserves of a whole triangle.

Run from anywhere: python3 platform/services/quant-engine/tests/build_reserving_110_declaration.py
"""
from copy import deepcopy
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_deal_model_declarations import text  # noqa: E402
from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED, producer, revised  # noqa: E402
from gefi_quant import reserving_110  # noqa: E402

VERSION = reserving_110.VERSION
STUDY = Path(__file__).with_name('reference_studies') / 'reserving-110-2027-01-01-inputs.json'
MONEY = {'type': 'string', 'pattern': '^(0|[1-9][0-9]{0,18})$'}
SIGNED = {'type': 'string', 'pattern': '^(0|-?[1-9][0-9]{0,18})$'}
NAME = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
DATE = {'type': 'string', 'pattern': '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
FACTOR = {'type': 'string', 'pattern': r'^(0|[1-9][0-9]{0,6})(\.[0-9]{1,12})?$'}
RATIO = {'type': 'object', 'additionalProperties': False, 'required': ['numerator', 'denominator'],
         'properties': {'numerator': {'type': 'string', 'pattern': '^(0|-?[1-9][0-9]*)$'}, 'denominator': {'type': 'string', 'pattern': '^[1-9][0-9]*$'}}}
YEAR, MONTH = {'type': 'integer', 'minimum': 1900, 'maximum': 9999}, {'type': 'integer', 'minimum': 12, 'maximum': 1200}
BASIS, FORM = {'enum': ['paid', 'incurred']}, {'enum': ['cumulative', 'incremental']}
METHOD = {'enum': ['chain_ladder', 'bornhuetter_ferguson']}


def or_null(schema):
    return {**schema, 'type': [schema['type'], 'null']}


def closed(properties):
    return {'type': 'object', 'additionalProperties': False, 'required': list(properties), 'properties': properties}


def rows(items, most, least=0):
    return {'type': 'array', **({'minItems': least} if least else {}), 'maxItems': most, 'items': items}


def signed_by(properties):
    return closed({**properties, 'authorId': NAME, 'sourceId': NAME, 'rationale': {'type': 'string', 'minLength': 1, 'maxLength': 2048}})


def build():
    recovery = signed_by({'accidentYear': YEAR, 'developmentMonth': MONTH, 'amountMinor': MONEY})
    override, tail = signed_by({'developmentMonth': MONTH, 'factor': FACTOR}), or_null(signed_by({'factor': FACTOR}))
    given = {
        'currency': {'type': 'string', 'pattern': '^[A-Z]{3}$'}, 'minorDigits': {'type': 'integer', 'minimum': 0, 'maximum': 6},
        'valuationDate': DATE, 'method': METHOD, 'basis': BASIS, 'representation': FORM,
        'accidentYears': rows(YEAR, 50, 1), 'developmentMonths': rows(MONTH, 12, 1), 'triangle': rows(rows(or_null(SIGNED), 12, 1), 50, 1),
        'paidToDateMinor': rows(or_null(MONEY), 50, 1), 'reportedToDateMinor': rows(or_null(MONEY), 50, 1), 'aPrioriUltimateMinor': rows(or_null(MONEY), 50, 1),
        'tail': tail, 'overrides': rows(override, 11), 'recoveries': rows(recovery, 600), 'requestedAssurance': {'enum': ['none', 'proof_required']}}
    meta = {'model': {'const': 'GF-M92'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': {'type': 'string', 'pattern': '^[a-f0-9]{64}$'},
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    factor = closed({'fromMonth': MONTH, 'toMonth': MONTH, 'pairedAccidentYears': rows(YEAR, 50), 'denominatorMinor': MONEY, 'numeratorMinor': MONEY,
                     'observedFactor': or_null(RATIO), 'selectedFactor': or_null(RATIO),
                     'status': {'enum': ['observed', 'explicit_override', 'unavailable_no_pairs', 'unavailable_zero_denominator']}})
    known = {'accidentYear': YEAR, 'developmentEndDates': rows(DATE, 12, 1), 'cumulativeMinor': rows(or_null(MONEY), 12, 1),
             'incrementalMinor': rows(or_null(SIGNED), 12, 1), 'latestDevelopmentMonth': or_null(MONTH), 'paidToDateMinor': or_null(MONEY),
             'reportedToDateMinor': or_null(MONEY), 'aPrioriUltimateMinor': or_null(MONEY)}
    null = {'type': 'null'}
    open_year = closed({**known, 'status': {'enum': ['unavailable_no_observed_maturity', 'unavailable_incremental_gap', 'unavailable_paid_or_reported_balance',
                                                    'unavailable_tail_assumption', 'unavailable_development_factor', 'unavailable_prior_or_bf_cdf_below_one']},
                        'ultimateMinor': null, 'outstandingMinor': null, 'ibnrMinor': null})
    year = closed({**known, 'status': {'const': 'computed_provisional'}, 'developmentToUltimate': RATIO, 'rawUltimateMinor': RATIO, 'roundingAdjustmentMinor': RATIO,
                   'ultimateMinor': SIGNED, 'outstandingMinor': SIGNED, 'ibnrMinor': SIGNED, 'caseReserveMinor': MONEY, 'claimPayableMinor': MONEY,
                   'netRecoveryReceivableMinor': MONEY, 'negativeIbnrReviewRequired': {'type': 'boolean'}, 'bridgeResidualMinor': {'const': '0'}})
    totals = closed({'ultimateMinor': SIGNED, 'paidToDateMinor': MONEY, 'reportedToDateMinor': MONEY, 'outstandingMinor': SIGNED, 'ibnrMinor': SIGNED,
                     'caseReserveMinor': MONEY, 'bridgeResidualMinor': {'const': '0'}})
    behind = closed({'accidentYear': YEAR, 'latestDevelopmentMonth': or_null(MONTH), 'dueDevelopmentMonth': MONTH})
    result = {**meta, **{name: given[name] for name in ('currency', 'minorDigits', 'valuationDate', 'basis', 'method', 'representation')},
              'cohortPolicy': {'const': 'annual_january1_cohorts_december31_development_grid_no_interpolation'},
              'roundingPolicy': {'const': 'half_even_each_cohort_then_aggregate_posted_values'},
              'computationStatus': {'enum': ['computed_provisional', 'computed_partial', 'unavailable']}, 'factors': rows(factor, 11),
              'tail': tail, 'overrides': given['overrides'], 'recoveries': given['recoveries'], 'cohorts': rows({'oneOf': [year, open_year]}, 50, 1),
              'totals': or_null(totals), 'cohortsBehindValuationDate': rows(behind, 50), 'factorsFromOneYear': rows(MONTH, 11),
              'runoffBias': {'const': 'not_run_permitted_historical_study_required'}, 'intervalCoverage': {'const': 'not_run'}}
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-reserving-engine', 'experimentId': 'GF-M92', 'issue': 204,
        'producer': producer('reserving_110', VERSION, 'reserving'),
        'evidence': {'revised': revised(['test_reserving_110.py', 'test_reserving_110_study.py'],
                                        'Amounts, statuses and refusals are those of reserving-1.0.1. Two lists are new: accident years whose newest cell is missing, and factors from one year.'),
                     'productAvailability': 'planned'},
        'owner': 'Unassigned, pending #1255',
        'prohibitedUses': ['An actuarial opinion, a statement that reserves are sufficient, or an amount for financial reports without the review of an actuary.'],
        'dataRequirement': 'none',
        'capability': 'deterministic',
        'operationScope': 'supplied_annual_claims_triangle_chain_ladder_or_bornhuetter_ferguson_with_supplied_tail_no_payment',
        'units': {'money': 'Whole minor units of the one declared currency, as text. No exchange rate is applied.',
                  'triangle': 'One row for each accident year and one column for each age. Whole minor units, and null where nothing is known.',
                  'developmentMonths': 'Age of an accident year in months, counted from 1 January of that year. Whole years only.',
                  'factor': 'Ratio of the claims at one age to those at the age before, without a unit.'},
        'horizon': {'cells': 'The cell of an accident year at an age belongs to 31 December of the year in which that age is reached. A known cell after the valuation date is refused.',
                    'due': 'A cell is due when its day has come by the valuation date. cohortsBehindValuationDate names the accident years whose newest due cell is missing.',
                    'size': 'One to 50 accident years and one to 12 ages.'},
        'rounding': {'exact': 'Factors, products of factors and unrounded final claims are exact fractions.',
                     'posted': 'The final claims of each accident year are rounded half to even to one minor unit. Totals add the rounded amounts.'},
        'missingValues': {'inputs': 'Every field is required. A cell or a balance that is not known is null and is never read as zero.',
                          'tail': 'Without a tail factor no year gets a result. None is assumed.',
                          'factor': 'An age without a pair of cells, or with only zeros, has no factor. Years that need it get no result, and then there is no total.'},
        'permittedUse': ['Project the claims of supplied accident years with a named method and supplied assumptions, for research and for the work of an actuary.'],
        'runtimeValidation': ['An age that is not a multiple of 12 months is refused.',
                              'The newest cell of each accident year must equal the paid or the reported balance, whichever the triangle shows. Paid may not exceed reported.',
                              'A fall in cumulative claims is refused unless a recovery of exactly that amount is recorded with a reason.'],
        'limitations': ['Chain ladder assumes that younger years develop like the older ones. A change in how fast claims are settled makes it wrong.',
                        'Bornhuetter-Ferguson also needs an expected amount for each year. The model does not check that amount.',
                        'The result has no range. Nothing says how far the real claims can differ.',
                        'The registered experiment uses a made-up triangle. Its errors say nothing about a real portfolio.',
                        'Inflation, discounting, reinsurance and large single claims are left out.',
                        'A year whose newest cell is missing still gets a result, from older claims. It is named in cohortsBehindValuationDate.', NOT_ACTIVATED],
        'inputSchema': {'$schema': 'https://json-schema.org/draft/2020-12/schema', **deepcopy(closed(given))},
        'outputSchema': {'$schema': 'https://json-schema.org/draft/2020-12/schema',
                         'oneOf': [deepcopy(closed({**meta, 'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}})), deepcopy(closed(result))]},
    }
    request = next(case['input'] for case in json.loads(STUDY.read_text())['cases'] if case['id'] == 'one_year_is_behind')
    request = {**request, 'triangle': [['100000000', '150000000', '180000000'], ['200000000', '300000000', None], ['300000000', None, None]],
               'paidToDateMinor': ['180000000', '300000000', '300000000'], 'reportedToDateMinor': ['180000000', '350000000', '400000000'],
               'aPrioriUltimateMinor': ['200000000', '400000000', '600000000'],
               'tail': {'factor': '1', 'authorId': 'actuary', 'sourceId': 'example-tail', 'rationale': 'The made-up claims end after 36 months'}}
    return declaration, {'scope': f'Observed {VERSION} output on an authored synthetic triangle. Not an independent oracle.',
                         'input': request, 'output': reserving_110.reserving(deepcopy(request))}


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{VERSION}{name}.json').write_text(text(value))
