"""credit-oracle-bounded-1.0.0 (#119): typed refusal where credit-oracle-1.0.0's logistic overflows, 1.0.0 output elsewhere."""
import copy
import decimal
import unittest
from gefi_quant import credit_oracle
from gefi_quant.cash import NumericalError
from gefi_quant.credit_oracle_bounded import VERSION, score_borrower_bounded

STAMPED = {'modelVersion', 'configurationSha256', 'upstreamModelVersion'}


def feat(value, when='2024-05-01'):
    return dict(value=value, observedAt=when, sourceId='bureau-x')


def config():
    card = dict(id='retail-pd', version='1.0.0', intercept='-4', horizonMonths=12, defaultDefinition='dpd90-12m', features=[
        dict(name='dti', coefficient='3', reference='0.3', required=True, postOutcome=False),
        dict(name='delinquencies', coefficient='0.5', reference='0', required=True, postOutcome=False),
        dict(name='tradelines', coefficient='-0.1', reference='5', required=False, postOutcome=False)])
    return dict(scorecard=card, currency='USD', minorDigits=2, requestedAssurance='none',
                applicant=dict(id='app-1', lenderId='lender-a', decisionDate='2024-06-01', features=dict(dti=feat('0.5'), delinquencies=feat('2'))),
                lgd=dict(value='0.45', status='assumed', sourceId='policy-lgd-v1'), ead=dict(amountMinor='1000000', status='estimated', sourceId='ccf-v2'),
                policy=dict(approveBelowPd='0.05', declineAtOrAbovePd='0.3', thinFileFeature='tradelines', thinFileMinimum='3'))


def overflowing():
    """The three schema-valid inputs a 0/-1/1e17 probe of every numeric leaf found (#119, 10 Dec)."""
    a = config(); a['scorecard']['features'][2]['reference'] = '100000000000000000'  # optional, imputed: z += -0.1 * 1e17
    b = config(); b['applicant']['features']['dti'] = feat('-100000000000000000')
    c = config(); c['applicant']['features']['delinquencies'] = feat('-100000000000000000')
    return {'imputed-reference': a, 'observed-dti': b, 'observed-delinquencies': c}


def variants():
    full = config(); full['applicant']['features']['tradelines'] = feat('8'); full['policy']['approveBelowPd'] = '0.1'
    missing = config(); del missing['applicant']['features']['dti']
    decline = config(); decline['applicant']['features']['delinquencies'] = feat('9')
    large_negative = config(); large_negative['applicant']['features']['dti'] = feat('-100000')  # z ~ -3e5: no overflow
    large_positive = config(); large_positive['applicant']['features']['dti'] = feat('100000000000000000')  # PD posts 1
    blocked = config(); blocked['requestedAssurance'] = 'proof_required'
    return {'hand': config(), 'full': full, 'missing-required': missing, 'decline': decline,
            'large-negative': large_negative, 'large-positive': large_positive, 'proof-required': blocked}


class CreditOracleBoundedTests(unittest.TestCase):
    def test_upstream_still_raises_untyped_overflow(self):
        # The defect this version exists for: 1.0.0 is frozen, so it must keep failing the same way.
        for name, c in overflowing().items():
            with self.subTest(name), self.assertRaises(decimal.Overflow):
                credit_oracle.score_borrower(c)

    def test_overflow_becomes_typed_refusal(self):
        for name, c in overflowing().items():
            before = copy.deepcopy(c)
            with self.subTest(name), self.assertRaises(NumericalError) as raised:
                score_borrower_bounded(c)
            self.assertEqual((raised.exception.code, raised.exception.field), ('LOG_ODDS_OUT_OF_RANGE', 'logOdds'))
            self.assertNotIsInstance(raised.exception, ArithmeticError)
            self.assertEqual(c, before)

    def test_every_other_output_equals_upstream(self):
        for name, c in variants().items():
            with self.subTest(name):
                old, new = credit_oracle.score_borrower(copy.deepcopy(c)), score_borrower_bounded(copy.deepcopy(c))
                self.assertEqual((new['modelVersion'], new['upstreamModelVersion']), (VERSION, credit_oracle.VERSION))
                self.assertEqual({k: v for k, v in new.items() if k not in STAMPED}, {k: v for k, v in old.items() if k not in STAMPED})
                self.assertEqual(set(new) - set(old), {'upstreamModelVersion'})
                self.assertEqual(new['configurationSha256'], old['configurationSha256'])  # same input, same digest

    def test_hand_values_and_documented_saturation(self):
        v = variants()
        hand = score_borrower_bounded(v['hand'])
        self.assertEqual((hand['logOdds'], hand['probabilityOfDefault'], hand['expectedLossMinor']), ('-2.000000000000', '0.119202922022', '53641'))
        self.assertEqual(score_borrower_bounded(v['large-negative'])['probabilityOfDefault'], '0.000000000000')
        # Not refused, as in 1.0.0: exp(-z) underflows and PD posts exactly 1 (a declared limitation).
        self.assertEqual(score_borrower_bounded(v['large-positive'])['probabilityOfDefault'], '1.000000000000')
        blocked = score_borrower_bounded(v['proof-required'])
        self.assertEqual((blocked['computationStatus'], blocked['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_typed_refusals_pass_through_unchanged(self):
        cases = []
        c = config(); c['scorecard']['features'][0]['postOutcome'] = True; cases.append(c)
        c = config(); c['applicant']['features']['dti'] = feat('0.5', '2024-07-01'); cases.append(c)
        c = config(); c['policy']['approveBelowPd'] = '0.5'; cases.append(c)
        c = config(); c['requestedAssurance'] = 'zk'; cases.append(c)
        for c in cases:
            with self.assertRaises(NumericalError) as old:
                credit_oracle.score_borrower(copy.deepcopy(c))
            with self.assertRaises(NumericalError) as new:
                score_borrower_bounded(copy.deepcopy(c))
            self.assertEqual((new.exception.code, new.exception.field), (old.exception.code, old.exception.field))
        with self.assertRaises(NumericalError) as extra:
            score_borrower_bounded({**config(), 'unexpected': 1})
        self.assertEqual(extra.exception.field, 'creditOracleBounded')


if __name__ == '__main__':
    unittest.main()
