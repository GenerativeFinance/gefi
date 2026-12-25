"""#1559 reference: expected values are worked out by hand; the interval is checked by listing every ordered resample."""
from copy import deepcopy
from fractions import Fraction as F
from itertools import product
import unittest

from forecast_revisions import company_interval, compare, current, decide, digest, new_log, propose, sign, signed
from gefi_quant.cash import NumericalError

T = '2026-03-{:02}T09:00:00Z'.format


def forecast():
    return {'forecastId': 'f1', 'companyId': 'acme', 'preparedBy': 'ana', 'informationCutoff': T(1), 'currency': 'USD',
            'weeks': {'2026-03-02': '-4000', '2026-03-09': '9000', '2026-03-16': '-3000'}}


def edit(log, **changes):
    e = {'revisionId': 'r1', 'baseDigest': current(log)['digest'], 'kind': 'new_information', 'reason': 'Customer will pay a week late.',
         'actor': 'ben', 'proposedAt': T(4), 'informationCutoff': T(3), 'evidence': [{'id': 'mail-7', 'availableAt': T(3)}],
         'changes': [{'week': '2026-03-09', 'originalMinor': '9000', 'revisedMinor': '0'},
                     {'week': '2026-03-16', 'originalMinor': '-3000', 'revisedMinor': '6000'}], 'action': None}
    e.update(changes)
    return e


def draw(**changes):
    return {'type': 'facility_draw', 'amountMinor': '5000', 'warningAt': T(2), 'decisionAt': T(3), 'settlementAt': T(5), **changes}


class Base(unittest.TestCase):
    def refused(self, code, call, *args, **kwargs):
        with self.assertRaises(NumericalError) as raised:
            call(*args, **kwargs)
        self.assertEqual(raised.exception.code, code)


class RevisionLog(Base):
    def test_an_edit_waits_for_an_independent_approver_and_the_old_sign_off_stays_with_the_old_version(self):
        log = sign(new_log(forecast()), digest(forecast()), 'cho', T(2)); before = deepcopy(log)
        pending = propose(log, edit(log))
        self.assertEqual(log, before)
        r = pending['revisions'][0]
        self.assertEqual((r['status'], r['decision']), ('pending', None))
        self.assertEqual(current(pending)['forecast'], forecast())  # nothing changes yet
        for author in ('ben', 'ana'):  # wrote the edit, wrote the forecast
            self.refused('INDEPENDENT_APPROVER_REQUIRED', decide, pending, 'r1', r['resultDigest'], author, T(5), True)
        self.refused('DIFFERENT_RESULT', decide, pending, 'r1', digest(forecast()), 'cho', T(5), True)
        self.refused('DECIDED_BEFORE_PROPOSAL', decide, pending, 'r1', r['resultDigest'], 'cho', T(3), True)
        done = decide(pending, 'r1', r['resultDigest'], 'dee', T(5), True)
        self.assertEqual(current(done)['forecast']['weeks'], {'2026-03-02': '-4000', '2026-03-09': '0', '2026-03-16': '6000'})
        self.assertEqual(current(done)['forecast']['informationCutoff'], T(3))
        self.assertEqual(done['versions'][0]['forecast'], forecast())
        self.assertEqual((signed(done, digest(forecast())), signed(done, r['resultDigest'])), (['cho'], ['dee']))
        self.refused('NOT_PENDING', decide, done, 'r1', r['resultDigest'], 'dee', T(6), True)
        # Ben's edit is part of the next version too, so Ben cannot approve Eve's.
        more = propose(done, edit(done, revisionId='r2', actor='eve', changes=[{'week': '2026-03-02', 'originalMinor': '-4000', 'revisedMinor': '0'}]))
        self.refused('INDEPENDENT_APPROVER_REQUIRED', decide, more, 'r2', more['revisions'][1]['resultDigest'], 'ben', T(6), True)
        more = decide(more, 'r2', more['revisions'][1]['resultDigest'], 'dee', T(6), True)
        self.assertEqual(current(more)['authors'], ['ana', 'ben', 'eve'])

    def test_without_an_approval_rule_the_new_version_has_no_signature(self):
        log = sign(new_log(forecast(), approval_required=()), digest(forecast()), 'cho', T(2))
        log = propose(log, edit(log))
        self.assertEqual((log['revisions'][0]['status'], len(log['versions'])), ('applied', 2))
        self.assertEqual((signed(log, digest(forecast())), signed(log, current(log)['digest'])), (['cho'], []))
        self.refused('INDEPENDENT_APPROVER_REQUIRED', sign, log, current(log)['digest'], 'ben', T(5))  # made the edit
        self.refused('INDEPENDENT_APPROVER_REQUIRED', sign, log, current(log)['digest'], 'ana', T(5))  # made the forecast
        self.refused('SIGNED_BEFORE_CUTOFF', sign, log, current(log)['digest'], 'cho', T(2))
        self.refused('UNKNOWN_VERSION', sign, log, '0' * 64, 'cho', T(5))

    def test_undoing_an_edit_does_not_bring_back_the_old_sign_off(self):
        # Ben signs the first version and then edits it. Eve undoes the edit, so the values are the first ones again.
        log = sign(new_log(forecast(), approval_required=()), digest(forecast()), 'ben', T(2))
        there = [{'week': '2026-03-09', 'originalMinor': '9000', 'revisedMinor': '0'}]
        back = [{'week': '2026-03-09', 'originalMinor': '0', 'revisedMinor': '9000'}]
        same = {'informationCutoff': T(1), 'evidence': [{'id': 'mail-7', 'availableAt': T(1)}]}
        log = propose(log, edit(log, changes=there, **same))
        log = propose(log, edit(log, revisionId='r2', actor='eve', changes=back, **same))
        first, second, third = log['versions']
        self.assertEqual((third['forecast'], third['authors']), (first['forecast'], ['ana', 'ben', 'eve']))
        self.assertEqual([v['previousDigest'] for v in log['versions']], [None, first['digest'], second['digest']])
        self.assertEqual((signed(log, first['digest']), signed(log, third['digest'])), (['ben'], []))
        # An edit of the first version is out of date, although the values are the same.
        late = propose(log, edit(log, revisionId='r3', baseDigest=first['digest'], changes=there, **same))
        self.assertEqual(late['revisions'][2]['status'], 'conflict')

    def test_a_stale_edit_is_kept_but_not_applied(self):
        log = new_log(forecast()); first, second = edit(log), edit(log, revisionId='r2', actor='eve')
        both = propose(propose(log, first), second)
        d = both['revisions'][0]['resultDigest']
        self.assertEqual([r['status'] for r in both['revisions']], ['pending', 'pending'])
        both = decide(both, 'r1', d, 'dee', T(5), True)
        both = decide(both, 'r2', d, 'dee', T(6), True)  # same base, already replaced
        self.assertEqual([r['status'] for r in both['revisions']], ['approved', 'conflict'])
        late = propose(both, {**second, 'revisionId': 'r3'})
        r = late['revisions'][2]
        self.assertEqual((r['status'], r['changes'], r['currentDigestAtProposal']), ('conflict', second['changes'], d))
        self.assertEqual(len(late['versions']), 2)

    def test_rejected_edits_and_scenarios_never_become_the_forecast(self):
        log = new_log(forecast()); log = propose(log, edit(log))
        log = decide(log, 'r1', log['revisions'][0]['resultDigest'], 'dee', T(5), False)
        self.assertEqual((log['revisions'][0]['status'], log['revisions'][0]['decision']), ('rejected', {'actor': 'dee', 'at': T(5)}))
        log = propose(log, edit(log, revisionId='r2', kind='scenario', evidence=[]))
        self.assertEqual(log['revisions'][1]['status'], 'scenario')
        self.refused('NOT_PENDING', decide, log, 'r2', log['revisions'][1]['resultDigest'], 'dee', T(5), True)
        self.assertEqual(len(log['versions']), 1)

    def test_an_edit_states_what_was_known_and_what_it_changes(self):
        log = new_log(forecast())
        change = edit(log)['changes'][0]
        for code, changes in (('REASON_REQUIRED', {'reason': ' '}), ('EDIT_KIND', {'kind': 'override'}), ('UNKNOWN_VERSION', {'baseDigest': '0' * 64}),
                              ('CUTOFF_ORDER', {'informationCutoff': T(5)}), ('CUTOFF_ORDER', {'informationCutoff': '2026-02-28T00:00:00Z'}),
                              ('EVIDENCE_REQUIRED', {'evidence': []}), ('EVIDENCE_AFTER_CUTOFF', {'evidence': [{'id': 'x', 'availableAt': T(4)}]}),
                              ('NO_CHANGE', {'changes': []}), ('NO_CHANGE', {'changes': [{**change, 'revisedMinor': '9000'}]}),
                              ('NO_CHANGE', {'changes': [change, change]}), ('ORIGINAL_VALUE', {'changes': [{**change, 'originalMinor': '8999'}]}),
                              ('UNKNOWN_WEEK', {'changes': [{**change, 'week': '2026-03-23'}]}), ('ACTION_KIND', {'action': draw()})):
            with self.subTest(code=code, changes=changes):
                self.refused(code, propose, log, edit(log, **changes))
        self.refused('DUPLICATE_REVISION', propose, propose(log, edit(log)), edit(log))

    def test_a_facility_draw_is_an_action_with_its_own_times(self):
        log = new_log(forecast())
        change = [{'week': '2026-03-02', 'originalMinor': '-4000', 'revisedMinor': '1000'}]
        def action(**changes):
            return edit(log, kind='executed_action', reason='Draw on the revolver.', changes=change, action=draw(**changes))
        self.assertEqual(propose(log, action())['revisions'][0]['action'], draw())
        self.refused('ACTION_AMOUNT', propose, log, action(amountMinor='4999'))
        self.refused('ACTION_AMOUNT', propose, log, action(amountMinor='0'))
        self.refused('ACTION_ORDER', propose, log, action(decisionAt=T(1)))
        self.refused('ACTION_ORDER', propose, log, action(settlementAt=T(2)))
        self.refused('ACTION_NOT_DECIDED', propose, log, action(decisionAt=T(4)))
        self.refused('UNSUPPORTED_ACTION', propose, log, action(type='savings'))


def case(i, company, original, adjusted, outcome, **changes):
    version = {'informationCutoff': T(1), 'horizonWeeks': 2, 'targetVintage': 'bank-final'}
    c = {'caseId': i, 'companyId': company, 'kind': 'new_information', 'targetDate': '2026-03-15', 'minimumCashMinor': '1000',
         'original': {**version, 'valueMinor': str(original)}, 'baselineRerun': None, 'adjusted': {**version, 'valueMinor': str(adjusted)},
         'outcome': {'valueMinor': str(outcome), 'publishedAt': T(16), 'vintage': 'bank-final'}, 'action': None, 'reviewMinutes': 10}
    c.update(changes)
    return c


def cases():
    return [case('a1', 'a', 1500, 800, 900),    # a gap: the original missed it, the edit caught it
            case('a2', 'a', 2000, 1700, 1600),
            case('b1', 'b', 700, 1200, 1300),   # no gap: the original raised a false alert
            case('c1', 'c', 1400, 900, 1500)]   # no gap: the edit raised a false alert


class Comparison(Base):
    def test_scores_on_common_cases(self):
        r = compare([{**c, 'reviewMinutes': m} for c, m in zip(cases(), (5, 15, 12, 8))], 3)
        # Errors, original: 600, 400, -600, -100. Adjusted: -100, 100, -100, -600.
        self.assertEqual({k: r['original'][k] for k in ('biasMinor', 'meanAbsoluteErrorMinor', 'missedGaps', 'caughtGaps', 'falseAlerts', 'alerts')},
                         {'biasMinor': '75.000000000000', 'meanAbsoluteErrorMinor': '425.000000000000', 'missedGaps': 1, 'caughtGaps': 0, 'falseAlerts': 1, 'alerts': 1})
        self.assertEqual({k: r['adjusted'][k] for k in ('biasMinor', 'meanAbsoluteErrorMinor', 'missedGaps', 'caughtGaps', 'falseAlerts', 'alertsPerCase')},
                         {'biasMinor': '-175.000000000000', 'meanAbsoluteErrorMinor': '225.000000000000', 'missedGaps': 0, 'caughtGaps': 1, 'falseAlerts': 1, 'alertsPerCase': '0.500000000000'})
        self.assertEqual(r['byCompany']['a']['adjusted']['meanAbsoluteErrorMinor'], '100.000000000000')
        # Change by company: a (-500 - 300) / 2 = -400, b -500, c +500. Each counts once: -400 / 3.
        self.assertEqual(r['absoluteErrorChange']['meanOverCompaniesMinor'], '-133.333333333333')
        self.assertEqual(r['reviewMinutes'], {'total': 40, 'edits': 4, 'mean': '10.000000000000'})

    def test_the_interval_equals_a_listing_of_every_ordered_resample(self):
        for values in ([F(-400), F(-500), F(500)], [F(1), F(1), F(7), F(-2)], [F(0), F(1)], [F(1, 3), F(2), F(5), F(5), F(-9)]):
            means = sorted(sum(pick) / len(values) for pick in product(values, repeat=len(values)))
            for level in (F(1, 2), F(8, 10), F(9, 10), F(95, 100)):
                expected = []
                for share in ((1 - level) / 2, (1 + level) / 2):
                    rank = -(-share * len(means) // 1)  # rounded up
                    expected.append(means[int(rank) - 1])
                self.assertEqual(company_interval(values, level), expected)

    def test_too_few_or_too_many_companies_give_no_interval(self):
        r = compare(cases(), 4)['absoluteErrorChange']
        self.assertEqual((r['status'], r['lowerMinor'], r['upperMinor']), ('too_few_companies', None, None))
        many = [case(f'k{i}', f'co{i}', 1500, 1400, 1300) for i in range(11)]
        self.assertEqual(compare(many, 2)['absoluteErrorChange']['status'], 'too_many_companies')
        self.assertEqual(compare(cases(), 3)['absoluteErrorChange']['status'], 'estimated')

    def test_later_evidence_needs_the_original_rerun_at_the_same_cutoff(self):
        c = case('x', 'a', 1500, 800, 900); c['adjusted']['informationCutoff'] = T(4)
        self.assertEqual(compare([c], 2)['excluded'], [{'caseId': 'x', 'reasons': ['original_not_rerun_at_the_later_cutoff']}])
        c['baselineRerun'] = {**c['original'], 'valueMinor': '950', 'informationCutoff': T(3)}
        self.assertEqual(compare([c], 2)['included'], 0)
        c['baselineRerun']['informationCutoff'] = T(4)
        r = compare([c], 2)
        # The rerun already saw the gap, so the edit gets no credit for it. Its error is 50, not 600.
        self.assertEqual((r['included'], r['original']['caughtGaps'], r['original']['meanAbsoluteErrorMinor']), (1, 1, '50.000000000000'))
        c['adjusted']['informationCutoff'] = '2026-02-01T00:00:00Z'
        self.refused('CUTOFF_ORDER', compare, [c], 2)

    def test_excluded_rows_are_kept_with_every_reason(self):
        horizon, vintage, edited, missing, leaked = (case(i, 'a', 1500, 800, 900) for i in ('horizon', 'vintage', 'edited', 'missing', 'leaked'))
        horizon['adjusted']['horizonWeeks'] = 1; vintage['outcome']['vintage'] = 'bank-first'
        edited['adjusted']['targetVintage'] = 'bank-first'; missing['outcome'] = None
        leaked['outcome'].update(publishedAt=T(1), vintage='bank-first')
        r = compare([horizon, vintage, edited, missing, leaked], 2)
        self.assertEqual([(e['caseId'], e['reasons']) for e in r['excluded']],
                         [('horizon', ['horizon_differs']), ('vintage', ['target_vintage_differs']), ('edited', ['target_vintage_differs']),
                          ('missing', ['outcome_missing']),
                          ('leaked', ['outcome_known_at_cutoff', 'target_vintage_differs'])])
        self.assertEqual((r['included'], r['original'], r['absoluteErrorChange']['meanOverCompaniesMinor']), (0, None, None))

    def test_a_draw_that_settled_in_time_is_an_intervention_not_a_false_alert(self):
        warned = case('draw', 'a', 500, 5500, 5600, kind='executed_action', action=draw())
        r = compare([*cases(), warned], 3)
        self.assertEqual(r['original'], compare(cases(), 3)['original'])
        self.assertEqual(r['interventions'], [{'caseId': 'draw', 'companyId': 'a', **draw(), 'originalWarned': True, 'outcomeBelowMinimum': False, 'savings': 'not_claimed'}])
        on_the_day = case('draw', 'a', 500, 5500, 5600, kind='executed_action', action=draw(settlementAt='2026-03-15T23:00:00Z'))
        self.assertEqual(len(compare([on_the_day], 2)['interventions']), 1)
        # Money that arrives after the target date cannot have changed the outcome, so the case is scored.
        late = case('late', 'a', 500, 500, 600, kind='executed_action', action=draw(settlementAt=T(16)))
        self.assertEqual((compare([late], 2)['interventions'], compare([late], 2)['original']['caughtGaps']), ([], 1))
        self.refused('ACTION_AMOUNT', compare, [{**warned, 'action': draw(amountMinor='0')}], 2)
        self.refused('ACTION_KIND', compare, [case('x', 'a', 1, 1, 1, kind='executed_action')], 2)

    def test_a_scenario_stays_a_scenario_when_it_comes_true(self):
        r = compare([*cases(), case('s', 'a', 1500, 900, 900, kind='scenario')], 3)
        self.assertEqual((r['scenarios'], r['adjusted']), ([{'caseId': 's', 'equalsOutcome': True}], compare(cases(), 3)['adjusted']))

    def test_equal_to_the_minimum_is_not_a_gap(self):
        r = compare([case('x', 'a', 1000, 1000, 1000)], 2)['original']
        self.assertEqual((r['gaps'], r['alerts']), (0, 0))

    def test_malformed_input_is_refused(self):
        self.refused('CASE_LIMIT', compare, [], 2)
        self.refused('DUPLICATE_CASE', compare, [cases()[0]] * 2, 2)
        self.refused('INTERVAL_LEVEL', compare, cases(), 2, '0.5')
        self.refused('INVALID_INTEGER', compare, cases(), 1)
        self.refused('INPUT_FIELDS', compare, [{}], 2)


if __name__ == '__main__':
    unittest.main()
