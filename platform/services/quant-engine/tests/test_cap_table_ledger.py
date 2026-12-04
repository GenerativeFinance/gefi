import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cap_table_ledger import commit_events, map_conversion_issuances, preview_events
from reference_study import execute

STUDIES = Path(__file__).with_name('reference_studies')

# Approved history: founder opens with 1000 common, employee award opt1 of 100
# options (50 vested, strike 10 minor), pool 100; approved event e1 transfers
# 100 founder -> alice. Approved state: founder 900, alice 100, outstanding 1000,
# known fully diluted 1000 + 100 + 100 = 1200.
APPROVED = {
    'currency': 'USD', 'minorDigits': 2, 'openingDate': '2026-01-01', 'asOfDate': '2026-03-31',
    'securityPolicy': 'single_common_class_whole_shares_no_treasury',
    'positions': [{'holder': 'founder', 'shares': '1000'}],
    'awards': [{'id': 'opt1', 'holder': 'emp', 'shares': '100', 'vestedShares': '50',
                'exercisePriceMinorPerShare': '10'}],
    'unallocatedPoolShares': '100', 'unresolvedInstruments': [],
    'events': [{'id': 'e1', 'date': '2026-02-01', 'type': 'transfer',
                'payload': {'from': 'founder', 'to': 'alice', 'shares': '100'}}]}
LEDGER = {'ledgerId': 'acme-captable', 'version': 7, 'config': APPROVED}
EXERCISE = {'id': 'e2', 'date': '2026-04-10', 'type': 'exercise', 'payload': {'awardId': 'opt1', 'shares': '50'}}
ROUND = {'id': 'e3', 'date': '2026-04-15', 'type': 'round',
         'payload': {'investor': 'vc', 'preMoneyMinor': '12000', 'investmentMinor': '3000',
                     'poolTopupShares': '0', 'poolTiming': 'post_money',
                     'pricingBasis': 'known_fully_diluted_including_unallocated'}}


def preview_config(events, ledger=LEDGER, as_of='2026-04-30'):
    return copy.deepcopy({'ledger': ledger, 'proposedEvents': events, 'asOfDate': as_of,
                          'requestedAssurance': 'none'})


def commit_config(events, ledger=LEDGER, digest=None, expected=None):
    c = preview_config(events, ledger)
    if digest is None:
        digest = preview_events(c)['previewDigest']
    c['approval'] = {'approvalId': 'apr-1', 'approvedBy': 'board', 'approvedAt': '2026-04-30',
                     'expectedLedgerVersion': ledger['version'] if expected is None else expected,
                     'previewDigest': digest}
    return c


def frac(r):
    return Fraction(int(r['numerator']), int(r['denominator']))


def holder(result, name):
    return next(row for row in result['holders'] if row['holder'] == name)


class CapTableLedgerTests(unittest.TestCase):
    def test_preview_exercise_then_round_ownership_deltas(self):
        # Exercise 50 vested options: emp 50 common + 50 options, cash +500.
        # Round pricing denominator = 1050 + 50 + 100 = 1200, price = 12000/1200 = 10,
        # vc receives 3000/10 = 300. After: outstanding 1350, FD 1500, cash +3500.
        r = preview_events(preview_config([ROUND, EXERCISE]))
        self.assertEqual((r['status'], r['computationStatus']), ('preview_not_committed', 'computed_provisional'))
        self.assertEqual([e['id'] for e in r['eventsToApply']], ['e2', 'e3'])
        f = holder(r, 'founder')
        # outstanding 900/1350 - 900/1000 = 2/3 - 9/10 = -7/30; FD 900/1500 - 900/1200 = 3/5 - 3/4 = -3/20
        self.assertEqual(frac(f['outstandingOwnership']['delta']), Fraction(-7, 30))
        self.assertEqual(frac(f['knownFullyDilutedOwnership']['delta']), Fraction(-3, 20))
        # alice: 100/1350 - 100/1000 = -7/270; FD 100/1500 - 100/1200 = -1/60
        self.assertEqual(frac(holder(r, 'alice')['outstandingOwnership']['delta']), Fraction(-7, 270))
        self.assertEqual(frac(holder(r, 'alice')['knownFullyDilutedOwnership']['delta']), Fraction(-1, 60))
        # vc absent before (0/1000 = 0), after 300/1350 = 2/9 and 300/1500 = 1/5
        vc = holder(r, 'vc')
        self.assertEqual(vc['outstandingOwnership']['before'], {'numerator': '0', 'denominator': '1'})
        self.assertEqual(frac(vc['outstandingOwnership']['delta']), Fraction(2, 9))
        self.assertEqual(frac(vc['knownFullyDilutedOwnership']['after']), Fraction(1, 5))
        # pool 100/1500 - 100/1200 = -1/60; all FD deltas incl. pool sum to zero
        self.assertEqual(frac(r['unallocatedPoolOwnership']['delta']), Fraction(-1, 60))
        total = sum(frac(h['knownFullyDilutedOwnership']['delta']) for h in r['holders'])
        self.assertEqual(total + frac(r['unallocatedPoolOwnership']['delta']), 0)
        self.assertEqual(r['totals']['outstandingShares'], {'before': '1000', 'after': '1350', 'delta': '350'})
        self.assertEqual(r['totals']['knownFullyDilutedShares']['delta'], '300')
        self.assertEqual(r['totals']['cashRaisedAndExerciseMinor']['delta'], '3500')

    def test_share_count_and_exercise_cost_deltas(self):
        # emp: common 0 -> 50, options 100 -> 50; unexercised cost 100*10 = 1000 -> 50*10 = 500
        emp = holder(preview_events(preview_config([EXERCISE])), 'emp')
        self.assertEqual(emp['outstandingShares'], {'before': '0', 'after': '50', 'delta': '50'})
        self.assertEqual(emp['optionShares']['delta'], '-50')
        self.assertEqual(emp['optionExerciseCostMinor'], {'before': '1000', 'after': '500', 'delta': '-500'})
        # emp FD ownership unchanged: 100/1200 both before and after (exercise moves options to common)
        self.assertEqual(emp['knownFullyDilutedOwnership']['delta'], {'numerator': '0', 'denominator': '1'})

    def test_issuance_expressed_as_round_event(self):
        # Issue 120 shares at 25 minor to safe1: preMoney = 25 * 1200 (FD before) = 30000,
        # investment = 120 * 25 = 3000 -> price 25, 120 new shares; FD 1320, ownership 120/1320 = 1/11.
        issue = {'id': 'conv1', 'date': '2026-04-01', 'type': 'round',
                 'payload': {'investor': 'safe1', 'preMoneyMinor': '30000', 'investmentMinor': '3000',
                             'poolTopupShares': '0', 'poolTiming': 'post_money',
                             'pricingBasis': 'known_fully_diluted_including_unallocated'}}
        r = preview_events(preview_config([issue]))
        self.assertEqual(holder(r, 'safe1')['outstandingShares']['after'], '120')
        self.assertEqual(frac(holder(r, 'safe1')['knownFullyDilutedOwnership']['after']), Fraction(1, 11))
        unknown = dict(issue, id='conv2', type='issue')
        self.assertEqual(preview_events(preview_config([unknown]))['rejection'],
                         {'code': 'UNSUPPORTED_LEDGER_EVENT', 'field': 'type'})

    def test_map_neutral_conversion_issuances_from_149(self):
        # FD before conv1 = 1200: pre = 25 * 1200 = 30000, investment = 120 * 25 = 3000.
        # FD before conv2 = 1320: pre = 50/3 * 1320 = 22000, investment = 33 * 50/3 = 550,
        # slice-1 price 22000/1320 = 50/3, shares 550 / (50/3) = 33. Final FD 1353;
        # safe2 owns 33/1353 = 1/41; cash +3000 +550 = 3550.
        def item(eid, who, shares, num, den):
            return {'eventId': eid, 'date': '2026-04-20', 'classId': 'common', 'holderId': who,
                    'wholeShares': shares, 'priceExact': {'numerator': num, 'denominator': den},
                    'sourceInstrumentIds': ['safe-' + who]}
        c = {'ledger': copy.deepcopy(LEDGER), 'precedingEvents': [copy.deepcopy(EXERCISE)],
             'label': 'neutral_conversion_issuance_v1_requires_gf_m34_mapping',
             'issuances': [item('conv2', 'safe2', 33, '50', '3'), item('conv1', 'safe1', 120, '25', '1')],
             'requestedAssurance': 'none'}
        m = map_conversion_issuances(c)
        self.assertEqual([(e['id'], e['payload']['preMoneyMinor'], e['payload']['investmentMinor'])
                          for e in m['proposedEvents']], [('conv1', '30000', '3000'), ('conv2', '22000', '550')])
        self.assertEqual(m['mappings'][1]['knownFullyDilutedBefore'], '1320')
        r = preview_events(preview_config([EXERCISE] + m['proposedEvents']))
        self.assertEqual(frac(holder(r, 'safe2')['knownFullyDilutedOwnership']['after']), Fraction(1, 41))
        self.assertEqual(r['totals']['cashRaisedAndExerciseMinor']['delta'], '4050')  # 500 exercise + 3550
        bad = copy.deepcopy(c)
        bad['issuances'] = [item('conv3', 'safe3', 100, '1', '3')]  # 100 * 1/3 minor is not whole
        with self.assertRaisesRegex(NumericalError, 'NONINTEGER_MINOR_AMOUNT'):
            map_conversion_issuances(bad)
        late = copy.deepcopy(c)
        late['precedingEvents'][0]['date'] = '2026-04-25'  # would be replayed after the issuances
        with self.assertRaisesRegex(NumericalError, 'ISSUANCE_ORDER'):
            map_conversion_issuances(late)
        late['issuances'][0]['classId'] = None
        with self.assertRaisesRegex(NumericalError, 'UNSUPPORTED_SECURITY_RIGHTS'):
            map_conversion_issuances(late)

    def test_idempotent_and_conflicting_event_ids(self):
        approved_e1 = APPROVED['events'][0]
        r = preview_events(preview_config([approved_e1, EXERCISE, EXERCISE]))
        self.assertEqual(r['skippedEvents'], [{'id': 'e1', 'status': 'already_applied'},
                                              {'id': 'e2', 'status': 'duplicate_in_proposal'}])
        self.assertEqual([e['id'] for e in r['eventsToApply']], ['e2'])
        only = preview_events(preview_config([approved_e1]))
        self.assertEqual(only['computationStatus'], 'no_new_events')
        self.assertEqual(only['totals']['outstandingShares']['delta'], '0')
        changed = copy.deepcopy(approved_e1)
        changed['payload']['shares'] = '101'
        with self.assertRaisesRegex(NumericalError, 'EVENT_ID_CONFLICT'):
            preview_events(preview_config([changed]))

    def test_conflicting_transfers_rejected_by_slice1(self):
        # founder holds 900: 600 to bob succeeds, a second 600 to carol leaves -300 -> rejected.
        t1 = {'id': 't1', 'date': '2026-04-02', 'type': 'transfer', 'payload': {'from': 'founder', 'to': 'bob', 'shares': '600'}}
        t2 = {'id': 't2', 'date': '2026-04-02', 'type': 'transfer', 'payload': {'from': 'founder', 'to': 'carol', 'shares': '600'}}
        r = preview_events(preview_config([t1, t2]))
        self.assertEqual(r['computationStatus'], 'rejected_slice1_validation')
        self.assertEqual(r['rejection'], {'code': 'INSUFFICIENT_SHARES', 'field': 'founder'})
        self.assertEqual((r['holders'], r['totals']), ([], None))
        with self.assertRaisesRegex(NumericalError, 'INSUFFICIENT_SHARES'):
            commit_events(commit_config([t1, t2]))
        self.assertEqual(preview_events(preview_config([t1]))['computationStatus'], 'computed_provisional')

    def test_same_date_order_is_by_event_id_and_backdating_rejected(self):
        # Same date: sorted by id, so a1 (bob -> carol 900) runs before z1 (founder -> bob 900):
        # bob holds 0 -> INSUFFICIENT_SHARES; on a later date a1 succeeds.
        z1 = {'id': 'z1', 'date': '2026-04-02', 'type': 'transfer', 'payload': {'from': 'founder', 'to': 'bob', 'shares': '900'}}
        a1 = {'id': 'a1', 'date': '2026-04-02', 'type': 'transfer', 'payload': {'from': 'bob', 'to': 'carol', 'shares': '900'}}
        self.assertEqual(preview_events(preview_config([z1, a1]))['rejection']['field'], 'bob')
        later = dict(a1, date='2026-04-03')
        self.assertEqual(holder(preview_events(preview_config([z1, later])), 'carol')['outstandingShares']['after'], '900')
        back = dict(z1, date='2026-01-15')  # before approved e1 (2026-02-01)
        self.assertEqual(preview_events(preview_config([back]))['rejection'],
                         {'code': 'EVENT_DATE_ORDER', 'field': 'z1'})
        with self.assertRaisesRegex(NumericalError, 'DATE_ORDER'):
            preview_events(preview_config([z1], as_of='2026-03-30'))

    def test_commit_appends_events_with_audit_trace_and_residuals(self):
        r = commit_events(commit_config([ROUND, EXERCISE]))
        self.assertEqual(r['computationStatus'], 'committed')
        self.assertEqual((r['ledger']['ledgerId'], r['ledger']['version'], r['baseLedgerVersion']),
                         ('acme-captable', 8, 7))
        self.assertEqual([e['id'] for e in r['ledger']['config']['events']], ['e1', 'e2', 'e3'])
        self.assertEqual(r['ledger']['config']['asOfDate'], '2026-04-30')
        e2, e3 = r['auditTrace']
        emp = next(h for h in e2['holders'] if h['holder'] == 'emp')
        self.assertEqual((emp['outstandingSharesBefore'], emp['outstandingSharesAfter'],
                          emp['optionSharesBefore'], emp['optionSharesAfter']), ('0', '50', '100', '50'))
        vc = next(h for h in e3['holders'] if h['holder'] == 'vc')
        self.assertEqual((vc['outstandingSharesBefore'], vc['outstandingSharesAfter']), ('0', '300'))
        self.assertEqual(e3['knownFullyDilutedShares'], {'before': '1200', 'after': '1500', 'delta': '300'})
        self.assertEqual(e3['slice1Trace']['newShares'], '300')
        self.assertEqual(r['reconciliation'], {
            'outstandingResidualShares': '0', 'knownFullyDilutedResidualShares': '0',
            'slice1OwnershipResidualShares': '0', 'eventsWithNonzeroResidual': [], 'status': 'reconciled'})

    def test_recommit_against_new_version_is_idempotent(self):
        c = commit_config([EXERCISE])
        first = commit_events(c)
        again = copy.deepcopy(c)
        again['ledger'] = first['ledger']  # same approval (expected version 7) against version 8
        r = commit_events(again)
        self.assertEqual(r['computationStatus'], 'already_applied')
        self.assertEqual(r['ledger'], first['ledger'])
        self.assertEqual(r['ledger']['version'], 8)
        self.assertEqual(r['skippedEvents'], [{'id': 'e2', 'status': 'already_applied'}])

    def test_version_conflict_and_digest_mismatch(self):
        with self.assertRaisesRegex(NumericalError, 'LEDGER_VERSION_CONFLICT'):
            commit_events(commit_config([EXERCISE], expected=6))
        with self.assertRaisesRegex(NumericalError, 'PREVIEW_DIGEST_MISMATCH'):
            commit_events(commit_config([EXERCISE], digest='0' * 64))
        # A digest approved for a different proposal does not authorise this one.
        other = preview_events(preview_config([ROUND, EXERCISE]))['previewDigest']
        with self.assertRaisesRegex(NumericalError, 'PREVIEW_DIGEST_MISMATCH'):
            commit_events(commit_config([EXERCISE], digest=other))
        with self.assertRaisesRegex(NumericalError, 'INVALID_DIGEST'):
            commit_events(commit_config([EXERCISE], digest='not-a-digest'))

    def test_invalid_inputs(self):
        bad = preview_config([EXERCISE])
        bad['ledger']['version'] = '7'
        with self.assertRaisesRegex(NumericalError, 'INVALID_INTEGER'):
            preview_events(bad)
        with self.assertRaisesRegex(NumericalError, 'PROPOSAL_LIMIT'):
            preview_events(preview_config([]))
        broken = copy.deepcopy(LEDGER)
        broken['config']['events'][0]['payload']['shares'] = '1001'
        with self.assertRaisesRegex(NumericalError, 'INSUFFICIENT_SHARES'):
            preview_events(preview_config([EXERCISE], ledger=broken))
        with self.assertRaisesRegex(NumericalError, 'INPUT_FIELDS'):
            preview_events({**preview_config([EXERCISE]), 'extra': 1})

    def test_inputs_unchanged_and_proof_required_blocked(self):
        p, c = preview_config([ROUND, EXERCISE]), commit_config([ROUND, EXERCISE])
        p0, c0 = copy.deepcopy(p), copy.deepcopy(c)
        preview_events(p)
        commit_events(c)
        self.assertEqual((p, c), (p0, c0))
        for function, config in ((preview_events, p), (commit_events, c)):
            config = dict(config, requestedAssurance='proof_required')
            r = function(config)
            self.assertEqual((r['computationStatus'], r['code'], r['experimentStatus']),
                             ('blocked', 'UNSUPPORTED_CAPABILITY', 'not_run'))

    def test_reference_study_inputs_execute(self):
        for name, count in (('cap-table-s04-2026-12-04', 8), ('cap-table-ledger-2026-12-04', 7)):
            spec = json.loads((STUDIES / (name + '-inputs.json')).read_text())
            self.assertEqual(spec['profile'], name)
            self.assertEqual(len(execute(spec)), count)


if __name__ == '__main__':
    unittest.main()
