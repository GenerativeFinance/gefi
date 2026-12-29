"""The declarations of trend-following-1.2.0, calendar-spread-1.2.0 and credit-oracle-missing-1.1.0 describe what their producers return."""
import copy
from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / 'services/quant-engine'
sys.path[:0] = [str(ENGINE), str(ENGINE / 'tests')]

import build_stale_marks_declarations as builder  # noqa: E402
from build_deal_model_declarations import text  # noqa: E402
from gefi_quant.calendar_spread_120 import calendar_spread  # noqa: E402
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.credit_oracle_missing_110 import score_borrower_consistent_missing  # noqa: E402
from gefi_quant.trend_following_120 import trend_following  # noqa: E402
from test_m63_calendar_spread import futures, options  # noqa: E402

ENTRIES = {'credit-oracle-missing-1.1.0': score_borrower_consistent_missing, 'trend-following-1.2.0': trend_following,
           'calendar-spread-1.2.0': calendar_spread}


def load(name):
    return json.loads((ENGINE / 'declarations' / name).read_text())


def dated(base, near='2027-01-01', far='2027-01-01'):
    return {**base(), 'priceDates': {'near': near, 'far': far}, 'maxPriceAgeDays': 5}


class StaleMarksDeclarationTests(unittest.TestCase):
    def validator(self, version, key):
        return Draft202012Validator(load(f'{version}.json')[key], format_checker=FormatChecker())

    def run_valid(self, version, request):
        for key, value in (('inputSchema', request), ('outputSchema', ENTRIES[version](copy.deepcopy(request)))):
            errors = self.validator(version, key).iter_errors(value)
            self.assertEqual([f'{list(e.absolute_path)}: {e.message[:200]}' for e in errors], [], key)
        return value

    def refused(self, version, code, request, accepted=True):
        self.assertEqual(self.validator(version, 'inputSchema').is_valid(request), accepted)
        with self.assertRaises(NumericalError) as raised:
            ENTRIES[version](copy.deepcopy(request))
        self.assertEqual(raised.exception.code, code)

    def test_stored_files_are_what_the_builder_produces(self):
        built = builder.build()
        self.assertEqual([d['producer']['version'] for d, _ in built], list(ENTRIES))
        for declaration, example in built:
            version = declaration['producer']['version']
            with self.subTest(version=version):
                for name, value in ((f'{version}.json', declaration), (f'{version}-example.json', example)):
                    self.assertEqual((ENGINE / 'declarations' / name).read_text(), text(value))
                self.assertEqual(self.run_valid(version, example['input']), example['output'])

    def test_pins_and_status(self):
        for version in ENTRIES:
            with self.subTest(version=version):
                d = load(f'{version}.json')
                history = d['evidence']['historical']
                for pinned in (d['producer'], *d['producer']['dependencies'], history.get('declaration') or history['protocol'], *d['evidence']['revised']['tests']):
                    self.assertEqual(sha256((PLATFORM / pinned['path']).read_bytes()).hexdigest(), pinned['sha256'])
                self.assertEqual(d['evidence']['revised']['experimentStatus'], 'not_run')

    def test_trend_age(self):
        request = load('trend-following-1.2.0-example.json')['input']
        newest = request['bars'][-1]['date']
        self.assertEqual(self.run_valid('trend-following-1.2.0', request)['dataFreshness']['status'], 'fresh')
        old = self.run_valid('trend-following-1.2.0', {**request, 'decisionDate': '2099-12-31'})
        self.assertEqual((old['dataFreshness']['status'], old['dataFreshness']['newestBar'], old['warnings']), ('stale', newest, ['stale_source_observation']))
        self.run_valid('trend-following-1.2.0', {**request, 'requestedAssurance': 'proof_required'})
        self.refused('trend-following-1.2.0', 'BAR_AFTER_DECISION', {**request, 'decisionDate': '2000-01-01'})
        self.refused('trend-following-1.2.0', 'INVALID_INTEGER', {**request, 'maxAgeDays': 3661}, accepted=False)

    def test_credit_overflow_is_a_declared_refusal(self):
        request = load('credit-oracle-missing-1.1.0-example.json')['input']
        request['scorecard']['features'][2]['reference'] = '9' * 18
        self.refused('credit-oracle-missing-1.1.0', 'LOG_ODDS_OUT_OF_RANGE', request)

    def test_calendar_futures_and_options(self):
        name = 'calendar-spread-1.2.0'
        # The far price of the example is 8 days old and the limit is 5.
        example = load(f'{name}-example.json')['output']
        self.assertEqual([example['priceFreshness']['legs'][leg]['status'] for leg in ('near', 'far')], ['fresh', 'stale'])
        self.assertEqual(self.run_valid(name, dated(options))['varianceOrder']['status'], 'consistent')
        other = dated(options)
        other['far']['forward'] = '101'
        self.assertEqual(self.run_valid(name, other)['varianceOrder']['status'], 'not_comparable')
        for base in (futures, options):
            self.assertEqual(self.run_valid(name, {**dated(base), 'requestedAssurance': 'proof_required'})['computationStatus'], 'blocked')
            self.run_valid(name, {**dated(base), 'scenarios': []})
            self.refused(name, 'PRICE_AFTER_VALUATION', dated(base, near='2027-01-02'))
        falling = dated(options)
        falling['far']['volatility'] = '0.1'
        self.refused(name, 'TOTAL_VARIANCE_FALLS', falling)
        mixed = {**dated(futures), 'contractType': 'option'}
        self.refused(name, 'INPUT_FIELDS', mixed, accepted=False)

    def test_accepted_contract_dates_cannot_overflow(self):
        name, request = 'calendar-spread-1.2.0', dated(futures, '2000-01-01', '2000-01-01')
        request['valuationDate'] = '2000-01-01'
        request['carry'].update(spotPrice='1000000', financingRate='1', storageCostRate='1', convenienceYield='-1')
        request['far'].update(expiryDate='2099-12-30', deliveryStart='2099-12-30', deliveryEnd='2099-12-31')
        for leg, sign in (('near', -1), ('far', 1)):
            request[leg].update(multiplier='1000000', quantity=sign * 100000)
        self.run_valid(name, request)
        request['far'].update(expiryDate='9000-01-01', deliveryStart='9000-01-01', deliveryEnd='9000-01-02')
        self.assertFalse(self.validator(name, 'inputSchema').is_valid(request))
        with self.assertRaises(OverflowError):
            calendar_spread(request)


if __name__ == '__main__':
    unittest.main()
