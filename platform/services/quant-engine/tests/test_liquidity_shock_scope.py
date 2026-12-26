import copy
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.liquidity_shock_scope import scoped_liquidity_stress
from gefi_quant.liquidity_stress import liquidity_stress


def flow(id, kind, value, exposure, date='2024-02-29', account='free'):
    return dict(id=id, currency='USD', settlementDate=date, kind=kind, account=account, amountMinor=str(value),
                sourceId='source-' + id, collateralId=None, exposure=exposure)


def shock(id, inflow='1', outflow='1', delay=0, haircut='0'):
    return dict(id=id, ownerId='analyst', sourceId='terms', effectiveDate='2024-02-28', inflowMultiplier=inflow,
                outflowMultiplier=outflow, inflowDelayDays=delay, collateralHaircut=haircut)


def config():
    """Opening 100. Deposits run off (firm), a receipt is delayed and a bond is marked down (market), rent is contractual."""
    return dict(currency='USD', minorDigits=2, asOfDate='2024-02-28', horizonEndExclusive='2024-03-03', openingCashMinor='100',
                openingRestrictedMinor='0',
                flows=[flow('deposits', 'outflow', 60, 'idiosyncratic'), flow('receipt', 'inflow', 50, 'market_wide'),
                       flow('rent', 'outflow', 20, 'none', '2024-03-01')],
                collateral=[dict(id='bond', currency='USD', faceMinor='40', pledged=False, maturityDate='2024-02-29',
                                 monetizationDate='2024-02-29', fundingSourceId='bond-principal', exposure='both')],
                shocks=dict(idiosyncratic=shock('run', outflow='2', haircut='0.1'),
                            market_wide=shock('market', inflow='0.5', delay=1, haircut='0.5')),
                scope='combined', combinationRule='compound', settlementOrder='inflows_before_outflows', requestedAssurance='none')


class ShockScopeTests(unittest.TestCase):
    def closing(self, c):
        return {r['scope']: (r['closingFreeMinor'], r['daysCovered']) for r in scoped_liquidity_stress(c)['scopeComparison']}

    def test_hand_worked_scopes(self):
        # unstressed 100+50+40-60-20=110; firm 100+50+36-120-20=46; market 100-60+(25)+(10)-20=55
        # combined: bond 40*0.9*0.5*0.5=9 a day late, deposits 120 on 100 cash fail on 29 February
        self.assertEqual(self.closing(config()), {'unstressed': ('110', 4), 'idiosyncratic': ('46', 4),
                                                  'market_wide': ('55', 4), 'combined': ('100', 1)})
        r = scoped_liquidity_stress(config())
        self.assertEqual((r['firstUnmetObligation']['id'], r['firstUnmetObligation']['gapMinor']), ('deposits', '20'))
        self.assertEqual((r['collateral'][0]['faceMinor'], r['collateral'][0]['proceedsMinor']), ('40', '9'))

    def test_combination_rules_differ_only_where_both_shocks_apply(self):
        c = config(); c['openingCashMinor'] = '200'
        compound = scoped_liquidity_stress(c)
        c['combinationRule'] = 'worst_of'
        worst = scoped_liquidity_stress(c)
        self.assertEqual((compound['collateral'][0]['proceedsMinor'], worst['collateral'][0]['proceedsMinor']), ('9', '10'))
        self.assertEqual(compound['scopeComparison'][:3], worst['scopeComparison'][:3])
        c = config(); c['openingCashMinor'] = '500'; c['collateral'] = []
        c['flows'] = [flow('o', 'outflow', 10, 'both'), flow('i', 'inflow', 100, 'both')]
        c['shocks'] = dict(idiosyncratic=shock('a', '0.5', '2', 1), market_wide=shock('b', '0.4', '3', 1))
        # compound: -10*6, +100*0.2 two days late (2 March, inside); worst: -10*3, +100*0.4 one day late
        self.assertEqual(self.closing(c)['combined'][0], '460')
        c['combinationRule'] = 'worst_of'
        self.assertEqual(self.closing(c)['combined'][0], '510')

    def test_a_uniform_exposure_reproduces_the_unchanged_ladder(self):
        rng = random.Random(120)
        for case in range(150):
            c = config(); rows = []
            for n in range(rng.randint(0, 8)):
                kind = rng.choice(['inflow', 'outflow', 'release_restricted'])
                account = 'restricted' if kind == 'release_restricted' else rng.choice(['free', 'restricted'])
                rows.append(flow(f'f{n}', kind, rng.randint(0, 90), 'none' if kind == 'release_restricted' else 'market_wide',
                                 f'2024-03-0{rng.randint(1, 4)}', account))
            c['flows'], c['openingRestrictedMinor'], c['scope'] = rows, str(rng.randint(0, 200)), 'market_wide'
            c['collateral'][0].update(exposure='market_wide', pledged=rng.random() < .3, faceMinor=str(rng.randint(0, 99)))
            c['settlementOrder'] = rng.choice(['inflows_before_outflows', 'outflows_before_inflows'])
            c['shocks']['market_wide'] = shock('m', str(rng.choice([0, 0.35, 1])), str(rng.choice([1, 1.15, 3])), rng.randint(0, 3), str(rng.choice([0, 0.07, 1])))
            old = {k: v for k, v in c.items() if k not in ('shocks', 'scope', 'combinationRule')}
            old['scenario'] = c['shocks']['market_wide']
            for key in ('flows', 'collateral'):
                old[key] = [{k: v for k, v in r.items() if k != 'exposure'} for r in c[key]]
            expected, actual = liquidity_stress(old), scoped_liquidity_stress(c)
            with self.subTest(case=case):
                for key in set(expected) - {'modelVersion', 'configurationSha256', 'scenario'}:
                    self.assertEqual(actual[key], expected[key], key)

    def test_unexposed_flows_are_never_stressed(self):
        c = config()
        for row in c['flows'] + c['collateral']: row['exposure'] = 'none'
        self.assertEqual(set(self.closing(c).values()), {('110', 4)})

    def test_typed_refusals(self):
        def change(path, value):
            def apply(c):
                for key in path[:-1]: c = c[key]
                c[path[-1]] = value
            return apply
        cases = [('SHOCK_SCOPE', change(['scope'], 'regional')), ('SHOCK_SCOPE', change(['scope'], ['combined'])),
                 ('COMBINATION_RULE', change(['combinationRule'], 'average')), ('SHOCK_EXPOSURE', change(['flows', 0, 'exposure'], 'all')),
                 ('SHOCK_EXPOSURE', change(['collateral', 0, 'exposure'], [])),
                 ('RELEASE_NOT_STRESSED', change(['flows', 0], flow('r', 'release_restricted', 1, 'both', account='restricted'))),
                 ('INPUT_FIELDS', lambda c: c['flows'][0].pop('exposure')), ('INPUT_FIELDS', lambda c: c['shocks'].pop('market_wide')),
                 ('STRESS_COEFFICIENT', change(['shocks', 'market_wide', 'inflowMultiplier'], '1.1')),
                 ('STRESS_COEFFICIENT', change(['shocks', 'idiosyncratic', 'outflowMultiplier'], '0.9')),
                 ('FUTURE_POLICY', change(['shocks', 'market_wide', 'effectiveDate'], '2024-03-01')),
                 ('COLLATERAL_MATURITY_POLICY', change(['collateral', 0, 'maturityDate'], '2024-03-01')),
                 ('INVALID_ID', change(['collateral', 0, 'id'], [])),
                 ('FLOW_CONTEXT', change(['flows', 0, 'kind'], [])), ('FLOW_BEFORE_START', change(['flows', 1, 'settlementDate'], '2024-02-27')),
                 ('DUPLICATE_EVENT_OR_COLLATERAL', change(['flows', 1, 'id'], 'deposits')),
                 ('DATE_RANGE', lambda c: (c['flows'][1].update(settlementDate='9999-12-31')))]
        for code, apply in cases:
            c = config(); apply(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                scoped_liquidity_stress(c)
            self.assertEqual(caught.exception.code, code)

    def test_input_is_kept_proof_is_blocked_and_no_regulatory_ratio(self):
        c = config(); before = copy.deepcopy(c); r = scoped_liquidity_stress(c)
        self.assertEqual(c, before)
        self.assertEqual((r['modelVersion'], r['regulatory']['LCR'], r['regulatory']['NSFR']), ('liquidity-stress-1.1.0', None, None))
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(scoped_liquidity_stress(c)['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
