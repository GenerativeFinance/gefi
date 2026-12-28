import unittest

from gefi_quant.cash import NumericalError
from market_replay_funding import audit_replay_windows, funded_buy_quantity, schedule_digest


def window(key, start, end, mode):
    return dict(windowId=key, startMs=start, endMs=end, openingMode=mode)


def fixture():
    return dict(studyId='paper-fixed-clock', calibration=[window('train', 0, 10, 'cash_only')],
                replay=[window('up', 10, 20, 'cash_only'), window('down', 20, 30, 'carry_confirmed_positions')])


def rows():
    return [dict(windowId='up', recordingReceiptId='r1', openingPositionReceiptId=None,
                 openingEquityMinor='10000', closingEquityMinor='11000'),
            dict(windowId='down', recordingReceiptId='r2', openingPositionReceiptId='confirmed',
                 openingEquityMinor='11000', closingEquityMinor='9900')]


def cash():
    return dict(availableCashMinor='10000000', askMinor='10000', feeBps='10', lotShares=1,
                requestedShares=1000, displayedAskShares=2000)


class MarketReplayFundingTests(unittest.TestCase):
    def test_duplicate_positive_window_cannot_inflate_compounded_return(self):
        plan, (up, down) = fixture(), rows()
        r = audit_replay_windows(plan, schedule_digest(plan), [up, down, dict(up)])
        self.assertEqual((r['receivedRows'], r['distinctPopulatedWindows'], r['duplicateRows']), (3, 2, 1))
        self.assertEqual(r['linkedWindowReturnFraction'], {'numerator': '-1', 'denominator': '100'})
        self.assertEqual(r['windows'][1]['openingPositionReceiptId'], 'confirmed')

    def test_empty_and_conflicting_windows_remain_explicit(self):
        plan, (up, down) = fixture(), rows()
        key = schedule_digest(plan)
        r = audit_replay_windows(plan, key, [down])
        self.assertEqual(r['windows'][0]['status'], 'missing')
        self.assertIsNone(r['linkedWindowReturnFraction'])
        with self.assertRaisesRegex(NumericalError, 'REPLAY_OBSERVATION_CONFLICT'):
            audit_replay_windows(plan, key, [up, down, {**up, 'closingEquityMinor': '11001'}])

    def test_changed_schedule_and_train_test_overlap_are_refused(self):
        plan = fixture()
        key = schedule_digest(plan)
        plan['calibration'][0]['endMs'] = 11
        with self.assertRaisesRegex(NumericalError, 'REPLAY_SCHEDULE_CHANGED'):
            audit_replay_windows(plan, key, rows())
        with self.assertRaisesRegex(NumericalError, 'REPLAY_CALIBRATION_LEAKAGE'):
            audit_replay_windows(plan, schedule_digest(plan), rows())

    def test_carry_requires_receipt_and_leveraged_exhaustion_is_terminal(self):
        plan, (up, down) = fixture(), rows()
        key = schedule_digest(plan)
        with self.assertRaisesRegex(NumericalError, 'openingPositionReceiptId'):
            audit_replay_windows(plan, key, [up, {**down, 'openingPositionReceiptId': None}])
        for equity in ('0', '-14000'):
            r = audit_replay_windows(plan, key, [{**up, 'closingEquityMinor': equity}, down])
            self.assertEqual((r['status'], r['firstExhaustedWindow']), ('equity_exhausted', 'up'))
            self.assertEqual(r['windows'][1]['status'], 'excluded_after_equity_exhaustion')
            self.assertIsNone(r['linkedWindowReturnFraction'])

    def test_a_change_in_a_carried_account_between_windows_withholds_the_linked_return(self):
        plan, (up, down) = fixture(), rows()
        key = schedule_digest(plan)
        # 100 to 110, then 55 to 60.50: +21% window by window, while the account went from 100 to 60.50.
        for opening, closing, gap in (('5500', '6050', '-5500'), ('11001', '12101', '1')):
            r = audit_replay_windows(plan, key, [up, {**down, 'openingEquityMinor': opening, 'closingEquityMinor': closing}])
            self.assertEqual((r['status'], r['linkedWindowReturnFraction']), ('carried_equity_unexplained', None))
            self.assertEqual([w.get('carriedEquityGapMinor') for w in r['windows']], [None, gap])
            self.assertEqual([w['status'] for w in r['windows']], ['scored', 'scored'])

    def test_separate_cash_starts_may_open_at_any_equity(self):
        plan, (up, down) = fixture(), rows()
        plan['replay'][1]['openingMode'] = 'cash_only'
        r = audit_replay_windows(plan, schedule_digest(plan), [up, {**down, 'openingPositionReceiptId': None, 'openingEquityMinor': '5000', 'closingEquityMinor': '4500'}])
        self.assertEqual((r['status'], r['linkedWindowReturnFraction']), ('complete', {'numerator': '-1', 'denominator': '100'}))

    def test_exact_literal_fee_and_lot_controls_avoid_unfunded_shares(self):
        c = cash()
        r = funded_buy_quantity(c)
        self.assertEqual((r['fullRequestFundedAtAsk'], r['fundedShares'], r['residualShares']), (False, 999, 1))
        self.assertEqual(r['cashAfterMinor'], {'numerator': '10', 'denominator': '1'})
        c.update(lotShares=50, displayedAskShares=973)
        self.assertEqual(funded_buy_quantity(c)['fundedShares'], 950)
        c.update(displayedAskShares=0)
        self.assertEqual(funded_buy_quantity(c)['fundedShares'], 0)
