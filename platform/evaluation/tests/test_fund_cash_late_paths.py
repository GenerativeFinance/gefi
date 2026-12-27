"""Late-payment paths of fund-cash-model-1.0.0 against the recomputation of GF-M39's measure (#151).

The registered experiment leaves the seeded timing mode out, because the model names its generator only in its answers.
These are ordinary tests. The generator is declared, so its draws are repeated here.
"""
import copy
import json
import unittest
from fractions import Fraction as F
from math import ceil

from gefi_quant.fund_cash_model import fund_cash_model
from gfm_experiments import PROTOCOLS
from gfm_measures import gf_m39 as m

GENERATOR = {'algorithm': 'lcg64', 'multiplier': '6364136223846793005', 'increment': '1442695040888963407', 'modulus': '2^64'}


def draws(timing, kinds):
    """The declared generator: advance, then take the first delay whose running weight is above state / 2^64."""
    state, table = int(timing['seed']), {}
    for kind, key in (('investment_call', 'investmentDelays'), ('distribution_exit', 'distributionDelays')):
        running, table[kind] = F(0), []
        for r in timing[key]:
            running += F(r['weight'])
            table[kind].append((running * 2**64, r['delayPeriods']))
    for _ in range(timing['scenarioCount']):
        row = []
        for kind in kinds:
            state = (int(GENERATOR['multiplier']) * state + int(GENERATOR['increment'])) % 2**64
            row.append(next(delay for top, delay in table[kind] if state < top))
        yield row


def moved(data, rows, items, delays):
    """the plan with every bundle at its new period, the dropped amounts, and whether a later round now comes before the first"""
    n = len(rows)
    new = [{**r, **dict.fromkeys(m.CALLS + m.SALES, 0)} for r in rows]
    dropped = {'investmentCallItems': 0, 'distributionExitItems': 0, 'droppedCallMinor': 0, 'droppedInvestmentsMinor': 0, 'droppedPortfolioDistributionsMinor': 0, 'droppedLpDistributionsMinor': 0}
    target = {}
    for (i, kind), delay in zip(items, delays):
        call = kind == 'investment_call'
        target[i, call] = i + delay
        if i + delay < n:
            for key in m.CALLS if call else m.SALES:
                new[i + delay][key] += rows[i][key]
        elif call:
            dropped['investmentCallItems'] += 1
            dropped['droppedCallMinor'] += rows[i]['ordinaryCallMinor'] + rows[i]['recallCallMinor']
            dropped['droppedInvestmentsMinor'] += rows[i]['investmentsMinor']
        else:
            dropped['distributionExitItems'] += 1
            dropped['droppedPortfolioDistributionsMinor'] += rows[i]['portfolioDistributionsMinor']
            dropped['droppedLpDistributionsMinor'] += rows[i]['lpDistributionsMinor']
    first = {r['companyId']: target[r['periodIndex'], True] for r in data['investmentDetails'] if r['kind'] == 'initial'}
    early = any(r['kind'] == 'follow_on' and target[r['periodIndex'], True] < min(n, first[r['companyId']]) for r in data['investmentDetails'])
    return new, {k: str(v) if k.startswith('dropped') else v for k, v in dropped.items()}, early, [target[i, True] for i, kind in items if kind == 'investment_call']


def quantiles(values, asked):
    ranks = [ceil(F(p) * len(values)) for p in asked]
    return [(p, k, sorted(values)[k - 1]) for p, k in zip(asked, ranks)]


def spread(values, asked):
    return {'min': str(min(values)), 'max': str(max(values)), 'range': str(max(values) - min(values)), 'mean': m.frac(F(sum(values), len(values))), 'nonzeroCount': sum(map(bool, values)),
            'quantiles': [{'p': p, 'rank': k, 'value': str(v)} for p, k, v in quantiles(values, asked)]}


def late_faults(out, data, rows):
    """(paths, wrong paths, wrong summary fields, paths that break a rule)"""
    timing, found = data['timing'], out['timing']
    if timing is None:
        return 0, found is not None or out['scenarios'] != [], 0, 0
    items = [(i, kind) for i, r in enumerate(rows) for kind, keys in (('investment_call', m.CALLS), ('distribution_exit', m.SALES)) if any(r[k] for k in keys)]
    wrong = len(out['scenarios']) != timing['scenarioCount'] or any(found['generator'].get(k) != v for k, v in {**GENERATOR, 'seed': timing['seed']}.items())
    ends, summaries = [], []
    for i, (delays, path) in enumerate(zip(draws(timing, [kind for _, kind in items]), out['scenarios'])):
        new, dropped, early, landing = moved(data, rows, items, delays)
        codes, periods = m.books(data, new)
        codes = {'FOLLOW_ON_BEFORE_INITIAL'} if early else codes
        ends.append((landing, not codes))
        same = path['scenarioIndex'] == i and path['sampledDelayPeriods'] == delays and path['beyondTerm'] == dropped and path['returns']['status'] == 'unavailable'
        if codes:
            same = same and path['status'] == 'infeasible_shifted_plan' and path['errorCode'] in codes and path['cashFlowTable'] is None and path['liquidity'] is None
        else:
            summaries.append(m.liquidity(periods))
            same = same and path['status'] == 'computed' and path['errorCode'] is None and path['cashFlowTable'] == [p['table'] for p in periods] and {k: path['liquidity'][k] for k in summaries[-1]} == summaries[-1]
        wrong += not same
    n, starts = len(ends), [p['startDate'] for p in data['plan']['periods']]
    label = lambda k: starts[k] if k < len(starts) else 'beyond_term'
    counts = {'scenarioCount': n, 'feasibleScenarioCount': len(summaries), 'infeasibleScenarioCount': n - len(summaries)}
    faults = sum(found[k] != v for k, v in counts.items())
    calls = [i for i, kind in items if kind == 'investment_call']
    due = []
    for slot, planned_at in enumerate(calls):
        at = [min(landing[slot], len(starts)) for landing, _ in ends]
        due.append({'itemIndex': items.index((planned_at, 'investment_call')), 'plannedPeriodIndex': planned_at, 'plannedCallDate': starts[planned_at], 'scenarioCount': n,
                    'outcomes': [{'callDate': label(k), 'count': at.count(k), 'feasibleCount': sum(a == k and ok for a, (_, ok) in zip(at, ends)), 'frequency': m.frac(F(at.count(k), n))} for k in sorted(set(at))],
                    'quantiles': [{'p': p, 'rank': k, 'callDate': label(v)} for p, k, v in quantiles(at, timing['quantiles'])]})
    faults += m.differing(found['callDateDistributions'], due)
    dispersion = {'status': 'computed', 'scenarioCount': len(summaries), **{k: spread([int(s[k]) for s in summaries], timing['quantiles']) for k in ('maxFundingGapMinor', 'minClosingCashMinor', 'endingCashMinor')}} if summaries else \
        {'status': 'unavailable_no_feasible_scenarios', 'scenarioCount': 0}
    return n, wrong, faults + m.differing(found['liquidityDispersion'], dispersion), n - len(summaries)


GRID = json.loads((PROTOCOLS / 'plans/GF-M39.json').read_text())['population']['perturbationGrid']
FORMS = {'plan': {'currency': 'USD', 'minorDigits': 2, 'openingPolicy': 'new_fund_zero_prior_activity', 'allocationPolicy': 'remaining_uncalled_commitment_and_original_commitment_distributions'}}


def late(delay, weight):
    return {'delayPeriods': delay, 'weight': weight}


TIMINGS = [
    {'seed': '1', 'scenarioCount': 32, 'investmentDelays': [late(0, '0.5'), late(1, '0.3'), late(2, '0.2')], 'distributionDelays': [late(0, '0.6'), late(1, '0.4')], 'quantiles': ['0.1', '0.5', '0.95']},
    {'seed': '9223372036854775807', 'scenarioCount': 17, 'investmentDelays': [late(1, '0.25'), late(0, '0.75')], 'distributionDelays': [late(3, '0.125'), late(0, '0.875')], 'quantiles': ['1']},
    {'seed': '0', 'scenarioCount': 1, 'investmentDelays': [late(0, '1')], 'distributionDelays': [late(0, '1')], 'quantiles': ['0.5']},
]


def late_input(structure, timing):
    return {**m.due_input(FORMS, structure, {'annualRatePpm': 20000}, '5000'), 'mode': 'seeded_timing', 'timing': copy.deepcopy(timing)}


class FundLatePaths(unittest.TestCase):
    def test_every_path_equals_the_plan_moved_by_the_declared_draws(self):
        seen = broken = 0
        for structure in GRID['structures']:
            for timing in TIMINGS:
                data = late_input(structure, timing)
                n, wrong, faults, infeasible = late_faults(fund_cash_model(copy.deepcopy(data)), data, m.planned(data))
                self.assertEqual((wrong, faults), (0, 0), (structure['id'], timing['seed']))
                seen, broken = seen + n, broken + infeasible
        self.assertEqual(seen, 450)
        self.assertGreater(broken, 0)

    def test_every_call_one_year_late_by_hand(self):
        # The first year only pays the fee of 5. The second ends at -5 + 100 - 60 + 80 - 50 - 5 = 60.
        structure = {'dates': ['2026-01-01', '2027-01-01', '2028-01-01'], 'postingDays': [0, 0], 'recyclingLimitMinor': '0', 'lps': [{'id': 'LP-A', 'commitmentMinor': '1000', 'callFulfillmentPpm': 1000000}],
                     'periods': [{k: v for k, v in zip(('ordinaryCallMinor', 'portfolioDistributionsMinor', 'lpDistributionsMinor'), row)} | dict.fromkeys(('recallCallMinor', 'expensesMinor', 'recallableLpDistributionsMinor', 'retainedForRecyclingMinor'), '0') for row in (('100', '0', '0'), ('0', '80', '50'))],
                     'investments': [{'id': 'a', 'companyId': 'A', 'kind': 'initial', 'periodIndex': 0, 'amountMinor': '60', 'recycledMinor': '0'}], 'marks': dict.fromkeys(('portfolioNavMinor', 'otherAssetsMinor', 'accruedLiabilitiesMinor', 'accruedCarryMinor'), '0')}
        timing = {'seed': '7', 'scenarioCount': 3, 'investmentDelays': [late(1, '1')], 'distributionDelays': [late(0, '1')], 'quantiles': ['0.5']}
        out = fund_cash_model({**m.due_input(FORMS, structure, {'amount': '5'}, '0'), 'mode': 'seeded_timing', 'timing': timing})
        self.assertEqual([row['closingCashMinor'] for row in out['cashFlowTable']], ['35', '60'])
        self.assertEqual([[row['closingCashMinor'] for row in path['cashFlowTable']] for path in out['scenarios']], [['-5', '60']] * 3)

    def test_a_wrong_path_is_found(self):
        data = late_input(GRID['structures'][0], TIMINGS[0])
        rows, out = m.planned(data), fund_cash_model(copy.deepcopy(data))
        for edit, place in ((lambda o: o['scenarios'][3]['sampledDelayPeriods'].__setitem__(0, 9), 1), (lambda o: o['scenarios'][0]['beyondTerm'].update(droppedCallMinor='1'), 1),
                            (lambda o: o['timing']['callDateDistributions'][0]['outcomes'].pop(), 2), (lambda o: o['timing'].update(feasibleScenarioCount=0), 2), (lambda o: o['timing']['generator'].update(seed='2'), 1)):
            changed = copy.deepcopy(out)
            edit(changed)
            self.assertGreater(late_faults(changed, data, rows)[place], 0)


if __name__ == '__main__':
    unittest.main()
