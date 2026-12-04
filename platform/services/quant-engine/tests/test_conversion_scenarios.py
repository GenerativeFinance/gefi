import copy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.conversion_scenarios import compare_conversion_scenarios
from reference_study import execute

STUDIES = Path(__file__).with_name('reference_studies')


def safe(identity, principal, cap, discount=0, kind='pre_money_safe'):
    return dict(id=identity, kind=kind, principalMinor=principal, capMinor=cap, discountPpm=discount,
                issuedOn='2026-01-01', annualInterestPpm=0, dayCount='not_applicable', maturityDate=None,
                interestTreatment='none',
                capitalizationPolicy=('base_plus_all_conversions_excludes_new_money' if kind == 'post_money_safe'
                                      else 'base_excludes_all_conversions'),
                conversionRule='lower_of_cap_and_discounted_round', qualifiedFinancingMinimumMinor='100')


def note():
    # Principal 365000, 10% simple interest, 2024-02-28 -> 2024-03-01 = 2 days (leap day inside).
    return dict(id='n', kind='note_pre_money', principalMinor='365000', capMinor=None, discountPpm=0,
                issuedOn='2024-02-28', annualInterestPpm=100000, dayCount='ACT/365F', maturityDate='2025-02-28',
                interestTreatment='simple_same_conversion_price', capitalizationPolicy='base_excludes_all_conversions',
                conversionRule='lower_of_cap_and_discounted_round', qualifiedFinancingMinimumMinor='100')


def config(instruments, scenarios, base='1000', price='2', investment='200', date='2026-01-31'):
    return dict(currency='USD', minorDigits=2, conversionDate=date, baseCapitalizationShares=base,
                roundPriceExactMinorPerShare=dict(numerator=price, denominator='1'), newInvestmentMinor=investment,
                sharePolicy='exact_fractional_simulation_not_ledger_commit', instruments=instruments,
                scenarios=scenarios, requestedAssurance='none')


def scenario(identity, *overrides):
    return dict(id=identity, rationale='alternative reading requiring review',
                overrides=[dict(target=t, field=f, value=v) for t, f, v in overrides])


def r(value):
    value = F(value)
    return dict(numerator=str(value.numerator), denominator=str(value.denominator))


def pre_and_post():
    # s: pre-money cap 1000/base 1000 -> price 1, 100 shares. p: post-money cap 1000 over base + all conversions:
    # T = 100 + (1000 + T)/10 -> T = 2000/9, p shares 1100/9, price 1000/(11000/9) = 9/11. New money 200/2 = 100.
    # Post total 11900/9: s 9/119, p 11/119, base 90/119, new 9/119.
    return config([safe('s', '100', '1000'), safe('p', '100', '1000', kind='post_money_safe')],
                  [scenario('p_pre_money', ('p', 'kind', 'pre_money_safe'),
                            ('p', 'capitalizationPolicy', 'base_excludes_all_conversions')),
                   scenario('p_kind_only', ('p', 'kind', 'pre_money_safe'))])


class ConversionScenarioTests(unittest.TestCase):
    def test_cap_versus_discount_switch_is_a_separate_divergent_scenario(self):
        # Primary cap 1000 -> price 1 < discounted 2*0.8 = 8/5: cap binds, 100 shares; total 1200,
        # safe 1/12, base 5/6, new 1/12. Alternative cap 2000 -> cap price 2 > 8/5: discount binds,
        # shares 100/(8/5) = 125/2; total 2325/2: safe 5/93, base 80/93, new 8/93.
        # Deltas: safe 5/93 - 1/12 = -11/372, base 80/93 - 5/6 = 10/372, new 8/93 - 1/12 = 1/372.
        c = config([safe('a', '100', '1000', 200000)], [scenario('cap_2000', ('a', 'capMinor', '2000'))])
        out = compare_conversion_scenarios(c)
        alt = out['scenarios'][0]
        self.assertEqual(out['primary']['conversion']['instruments'][0]['bindingRule'], 'cap')
        self.assertEqual(alt['divergence'], 'divergent')
        self.assertEqual(alt['instrumentChanges'][0]['primaryBindingRule'], 'cap')
        self.assertEqual(alt['instrumentChanges'][0]['scenarioBindingRule'], 'discounted_round')
        self.assertEqual(alt['instrumentChanges'][0]['scenarioPrice'], r(F(8, 5)))
        self.assertEqual(alt['ownershipDeltas'], {'baseCapitalization': r(F(10, 372)), 'newMoney': r(F(1, 372)),
                                                  'instrument:a': r(F(-11, 372))})
        self.assertEqual(alt['maxAbsOwnershipDelta'], r(F(11, 372)))
        self.assertEqual(alt['ownershipDeltaResidual'], r(0))
        self.assertEqual(alt['overridesApplied'], [dict(target='a', field='capMinor', primaryValue='1000',
                                                        scenarioValue='2000')])
        self.assertEqual(out['finalisationStatus'], 'blocked_interpretation_review_required')
        self.assertIsNone(out['selectedScenarioId'])
        self.assertEqual(alt['reviewStatus'], 'requires_review_not_equivalent_to_primary')

    def test_pre_versus_post_reading_moves_simultaneous_instrument(self):
        # p read as pre-money: both price 1, 100 shares each, total 1300: s 1/13, p 1/13, base 10/13, new 1/13.
        # Deltas over 1547 = 13*119: s 2, p -24, base 20, new 2 (sum 0). s itself is unchanged but its
        # ownership moves because p's shares change.
        out = compare_conversion_scenarios(pre_and_post())
        primary, alt = out['primary'], out['scenarios'][0]
        self.assertEqual(primary['ownership'], {'baseCapitalization': r(F(90, 119)), 'newMoney': r(F(9, 119)),
                                                'instrument:s': r(F(9, 119)), 'instrument:p': r(F(11, 119))})
        self.assertEqual(primary['conversion']['instruments'][1]['conversionPriceExactMinorPerShare'],
                         r(F(9, 11)))
        self.assertEqual(alt['ownershipDeltas'], {'baseCapitalization': r(F(20, 1547)), 'newMoney': r(F(2, 1547)),
                                                  'instrument:s': r(F(2, 1547)), 'instrument:p': r(F(-24, 1547))})
        self.assertEqual([ch['id'] for ch in alt['instrumentChanges']], ['p'])
        self.assertEqual(alt['ownershipDeltaResidual'], r(0))

    def test_partial_reinterpretation_blocks_and_is_counted(self):
        # Changing kind without the matching denominator policy is an unresolved capitalization clause.
        out = compare_conversion_scenarios(pre_and_post())
        alt = out['scenarios'][1]
        self.assertEqual(alt['computationStatus'], 'blocked_unresolved_capitalization_or_custom_cycle')
        self.assertEqual((alt['blockingField'], alt['conversion'], alt['ownershipDeltas']), ('p', None, None))
        self.assertEqual(alt['deltaStatus'], 'unavailable_scenario_blocked')
        self.assertEqual(out['counts'], dict(alternativeScenarios=2, blockedAlternatives=1, divergentAlternatives=1,
                                             numericallyIdenticalAlternatives=0, blockedRuns=1,
                                             unresolvedClauseCount=1))
        self.assertEqual(out['unresolvedClauses'],
                         [dict(code='UNRESOLVED_CAPITALIZATION_OR_CUSTOM_CYCLE', field='p')])

    def test_day_count_and_maturity_readings_of_a_note(self):
        # 365000 * 0.1 * 2 = 73000 / denominator: ACT/365F 200 exact; ACT/360 202.78 -> 203;
        # ACT/ACT_ISDA (2024 leap) 199.45 -> 199. Maturity 2024-02-29 < conversion 2024-03-01 blocks.
        c = config([note()], [scenario('act360', ('n', 'dayCount', 'ACT/360')),
                              scenario('actact', ('n', 'dayCount', 'ACT/ACT_ISDA')),
                              scenario('early_maturity', ('n', 'maturityDate', '2024-02-29'))],
                   base='1000000', price='1', investment='634800', date='2024-03-01')
        out = compare_conversion_scenarios(c)
        interest = [out['primary']['conversion']['instruments'][0]['accruedInterestMinor']] + [
            s['conversion']['instruments'][0]['accruedInterestMinor'] for s in out['scenarios'][:2]]
        self.assertEqual(interest, ['200', '203', '199'])
        # Price 1: shares = amount. Primary total 1000000 + 365200 + 634800 = 2000000; ACT/360 adds 3 shares.
        self.assertEqual(out['scenarios'][0]['ownershipDeltas']['instrument:n'],
                         r(F(365203, 2000003) - F(365200, 2000000)))
        self.assertEqual(out['scenarios'][2]['computationStatus'], 'blocked_maturity_conversion_terms_required')
        self.assertEqual(out['counts']['divergentAlternatives'], 2)
        self.assertEqual(out['counts']['unresolvedClauseCount'], 1)

    def test_identical_alternative_is_still_reported_separately(self):
        # Discount 20% -> 10%: discounted 9/5 still above cap price 1, so cap binds either way.
        c = config([safe('a', '100', '1000', 200000)], [scenario('disc10', ('a', 'discountPpm', 100000))])
        out = compare_conversion_scenarios(c)
        alt = out['scenarios'][0]
        self.assertEqual((alt['divergence'], alt['instrumentChanges'], alt['maxAbsOwnershipDelta']),
                         ('numerically_identical', [], r(0)))
        self.assertEqual(out['finalisationStatus'], 'review_required_alternatives_numerically_identical')
        self.assertEqual((out['selectedScenarioId'], out['scenarioSelection']), (None, 'not_selected_by_model'))

    def test_blocked_primary_leaves_deltas_unavailable(self):
        # Declared minimum 300 > new money 200 -> primary blocked; alternative minimum 200 qualifies.
        a = safe('a', '100', '1000')
        a['qualifiedFinancingMinimumMinor'] = '300'
        out = compare_conversion_scenarios(config([a], [scenario('qf200', ('a', 'qualifiedFinancingMinimumMinor',
                                                                           '200'))]))
        self.assertEqual(out['finalisationStatus'], 'blocked_primary_terms')
        self.assertEqual(out['primary']['computationStatus'], 'blocked_qualified_financing_not_met')
        alt = out['scenarios'][0]
        self.assertEqual((alt['computationStatus'], alt['deltaStatus']),
                         ('computed_provisional', 'unavailable_primary_blocked'))
        self.assertEqual(alt['ownership']['instrument:a'], r(F(1, 12)))

    def test_reconciliation_and_share_residual_recomputed_per_run(self):
        # Pool-inclusive base 1250: cap price 1000/1250 = 4/5, 125 shares * 4/5 = 100 = amount.
        out = compare_conversion_scenarios(config([safe('a', '100', '1000')],
                                                  [scenario('pool', ('financing', 'baseCapitalizationShares',
                                                                     '1250'))]))
        alt = out['scenarios'][0]
        self.assertEqual(alt['conversion']['instruments'][0]['conversionShares'], r(125))
        # Total 1250 + 125 + 100 = 1475: base 50/59 vs 5/6 -> +5/354; safe 5/59 - 1/12 = 1/708.
        self.assertEqual(alt['ownershipDeltas']['baseCapitalization'], r(F(5, 354)))
        self.assertEqual(alt['ownershipDeltas']['instrument:a'], r(F(1, 708)))
        for run in [out['primary'], alt]:
            self.assertEqual((run['reconciliationErrorExactMinor'], run['shareResidual']), (r(0), r(0)))
        self.assertEqual(out['maxReconciliationErrorExactMinor'], r(0))

    def test_invalid_scenarios_raise_specific_codes(self):
        base = [safe('a', '100', '1000')]
        cases = [
            ([], 'SCENARIO_LIMIT'),
            ([scenario('x', ('a', 'principalMinor', '200'))], 'SCENARIO_OVERRIDE_FIELD'),
            ([scenario('x', ('financing', 'newInvestmentMinor', '300'))], 'SCENARIO_OVERRIDE_FIELD'),
            ([scenario('x', ('zz', 'capMinor', '2000'))], 'SCENARIO_TARGET'),
            ([scenario('x', ('a', 'capMinor', '1000'))], 'SCENARIO_NO_CHANGE'),
            ([scenario('x', ('a', 'capMinor', 2000.0))], 'SCENARIO_OVERRIDE_VALUE'),
            ([scenario('x', ('a', 'capMinor', '2000'), ('a', 'capMinor', '3000'))], 'DUPLICATE_OVERRIDE'),
            ([scenario('declared', ('a', 'capMinor', '2000'))], 'DUPLICATE_SCENARIO'),
            ([scenario('x', ('a', 'capMinor', '2000')), scenario('y', ('a', 'capMinor', '2000'))],
             'DUPLICATE_SCENARIO'),
            ([dict(scenario('x', ('a', 'capMinor', '2000')), rationale=' ')], 'SCENARIO_RATIONALE'),
        ]
        for scenarios, code in cases:
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                compare_conversion_scenarios(config(copy.deepcopy(base), scenarios))
            self.assertEqual(caught.exception.code, code)
        # A SAFE dayCount override is a declared SAFE clause outcome (blocked), not malformed input.
        out = compare_conversion_scenarios(config(copy.deepcopy(base), [scenario('x', ('a', 'dayCount', 'ACT/999'))]))
        self.assertEqual(out['scenarios'][0]['computationStatus'], 'blocked_unresolved_safe_clause')
        # A note with an unknown day count is malformed input and raises with the scenario prefix.
        with self.assertRaises(NumericalError) as caught:
            compare_conversion_scenarios(config([note()], [scenario('bad', ('n', 'dayCount', 'ACT/999'))],
                                                base='1000000', price='1', investment='634800', date='2024-03-01'))
        self.assertEqual((caught.exception.code, caught.exception.field), ('UNSUPPORTED_DAY_COUNT', 'bad.dayCount'))

    def test_input_unchanged_and_proof_required_blocked(self):
        c = pre_and_post()
        before = copy.deepcopy(c)
        compare_conversion_scenarios(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        out = compare_conversion_scenarios(c)
        self.assertEqual((out['computationStatus'], out['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        self.assertEqual((out['experimentStatus'], out['modelVersion']), ('not_run', 'conversion-scenarios-1.0.0'))

    def test_reference_study_spec_executes(self):
        spec = json.loads((STUDIES / 'conversion-scenarios-2026-12-04-inputs.json').read_text())
        self.assertEqual(spec['profile'], 'conversion-scenarios-2026-12-04')
        self.assertEqual(len(execute(spec)), 7)


if __name__ == '__main__':
    unittest.main()
