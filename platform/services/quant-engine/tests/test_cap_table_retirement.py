import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cap_table_ledger import preview_events
from gefi_quant.cap_table_retirement import commit_retirement, preview_retirement
from reference_study import execute

STUDIES = Path(__file__).with_name('reference_studies')

# Approved ledger v3: founder opens with 1000 common, emp holds opt1 (100 options, 50 vested,
# strike 10 minor), pool 100; e1 moves 100 founder -> alice. Three unresolved instruments
# (safe-a, note-b, wt-c). Outstanding 1000, known fully diluted 1000 + 100 + 100 = 1200.
APPROVED = {
    'currency': 'USD', 'minorDigits': 2, 'openingDate': '2026-01-01', 'asOfDate': '2026-03-31',
    'securityPolicy': 'single_common_class_whole_shares_no_treasury',
    'positions': [{'holder': 'founder', 'shares': '1000'}],
    'awards': [{'id': 'opt1', 'holder': 'emp', 'shares': '100', 'vestedShares': '50',
                'exercisePriceMinorPerShare': '10'}],
    'unallocatedPoolShares': '100',
    'unresolvedInstruments': [{'id': 'safe-a', 'kind': 'safe'}, {'id': 'note-b', 'kind': 'convertible_note'},
                              {'id': 'wt-c', 'kind': 'warrant'}],
    'events': [{'id': 'e1', 'date': '2026-02-01', 'type': 'transfer',
                'payload': {'from': 'founder', 'to': 'alice', 'shares': '100'}}]}
LEDGER = {'ledgerId': 'acme-captable', 'version': 3, 'config': APPROVED}
LABEL = 'neutral_conversion_issuance_v1_requires_gf_m34_mapping'
SAFE = {'instrumentId': 'safe-a', 'kind': 'safe', 'reason': 'converted'}
NOTE = {'instrumentId': 'note-b', 'kind': 'convertible_note', 'reason': 'converted'}
WARRANT = {'instrumentId': 'wt-c', 'kind': 'warrant', 'reason': 'expired_unexercised'}


def item(eid, who, shares, num, den, src):
    return {'eventId': eid, 'date': '2026-04-20', 'classId': 'common', 'holderId': who, 'wholeShares': shares,
            'priceExact': {'numerator': num, 'denominator': den}, 'sourceInstrumentIds': [src]}


CONV_A = item('conv-a', 'inv-a', 120, '25', '1', 'safe-a')    # 120 shares at 25 minor
CONV_B = item('conv-b', 'inv-b', 33, '50', '3', 'note-b')     # 33 shares at 50/3 minor
ALL = ([SAFE, NOTE, WARRANT], [CONV_B, CONV_A])
# Priced round after the conversions: FD 1353, pre 135300 -> price 100, 27100 / 100 = 271 shares.
ROUND = {'id': 'r1', 'date': '2026-05-01', 'type': 'round',
         'payload': {'investor': 'vc', 'preMoneyMinor': '135300', 'investmentMinor': '27100',
                     'poolTopupShares': '0', 'poolTiming': 'post_money',
                     'pricingBasis': 'known_fully_diluted_including_unallocated'}}


def config(retirements, issuances, ledger=LEDGER, date='2026-04-20'):
    return copy.deepcopy({'ledger': ledger, 'settlementId': 'settle-2026-04', 'retirementDate': date,
                          'retirements': retirements, 'issuanceLabel': LABEL, 'issuances': issuances,
                          'requestedAssurance': 'none'})


def commit_config(retirements, issuances, ledger=LEDGER, digest=None, expected=None):
    c = config(retirements, issuances, ledger)
    if digest is None:
        digest = preview_retirement(c)['previewDigest']
    c['approval'] = {'approvalId': 'apr-9', 'approvedBy': 'board', 'approvedAt': '2026-04-21',
                     'expectedLedgerVersion': ledger['version'] if expected is None else expected,
                     'previewDigest': digest}
    return c


def frac(r):
    return Fraction(int(r['numerator']), int(r['denominator']))


def holder(result, name):
    return next(row for row in result['holders'] if row['holder'] == name)


class CapTableRetirementTests(unittest.TestCase):
    def test_full_retirement_preview_ownership_per_denominator(self):
        r = preview_retirement(config(*ALL))
        self.assertEqual((r['status'], r['computationStatus']), ('preview_not_committed', 'computed_provisional'))
        # conv-a: pre = 25 x 1200 = 30000, investment 120 x 25 = 3000; conv-b: FD 1320,
        # pre = 50/3 x 1320 = 22000, investment 33 x 50/3 = 550. Sorted by (date, eventId).
        self.assertEqual([(e['id'], e['payload']['preMoneyMinor'], e['payload']['investmentMinor'])
                          for e in r['conversionEvents']], [('conv-a', '30000', '3000'), ('conv-b', '22000', '550')])
        # Outstanding 1000 + 153 = 1153; FD 1200 + 153 = 1353 = 33 x 41.
        f = holder(r, 'founder')
        self.assertEqual(frac(f['outstandingOwnership']['delta']), Fraction(900, 1153) - Fraction(9, 10))
        self.assertEqual(frac(f['outstandingOwnership']['delta']), Fraction(-1377, 11530))  # (9000-10377)/11530
        self.assertEqual(frac(f['knownFullyDilutedOwnership']['delta']), Fraction(-153, 1804))  # 1200/1804-1353/1804
        self.assertEqual(frac(holder(r, 'inv-a')['knownFullyDilutedOwnership']['after']), Fraction(40, 451))
        self.assertEqual(frac(holder(r, 'inv-b')['knownFullyDilutedOwnership']['after']), Fraction(1, 41))
        self.assertEqual(frac(holder(r, 'emp')['knownFullyDilutedOwnership']['delta']), Fraction(-17, 1804))
        self.assertEqual(frac(r['unallocatedPoolOwnership']['delta']), Fraction(-17, 1804))  # 100/1353 - 1/12
        total = sum(frac(h['knownFullyDilutedOwnership']['delta']) for h in r['holders'])
        self.assertEqual(total + frac(r['unallocatedPoolOwnership']['delta']), 0)
        self.assertEqual(r['unresolvedInstruments'], {'before': 3, 'retired': 3, 'after': 0})
        self.assertEqual(r['fullyDilutedStatus'], {'before': 'unavailable_unresolved_instruments',
                                                   'after': 'complete_for_supported_policy'})
        self.assertEqual([(x['instrumentId'], x['issuanceEventIds'], x['status']) for x in r['retirements']],
                         [('safe-a', ['conv-a'], 'to_retire'), ('note-b', ['conv-b'], 'to_retire'),
                          ('wt-c', [], 'to_retire')])

    def test_conservation_residuals_and_cash_counter_treatment(self):
        c = preview_retirement(config(*ALL))['conservation']
        # issued 120 + 33 = 153 = outstanding and FD deltas; notional 3000 + 550 = 3550 equals the slice-1
        # cash counter delta, which is labelled as mapped notional, not new cash.
        self.assertEqual(c, {'issuedShares': '153', 'conversionNotionalMinor': '3550',
                             'cashCounterTreatment': 'slice1_cash_counter_includes_mapped_conversion_notional_not_new_cash',
                             'outstandingResidualShares': '0', 'knownFullyDilutedResidualShares': '0',
                             'optionAndPoolResidualShares': '0', 'unresolvedCountResidual': '0',
                             'cashCounterResidualMinor': '0', 'holdersWithNonzeroResidual': [],
                             'status': 'reconciled'})

    def test_commit_writes_next_version_with_audit_trace(self):
        r = commit_retirement(commit_config(*ALL))
        self.assertEqual(r['computationStatus'], 'committed')
        ledger = r['ledger']
        self.assertEqual((ledger['ledgerId'], ledger['version'], r['baseLedgerVersion']), ('acme-captable', 4, 3))
        self.assertEqual(ledger['config']['unresolvedInstruments'], [])
        self.assertEqual(ledger['config']['asOfDate'], '2026-04-20')
        self.assertEqual([e['id'] for e in ledger['config']['events']], ['e1', 'conv-a', 'conv-b'])
        a, b = r['auditTrace']
        self.assertEqual(a['knownFullyDilutedShares'], {'before': '1200', 'after': '1320', 'delta': '120'})
        self.assertEqual(b['knownFullyDilutedShares'], {'before': '1320', 'after': '1353', 'delta': '33'})
        self.assertEqual(b['slice1Trace']['newShares'], '33')
        self.assertEqual(b['slice1Trace']['priceExactMinorPerShare'], {'numerator': '50', 'denominator': '3'})
        self.assertEqual([(x['instrumentId'], x['status'], x['retiredOn'], x['approvalId'])
                          for x in r['retiredInstruments']],
                         [('safe-a', 'retired', '2026-04-20', 'apr-9'), ('note-b', 'retired', '2026-04-20', 'apr-9'),
                          ('wt-c', 'retired', '2026-04-20', 'apr-9')])
        self.assertEqual(r['ledgerReconciliation']['status'], 'reconciled')
        self.assertEqual(r['conservation']['status'], 'reconciled')

    def test_committed_ledger_unblocks_priced_round_in_slice2(self):
        def round_preview(ledger):
            return preview_events({'ledger': ledger, 'proposedEvents': [copy.deepcopy(ROUND)],
                                   'asOfDate': '2026-05-31', 'requestedAssurance': 'none'})
        self.assertEqual(round_preview(copy.deepcopy(LEDGER))['rejection'],
                         {'code': 'ROUND_TERMS_REQUIRED', 'field': 'round'})
        p = round_preview(commit_retirement(commit_config(*ALL))['ledger'])
        # price 135300 / 1353 = 100; vc 271 shares; FD 1353 + 271 = 1624; vc 271/1624.
        self.assertEqual(p['computationStatus'], 'computed_provisional')
        self.assertEqual(holder(p, 'vc')['outstandingShares']['after'], '271')
        self.assertEqual(frac(holder(p, 'vc')['knownFullyDilutedOwnership']['after']), Fraction(271, 1624))

    def test_repeat_after_commit_is_idempotent(self):
        c = commit_config(*ALL)
        first = commit_retirement(c)
        again = copy.deepcopy(c)
        again['ledger'] = first['ledger']  # same approval (expected version 3) against version 4
        r = commit_retirement(again)
        self.assertEqual((r['computationStatus'], r['ledger'], r['retiredInstruments']),
                         ('already_applied', first['ledger'], []))
        p = preview_retirement(config(*ALL, ledger=first['ledger']))
        self.assertEqual(p['computationStatus'], 'already_applied')
        self.assertEqual({x['status'] for x in p['retirements']}, {'already_retired'})
        # Same event ids with a different issuance (121 shares) conflict instead of being skipped.
        changed = config(ALL[0], [CONV_B, dict(CONV_A, wholeShares=121)], ledger=first['ledger'])
        with self.assertRaisesRegex(NumericalError, 'EVENT_ID_CONFLICT'):
            preview_retirement(changed)
        # One settled event plus one new one is a partial overlap, not a silent re-application.
        d = item('conv-d', 'inv-d', 10, '25', '1', 'safe-d')
        mixed = config([SAFE, dict(SAFE, instrumentId='safe-d')], [CONV_A, d], ledger=first['ledger'])
        with self.assertRaisesRegex(NumericalError, 'SETTLEMENT_PARTIALLY_APPLIED'):
            preview_retirement(mixed)

    def test_partial_retirements(self):
        # Lapse-only retirement of wt-c needs no round: 3 -> 2 unresolved, shares unchanged.
        r = preview_retirement(config([WARRANT], []))
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        self.assertEqual(r['unresolvedInstruments'], {'before': 3, 'retired': 1, 'after': 2})
        self.assertEqual(r['fullyDilutedStatus']['after'], 'unavailable_unresolved_instruments')
        self.assertTrue(all(h['knownFullyDilutedOwnership']['delta'] == {'numerator': '0', 'denominator': '1'}
                            for h in r['holders']))
        committed = commit_retirement(commit_config([WARRANT], []))
        self.assertEqual(committed['ledger']['config']['unresolvedInstruments'],
                         [{'id': 'safe-a', 'kind': 'safe'}, {'id': 'note-b', 'kind': 'convertible_note'}])
        self.assertEqual(committed['auditTrace'], [])
        # Converting safe-a alone is unavailable: slice 1 refuses rounds while note-b, wt-c remain.
        u = preview_retirement(config([SAFE], [CONV_A]))
        self.assertEqual(u['computationStatus'], 'unavailable_remaining_unresolved_instruments')
        self.assertEqual(u['remainingUnresolvedInstrumentIds'], ['note-b', 'wt-c'])
        self.assertEqual((u['holders'], u['conservation']), ([], None))
        with self.assertRaisesRegex(NumericalError, 'REMAINING_UNRESOLVED_INSTRUMENTS'):
            commit_retirement(commit_config([SAFE], [CONV_A]))

    def test_instrument_record_conflicts_are_retained(self):
        unknown = config([dict(WARRANT, instrumentId='wt-z')], [])
        r = preview_retirement(unknown)
        self.assertEqual(r['computationStatus'], 'rejected_instrument_records')
        self.assertEqual((r['retirements'][0]['status'], r['retirements'][0]['ledgerKind']),
                         ('not_unresolved_in_ledger', None))
        with self.assertRaisesRegex(NumericalError, 'INSTRUMENT_NOT_UNRESOLVED'):
            commit_retirement(commit_config([dict(WARRANT, instrumentId='wt-z')], []))
        wrong = preview_retirement(config([dict(WARRANT, kind='option')], []))
        self.assertEqual((wrong['retirements'][0]['status'], wrong['retirements'][0]['ledgerKind']),
                         ('kind_mismatch', 'warrant'))
        with self.assertRaisesRegex(NumericalError, 'INSTRUMENT_KIND_MISMATCH'):
            commit_retirement(commit_config([dict(WARRANT, kind='option')], []))

    def test_slice1_rejection_is_reported(self):
        # 'inv.a' passes the shared identity pattern; slice 1 holder ids exclude dots.
        r = preview_retirement(config(ALL[0], [dict(CONV_A, holderId='inv.a'), CONV_B]))
        self.assertEqual((r['computationStatus'], r['rejection']),
                         ('rejected_slice1_validation', {'code': 'LEDGER_ID', 'field': 'id'}))
        self.assertEqual((r['holders'], r['totals']), ([], None))

    def test_invalid_inputs(self):
        cases = [
            (config([dict(WARRANT, reason='forgiven')], []), 'UNSUPPORTED_RETIREMENT_REASON'),
            (config([SAFE, NOTE, WARRANT], [CONV_A]), 'CONVERSION_WITHOUT_ISSUANCE'),
            (config([WARRANT], [dict(CONV_A, sourceInstrumentIds=['wt-c'])]), 'ISSUANCE_SOURCE_NOT_RETIRED'),
            (config(ALL[0], [CONV_B, dict(CONV_A, date='2026-04-19')]), 'ISSUANCE_DATE_MISMATCH'),
            (config([WARRANT], [], date='2026-03-30'), 'DATE_ORDER'),
            (config([WARRANT, WARRANT], []), 'DUPLICATE_INSTRUMENT'),
            (config(ALL[0], [CONV_A, CONV_B, CONV_A]), 'DUPLICATE_EVENT'),
            (config([], []), 'RETIREMENT_LIMIT'),
            ({**config([WARRANT], []), 'issuanceLabel': 'other'}, 'UNSUPPORTED_ISSUANCE_LABEL'),
            ({**config([WARRANT], []), 'extra': 1}, 'INPUT_FIELDS'),
            (config(ALL[0], [CONV_B, dict(CONV_A, priceExact={'numerator': '1', 'denominator': '7'})]),
             'NONINTEGER_MINOR_AMOUNT'),  # 120 x 1/7 minor is not whole (slice-2 mapper)
        ]
        for c, code in cases:
            with self.subTest(code=code), self.assertRaisesRegex(NumericalError, code):
                preview_retirement(c)

    def test_version_conflict_and_digest_mismatch(self):
        with self.assertRaisesRegex(NumericalError, 'LEDGER_VERSION_CONFLICT'):
            commit_retirement(commit_config(*ALL, expected=2))
        other = preview_retirement(config([WARRANT], []))['previewDigest']
        with self.assertRaisesRegex(NumericalError, 'PREVIEW_DIGEST_MISMATCH'):
            commit_retirement(commit_config(*ALL, digest=other))
        with self.assertRaisesRegex(NumericalError, 'INVALID_DIGEST'):
            commit_retirement(commit_config(*ALL, digest='xyz'))

    def test_inputs_unchanged_and_proof_required_blocked(self):
        p, c = config(*ALL), commit_config(*ALL)
        p0, c0 = copy.deepcopy(p), copy.deepcopy(c)
        preview_retirement(p)
        commit_retirement(c)
        self.assertEqual((p, c), (p0, c0))
        for function, cfg in ((preview_retirement, p), (commit_retirement, c)):
            r = function(dict(cfg, requestedAssurance='proof_required'))
            self.assertEqual((r['computationStatus'], r['code'], r['experimentStatus']),
                             ('blocked', 'UNSUPPORTED_CAPABILITY', 'not_run'))

    def test_reference_study_inputs_execute(self):
        name = 'cap-table-retirement-2026-12-04'
        spec = json.loads((STUDIES / (name + '-inputs.json')).read_text())
        self.assertEqual((spec['profile'], spec['module'], spec['entry']),
                         (name, 'cap_table_retirement', 'preview_retirement'))
        self.assertEqual(len(execute(spec)), 7)


if __name__ == '__main__':
    unittest.main()
