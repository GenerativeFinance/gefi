"""No version that a project can run may use data from after its own cutoff (#1237).

Each row of DATED puts one record into the published example twice: at the cutoff, where it must be accepted, and just
after it. The later record must be refused with the named code, or leave the answer as if it had never been there. The
only other difference allowed is a listed place that reports what was left out. PATHS holds the replays that decide step by
step: another last observation may not change what was decided before it.

Every version in the API's catalogue needs a row in DATED or PATHS, or a reason in NO_CUTOFF. A new version without one fails.
Test code only. Made-up examples; the shared table for the evaluation replays is test_leakage_conformance.py.
"""
from copy import deepcopy
from importlib import import_module
import json
from pathlib import Path
import re
import unittest

from gefi_quant.reference_common import NumericalError

PLATFORM = Path(__file__).parents[2]
DECLARATIONS = PLATFORM / 'services/quant-engine/declarations'


def engine(tag):
    module, entry = json.loads((DECLARATIONS / f'{tag}.json').read_text())['producer']['entry'].rsplit('.', 1)
    return getattr(import_module(module), entry)


def answer(run, data):
    try:
        out = run(deepcopy(data))
    except NumericalError as error:
        return f'refused:{error.code}'
    out.pop('configurationSha256', None)
    return out


def without(out, places):
    """the answer without the places that only report what was left out"""
    out = deepcopy(out)
    for place in places:
        *way, last = place.split('.')
        at = out
        for step in way:
            at = at[step]
        del at[last]
    return out


def row(name, tag, where, record, field, moments, later='left out', reports=()):
    """`where(data)` is the list, `record(data)` the new record, `moments` its time at the cutoff and after it"""
    return name, tag, where, record, field, moments, later, reports


def change(name, tag, where, values, field, moments, later):
    """a single dated value that the example already has: `where(data)` is its record"""
    return name, tag, where, values, field, moments, later


NOON = ('2026-12-01T12:00:00Z', '2026-12-01T12:00:01Z')
YEAR_END = ('2026-12-31', '2027-01-01')
DATED = [
    row('quote', 'depeg-monitor-1.0.0', lambda c: c['quotes'], lambda c: {**c['quotes'][0], 'venueId': 'extra', 'bid': '0.9', 'ask': '0.901'}, 'observedAt', NOON, reports=['venueDecisions']),
    row('reserve report', 'depeg-monitor-1.0.0', lambda c: c['reserveDocuments'], lambda c: {**c['reserveDocuments'][0], 'documentId': 'november', 'periodEnd': '2026-11-30'}, 'publishedAt', NOON, reports=['reserve.notYetPublishedAtCutoff']),
    row('peg', 'depeg-monitor-1.0.0', lambda c: c['pegHistory'], lambda c: {**c['pegHistory'][0], 'referenceValue': '1.1'}, 'effectiveFrom', NOON),
    row('release', 'macro-signal-1.2.0', lambda c: c['releases'], lambda c: {'series': 'prices', 'period': '2025-01', 'value': '9'}, 'publishedOn', ('2025-02-14', '2025-03-15')),
    row('ship record', 'commodity-flow-interface-1.1.0', lambda c: c['observations'], lambda c: {**c['observations'][0], 'recordId': 'extra', 'vesselId': 'extra'}, 'receivedAt', lambda c: (c['asOf'], c['asOf'].replace('00Z', '01Z')), reports=['counts.notYetReceived']),
    row('deal terms', 'merger-arbitrage-spread-1.0.0', lambda c: c['termsVersions'], lambda c: {**c['termsVersions'][0], 'id': 'v2', 'cashPerShare': '25', 'effectiveDate': '2027-03-01'}, 'publishedDate', ('2027-03-01', '2027-03-02'), reports=['input', 'futureTermsExcluded']),
    row('deal event', 'merger-arbitrage-spread-1.0.0', lambda c: c['events'], lambda c: {'id': 'extra', 'kind': 'regulatory_clearance', 'sourceId': 'extra'}, 'date', ('2027-03-01', '2027-03-02'), reports=['input', 'eventsAfterCutoffExcluded']),
    row('report', 'vendor-risk-1.2.0', lambda c: c['evidence'], lambda c: {**c['evidence'][0], 'id': 'extra', 'observedOn': '2026-06-30', 'riskScore': '1'}, 'receivedOn', ('2026-06-30', '2026-07-01'), reports=['withheld']),
    row('incident', 'vendor-risk-1.2.0', lambda c: c['incidents'], lambda c: {**c['incidents'][0], 'id': 'extra', 'occurredOn': '2026-06-30'}, 'reportedOn', ('2026-06-30', '2026-07-01'), reports=['withheld']),
    row('rate', 'deposit-behavior-1.0.0', lambda c: c['rateObservations'], lambda c: {'segment': 'sme', 'depositRatePpm': 20000, 'policyRatePpm': 60000}, 'date', YEAR_END, reports=['excludedAfterCutoff']),
    row('account', 'deposit-behavior-1.0.0', lambda c: c['accounts'], lambda c: {'id': 'extra', 'segment': 'sme', 'exit': None, 'snapshots': []}, 'openDate', YEAR_END, reports=['excludedAfterCutoff']),
    row('curve', 'yield-curve-forecast-1.0.0', lambda c: c['curves'], lambda c: {**c['curves'][-1], 'period': '2024-10'}, 'asOf', ('2024-12-31T00:00:00Z', '2024-12-31T00:00:01Z'), 'refused:CURVE_AFTER_CUTOFF'),
    row('evidence', 'esg-materiality-1.2.0', lambda c: c['evidence'], lambda c: {**c['evidence'][0], 'id': 'extra', 'kind': 'claim', 'metric': 'smoke', 'claimDirection': 'increase'}, 'date', YEAR_END, reports=['excludedEvidence']),
    row('payout', 'vc-portfolio-1.0.0', lambda c: c['lpDistributions'], lambda c: {'id': 'extra', 'amountMinor': '1000'}, 'date', YEAR_END, 'refused:FUND_FLOW_ID_OR_DATE'),
    row('sale', 'vc-portfolio-1.0.0', lambda c: c['positions'][0]['events'], lambda c: {'id': 'extra', 'kind': 'sell', 'shares': '1000', 'amountMinor': '10000'}, 'date', YEAR_END, 'refused:POSITION_EVENT_ORDER'),
    row('cash flow', 'fund-performance-1.0.1', lambda c: c['net']['flows'], lambda c: {**c['net']['flows'][-1], 'id': 'extra'}, 'date', ('2027-01-01', '2027-01-02'), 'refused:FUTURE_CASHFLOW'),
    row('share event', 'cap-table-1.0.0', lambda c: c['events'], lambda c: {'id': 'extra', 'type': 'exercise', 'payload': {'awardId': 'options-1', 'shares': '1'}}, 'date', YEAR_END, 'refused:EVENT_DATE_ORDER'),
    change('company value', 'vc-portfolio-1.0.0', lambda c: c['positions'][0]['mark'], {'valueMinor': '460000000'}, 'date', YEAR_END, 'refused:MARK_UNITS_OR_DATE'),
    change('fund value', 'fund-performance-1.0.1', lambda c: c['net'], {'residualValueMinor': '81'}, 'markDate', ('2027-01-01', '2027-01-02'), 'refused:FUTURE_MARK'),
    change('note', 'conversion-1.0.0', lambda c: c['instruments'][0], {'principalMinor': '200000000'}, 'issuedOn', ('2026-11-30', '2026-12-01'), 'refused:CONVERSION_DATE_ORDER'),
    change('source', 'runway-1.0.0', lambda c: c, {}, 'sourceObservedOn', lambda c: (c['cash']['startDate'], '2099-01-01'), 'refused:FUTURE_OBSERVATION'),
    change('source', 'startup-1.0.0', lambda c: c, {}, 'sourceObservedOn', lambda c: (c['startDate'], '2099-01-01'), 'refused:FUTURE_OBSERVATION'),
    change('price', 'merger-arbitrage-spread-1.0.0', lambda c: c['market'], {'targetPrice': '50'}, 'quoteDate', ('2027-03-01', '2027-03-02'), 'refused:QUOTE_AFTER_CUTOFF'),
    change('signal', 'strategy-joint-lots-1.0.0', lambda c: c['construction']['signals'][1], {'score': '3'}, 'asOf', ('2040-01-02', '2040-01-03'), 'refused:LOOK_AHEAD'),
    change('risk numbers', 'strategy-joint-lots-1.0.0', lambda c: c['covarianceModel'], {'covariance': [['0.05', '0'], ['0', '0.04']]}, 'asOf', ('2040-01-02', '2040-01-03'), 'refused:LOOK_AHEAD'),
    change('risk numbers', 'portfolio-optimiser-1.0.0', lambda c: c['market'], {'expectedReturns': ['0.03', '0.01', '0.012']}, 'covarianceAsOfDate', YEAR_END, 'refused:FUTURE_COVARIANCE'),
    change('risk numbers', 'risk-parity-1.0.1', lambda c: c['market'], {'covariance': [['0.05', '0', '0.004'], ['0', '0.01', '0'], ['0.004', '0', '0.01']]}, 'covarianceAsOfDate', YEAR_END, 'refused:FUTURE_COVARIANCE'),
    change('price', 'fx-triangular-cycle-1.1.0', lambda c: c['quotes'][0], {'ask': '1.3'}, 'timestampMs', (1100, 1101), 'refused:QUOTE_AFTER_AS_OF'),
    change('price date', 'calendar-spread-1.3.0', lambda c: c['priceDates'], {}, 'near', ('2027-01-01', '2027-01-02'), 'refused:PRICE_AFTER_VALUATION'),
    change('rule text', 'regulatory-change-1.2.0', lambda c: c['current'], {'passages': [{'id': 'p1', 'text': 'Report every day.'}]}, 'retrievedAt', ('2026-10-01', '2026-10-02'), 'refused:SNAPSHOT_AFTER_ASOF'),
    # The day of the estimate moves here, because the cells of a triangle carry no date of their own.
    change('claims', 'reserving-1.1.0', lambda c: c, {}, 'valuationDate', ('2025-12-31', '2025-12-30'), 'refused:FUTURE_TRIANGLE_CELL')]

# tag: (change the last observation, what was decided before it)
PATHS = {
    'stat-arb-causal-1.0.0': (lambda c: [series.__setitem__(-1, '60') for series in (c['market'], c['assets'][0]['prices'])],
                              lambda o: [[{k: v for k, v in fold.items() if k in ('innerFits', 'fits', 'selectedThreshold', 'candidateScores', 'innerFormationNames', 'outerFormationNames')}, fold['rows'][:-1]] for fold in o['folds']]),
    'pairs-financing-ledger-1.1.0': (lambda c: c['signal']['y'].__setitem__(-1, '99'), lambda o: [o['formation'], o['decisions'], o['rows'][:-1]]),
    'reversal-detector-1.2.0': (lambda c: c['prices'].__setitem__(slice(13, None), ['90'] * 5), lambda o: [turn for turn in o['labels'] if turn['confirmationBar'] < 13]),
    'cross-sectional-reversion-1.2.0': (lambda c: [asset.update(returnSincePrior='0.5') for asset in c['panel'][-1]['assets']], lambda o: [[{k: v for k, v in f.items() if k != 'rankIc'} for f in o['rebalances']], o['dated'][:-1]]),
    'multifactor-ranking-1.2.0': (lambda c: c['observations'].append({**c['observations'][0], 'value': '900', 'periodEnd': c['asOfDate'], 'publishedDate': '2099-12-31'}), lambda o: [o['ranking'], o['normalisation'], o['excluded']]),
    'value-low-vol-1.2.0': (lambda c: (c['securities'][0]['filings'].append({**c['securities'][0]['filings'][0], 'bookEquityMinor': '900000', 'periodEnd': '2099-11-30', 'publishedOn': '2099-12-31'}),
                                       c['securities'][0]['closes'].append({'date': '2099-12-31', 'priceMinor': '1'}), c['securities'][0]['corporateActions'].append({'effectiveDate': '2099-12-31', 'splitRatio': '3'})),
                            lambda o: [o['screens'], [{**s, 'filingsIgnoredPublishedAfterAsOf': None} for s in o['securities']]]),
    'paper-book-execution-1.0.0': (lambda c: c['book'][-1].update(marketVolume=2), lambda o: [[run['schedules'][name]['buckets'][:-1] for name in sorted(run['schedules'])] for run in o['runs']]),
    # The label of a sample is the later price on purpose, so it may change.
    'l2-replay-exact-clock-1.0.0': (lambda c: c['messages'][-1].update(size=5), lambda o: [{k: v for k, v in row['samples'][0].items() if k != 'label'} for row in o['signalByDelay']]),
    'avellaneda-stoikov-replay-1.0.0': (lambda c: c['events'][-1].update(price='101'), lambda o: [[one['fills'], one['quotes'][:4]] for one in o['variants']])}

PLAN = 'its dates are the plan or the deal that is calculated; nothing is observed'
UNDATED = 'no input carries the time at which it became known'
NO_CUTOFF = {
    **dict.fromkeys(['accretion-dilution-1.0.0', 'capital-budgeting-1.0.1', 'carve-out-1.0.0', 'debt-1.0.0', 'follow-on-1.0.0', 'fund-cash-model-1.0.0', 'growth-equity-1.0.0', 'infrastructure-1.0.0', 'ipo-1.0.0', 'lbo-1.0.0', 'lease-buy-1.0.0',
                     'liquidation-1.0.0', 'liquidity-stress-1.0.0', 'lp-treasury-1.0.0', 'mbo-1.1.0', 'merger-1.0.0', 'mortgage-hazard-1.1.0', 'project-finance-1.0.0', 'purchase-allocation-1.0.0', 're-development-1.0.0', 're-underwriting-1.0.0', 'real-options-1.0.0',
                     'recapitalization-1.0.0', 'renewable-1.1.0', 'securitization-1.2.0', 'spin-off-1.0.0', 'vc-valuation-1.0.0', 'waterfall-1.0.0', 'working-capital-1.0.0'], PLAN),
    **dict.fromkeys(['credit-memo-facts-1.1.0', 'irrbb-1.0.0', 'quote-iv-black76-1.0.0'], UNDATED),
    'monte-carlo-1.1.0': 'its indices are made up, and nothing is observed',
    'fixed-income-arb-1.0.1': 'its later prices are supplied what-if paths, one result for each'}


# These three have no published example; the first case of the frozen study stands in.
STUDIES = {'deposit-behavior-1.0.0': 'deposit-behavior-2026-12-04', 'runway-1.0.0': 'runway-2026-12-04', 'startup-1.0.0': 'startup-2026-12-04'}
OWN_TEST = {'breakout-1.1.0', 'filing-sentiment-1.1.0', 'payment-router-1.0.0', 'trade-doc-recon-1.2.0'}


def example(tag):
    if tag in STUDIES:
        return json.loads((PLATFORM / f'services/quant-engine/tests/reference_studies/{STUDIES[tag]}-inputs.json').read_text())['cases'][0]['input']
    return json.loads((DECLARATIONS / f'{tag}-example.json').read_text())['input']


EXAMPLES = {tag: example(tag) for tag in {entry[1] for entry in DATED} | set(PATHS) | OWN_TEST}


class LaterData(unittest.TestCase):
    def test_every_runnable_version_is_listed_once(self):
        source = (PLATFORM / 'apps/api/src/valuation-producer.ts').read_text()
        runnable = set(re.findall(r'\btag: "([^"]+)"', source))
        listed = [*{entry[1] for entry in DATED}, *PATHS, *NO_CUTOFF, *OWN_TEST]
        self.assertGreater(len(runnable), 50)
        self.assertEqual(sorted(listed), sorted(runnable))

    def test_a_record_after_the_cutoff_is_refused_or_left_out(self):
        for name, tag, where, new, field, moments, later, *reports in DATED:
            with self.subTest(tag=tag, record=name):
                run, base = engine(tag), EXAMPLES[tag]
                at, after = moments(base) if callable(moments) else moments
                answers = []
                for moment in (at, after):
                    data = deepcopy(base)
                    if callable(new):
                        where(data).append({**new(base), field: moment})
                    else:
                        where(data).update({**new, field: moment})
                    answers.append(answer(run, data))
                before = answer(run, base)
                self.assertIsInstance(answers[0], dict)
                if new != {}:  # a source date alone moves no number
                    self.assertNotEqual(answers[0], before)
                if later != 'left out':
                    self.assertEqual(answers[1], later)
                    continue
                self.assertEqual(without(answers[1], reports[0]), without(before, reports[0]))
                self.assertNotEqual(without(answers[0], reports[0]), without(before, reports[0]))

    def test_another_last_observation_changes_nothing_that_was_decided_before(self):
        for tag, (edit, decided) in PATHS.items():
            with self.subTest(tag=tag):
                run, data = engine(tag), deepcopy(EXAMPLES[tag])
                edit(data)
                before, after = answer(run, EXAMPLES[tag]), answer(run, data)
                self.assertNotEqual(before, after)
                self.assertTrue(decided(before))
                self.assertEqual(decided(before), decided(after))

    def test_breakouts_as_of_a_day_ignore_the_bars_after_it(self):
        run, base = engine('breakout-1.1.0'), EXAMPLES['breakout-1.1.0']
        for last in range(4, len(base['bars'])):
            short, changed = {**base, 'bars': base['bars'][:last + 1]}, deepcopy({**base, 'asOfIndex': last})
            for bar in changed['bars'][last + 1:]:
                bar.update(high='99', close='98', volume='7')
            self.assertEqual(answer(run, changed), answer(run, short), last)

    def test_a_filing_is_not_compared_with_a_later_one(self):
        run, base = engine('filing-sentiment-1.1.0'), EXAMPLES['filing-sentiment-1.1.0']
        alone = {**base, 'previousFilings': []}
        other = lambda moment: {**alone, 'previousFilings': [{**base['filing'], 'id': 'extra', 'publishedAt': moment}]}
        self.assertIsNotNone(answer(run, other('2000-01-01T00:00:00Z'))['previousComparison'])
        for moment in (base['filing']['publishedAt'], '9999-12-31T23:59:59Z'):
            self.assertEqual(without(answer(run, other(moment)), ['previousExcluded']), without(answer(run, alone), ['previousExcluded']))

    def test_a_document_that_came_later_is_a_missing_document(self):
        run, base = engine('trade-doc-recon-1.2.0'), EXAMPLES['trade-doc-recon-1.2.0']
        late, missing = deepcopy(base), {**base, 'documents': base['documents'][:-1]}
        late['documents'][-1]['receivedDate'] = '2026-07-01'
        self.assertEqual(without(answer(run, late), ['withheldAfterCutoff']), without(answer(run, missing), ['withheldAfterCutoff']))
        late['documents'][-1]['receivedDate'] = '2026-06-30'
        self.assertEqual(answer(run, late)['checks'], answer(run, base)['checks'])

    def test_a_route_does_not_use_a_rate_from_after_the_request(self):
        run, base = engine('payment-router-1.0.0'), EXAMPLES['payment-router-1.0.0']
        data = deepcopy(base)
        data['hops'][0]['fxQuote']['quotedAt'] = '2026-06-30T09:00:01Z'
        used = lambda out: {hop['hopId'] for route in out['feasibleRoutes'] for hop in route['hops']}
        self.assertIn(base['hops'][0]['hopId'], used(answer(run, base)))
        late = answer(run, data)
        self.assertNotIn(base['hops'][0]['hopId'], used(late))
        self.assertIn(base['hops'][0]['fxQuote']['quoteId'], late['withheldQuotes']['quoteIds'])


if __name__ == '__main__':
    unittest.main()
