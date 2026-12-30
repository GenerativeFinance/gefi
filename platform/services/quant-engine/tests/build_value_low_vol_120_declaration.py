"""The declaration of value-low-vol-1.2.0 (#181). The earlier versions have none, so this one is complete in itself.

Run from anywhere: python3 platform/services/quant-engine/tests/build_value_low_vol_120_declaration.py
"""
from copy import deepcopy
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_deal_model_declarations import CURRENCY, DATE, DRAFT, NULL, REPRESENTATION, pin, ratio, record, text  # noqa: E402
from build_owner_decision_declarations import ACCOUNTABILITY  # noqa: E402
from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED, producer, revised  # noqa: E402
from gefi_quant import value_low_vol_120  # noqa: E402
from gefi_quant.value_low_vol import ANNUALISATION, SOURCES  # noqa: E402

VERSION = value_low_vol_120.VERSION
STUDY = 'services/quant-engine/tests/reference_studies/value-low-vol-120-2026-12-29-inputs.json'

ID = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
AMOUNT = {'type': 'string', 'pattern': '^(0|-?[1-9][0-9]{0,18})$'}
COUNT_OF_SHARES = {'type': 'string', 'pattern': '^[1-9][0-9]{0,18}$'}
ABOVE_ZERO = {'type': 'string', 'pattern': r'^(?!0(\.0+)?$)(0|[1-9][0-9]{0,6})(\.[0-9]{1,12})?$'}
SHARE = {'type': 'string', 'pattern': r'^(?!0(\.0+)?$)(0(\.[0-9]{1,12})?|1(\.0{1,12})?)$'}
PLACES = {'type': 'string', 'pattern': r'^[0-9]+\.[0-9]{12}$'}
DIGEST = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
FLAG = {'type': 'boolean'}


def whole(low, high):
    return {'type': 'integer', 'minimum': low, 'maximum': high}


def either(*forms):
    return {'oneOf': list(forms)}


def rows(items, low, high):
    return {'type': 'array', 'minItems': low, 'maxItems': high, 'items': items}


RATIO, AGE, PLACE = ratio('positive'), whole(0, 4_000_000), either(whole(1, 1000), NULL)
INPUT = record({
    'asOf': DATE, 'currency': CURRENCY, 'priceBasis': {'const': 'as_traded'}, 'maxFilingAgeDays': whole(1, 3650), 'maxPriceAgeDays': whole(0, 3660),
    'returnFrequency': {'enum': list(ANNUALISATION)}, 'annualisationPeriods': {'enum': sorted({n for allowed in ANNUALISATION.values() for n in allowed})},
    'lookbackReturns': whole(2, 2000), 'volatilitySource': {'enum': list(SOURCES)},
    'impliedVolatility': record({'targetTenorDays': whole(1, 3650), 'tenorToleranceDays': whole(0, 365), 'maxQuoteAgeDays': whole(0, 30)}),
    'selectionFraction': SHARE,
    'securities': rows(record({
        'id': ID, 'currency': CURRENCY,
        'filings': rows(record({'publishedOn': DATE, 'periodEnd': DATE, 'currency': CURRENCY, 'bookEquityMinor': AMOUNT, 'sharesOutstanding': COUNT_OF_SHARES, 'sharesAsOf': DATE}), 0, 5000),
        'corporateActions': rows(record({'effectiveDate': DATE, 'splitRatio': ABOVE_ZERO}), 0, 5000),
        'closes': rows(record({'date': DATE, 'priceMinor': ABOVE_ZERO}), 0, 5000),
        'impliedVolatility': either(record({'observedOn': DATE, 'tenorDays': whole(1, 3650), 'annualisedVol': ABOVE_ZERO}), NULL)}), 1, 1000),
    'requestedAssurance': {'enum': ['none', 'proof_required']}})

META = {'model': {'const': 'GF-M69'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': DIGEST, 'experimentStatus': {'const': 'not_run'},
        'assurance': {'const': 'unsupported_complete_workload'}, 'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
NO_VALUE = ['no_published_filing', 'stale_filing', 'fx_required', 'missing_price', 'nonpositive_book_equity']
NO_REALISED = ['insufficient_price_history', 'price_spacing_inconsistent_with_frequency']
NO_IMPLIED = ['missing_implied_volatility', 'implied_quote_after_as_of', 'stale_implied_volatility', 'implied_tenor_mismatch']
MOVEMENT, NONE = {'decimal': PLACES, 'percent': PLACES}, {'decimal': NULL, 'percent': NULL}


def screen(reasons):
    names = rows(rows(ID, 2, 1000), 0, 500)
    return record({'status': {'enum': ['ranked', 'unavailable_no_eligible_securities']}, 'eligible': whole(0, 1000), 'wanted': whole(0, 1000), 'selected': whole(0, 1000),
                   'tieGroups': names, 'excluded': whole(0, 1000),
                   'exclusionReasons': {'type': 'object', 'additionalProperties': False, 'properties': {reason: whole(1, 1000) for reason in reasons}}})


SECURITY = record({
    'id': ID,
    'filing': either(record({'publishedOn': DATE, 'periodEnd': DATE, 'sharesAsOf': DATE, 'ageDays': AGE}), NULL),
    'shareAdjustmentFactor': either(RATIO, NULL), 'adjustedShares': either(RATIO, NULL), 'marketCapMinor': either(RATIO, NULL), 'bookEquityMinor': either(AMOUNT, NULL),
    'bookToPrice': either(RATIO, NULL), 'bookToPriceDecimal': either(PLACES, NULL), 'valueStatus': {'enum': ['eligible', *NO_VALUE]},
    'filingsIgnoredPublishedAfterAsOf': whole(0, 5000), 'adjustedPriceMinor': either(RATIO, NULL),
    'priceFreshness': either(record({'status': {'enum': ['fresh', 'stale']}, 'newestPrice': DATE, 'ageDays': AGE}), record({'status': {'const': 'no_price'}, 'newestPrice': NULL, 'ageDays': NULL})),
    'realisedVolatility': either(record({'status': {'const': 'computed'}, **MOVEMENT, 'returns': whole(2, 2000), 'windowStart': DATE}),
                                 record({'status': {'enum': NO_REALISED}, **NONE, 'returns': NULL, 'windowStart': NULL})),
    'impliedVolatility': either(record({'status': {'const': 'computed'}, **MOVEMENT, 'observedOn': DATE, 'tenorDays': whole(1, 3650)}),
                                record({'status': {'enum': NO_IMPLIED}, **NONE, 'observedOn': either(DATE, NULL), 'tenorDays': either(whole(1, 3650), NULL)})),
    'screenVolatility': either(record(MOVEMENT), NULL), 'lowVolStatus': {'enum': ['eligible', *NO_REALISED, *NO_IMPLIED]},
    'valueRank': PLACE, 'valueSelected': FLAG, 'lowVolRank': PLACE, 'lowVolSelected': FLAG,
    'agreement': {'enum': ['both', 'value_only', 'low_vol_only', 'neither', 'not_comparable']}})
OUTPUT = either(
    record({**META, 'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
    record({**META, 'computationStatus': {'const': 'computed_provisional'}, 'asOf': DATE, 'currency': CURRENCY,
            'policy': record({**{key: {'const': value} for key, value in value_low_vol_120.POLICY.items()}, 'volatilitySource': {'enum': list(SOURCES)},
                              'returnFrequency': {'enum': list(ANNUALISATION)}, 'annualisationPeriods': INPUT['properties']['annualisationPeriods'],
                              'lookbackReturns': whole(2, 2000), 'selectionFraction': SHARE, 'maxFilingAgeDays': whole(1, 3650), 'maxPriceAgeDays': whole(0, 3660)}),
            'units': record({key: {'const': value} for key, value in value_low_vol_120.UNITS.items()}),
            'screens': record({'value': screen(NO_VALUE), 'lowVolatility': screen([*NO_REALISED, *NO_IMPLIED])}),
            'comparable': whole(0, 1000), 'securities': rows(SECURITY, 1, 1000), 'staleSecurities': rows(ID, 0, 1000),
            'warnings': rows({'const': value_low_vol_120.WARNING}, 0, 1)}))


def build():
    scope = ('Two rankings of supplied companies on one date: by book value against market value, and by how much the price moved. The accounts are the newest '
             'that were published by then, equal values share a place, and no result depends on a name.')
    request = next(case['input'] for case in json.loads((DECLARATIONS.parents[2] / STUDY).read_text())['cases'] if case['id'] == 'equal_values_at_the_edge')
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-value-low-vol-screener', 'experimentId': 'GF-M69', 'issue': 181, **deepcopy(ACCOUNTABILITY),
        'producer': producer('value_low_vol_120', VERSION, 'value_low_vol_screen'),
        'evidence': {'revised': revised(['test_value_low_vol_120.py'], scope), 'independentInputs': pin(STUDY), 'productAvailability': 'planned'},
        'capability': 'deterministic', 'operationScope': 'one_date_two_screens_no_forecast_no_portfolio_no_orders',
        'units': {
            'money': 'Book value and market value are whole or exact numbers of currency minor units. A price is a decimal number of minor units for one share.',
            'bookToPrice': 'Book value divided by market value, as an exact fraction and with 12 decimal places. 0.5 means that the books show half of what the market pays.',
            'volatility': 'Yearly price movement, as a decimal (0.2) and in percent (20), both with 12 decimal places.',
            'splitRatio': 'New shares for one old share: 2 is a split of one share into two, 0.1 a consolidation of ten shares into one.',
            'places': 'A place is 1 plus the number of better companies, so equal values share a place.'},
        'horizon': {
            'accounts': 'Accounts count if they were published by asOf. The last period that ended is used, in its last publication. If it ended more than maxFilingAgeDays before, there is no value, and no older period stands in for it.',
            'prices': 'Closes up to asOf count. Each is divided by the splits that took effect after it and by asOf. The last one is used however old it is. If it is older than maxPriceAgeDays, the company is marked stale.',
            'movement': 'The last lookbackReturns price changes by asOf. Days between closes must fit the frequency: 1 to 5 daily, 5 to 10 weekly, 26 to 35 monthly.',
            'impliedMovement': 'One quote for each company, observed by asOf and at most maxQuoteAgeDays before, with a tenor within tenorToleranceDays of targetTenorDays.'},
        'rounding': {
            'exact': 'Shares, prices, market values and book-to-price are exact fractions, and companies are compared by value without rounding.',
            'movement': 'Logarithms and the square root have 40 digits. The movement is reported with 12 decimal places, rounded half to even, and compared as reported.',
            'selection': 'The wanted number is selectionFraction times the eligible companies, rounded up. Every place up to that number is selected, so equal companies are selected together and selected can be larger than wanted.'},
        'missingValues': {
            'value': 'A company without published accounts, with old accounts, accounts in another currency, no price, or a book value of zero or less has no value, no place and a reason in valueStatus. It is never shown as cheap.',
            'movement': 'A company with too few prices, with gaps, or without a fitting quote has no place in the second screen and a reason in lowVolStatus. Realised movement never stands in for a missing quote.',
            'agreement': 'A company that misses either screen is not_comparable.',
            'inputs': 'Two filings with the same period and publication date, two splits on one day, closes out of order and missing fields are errors, never filled. What is dated after asOf cannot cause the first two.'},
        'permittedUse': ['Compare two simple screens of supplied companies on one date, for research and review.'],
        'limitations': [
            scope,
            'Selecting equal companies together is a rule of this version, not a decision of the owner. Earlier versions let the name decide.',
            'A low movement can come from a price that hardly ever trades. A price that never changes has the movement 0 and the best place.',
            'A split is the only corporate action. Dividends, spin-offs and share issues after the shares were counted are not adjusted for.',
            'Accounts, prices, splits and quotes are supplied, and nobody checked their source. The model reads no market.',
            'The comparison of screens over time and the exposure analysis belong to earlier versions and are not covered.',
            'Neither screen says that a company will earn more than another one.', NOT_ACTIVATED],
        'proof': 'unsupported_complete_workload',
        'runtimeValidation': [
            'Closed schemas define shapes. The producer enforces real dates, that nothing is published before its period ends or its shares are counted, matching frequency and periods, one currency for prices, unique names and closes in date order.'],
        'errors': {
            'representation': REPRESENTATION,
            'sharedCodes': ['ASSURANCE_POLICY', 'DECIMAL_RANGE', 'INPUT_FIELDS', 'INVALID_AMOUNT', 'INVALID_CURRENCY', 'INVALID_DATE', 'INVALID_DECIMAL', 'INVALID_ID', 'INVALID_INTEGER', 'INVALID_JSON_INPUT'],
            'screenCodes': ['AMBIGUOUS_FILING', 'ANNUALISATION_MISMATCH', 'CURRENCY_MISMATCH', 'DUPLICATE_CORPORATE_ACTION', 'DUPLICATE_ID', 'FILING_DATES', 'INVALID_FREQUENCY', 'INVALID_LIST',
                            'INVALID_SPLIT_RATIO', 'INVALID_VOLATILITY', 'NONPOSITIVE_PRICE', 'NONPOSITIVE_SHARES', 'PRICE_BASIS', 'PRICE_DATES_ORDER', 'SECURITIES', 'SELECTION_FRACTION', 'VOLATILITY_SOURCE']},
        'inputSchema': {'$schema': DRAFT, **INPUT}, 'outputSchema': {'$schema': DRAFT, **OUTPUT}}
    return declaration, {'scope': f'Observed {VERSION} output on a synthetic case of its reference study. Not an independent oracle.',
                         'input': request, 'output': value_low_vol_120.value_low_vol_screen(deepcopy(request))}


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{VERSION}{name}.json').write_text(text(value))
