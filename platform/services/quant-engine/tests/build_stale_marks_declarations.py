"""Declarations for the three versions merged with #2150, which had none.

trend-following-1.2.0 (#163) and credit-oracle-missing-1.1.0 (#119) are separate modules beside an unchanged parent, so
each declaration is the parent's with the producer pin, version and new fields replaced. No version of calendar_spread
had a declaration, so the schemas of calendar-spread-1.2.0 (#175) are written here. No registered result is claimed.

Run from anywhere: python3 platform/services/quant-engine/tests/build_stale_marks_declarations.py
"""
from copy import deepcopy

from build_owner_decision_declarations import ACCOUNTABILITY, add, computed, successor
from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED, PLATFORM, historical, load, pin, producer, replaced, revised
from build_deal_model_declarations import CURRENCY, DATE, DIGITS, DRAFT, NULL, ratio, record, text
from gefi_quant import calendar_spread_120, credit_oracle_missing_110, trend_following_120
from test_m63_calendar_spread import futures

TESTS = ['test_stale_marks_and_overflow.py']
AGE_LIMIT = {'type': 'integer', 'minimum': 0, 'maximum': 3660}
AGE = {'type': 'integer', 'minimum': 0}
FRESHNESS = {'enum': ['fresh', 'stale']}
WARNINGS = {'enum': [[], ['stale_source_observation']]}


def trend():
    def changes(d):
        for name, value in (('decisionDate', DATE), ('maxAgeDays', AGE_LIMIT)):
            add(d['inputSchema'], name, deepcopy(value))
        out = computed(d['outputSchema'])
        add(out, 'dataFreshness', record({'status': FRESHNESS, 'measuredFrom': {'const': 'date_of_newest_bar'}, 'newestBar': DATE,
                                          'decisionDate': DATE, 'ageDays': AGE, 'maxAgeDays': AGE_LIMIT}))
        add(out, 'warnings', WARNINGS)
        d['units']['age'] = 'maxAgeDays and ageDays are calendar days from the date of the newest bar to decisionDate, so weekends and holidays count.'
        d['horizon']['age'] = 'decisionDate is on or after the newest bar. A bar older than maxAgeDays is still used, and the result is marked stale.'

    def dated(c):
        c.update(decisionDate=c['bars'][-1]['date'], maxAgeDays=3)
    return successor('trend-following-1.1.0', trend_following_120, 'trend_following', TESTS,
                     'Signals, exposures and costs are those of trend-following-1.1.0. The caller also gives a decision date and an age limit, '
                     'and the result says whether the newest bar is older than that limit.', changes, dated)


def credit():
    parent, version = 'credit-oracle-missing-1.0.0', credit_oracle_missing_110.VERSION
    entry = 'score_borrower_consistent_missing'
    d = replaced(load(f'{parent}.json'), parent, version)
    scope = ('Every result is that of credit-oracle-missing-1.0.0, except where the log-odds are so negative that its logistic overflows. '
             'That input is refused as LOG_ODDS_OUT_OF_RANGE and gets no probability.')
    d['producer'] = producer('credit_oracle_missing_110', version, entry)
    d['evidence'] = {'historical': historical(parent), 'revised': revised(TESTS, scope), 'productAvailability': 'planned'}
    d.update({**deepcopy(ACCOUNTABILITY), 'prohibitedUses': ['Approving, declining or pricing a loan without the review of a qualified person.',
                                                              'Presenting the probability as validated for real borrowers.']})
    d['limitations'] = [scope, *d['limitations'], NOT_ACTIVATED]
    request = load(f'{parent}-example.json')['input']
    return d, {'scope': f'Observed {version} output on the authored synthetic {parent} example input. Not an independent oracle.',
               'input': request, 'output': getattr(credit_oracle_missing_110, entry)(deepcopy(request))}


# --- GF-M63 calendar spread ----------------------------------------------------------------------------------------
ID = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
DECIMAL = {'type': 'string', 'pattern': r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
# A carry rate over thousands of years is too large for a binary number, so contract dates stay in one century.
CENTURY = {**DATE, 'pattern': '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'}
NUMBER = {'type': 'number'}
EXACT = record({'exact': ratio('signed'), 'value': NUMBER})
CONTRACTS = {'oneOf': [{'type': 'integer', 'minimum': -100000, 'maximum': -1}, {'type': 'integer', 'minimum': 1, 'maximum': 100000}]}
CONTRACT = {'contractId': ID, 'expiryDate': CENTURY, 'multiplier': DECIMAL, 'quantity': CONTRACTS, 'price': DECIMAL,
            'priceBasis': {'const': 'tradable_contract_price'}, 'sourceId': ID}
LEGS = {'futures': record({**CONTRACT, 'deliveryStart': CENTURY, 'deliveryEnd': CENTURY}),
        'option': record({**CONTRACT, 'optionType': {'enum': ['call', 'put']}, 'strike': DECIMAL, 'forward': DECIMAL, 'discountFactor': DECIMAL, 'volatility': DECIMAL})}
CARRY = {'futures': record({'spotPrice': DECIMAL, 'financingRate': DECIMAL, 'storageCostRate': DECIMAL, 'convenienceYield': DECIMAL,
                            'seasonalAdjustments': record({'near': DECIMAL, 'far': DECIMAL}), 'sourceId': ID}), 'option': NULL}
SCENARIO = {'futures': record({'id': ID, 'nearPriceChange': DECIMAL, 'farPriceChange': DECIMAL}),
            'option': record({'id': ID, 'forwardShift': DECIMAL, 'volShift': DECIMAL, 'daysForward': AGE_LIMIT})}


def pair(schema):
    return record({'near': schema, 'far': schema})


def supplied(kind):
    """The input of version 1.1.0, which the result repeats."""
    return {'currency': CURRENCY, 'minorDigits': DIGITS, 'contractType': {'const': kind}, 'underlyingId': ID, 'valuationDate': CENTURY,
            'rollDaysBeforeDelivery': {'type': 'integer', 'minimum': 0, 'maximum': 366}, 'near': LEGS[kind], 'far': LEGS[kind], 'carry': CARRY[kind],
            'scenarios': {'type': 'array', 'maxItems': 32, 'items': SCENARIO[kind]}, 'requestedAssurance': {'enum': ['none', 'proof_required']}}


def variance(status, reason, value):
    return record({'status': {'const': status}, 'reason': reason, 'forwardVariance': value})


OWN = {
    'futures': {
        'pricingModel': {'const': 'cost_of_carry_continuous'},
        'carry': record({'netCarryRate': EXACT, 'fairNearPrice': NUMBER, 'fairFarPrice': NUMBER, 'fairSpreadPerUnit': NUMBER,
                         'observedMinusFairSpreadPerUnit': NUMBER, 'impliedCarryRateBetweenExpiries': NUMBER, 'seasonalAdjustmentSpread': EXACT}),
        'sensitivities': record({'spotDeltaCurrencyPerSpotUnit': NUMBER, 'carryRateDeltaCurrencyPerUnitRate': NUMBER}),
        'scenarios': {'type': 'array', 'maxItems': 32, 'items': record({'id': ID, 'pnl': EXACT, 'spreadChangePerUnit': EXACT})},
        'varianceOrder': variance('not_applicable', {'const': 'futures_have_no_volatility'}, NULL)},
    'option': {
        'pricingModel': {'const': 'black76_per_expiry_volatility'}, 'modelLegValuesPerUnit': pair(NUMBER), 'modelPositionValue': NUMBER,
        'observedMinusModelPositionValue': NUMBER,
        'sensitivities': record({'deltaPerUnitRelativeForward': NUMBER, 'vegaPerVolPoint': NUMBER, 'thetaPerCalendarDay': NUMBER,
                                 'method': {'const': 'central_finite_difference_on_position_value'}}),
        'scenarios': {'type': 'array', 'maxItems': 32, 'items': record({'id': ID, 'pnl': NUMBER, 'nearExpired': {'type': 'boolean'}})},
        'varianceOrder': {'oneOf': [variance('not_comparable', {'const': 'forwards_differ'}, NULL), variance('consistent', NULL, ratio('nonnegative'))]}},
}


def calendar_output(meta, kind):
    return record({
        **meta, 'artifactType': {'const': 'calendar_spread'}, 'artifactVersion': {'const': 1}, 'contractType': {'const': kind}, 'currency': CURRENCY,
        'priceUnit': {'const': 'currency_per_underlying_unit'}, 'positionUnit': {'const': 'currency_per_spread_position'}, 'dayCount': {'const': 'ACT/365F'},
        'priceBasis': {'const': 'tradable_contract_price_only'}, 'computationStatus': {'const': 'computed_provisional'},
        'spreadPerUnit': EXACT, 'spreadUnits': EXACT, 'positionValue': EXACT, 'contracts': pair(CONTRACTS),
        'rollSchedule': record({'rollDate': DATE, 'anchor': {'const': 'near_delivery_start' if kind == 'futures' else 'near_expiry'},
                                'status': {'enum': ['roll_window_passed', 'scheduled']}, 'daysUntilRoll': {'type': 'integer'}}),
        'permittedUse': {'const': 'research_analysis_only_no_execution'},
        'limitations': {'type': 'array', 'minItems': 1, 'maxItems': 10, 'items': {'type': 'string', 'minLength': 1}},
        'input': record(supplied(kind)), **OWN[kind],
        'priceFreshness': record({'status': FRESHNESS, 'maxPriceAgeDays': AGE_LIMIT,
                                  'legs': pair(record({'status': FRESHNESS, 'priceDate': DATE, 'ageDays': AGE})),
                                  'notMeasured': {'const': 'age_of_carry_forward_discount_and_volatility_assumptions'}}),
        'warnings': WARNINGS})


def calendar():
    version = calendar_spread_120.VERSION
    meta = {'model': {'const': 'GF-M63'}, 'modelVersion': {'const': version}, 'configurationSha256': {'type': 'string', 'pattern': '^[a-f0-9]{64}$'},
            'experimentStatus': {'const': 'not_run'}, 'assurance': {'const': 'unsupported_complete_workload'},
            'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
    refused = record({**meta, 'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}})
    scope = ('Amounts are those of calendar-spread-1.1.0. The caller also gives the date of each contract price and an age limit, and the result '
             'says which price is older than that limit.')
    request = {**futures(), 'priceDates': {'near': '2027-01-01', 'far': '2026-12-24'}, 'maxPriceAgeDays': 5}
    return {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-calendar-spread-optimizer', 'experimentId': 'GF-M63', 'issue': 175,
        'producer': producer('calendar_spread_120', version, 'calendar_spread'),
        'evidence': {
            'historical': {'version': 'calendar-spread-1.0.1', 'protocol': pin(PLATFORM / 'evaluation/gfm_protocols/GF-M63.json'),
                           'meaning': 'The registered protocol measures calendar-spread-1.0.1. Its result is not evidence for this version.'},
            'revised': revised([*TESTS, 'test_m63_calendar_spread.py'], scope), 'productAvailability': 'planned'},
        **deepcopy(ACCOUNTABILITY), 'capability': 'deterministic',
        'operationScope': 'supplied_futures_or_option_calendar_spread_with_supplied_carry_or_volatility_and_price_age_no_execution',
        'units': {
            'prices': 'Prices, strike, forward and spot are in currency units per unit of the underlying, not in minor units.',
            'positions': 'quantity is a signed number of contracts, and multiplier is underlying units per contract. The two legs must offset each other exactly.',
            'rates': 'Financing, storage and convenience yield are shares per year with continuous compounding: 0.05 is 5 percent. Volatility is a share per root year.',
            'time': 'Years are actual days over 365. Ages are calendar days, so weekends and holidays count.',
            'sensitivities': 'Spot delta is currency per unit of spot price, carry delta is currency per 1.00 of rate, vega is currency per volatility point (0.01) and theta is currency per calendar day.'},
        'horizon': {'contracts': 'The valuation date is before both expiries, and the near expiry is before the far one. Contract and valuation dates are from 2000 to 2099.',
                    'options': 'Options run at most 50 years.',
                    'age': 'Each price date is on or before the valuation date. An older price than maxPriceAgeDays allows is still used, and the leg and the result are marked stale.'},
        'rounding': {'exact': 'Observed spread, position value, net carry and futures scenario results are exact fractions. Nothing is rounded to minor units.',
                     'binary': 'Fair prices, option values, sensitivities and option scenario results are binary numbers.'},
        'missingValues': {'inputs': 'Every field is required. carry is null for options.',
                          'forwardVariance': 'null for futures, and for options with different forwards. The reason is in the result.'},
        'permittedUse': ['Inspect a calendar spread at supplied prices and assumptions, for research and review.'],
        'runtimeValidation': ['The producer checks dates and their order, delivery windows, offsetting units, equal strike and option type, and value ranges. A decimal is at most 1000000 in size.',
                              'Options whose total variance falls with expiry are refused as TOTAL_VARIANCE_FALLS when the forwards are equal.'],
        'limitations': [scope,
                        'Prices, carry and volatility are typed in. No price source, right or time of day is verified.',
                        'Only the two contract prices have a date. The age of the carry, forward, discount and volatility assumptions is not known, and the result says so.',
                        'The producer has no named refusal for a futures contract so far away that its fair price is too large for a binary number. The dates that this contract accepts keep such input out.',
                        'Margin, financing of margin, delivery and early exercise are not modelled. Scenarios are supplied changes and not forecasts.',
                        NOT_ACTIVATED],
        'inputSchema': {'$schema': DRAFT, 'oneOf': [record({**supplied(kind), 'priceDates': pair(DATE), 'maxPriceAgeDays': AGE_LIMIT}) for kind in OWN]},
        'outputSchema': {'$schema': DRAFT, 'oneOf': [*(calendar_output(meta, kind) for kind in OWN), refused]},
    }, {'scope': f'Observed {version} output on an authored synthetic futures spread with one old price. Not an independent oracle.',
        'input': request, 'output': calendar_spread_120.calendar_spread(deepcopy(request))}


def build():
    return [credit(), trend(), calendar()]


if __name__ == '__main__':
    for declaration, example in build():
        version = declaration['producer']['version']
        for name, value in ((f'{version}.json', declaration), (f'{version}-example.json', example)):
            (DECLARATIONS / name).write_text(text(value))
