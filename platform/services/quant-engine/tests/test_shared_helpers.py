"""The small calculations and checks that many models share, each against values worked out by hand (#1236).

A mistake in one of them would reach every model that calls it, and a study of one model need not show it.
"""
from datetime import date, datetime, timedelta, timezone
from fractions import Fraction as F
import math
import unittest

from gefi_quant import discounting, forecast_common as forecast, glm_fit, grounding, ranking_eval, reference_common as common, sparse_dated_returns as dated, strategy_common as strategy, strategy_nonlinear_costs as costs, strategy_outcomes
from gefi_quant.cash import NumericalError, amount, day, format_money, integer, month, round_even


class Helpers(unittest.TestCase):
    def refused(self, code, field, run, *given, **named):
        with self.assertRaises(NumericalError) as caught:
            run(*given, **named)
        self.assertEqual((caught.exception.code, caught.exception.field), (code, field))


class Money(Helpers):
    def test_whole_amounts(self):
        for text in ('0', '-1', '9223372036854775807', '-9223372036854775808'):
            self.assertEqual(amount(text), int(text))
        for text in ('9223372036854775808', '-9223372036854775809'):
            self.refused('AMOUNT_RANGE', 'x', amount, text, 'x')
        for text in ('-0', '01', '1.0', '', ' 1', '1\n', '1' * 20, 1, None):
            self.refused('INVALID_AMOUNT', 'x', amount, text, 'x')

    def test_not_below_zero(self):
        self.assertEqual(common.nonnegative('0', 'x'), 0)
        self.refused('NEGATIVE_DOMAIN', 'x', common.nonnegative, '-1', 'x')

    def test_halves_go_to_the_even_neighbour(self):
        for top, bottom, whole in ((1, 2, 0), (3, 2, 2), (5, 2, 2), (-1, 2, 0), (-3, 2, -2), (-5, 2, -2), (4, 3, 1), (5, 3, 2), (-4, 3, -1), (-5, 3, -2), (6, 3, 2)):
            self.assertEqual(round_even(top, bottom), whole, (top, bottom))
            self.assertEqual(common.posted(F(top, bottom)), whole)
        for bottom in (0, -1):
            self.refused('INVALID_DENOMINATOR', 'denominator', round_even, 1, bottom)
        self.refused('AMOUNT_RANGE', 'amountMinor', common.posted, 2**63)

    def test_written_amounts(self):
        for value, digits, text in (('5', 2, 'USD 0.05'), ('-5', 2, 'USD -0.05'), ('12345', 2, 'USD 123.45'), ('7', 0, 'USD 7'), ('1', 6, 'USD 0.000001')):
            self.assertEqual(format_money(value, 'USD', digits), text)
        for digits in (-1, 7):
            self.refused('INVALID_INTEGER', 'minorDigits', format_money, '1', 'USD', digits)
        for currency in ('usd', 'US', 'USDT', None):
            self.refused('INVALID_CURRENCY', 'currency', format_money, '1', currency, 2)
        self.refused('FX_REQUIRED', 'displayCurrency', format_money, '1', 'USD', 2, 'EUR')


class Inputs(Helpers):
    def test_fields_and_names(self):
        common.fields({'a': 1, 'b': 2}, 'a b', 'x')
        for given in ({'a': 1}, {'a': 1, 'b': 2, 'c': 3}, ['a', 'b'], None):
            self.refused('INPUT_FIELDS', 'x', common.fields, given, 'a b', 'x')
        for name in ('a', 'A_z.0:9-', 'n' * 128):
            self.assertEqual(common.identity(name), name)
        for name in ('', 'n' * 129, 'a b', 'é', 1):
            self.refused('INVALID_ID', 'id', common.identity, name)

    def test_numbers(self):
        for text, value in (('1000000', 1_000_000), ('-1000000', -1_000_000), ('0.000000000001', F(1, 10**12)), ('-0.5', F(-1, 2))):
            self.assertEqual(common.decimal(text, 'x'), value)
        for text in ('1000000.000000000001', '-1000001', '9' * 18):
            self.refused('DECIMAL_RANGE', 'x', common.decimal, text, 'x')
        for text in ('0.0000000000001', '9' * 19, '.5', '5.', '+1', '1e3', '00', 0.5, 1):
            self.refused('INVALID_DECIMAL', 'x', common.decimal, text, 'x')
        self.assertEqual(integer(3, 3, 3, 'x'), 3)
        for value in (2, 4, True, '3', 3.0):
            self.refused('INVALID_INTEGER', 'x', integer, value, 3, 3, 'x')
        self.assertEqual(common.ratio(F(-6, 4)), {'numerator': '-3', 'denominator': '2'})

    def test_dates(self):
        self.assertEqual(day('2024-02-29', 'x'), date(2024, 2, 29))
        for text in ('2023-02-29', '20240229', '2024-2-29', None):
            self.refused('INVALID_DATE', 'x', day, text, 'x')
        self.assertEqual([month(date(2024, 12, 1), n) for n in (0, 1, -12)], [date(2024, 12, 1), date(2025, 1, 1), date(2023, 12, 1)])
        self.assertEqual((month(date(9999, 11, 1), 1), month(date(1, 2, 1), -1)), (date(9999, 12, 1), date(1, 1, 1)))
        for start, offset in ((date(9999, 12, 1), 1), (date(1, 1, 1), -1)):
            self.refused('DATE_RANGE', 'horizonMonths', month, start, offset)

    def test_what_a_result_says_about_its_input(self):
        # The digest is of {"a":1,"requestedAssurance":"none"}, whatever the order of the fields.
        one, other = ({'requestedAssurance': 'none', 'a': 1}, {'a': 1, 'requestedAssurance': 'none'})
        self.assertEqual(common.metadata(one, 'M', 'v'), common.metadata(other, 'M', 'v'))
        self.assertNotEqual(common.metadata(one, 'M', 'v'), common.metadata({**one, 'a': 2}, 'M', 'v'))
        self.refused('ASSURANCE_POLICY', 'requestedAssurance', common.metadata, {'requestedAssurance': 'some'}, 'M', 'v')
        for value in (float('nan'), {1}):
            self.refused('INVALID_JSON_INPUT', 'config', common.metadata, {**one, 'a': value}, 'M', 'v')
        out = common.blocked({'a': 1})
        self.assertEqual(out, {'a': 1, 'computationStatus': 'blocked', 'code': 'UNSUPPORTED_CAPABILITY'})


class Strategy(Helpers):
    def test_series_and_ranges(self):
        self.assertEqual(strategy.series(['0', '-1.5'], 'x'), [0.0, -1.5])
        self.assertEqual(len(strategy.series(['1'] * 20000, 'x')), 20000)
        for values in (['1'], ['1'] * 20001, ('1', '2')):
            self.refused('SERIES_LENGTH', 'x', strategy.series, values, 'x')
        self.assertEqual(strategy.series(['0.1', '1'], 'x', positive=True), [0.1, 1.0])
        self.refused('NONPOSITIVE_PRICE', 'x', strategy.series, ['1', '0'], 'x', positive=True)
        self.assertEqual([strategy.bounded(v, 'x', 0, 1) for v in ('0', '1')], [0.0, 1.0])
        for value, open_lower in (('-0.1', False), ('1.1', False), ('0', True)):
            self.refused('VALUE_RANGE', 'x', strategy.bounded, value, 'x', 0, 1, open_lower)
        self.assertEqual(strategy.bounded('0.5', 'x', 0, 1, True), 0.5)
        self.assertEqual(strategy.index_range({'start': 0, 'end': 5}, 5, 'x'), (0, 5))
        self.refused('EMPTY_RANGE', 'x', strategy.index_range, {'start': 2, 'end': 2}, 5, 'x')
        for given, field in (({'start': -1, 'end': 2}, 'x.start'), ({'start': 0, 'end': 6}, 'x.end')):
            self.refused('INVALID_INTEGER', field, strategy.index_range, given, 5, 'x')
        for given in ({'start': 0}, {'end': 1}, None):
            self.refused('INPUT_FIELDS', 'x', strategy.index_range, given, 5, 'x')

    def test_notional(self):
        for text, value in (('0.000001', F(1, 10**6)), ('1000000000000000', 10**15)):
            self.assertEqual(strategy.notional(text, 'x'), value)
        for text in ('0', '1000000000000000.000001'):
            self.refused('AMOUNT_RANGE', 'x', strategy.notional, text, 'x')
        for text in ('-1', '0.0000001', '1' * 17, 1):
            self.refused('INVALID_AMOUNT', 'x', strategy.notional, text, 'x')

    def test_paths(self):
        self.assertEqual(strategy.cumulative([1, -3, 5]), [1, -2, 3])
        # The path falls from 4 to 1 and later from 6 to 2. A first value below zero is a fall from nothing.
        self.assertEqual(strategy.max_drawdown([4, 1, 6, 2]), 4)
        self.assertEqual((strategy.max_drawdown([-2, 1]), strategy.max_drawdown([1, 2])), (2, 0))

    def test_mean_and_its_error(self):
        self.assertEqual(strategy.mean_se([]), {'count': 0, 'mean': None, 'standardError': None})
        self.assertEqual(strategy.mean_se([3]), {'count': 1, 'mean': 3, 'standardError': None})
        # 1, 3, 5, 7 have mean 4 and squares 9 + 1 + 1 + 9 = 20. 20 / 3 / 4 = 5 / 3.
        out = strategy.mean_se([1, 3, 5, 7])
        self.assertEqual((out['count'], out['mean']), (4, 4))
        self.assertAlmostEqual(out['standardError'], math.sqrt(5 / 3), places=12)
        self.assertEqual(strategy.mean_se([1, 3])['standardError'], 1)  # 2 / 1 / 2

    def test_line_ranks_and_correlation(self):
        # x = 0, 1, 2 and y = 1, 2, 6: slope 5 / 2, and 3 - 5 / 2 = 1 / 2.
        self.assertEqual(strategy.ols([0, 1, 2], [1, 2, 6]), {'intercept': 0.5, 'slope': 2.5})
        self.assertEqual(strategy.ols([1, 2], [3, 5]), {'intercept': 1, 'slope': 2})
        for xs, ys in (([1], [1]), ([1, 1], [1, 2]), ([1, 2], [1, 2, 3])):
            self.assertIsNone(strategy.ols(xs, ys))
        for ranks in (strategy.ranks, ranking_eval.average_ranks):
            self.assertEqual(ranks([5, 1, 5, 9, 5]), [3, 1, 3, 5, 3])
            self.assertEqual(ranks([2, 2]), [1.5, 1.5])
        # Deviations -1, 0, 1 and -2, -1, 3: 5 / root of (2 x 14).
        self.assertAlmostEqual(strategy.correlation([0, 1, 2], [1, 2, 6]), 5 / math.sqrt(28), places=12)
        self.assertAlmostEqual(strategy.correlation([0, 1], [5, 3]), -1, places=12)
        for xs, ys in (([1], [1]), ([1, 1], [1, 2]), ([1, 2], [1, 1])):
            self.assertIsNone(strategy.correlation(xs, ys))
        self.assertAlmostEqual(strategy.spearman([1, 2, 3], [1, 10, 1000]), 1, places=12)


class Ranking(Helpers):
    def test_equal_scores_share_the_best_place(self):
        self.assertEqual(ranking_eval.competition_ranks([7, 9, 7, 5], ['b', 'x', 'a', 'z']), ([2, 1, 2, 4], ['x', 'a', 'b', 'z']))

    def test_rank_correlation(self):
        # Ranks 1, 2, 3 and 2, 1, 3: 1 / root of (2 x 2).
        self.assertAlmostEqual(ranking_eval.spearman([1, 5, 9], [2, 1, 3]), 0.5, places=12)
        self.assertIsNone(ranking_eval.spearman([1, 1, 1], [1, 2, 3]))
        self.assertIsNone(ranking_eval.spearman([1, 2, 3], [1, 1, 1]))
        for x, y in (([1, 2], [1, 2]), ([1, 2, 3], [1, 2, 3, 4])):
            self.refused('RANK_SAMPLE', 'spearman', ranking_eval.spearman, x, y)

    def test_best_group_less_worst_group(self):
        # Five rows in two groups: the best three earn 6, 3 and 3, the other two 1 and 2.
        out = ranking_eval.quantile_spread([5, 1, 4, 2, 3], [6, 2, 3, 1, 3], 2, 0.5)
        self.assertEqual(out, {'bucketMeans': [4, 1.5], 'topMinusBottom': 2.5, 'topMinusBottomAfterCost': 2, 'bucketSizes': [3, 2]})
        self.assertEqual(ranking_eval.quantile_spread([1, 2], [3, 4], 2, 0)['bucketSizes'], [1, 1])
        out = ranking_eval.quantile_spread([3, 2, 1], [5, 9, 1], 3, 1)
        self.assertEqual((out['topMinusBottom'], out['topMinusBottomAfterCost']), (4, 3))
        for given in (([1, 2], [1, 2], 1, 0), ([1, 2], [1, 2], 3, 0), ([1, 2], [1, 2, 3], 2, 0)):
            self.refused('QUANTILE_SAMPLE', 'quantile_spread', ranking_eval.quantile_spread, *given)


class Forecast(Helpers):
    def test_times_and_choices(self):
        self.assertEqual(forecast.utc('2024-02-29T23:59:59Z', 'x'), datetime(2024, 2, 29, 23, 59, 59, tzinfo=timezone.utc))
        for text in ('2023-02-29T00:00:00Z', '2024-02-29T00:00:00', '2024-02-29T24:00:00Z', None):
            self.refused('INVALID_TIMESTAMP', 'x', forecast.utc, text, 'x')
        self.assertEqual([forecast.number(v, 'x', 0, 1) for v in ('0', '1')], [0, 1])
        for value in ('-0.1', '1.1'):
            self.refused('DECIMAL_RANGE', 'x', forecast.number, value, 'x', 0, 1)
        self.assertEqual(forecast.number('-5', 'x'), -5)
        for value in ('0.' + '0' * 18 + '1', '9' * 19, 1):
            self.refused('INVALID_DECIMAL', 'x', forecast.number, value, 'x')
        self.assertEqual((forecast.rows([], 'x', 2), forecast.rows([1, 2], 'x', 2, 2)), ([], [1, 2]))
        for value, least in (([1, 2, 3], 0), ([1], 2), ((1,), 0)):
            self.refused('ROW_LIMIT', 'x', forecast.rows, value, 'x', 2, least)
        self.assertEqual(forecast.choice('a', ('a', 'b'), 'x'), 'a')
        self.refused('UNSUPPORTED_OPTION', 'x', forecast.choice, 'c', ('a', 'b'), 'x')

    def test_written_numbers(self):
        for value, text in ((F(1, 8), '0.12'), (F(3, 8), '0.38'), (F(-1, 8), '-0.12'), (F(-3, 8), '-0.38'), (F(2, 3), '0.67'), (F(1, 3), '0.33'), (-12, '-12.00'), (F(-1, 1000), '0.00')):
            self.assertEqual(forecast.text(value, 2), text)
        self.assertEqual((forecast.text(None), forecast.sqrt_text(None), forecast.text(1)), (None, None, '1.000000000000'))
        self.assertEqual((forecast.sqrt_text(2), forecast.sqrt_text(0, 2), forecast.sqrt_text(F(1, 4), 1)), ('1.414213562373', '0.00', '0.5'))
        self.refused('NEGATIVE_DOMAIN', 'sqrt', forecast.sqrt_text, -1)

    def test_errors_of_a_forecast(self):
        self.assertEqual(forecast.errors([]), {'count': 0, 'bias': None, 'mae': None, 'mse': None, 'rmse': None})
        self.assertIsNone(forecast.mean([]))
        # Errors +1 and -2: bias -1/2, size 3/2, square 5/2.
        out = forecast.errors([(F(3), F(2)), (F(1), F(3))])
        self.assertEqual([out[k] for k in ('count', 'bias', 'mae', 'mse', 'rmse')], [2, '-0.500000000000', '1.500000000000', '2.500000000000', '1.581138830084'])

    def test_equations_and_lines(self):
        # y = 2, 3 solve 0 x a + 1 x b = 3 and 2 x a + 1 x b = 7. The first row cannot start, so the rows change places.
        self.assertEqual(forecast.solve([[F(0), F(1)], [F(2), F(1)]], [F(3), F(7)]), [2, 3])
        self.refused('SINGULAR_DESIGN', 'design', forecast.solve, [[F(1), F(2)], [F(2), F(4)]], [F(1), F(2)])
        self.assertEqual(forecast.ols([[F(0)], [F(1)], [F(2)]], [F(1), F(2), F(6)]), [F(1, 2), F(5, 2)])

    def test_a_plan_is_older_than_every_outcome(self):
        plan = {'id': 'p', 'registeredAt': '2024-01-02T00:00:00Z', 'splitId': 's', 'informationCutoff': '2024-01-01T00:00:00Z', 'baselineId': 'b', 'thresholds': {'t': '0.5'}}
        second = forecast.utc('2024-01-02T00:00:01Z', 'x')
        out = forecast.registration(plan, [second])
        self.assertEqual((out['registered'].day, out['cutoff'].day, out['thresholds']), (2, 1, {'t': F(1, 2)}))
        self.refused('THRESHOLD_AFTER_OUTCOME', 'registration.registeredAt', forecast.registration, plan, [second, out['registered']])
        for thresholds in ({}, ['t']):
            self.refused('REGISTRATION_REQUIRED', 'registration.thresholds', forecast.registration, {**plan, 'thresholds': thresholds}, [])
        for given in ({**plan, 'more': 1}, None):
            self.refused('REGISTRATION_REQUIRED', 'registration', forecast.registration, given, [])

    def test_months_end_with_the_month(self):
        for start, months, end in ((date(2024, 1, 31), 1, date(2024, 2, 29)), (date(2023, 1, 31), 1, date(2023, 2, 28)), (date(2024, 12, 15), 1, date(2025, 1, 15)), (date(2024, 1, 15), -1, date(2023, 12, 15)),
                                   (date(9999, 11, 30), 1, date(9999, 12, 30)), (date(1, 2, 1), -1, date(1, 1, 1))):
            self.assertEqual(forecast.add_months(start, months), end)
        for start, months in ((date(9999, 12, 1), 1), (date(1, 1, 1), -1)):
            self.refused('DATE_RANGE', 'months', forecast.add_months, start, months)


class Logit(Helpers):
    def fit(self, raw, ys, classes=1, ridge=0.0, most=50, tolerance=1e-10):
        return glm_fit.fit_multinomial(raw, ys, classes, ridge, most, tolerance)

    def test_two_groups_have_their_own_odds(self):
        # With x = 0 one of four has the outcome, and with x = 1 three of four: odds 1/3 and 3.
        raw, ys = [[0.0]] * 4 + [[1.0]] * 4, [1, 0, 0, 0, 1, 1, 1, 0]
        out = self.fit(raw, ys)
        self.assertEqual((out['status'], out['n'], out['means'], out['scales']), ('converged', 8, [0.5], [0.5]))
        for found, expected in zip(out['coefficients'][0], (-math.log(3), 2 * math.log(3))):
            self.assertAlmostEqual(found, expected, places=9)
        # The variance of log odds is 1/1 + 1/3 in each group, and the slope has that of both.
        for found, expected in zip(out['standardErrors'][0], (math.sqrt(4 / 3), math.sqrt(8 / 3))):
            self.assertAlmostEqual(found, expected, places=9)
        # Six outcomes of chance 3/4 and two of chance 1/4.
        self.assertAlmostEqual(out['logLikelihood'], 6 * math.log(3 / 4) + 2 * math.log(1 / 4), places=9)
        self.assertEqual(out['logLikelihood'], out['penalisedLogLikelihood'])

    def test_three_outcomes(self):
        # x = 0: 2, 1 and 1 of the outcomes 0, 1 and 2. x = 1: 1, 2 and 4.
        raw = [[0.0]] * 4 + [[1.0]] * 7
        out = self.fit(raw, [0, 0, 1, 2, 0, 1, 1, 2, 2, 2, 2], classes=2)
        half, two, four = math.log(1 / 2), math.log(2), math.log(4)
        for row, expected in zip(out['coefficients'], ((half, two - half), (half, four - half))):
            for found, value in zip(row, expected):
                self.assertAlmostEqual(found, value, places=8)
        self.assertAlmostEqual(out['standardErrors'][1][1], math.sqrt(1 / 2 + 1 + 1 + 1 / 4), places=8)

    def test_the_penalty_holds_the_slope_and_not_the_start(self):
        raw, ys = [[0.0]] * 4 + [[1.0]] * 4, [1, 0, 0, 0, 1, 1, 1, 0]
        out = self.fit(raw, ys, ridge=2.0)
        slope = out['coefficients'][0][1]
        start = out['coefficients'][0][0]
        # Both groups are as large and mirror each other, so the middle stays at even odds.
        self.assertAlmostEqual(start + slope / 2, 0, places=9)
        # On the standard scale b = slope / 2, and at the top of the likelihood 8 x (3/4 - p) = 2 x b, where p = 1 / (1 + e^-b).
        b = slope / 2
        self.assertAlmostEqual(8 * (3 / 4 - 1 / (1 + math.exp(-b))), 2 * b, places=9)
        self.assertAlmostEqual(out['logLikelihood'] - out['penalisedLogLikelihood'], b * b, places=9)
        self.assertGreater(slope, 0)

    def test_two_features_of_different_size(self):
        # Three groups: one of three, two of three and three of four have the outcome, so the odds are 1/2, 2 and 3.
        raw = [[0.0, 5.0]] * 3 + [[10.0, 5.0]] * 3 + [[0.0, 5.1]] * 4
        ys = [1, 0, 0, 1, 1, 0, 1, 1, 1, 0]
        out = self.fit(raw, ys)
        first, second = (math.log(2) + math.log(2)) / 10, (math.log(3) + math.log(2)) / 0.1
        for found, expected in zip(out['coefficients'][0], (-math.log(2) - 5 * second, first, second)):
            self.assertAlmostEqual(found, expected, places=6)
        for found, expected in zip(out['standardErrors'][0][1:], (math.sqrt(1 + 1 / 2 + 1 / 2 + 1) / 10, math.sqrt(1 + 1 / 2 + 1 / 3 + 1) / 0.1)):
            self.assertAlmostEqual(found, expected, places=6)

    def test_the_penalty_of_every_outcome_and_feature(self):
        # At the best fit, what the data still pulls on a slope equals the penalty on it, and nothing pulls on a start.
        raw = [[0.0, 2.0], [1.0, 0.0], [2.0, 5.0], [4.0, 1.0], [7.0, 3.0], [3.0, 8.0], [5.0, 0.0]]
        ys, ridge = [0, 1, 2, 1, 2, 0, 1], 0.7
        out = self.fit(raw, ys, classes=2, ridge=ridge)
        self.assertEqual(out['status'], 'converged')
        weights = [[1, *(math.exp(row[0] + row[1] * a + row[2] * b) for row in out['coefficients'])] for a, b in raw]
        for k, row in enumerate(out['coefficients'], 1):
            left = [(y == k) - w[k] / sum(w) for y, w in zip(ys, weights)]
            self.assertAlmostEqual(sum(left), 0, places=8)
            for j in (0, 1):
                mean, scale = out['means'][j], out['scales'][j]
                self.assertAlmostEqual(sum(r * (x[j] - mean) / scale for r, x in zip(left, raw)), ridge * row[j + 1] * scale, places=8)

    def test_a_fit_without_an_end_is_reported(self):
        out = self.fit([[0.0], [1.0]], [0, 1])
        self.assertEqual(out['status'], 'separation_or_singular')
        for most in (1, 2):
            out = self.fit([[0.0]] * 4 + [[1.0]] * 4, [1, 0, 0, 0, 1, 1, 1, 0], most=most)
            self.assertEqual((out['status'], out['iterations']), ('not_converged', most))

    def test_the_opposite_outcome_has_the_opposite_coefficients(self):
        raw, ys = [[0.0]] * 4 + [[1.0]] * 6, [1, 0, 0, 0, 1, 1, 1, 1, 0, 0]
        one, other = self.fit(raw, ys), self.fit(raw, [1 - y for y in ys])
        for found, expected in zip(other['coefficients'][0], (math.log(3), -math.log(3) - math.log(2))):
            self.assertAlmostEqual(found, expected, places=9)
        for a, b in zip(one['coefficients'][0], other['coefficients'][0]):
            self.assertAlmostEqual(a, -b, places=9)

    def test_refusals(self):
        for raw in ([[1.0]], [[1.0], [1.0, 2.0]], []):
            self.refused('INSUFFICIENT_TRAINING', 'rows', self.fit, raw, [0, 1])
        for ys in ([1, 1], [0, 2], [0, -1], [0, True], [0, 1.0]):
            self.refused('OUTCOME_VARIATION', 'rows', self.fit, [[0.0], [1.0]], ys)
        self.refused('CONSTANT_FEATURE', 'features', self.fit, [[0.0, 5.0], [1.0, 5.0]], [0, 1])


class Discounting(Helpers):
    def test_value_today(self):
        # -100 + 60 / 1.25 + 50 / 1.25^2 = -100 + 48 + 32, and at -50% 60 and 50 double once and twice.
        self.assertEqual([discounting.npv([-100, 60, 50], rate) for rate in (250_000, -500_000, 0)], [-20, 220, 10])
        self.assertEqual((discounting.npv([0, 1], -999_999), discounting.npv([0, 11], 10_000_000)), (10**6, 1))
        for rate in (-1_000_000, 10_000_001):
            self.refused('INVALID_INTEGER', 'discountRatePpmPerPeriod', discounting.npv, [1], rate)

    def test_every_rate_at_which_the_value_is_zero(self):
        # -100 x (1 - 1.1 x) x (1 - 1.2 x) = -100 + 230 x - 132 x^2, where x is one over one plus the rate.
        for flows, status, rates in (([-100, 110], 'unique', [0.1]), ([-100, 50], 'unique', [-0.5]), ([-100, 230, -132], 'multiple', [0.1, 0.2]), ([0, 0, -100, 110, 0], 'unique', [0.1]),
                                     ([-100, 220, -121], 'unique', [0.1]), ([-100, *[0] * 11, 100], 'unique', [0.0]), ([100, 1], 'none', []), ([1, -1, 1], 'none', [])):
            out = discounting.periodic_irrs(flows)
            self.assertEqual((out['status'], len(out['roots'])), (status, len(rates)), flows)
            for row, rate in zip(out['roots'], rates):
                self.assertAlmostEqual(row['ratePerPeriod'], rate, places=11)
                low, high = (F(int(row[k]['numerator']), int(row[k]['denominator'])) for k in ('lowerRate', 'upperRate'))
                self.assertTrue(low <= F(str(rate)) <= high and high - low <= F(1, 10**12))

    def test_no_rate_and_limits(self):
        self.assertEqual([discounting.periodic_irrs(flows)['reason'] for flows in ([0, 0], [0, 5])], ['identically_zero_npv', 'no_finite_real_irr'])
        for flows in ([], [1] * 14):
            self.refused('IRR_DEGREE_LIMIT', 'cashFlowsMinor', discounting.periodic_irrs, flows)
        for places in (11, 49):
            self.refused('INVALID_INTEGER', 'rateDecimalPlaces', discounting.periodic_irrs, [-1, 2], rate_decimal_places=places)
        self.assertEqual(discounting.periodic_irrs([-1, 2], rate_decimal_places=48)['rateBracketTolerance'], '0.' + '0' * 47 + '1')


class Grounding(Helpers):
    def test_names_and_periods(self):
        for name in ('a', 'A_0-z', 'n' * 128):
            self.assertEqual(grounding.gid(name), name)
        for name in ('', 'n' * 129, 'a.b', None):
            self.refused('INVALID_ID', 'id', grounding.gid, name)
        one_day = {'start': '2024-01-01', 'end': '2024-01-01'}
        self.assertEqual(grounding.period(one_day), one_day)
        self.refused('INVALID_PERIOD', 'period', grounding.period, {**one_day, 'end': '2023-12-31'})
        for given in ({'start': '2024-01-01'}, None):
            self.refused('INPUT_FIELDS', 'period', grounding.period, given)

    def test_written_numbers(self):
        for value, places, text, exact in ((F(1, 8), 2, '0.12', False), (F(3, 8), 2, '0.38', False), (F(-1, 8), 3, '-0.125', True), (F(3, 2), 4, '1.5', True), (10, 2, '10', True), (F(5, 2), 0, '2', False),
                                           (F(-1, 1000), 2, '0', False), (F(1, 20), 2, '0.05', True)):
            self.assertEqual(grounding.decimal_text(value, places), (text, exact))
        self.assertEqual([grounding.money_text(v, d) for v, d in ((-1050, 2), (7, 0), (5, 3))], ['-10.5', '7', '0.005'])

    def test_facts(self):
        out = grounding.fact('a', 'm', '1', 'ratio', 'USD', 'forecast', severity='critical', qualifiers=['z', 'b', 'z'])
        self.assertEqual(out, {'id': 'a', 'metric': 'm', 'value': '1', 'unit': 'ratio', 'currency': 'USD', 'basis': 'forecast', 'severity': 'critical', 'missingReason': None, 'qualifiers': ['b', 'z']})
        self.assertEqual(grounding.fact('a', 'm', None, 'ratio', None, 'historical', missing='why')['missingReason'], 'why')
        for code, value, change in (('FACT_BASIS', '1', {'severity': 'high'}), ('MISSING_REASON_REQUIRED', None, {}), ('MISSING_REASON_REQUIRED', '1', {'missing': 'why'}), ('QUALIFIER_LIMIT', '1', {'qualifiers': map(str, range(17))})):
            self.refused(code, 'a', grounding.fact, 'a', 'm', value, 'ratio', None, 'historical', **change)
        self.refused('FACT_BASIS', 'a', grounding.fact, 'a', 'm', '1', 'ratio', None, 'guess')
        self.refused('INVALID_CURRENCY', 'a', grounding.fact, 'a', 'm', '1', 'ratio', 'usd', 'historical')
        self.assertEqual(grounding.fact('a', 'm', '1', 'ratio', None, 'requirement', qualifiers='ponmlkjihgfedcba')['qualifiers'], list('abcdefghijklmnop'))

    def test_payload(self):
        def rows(n):
            return [{'id': str(i)} for i in range(n)]
        out = grounding.payload({}, rows(256), rows(128), ['l'] * 64)
        self.assertEqual([len(out[k]) for k in ('facts', 'paragraphs', 'limitations')], [256, 128, 64])
        for facts, paragraphs in ((rows(257), []), ([], rows(129))):
            self.refused('GROUNDING_LIMIT', 'facts', grounding.payload, {}, facts, paragraphs, ['l'])
        for facts, paragraphs in ((rows(1) * 2, []), ([], rows(1) * 2)):
            self.refused('DUPLICATE_SOURCE_IDENTITY', 'facts', grounding.payload, {}, facts, paragraphs, ['l'])
        for limitations in ([], ['l'] * 65):
            self.refused('LIMITATIONS_REQUIRED', 'limitations', grounding.payload, {}, [], [], limitations)

    def test_one_spelling_for_one_value(self):
        most = 2**53 - 1
        self.assertEqual(grounding.canonical({'b': [None, True, most, -most], 'a': 'é'}), f'{{"a":"é","b":[null,true,{most},{-most}]}}')
        for value, code in ((1.0, 'NUMBER'), (most + 1, 'NUMBER'), ([{'a': -most - 1}], 'NUMBER'), ({1: 'a'}, 'KEY'), ((1,), 'VALUE')):
            self.refused(f'NONCANONICAL_{code}', 'canonical', grounding.canonical, value)
        self.assertEqual(grounding.domain_digest('d', 1), grounding.text_digest('gefi/domain/v1/d\x001'))
        self.assertEqual(grounding.text_digest('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')  # the published example of SHA-256


class DatedReturns(Helpers):
    start = date(2023, 1, 1)

    def rates(self, *flows, days=365):
        return dated.sparse_dated_irrs({self.start + timedelta(days * i): value for i, value in reversed(list(enumerate(flows)))})

    def test_two_rates(self):
        # The flows of test_every_rate_at_which_the_value_is_zero, one year apart: 10% and 20%.
        out = self.rates(-100, 230, -132)
        self.assertEqual((out['status'], out['gridDays'], out['polynomialDegree'], out['signChanges'], out['annualRate'], out['reason']), ('multiple', 365, 2, 2, None, None))
        for row, rate in zip(out['roots'], (0.1, 0.2)):
            self.assertAlmostEqual(row['annualRate'], rate, places=12)
            self.assertAlmostEqual(float(row['logOnePlusAnnualRateApprox']), math.log(1 + rate), places=12)
            self.assertEqual((row['rateDisplayEncoding'], row['precisionStatus']), ('json_number_and_decimal', 'within_declared_limits'))
        # Every 73 days is five times a year.
        for row, rate in zip(self.rates(-100, 230, -132, days=73)['roots'], (1.1**5 - 1, 1.2**5 - 1)):
            self.assertAlmostEqual(row['annualRate'], rate, places=10)

    def test_one_rate_and_none(self):
        # The same rate twice is one rate: -100 x (1 - 1.1 x)^2.
        out = self.rates(-100, 220, -121)
        self.assertEqual((out['status'], out['exactDistinctRootCount']), ('unique', 1))
        self.assertAlmostEqual(out['annualRate'], 0.1, places=12)
        out = self.rates(1, -1, 1)
        self.assertEqual((out['status'], out['reason'], out['annualRate'], out['roots']), ('none', 'no_finite_real_irr', None, []))
        self.assertEqual(self.rates(-100, 110)['method'], 'single_sign_change_ACT_365F')

    def test_limits(self):
        # The number of steps from the first flow to the last counts.
        self.assertEqual(self.rates(-1, 2, *[0] * 10, -1)['polynomialDegree'], 12)
        out = self.rates(-1, 2, *[0] * 11, -1)
        self.assertEqual((out['status'], out['reason'], out['polynomialDegree']), ('unavailable', 'sparse_day_polynomial_degree_limit', 13))
        for given in ([], {self.start + timedelta(i): 0 for i in range(1002)}):
            self.refused('DATED_FLOW_LIMIT', 'cashByDate', dated.sparse_dated_irrs, given)
        for given in ({'2023-01-01': 1}, {self.start: 1.0}, {datetime(2023, 1, 1): 1}):
            self.refused('DATED_CASH_TYPE', 'cashByDate', dated.sparse_dated_irrs, given)


class Covariance(Helpers):
    def model(self, names='ab', rows=(('0.04', '0.01'), ('0.01', '0.01')), as_of='2024-01-02'):
        return {'modelId': 'm', 'version': '1', 'asOf': as_of, 'assetIds': list(names), 'covariance': [list(row) for row in rows]}

    def check(self, model, names='ab'):
        return strategy_outcomes._covariance(model, list(names), date(2024, 1, 2), 'x')

    def test_covariances_by_name(self):
        out = self.check(self.model('ba', (('0.04', '-0.01'), ('-0.01', '0.01'))))
        self.assertEqual(out, {('b', 'b'): F(1, 25), ('b', 'a'): F(-1, 100), ('a', 'b'): F(-1, 100), ('a', 'a'): F(1, 100)})
        # Two assets that always move together are allowed: 0.04 x 0.01 = 0.02 x 0.02.
        self.check(self.model(rows=(('0.04', '0.02'), ('0.02', '0.01'))))
        names = 'abcdefghij'
        self.assertEqual(len(self.check(self.model(names, [['1' if i == j else '0' for j in range(10)] for i in range(10)]), names)), 100)
        self.check(self.model('a', [['0']]), 'a')

    def test_refusals(self):
        for model, names, code, field in (
                (self.model(as_of='2024-01-03'), 'ab', 'LOOK_AHEAD', 'asOf'), (self.model(names=''), 'ab', 'ASSET_LIMIT', 'assetIds'), (self.model(names='abcdefghijk'), 'ab', 'ASSET_LIMIT', 'assetIds'),
                ({**self.model(), 'assetIds': ('a', 'b')}, 'ab', 'ASSET_LIMIT', 'assetIds'), (self.model(names='aa'), 'ab', 'DUPLICATE_ASSET', 'assetIds'), (self.model(names='ac'), 'ab', 'UNKNOWN_ASSET', 'assetIds'),
                (self.model(names='a'), 'ab', 'MISSING_ASSET', 'assetIds'), (self.model(rows=[['1', '0']]), 'ab', 'COVARIANCE_DIMENSION', 'covariance'), (self.model(rows=[['1', '0'], ['0']]), 'ab', 'COVARIANCE_DIMENSION', 'covariance'),
                ({**self.model(), 'covariance': (['1', '0'], ['0', '1'])}, 'ab', 'COVARIANCE_DIMENSION', 'covariance'), ({**self.model(), 'covariance': [['1', '0'], ('0', '1')]}, 'ab', 'COVARIANCE_DIMENSION', 'covariance'),
                (self.model(rows=[['-1', '0'], ['0', '1']]), 'ab', 'COVARIANCE_NOT_PSD', 'covariance'), (self.model(rows=[['0.04', '0.03'], ['0.03', '0.01']]), 'ab', 'COVARIANCE_NOT_PSD', 'covariance'),
                # Only one of the three pairs differs, and only the three assets together are impossible.
                (self.model('abc', [['1', '0', '0'], ['0', '1', '0.1'], ['0', '0', '1']]), 'abc', 'COVARIANCE_ASYMMETRIC', 'covariance'),
                (self.model('abc', [['1', '0.9', '0.9'], ['0.9', '1', '0'], ['0.9', '0', '1']]), 'abc', 'COVARIANCE_NOT_PSD', 'covariance')):
            self.refused(code, f'x.{field}', self.check, model, names)


class TradingCost(Helpers):
    def model(self, *tiers, impact='0', exponent='2'):
        return costs._convex_model({'modelId': 'm', 'version': '1', 'tiers': [{'upToParticipation': cap, 'marginalRate': rate} for cap, rate in tiers], 'impactCoefficient': impact, 'impactExponent': exponent})

    def row(self, held, shares, *tiers, **impact):
        row, high, low = costs._cost_row('a', held, shares, F(5), F(100), self.model(*tiers, **impact))
        return row, high, low

    def test_each_part_of_a_trade_pays_its_own_rate(self):
        tiers = (('0.1', '0.01'), ('0.3', '0.02'), (None, '0.1'))
        # 50 of 100 shares at 5: 10 shares at 1%, 20 at 2% and 20 at 10% are 0.5 + 2 + 10.
        row, high, low = self.row(70, 20, *tiers)
        self.assertEqual((row['tradeShares'], row['participation'], row['tradeNotionalMinor']), (-50, {'numerator': '1', 'denominator': '2'}, {'numerator': '250', 'denominator': '1'}))
        self.assertEqual((high, low, row['impactExactness']), (F(25, 2), F(25, 2), 'exact_rational'))
        # A trade that fills a part exactly, and no trade.
        self.assertEqual([self.row(0, shares, *tiers)[1] for shares in (10, 30, 0)], [F(1, 2), F(5, 2), 0])

    def test_impact(self):
        # 2 x 5 x 25 x 1/4 = 62.5 with the square, and 2 x 5 x 25 x root of 1/4 = 125 with the power 1.5.
        free = (None, '0')
        self.assertEqual(self.row(0, 25, free, impact='2')[1:], (F(125, 2), F(125, 2)))
        self.assertEqual(self.row(0, -25, free, impact='2', exponent='1.5')[1:], (125, 125))
        # Half of the volume has no exact root. The cost is the upper end of a range that holds 2 x 5 x 50 x root of 1/2.
        row, high, low = self.row(0, 50, free, impact='2', exponent='1.5')
        self.assertTrue(low < high and low**2 < 125_000 < high**2 and high - low < F(1, 10**24))
        self.assertEqual((row['impactExactness'], row['costMinor']), ('certified_upper_bound_sqrt_scale_1e-30', common.ratio(high)))
        # Rates and impact add up: 250 x 1% + 250.
        self.assertEqual(self.row(0, 50, (None, '0.01'), impact='2')[1:], (F(505, 2), F(505, 2)))

    def test_rules_of_the_model(self):
        most = [(str(i), '0.1') for i in range(1, 20)] + [(None, '1')]
        self.assertEqual(len(self.model(*most)[0]), 20)
        place = 'convexCostModel.tiers'
        for tiers, code, field in (([], 'INPUT_FIELDS', ''), ([('0.5', '0'), *most], 'INPUT_FIELDS', ''), ([(None, '-0.1')], 'RATE_DOMAIN', '.0.marginalRate'), ([(None, '1.1')], 'RATE_DOMAIN', '.0.marginalRate'),
                                   ([('1', '0.2'), (None, '0.1')], 'COST_NOT_CONVEX', '.1.marginalRate'), ([('1', '0')], 'TIER_UNBOUNDED', '.0.upToParticipation'), ([(None, '0'), (None, '0')], 'TIER_UNBOUNDED', '.0.upToParticipation'),
                                   ([('0', '0'), (None, '0')], 'TIER_ORDER', '.0.upToParticipation'), ([('1', '0'), ('1', '0'), (None, '0')], 'TIER_ORDER', '.1.upToParticipation')):
            self.refused(code, place + field, self.model, *tiers)
        self.refused('NEGATIVE_DOMAIN', 'convexCostModel.impactCoefficient', self.model, (None, '0'), impact='-1')
        self.refused('IMPACT_EXPONENT_POLICY', 'convexCostModel.impactExponent', self.model, (None, '0'), exponent='3')


if __name__ == '__main__':
    unittest.main()
