"""vol-arb-black76-residual-1.1.0 (GF-M64, #176): unit-labelled fit errors, a volatility RMSE and a caller-declared
relative spread-width rule, on the declared 1.0.0 example input. 1.0.0 itself is unchanged.

Relative spreads are recomputed here from the quoted decimal strings with exact fractions; the volatility RMSE is
recomputed from each row's implied and surface volatility. Synthetic inputs only.
"""
import copy
import json
import math
import unittest
from fractions import Fraction as F
from pathlib import Path

from gefi_quant import vol_arb as v100
from gefi_quant.cash import NumericalError
from gefi_quant.vol_arb_width import VERSION, vol_arb_width

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = json.loads((ROOT / 'declarations' / 'vol-arb-black76-residual-1.0.0-example.json').read_text())
PRODUCER_1_0_0 = ROOT / 'gefi_quant' / 'vol_arb.py'


def config(limit='2', basis='relative_to_mid'):
    c = copy.deepcopy(EXAMPLE['input'])
    c['widthRule'] = {'basis': basis, 'maxRelativeSpread': limit}
    return c


def relative(q):
    bid, ask = F(q['bid']), F(q['ask'])
    return (ask - bid) / ((bid + ask) / 2)


def assert_close(case, got, want, path='$'):
    """Structural equality with floats compared to 1e-12 relative: Black76 Greeks go through math.erfc and
    math.log, which can differ by an ulp between platform math libraries (seen on ubuntu-26.04)."""
    if isinstance(want, float) and isinstance(got, float):
        case.assertTrue(math.isclose(got, want, rel_tol=1e-12, abs_tol=1e-15), f'{path}: {got!r} != {want!r}')
    elif isinstance(want, dict):
        case.assertIsInstance(got, dict, path)
        case.assertEqual(sorted(got), sorted(want), path)
        for k in want:
            assert_close(case, got[k], want[k], f'{path}.{k}')
    elif isinstance(want, list):
        case.assertIsInstance(got, list, path)
        case.assertEqual(len(got), len(want), path)
        for i, (g, w) in enumerate(zip(got, want)):
            assert_close(case, g, w, f'{path}[{i}]')
    else:
        case.assertEqual(got, want, path)


class VolArbWidthTests(unittest.TestCase):
    def test_a_loose_limit_reproduces_1_0_0_rows_and_price_rmse_with_units(self):
        c = config()
        old = v100.vol_arb(copy.deepcopy(EXAMPLE['input']))
        new = vol_arb_width(c)
        self.assertEqual((new['modelVersion'], new['baseProducerVersion']), (VERSION, v100.VERSION))
        self.assertEqual(new['baseConfigurationSha256'], old['configurationSha256'])
        self.assertNotEqual(new['configurationSha256'], old['configurationSha256'])
        for a, b in zip(old['quotes'], new['quotes']):
            self.assertEqual({k: b[k] for k in a}, a)
        self.assertEqual(new['fit']['calibration']['priceRmse'], old['fit']['calibrationRmse'])
        self.assertEqual(new['fit']['holdout']['priceRmse'], old['fit']['holdoutRmse'])
        for role in ('calibration', 'holdout'):
            self.assertEqual(new['fit'][role]['priceRmseUnit'], 'currency_per_one_underlying_unit_unrounded')
            self.assertEqual(new['fit'][role]['volPointRmseUnit'], 'annualized_volatility_percentage_points')
            self.assertEqual(new['fit'][role]['excludedSpreadTooWide'], 0)
        self.assertEqual(new['fit']['baseProducerFit']['rmseUnit'], 'currency_per_one_underlying_unit_unrounded')
        self.assertEqual(new['arbitrageDiagnostics'], old['arbitrageDiagnostics'])

    def test_vol_point_rmse_is_recomputed_from_implied_and_surface_volatility(self):
        out = vol_arb_width(config())
        by_role = {'calibration': [], 'holdout': []}
        for r in out['quotes']:
            if r.get('impliedVolatility') is not None:
                by_role[r['role']].append((r['impliedVolatility'] - r['modelVolatility']) * 100)
        self.assertEqual([len(by_role['calibration']), len(by_role['holdout'])], [1, 2])
        for role, values in by_role.items():
            want = math.sqrt(sum(v * v for v in values) / len(values))
            self.assertAlmostEqual(out['fit'][role]['volPointRmse'], want, places=12)
            self.assertEqual(out['fit'][role]['volCount'], len(values))
            self.assertEqual(out['fit'][role]['pricedWithoutImpliedVolatility'], 0)
        # Holdout quotes sit 5 vol points either side of the 0.30 surface.
        self.assertAlmostEqual(out['fit']['holdout']['volPointRmse'], 5.0, places=6)

    def test_quotes_wider_than_the_declared_limit_leave_the_fit_but_keep_their_numbers(self):
        quotes = {q['id']: q for q in EXAMPLE['input']['quotes']}
        widths = {k: relative(quotes[k]) for k in ('c45', 'c50', 'p55')}
        self.assertTrue(widths['c45'] < widths['p55'] < F('13') / 1000 < widths['c50'])
        out = vol_arb_width(config('0.013'))
        rows = {r['id']: r for r in out['quotes']}
        self.assertEqual(rows['c50']['classification'], 'excluded_spread_too_wide')
        self.assertEqual(rows['c50']['classificationBeforeWidthRule'], 'quote_rich_model_below_bid')
        self.assertEqual(rows['c50']['widthStatus'], 'too_wide')
        self.assertEqual(rows['c50']['relativeSpread'], float(widths['c50']))
        self.assertIn('priceResidualMidMinusModel', rows['c50'])
        self.assertEqual((rows['p55']['widthStatus'], rows['p55']['classification']), ('within_limit', 'quote_cheap_model_above_ask'))
        self.assertEqual(rows['c60']['widthStatus'], 'not_priced')
        holdout = out['fit']['holdout']
        self.assertEqual((holdout['priceCount'], holdout['volCount'], holdout['excludedSpreadTooWide']), (1, 1, 1))
        self.assertTrue(math.isclose(holdout['priceRmse'], abs(rows['p55']['priceResidualMidMinusModel']), rel_tol=1e-15))
        # The 1.0.0 fit is kept beside it, labelled as computed without the rule.
        self.assertEqual(out['fit']['baseProducerFit']['holdoutCount'], 2)
        self.assertFalse(out['fit']['baseProducerFit']['widthRuleApplied'])

    def test_a_spread_equal_to_the_limit_is_kept(self):
        c = config('0.02')
        q = next(q for q in c['quotes'] if q['id'] == 'c50')
        q['bid'], q['ask'] = '6.93', '7.07'  # mid 7, spread 0.14: exactly 2% of mid
        self.assertEqual(relative(q), F(2, 100))
        rows = {r['id']: r for r in vol_arb_width(c)['quotes']}
        self.assertEqual(rows['c50']['widthStatus'], 'within_limit')
        c['widthRule']['maxRelativeSpread'] = '0.019999999999'
        rows = {r['id']: r for r in vol_arb_width(c)['quotes']}
        self.assertEqual(rows['c50']['widthStatus'], 'too_wide')

    def test_the_width_rule_must_be_declared(self):
        c = copy.deepcopy(EXAMPLE['input'])
        with self.assertRaises(NumericalError) as e:
            vol_arb_width(c)
        self.assertEqual((e.exception.code, e.exception.field), ('INPUT_FIELDS', 'widthRule'))
        for bad, field in ((config(basis='absolute'), 'widthRule.basis'), (config('0'), 'widthRule.maxRelativeSpread'),
                           (config('2.5'), 'widthRule.maxRelativeSpread')):
            with self.assertRaises(NumericalError) as e:
                vol_arb_width(bad)
            self.assertEqual((e.exception.code, e.exception.field), ('WIDTH_RULE', field))
        extra = config()
        extra['widthRule']['default'] = True
        with self.assertRaises(NumericalError):
            vol_arb_width(extra)

    def test_proof_required_is_blocked_and_inputs_are_not_mutated(self):
        blocked = vol_arb_width({**config(), 'requestedAssurance': 'proof_required'})
        self.assertEqual((blocked['computationStatus'], blocked['modelVersion']), ('blocked', VERSION))
        c = config('0.013')
        frozen = copy.deepcopy(c)
        out = vol_arb_width(c)
        self.assertEqual(c, frozen)
        self.assertEqual(out['input'], frozen)
        self.assertEqual(out['permittedUse'], 'research_analysis_only_no_execution')

    def test_1_0_0_producer_and_its_declared_example_are_unchanged(self):
        self.assertEqual(v100.VERSION, 'vol-arb-black76-residual-1.0.0')
        assert_close(self, v100.vol_arb(copy.deepcopy(EXAMPLE['input'])), EXAMPLE['output'])
        self.assertNotIn(b'widthRule', PRODUCER_1_0_0.read_bytes())


if __name__ == '__main__':
    unittest.main()
