"""GF-M34: the registered outcome, and a wrong engine that each criterion must catch."""
from fractions import Fraction as F
import unittest

from gfm_measures import gf_m34
import gfm_protocol_versions as versions
from wrong_engine import WrongEngineCase, changed, fraction, refused_as_other


def money(data):
    return [int(e['payload']['investmentMinor']) for e in data['events'] if e['type'] == 'round']


class GfM34Tests(WrongEngineCase):
    EXPERIMENT = 'GF-M34'

    def test_registered_outcome(self):
        self.passes(73, reference_check_agreement=35, computed_executions=47, applied_event_count=142, fractional_price_count=7,
                    lowest_opening_holder_ownership=0.37861915367483295, share_register_agreement=None, event_validity=None)

    def test_journal_by_hand(self):
        ledger = versions.load_protocol('GF-M34')[0]['population']['perturbationGrid']['ledgers'][0]
        j = gf_m34.Journal(ledger)
        # 1,000,000 shares at 10,000,000: 10 each, so 2,500,000 buys 250,000. After two for one, 60,000,000 over
        # 2,500,000 shares and 500,000 new pool shares is 20 each, so 30,000,000 buys 1,500,000.
        rounds = [s for s in j.steps if 'newShares' in s]
        self.assertEqual([(s['priceExactMinorPerShare'], s['newShares'], s['postMoneyMinor']) for s in rounds], [(10, 250_000, 12_500_000), (20, 1_500_000, 90_000_000)])
        self.assertEqual({h: j.balance('held', h) for h in j.holders},
                         {'founder-a': 1_200_000, 'founder-b': 500_000, 'fund-1': 500_000, 'fund-2': 1_600_000, 'employee': 20_000})
        # 40,000 options less 10,000 exercised, doubled to 60,000, less 30,000 and 10,000 cancelled. Only the first go back to the pool.
        self.assertEqual((j.balance('option', 'emp-1'), j.balance('vested', 'emp-1'), j.strike('emp-1')), (20_000, 15_000, 5))
        self.assertEqual(j.balance('pool'), 2 * (100_000 - 40_000) + 30_000 + 500_000)
        self.assertEqual(j.cash, 2_500_000 + 10_000 * 10 + 30_000_000)
        self.assertEqual([s['status'] for s in j.steps].count('duplicate_ignored'), 1)

    def test_a_share_moved_from_one_holder_to_another(self):
        def edit(_, out):
            held = [h for h, n in out['positions'].items() if int(n) > 0]
            if len(held) > 1:
                out['positions'][held[0]] = str(int(out['positions'][held[0]]) - 1)
                out['positions'][held[1]] = str(int(out['positions'][held[1]]) + 1)
        found = self.fails(changed(edit), 'position-mismatch-count', 'reference-check-agreement')
        self.assertEqual((found['total-mismatch-count'], found['ownership-mismatch-count']), (0, 0))

    def test_a_ledger_that_stops_without_reason(self):
        self.fails(lambda data, out: {'errorCode': 'OTHER', 'field': 'x'} if not data['events'] and not data['positions'] else out, 'position-mismatch-count')

    def test_options_left_out_of_the_total(self):
        def edit(_, out):
            out['knownFullyDilutedShares'] = str(int(out['knownFullyDilutedShares']) - sum(int(a['shares']) for a in out['awards']))
        self.fails(changed(edit), 'total-mismatch-count', 'reference-check-agreement')

    def test_an_open_contract_that_is_not_mentioned(self):
        self.fails(changed(lambda _, out: out.update(fullyDilutedStatus='complete_for_supported_policy')), 'total-mismatch-count', 'reference-check-agreement')

    def test_ownership_that_leaves_out_the_pool(self):
        def edit(_, out):
            pool, total = int(out['unallocatedPoolShares']), int(out['knownFullyDilutedShares'])
            if total > pool:
                for row in out['ownership']:
                    row['knownFullyDilutedOwnership'] = fraction(F(int(row['outstandingShares']) + int(row['optionShares']), total - pool))
        found = self.fails(changed(edit), 'ownership-mismatch-count', 'ownership-residual-max')
        self.assertEqual(found['position-mismatch-count'], 0)

    def test_a_price_after_the_money_instead_of_before(self):
        def edit(_, out):
            for row in out['trace']:
                if 'priceExactMinorPerShare' in row:
                    row['priceExactMinorPerShare'] = fraction(F(int(row['postMoneyMinor']), int(row['knownFullyDilutedBefore'])))
        self.fails(changed(edit), 'trace-mismatch-count', 'reference-check-agreement')

    def test_a_residual_that_the_engine_reports(self):
        self.fails(changed(lambda _, out: [row.update(outstandingResidualShares='1') for row in out['trace'] if row['status'] == 'applied']), 'trace-mismatch-count')
        self.fails(changed(lambda _, out: out.update(ownershipResidualShares='1')), 'trace-mismatch-count', 'reference-check-agreement')

    def test_a_split_that_changes_who_owns_what(self):
        def edit(data, out):
            if data['events'] and data['events'][-1]['type'] == 'split' and len(out['ownership']) > 1:
                a, b = out['ownership'][:2]
                a['outstandingOwnership'], b['outstandingOwnership'] = b['outstandingOwnership'], a['outstandingOwnership']
        found = self.fails(changed(edit), 'split-ownership-change-count')
        self.assertEqual(found['ownership-residual-max'], 0)

    def test_an_event_that_counts_twice(self):
        def edit(data, out):
            ids = [e['id'] for e in data['events']]
            if len(ids) > len(set(ids)):
                out['cashRaisedAndExerciseMinor'] = str(2 * int(out['cashRaisedAndExerciseMinor']))
        found = self.fails(changed(edit), 'duplicate-event-mismatch-count')
        self.assertEqual(found['order-dependence-count'], 0)

    def test_a_result_that_depends_on_the_order(self):
        def edit(data, out):
            if data['positions']:
                name = data['positions'][0]['holder']
                out['positions'][name] = str(int(out['positions'][name]) + 1)
        self.fails(changed(edit), 'order-dependence-count')

    def test_a_result_that_depends_on_the_money_unit(self):
        def edit(data, out):
            if max(money(data), default=0) > 1_000_000_000:
                out['cashRaisedAndExerciseMinor'] = str(int(out['cashRaisedAndExerciseMinor']) + 1)
        self.fails(changed(edit), 'money-homogeneity-mismatch-count')

    def test_an_event_that_cannot_happen_and_is_accepted(self):
        found = self.fails(refused_as_other('POOL_EXHAUSTED'), 'controlled-refusal-mismatch-count')
        self.assertEqual(found['controlled-refusal-mismatch-count'], 1)


if __name__ == '__main__':
    unittest.main()
