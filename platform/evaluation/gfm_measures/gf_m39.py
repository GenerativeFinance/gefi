"""GF-M39 (#151): a fund plan recomputed from its declared rules. No engine module is imported."""
import copy
from datetime import date, timedelta
from decimal import Decimal as D
from fractions import Fraction as F

from gfm_experiments import cases_of, metric, unavailable
from gfm_measures.dated_rates import changes, flows, outside_bounds, sign, worth

CALLS = ('ordinaryCallMinor', 'recallCallMinor', 'investmentsMinor', 'recycledInvestmentMinor')
SALES = ('portfolioDistributionsMinor', 'lpDistributionsMinor', 'recallableLpDistributionsMinor', 'retainedForRecyclingMinor')
NEAR = D('1e-10')


def frac(value):
    return {'numerator': str(F(value).numerator), 'denominator': str(F(value).denominator)}


def shared(total, weights):
    """whole minor units by weight: the largest remainders get the units that are left, then the lower id"""
    whole = sum(weights.values())
    if not total or not whole:
        return {name: 0 for name in weights}
    parts = {name: divmod(total * w, whole) for name, w in weights.items()}
    left = total - sum(q for q, _ in parts.values())
    first = sorted(parts, key=lambda name: (-parts[name][1], name))[:left]
    return {name: q + (name in first) for name, (q, _) in parts.items()}


def fees_of(data):
    terms, periods = data['feeTerms'], data['plan']['periods']
    if terms['method'] == 'explicit_amounts':
        return [F(v) for v in terms['amountsMinor']]
    total = sum(int(r['commitmentMinor']) for r in data['plan']['lps'])
    return [F(total * terms['annualRatePpm'], 10**6) * F((date.fromisoformat(p['endExclusive']) - date.fromisoformat(p['startDate'])).days, 365) for p in periods]


def planned(data):
    """the amounts of every period as whole numbers, with fees and investments"""
    rows = [{**{k: int(p[k]) for k in ('expensesMinor', *CALLS[:2], *SALES)}, 'feesMinor': round(fee), 'investmentsMinor': 0, 'recycledInvestmentMinor': 0} for p, fee in zip(data['plan']['periods'], fees_of(data))]
    for r in data['investmentDetails']:
        rows[r['periodIndex']]['investmentsMinor'] += int(r['amountMinor'])
        rows[r['periodIndex']]['recycledInvestmentMinor'] += int(r['recycledMinor'])
    return rows


def broken_rules(row, end, plan, reused, open_calls, recallable, kept):
    late = {'INVESTMENT_PERIOD_EXCEEDED': row['investmentsMinor'] and end > plan['investmentPeriodEndExclusive'], 'RECYCLING_PERIOD_EXCEEDED': row['recycledInvestmentMinor'] and end > plan['recyclingEndExclusive']}
    return {code for code, broken in {
        **late, 'RECYCLING_LIMIT': reused > int(plan['recyclingLimitMinor']), 'RECYCLING_SOURCE_EXHAUSTED': kept < 0,
        'RECYCLING_DOUBLE_COUNT': row['recycledInvestmentMinor'] > row['investmentsMinor'] or row['retainedForRecyclingMinor'] > row['portfolioDistributionsMinor'],
        'RECALLABLE_EXCEEDS_DISTRIBUTION': row['recallableLpDistributionsMinor'] > row['lpDistributionsMinor'], 'CALL_CAPACITY_EXCEEDED': row['ordinaryCallMinor'] > open_calls or row['recallCallMinor'] > recallable}.items() if broken}


def books(data, rows):
    """(broken rules, periods): the accounts of the fund and of each investor at the end of every period"""
    plan = data['plan']
    names = {r['id']: (int(r['commitmentMinor']), F(r['callFulfillmentPpm'], 10**6)) for r in plan['lps']}
    total = {n: dict.fromkeys(('called', 'paid', 'recalled', 'repaid', 'recallable'), 0) for n in names}
    cash = kept = reused = 0
    out = []
    for i, (row, p) in enumerate(zip(rows, plan['periods'])):
        reused += row['recycledInvestmentMinor']
        kept += row['retainedForRecyclingMinor'] - row['recycledInvestmentMinor']
        broken = broken_rules(row, p['endExclusive'], plan, reused, sum(c for c, _ in names.values()) - sum(t['called'] for t in total.values()), sum(t['recallable'] for t in total.values()), kept)
        if broken:
            return broken, None
        calls = shared(row['ordinaryCallMinor'], {n: c - total[n]['called'] for n, (c, _) in names.items()})
        recalls = shared(row['recallCallMinor'], {n: t['recallable'] for n, t in total.items()})
        given = shared(row['lpDistributionsMinor'], {n: c for n, (c, _) in names.items()})
        again = shared(row['recallableLpDistributionsMinor'], given)
        investors, received = [], 0
        for n in sorted(names):
            commitment, pays = names[n]
            t, now, then = total[n], round(calls[n] * pays), round(recalls[n] * pays)
            for key, value in (('called', calls[n]), ('paid', now), ('recalled', recalls[n]), ('repaid', then), ('recallable', again[n] - recalls[n])):
                t[key] += value
            received += now + then
            investors.append({'lpId': n, 'ordinaryCallMinor': calls[n], 'recallCallMinor': recalls[n], 'actualContributionMinor': now + then, 'distributionMinor': given[n], 'unfundedOriginalCommitmentMinor': commitment - t['paid'],
                              'uncalledOriginalCommitmentMinor': commitment - t['called'], 'unpaidCallsMinor': t['called'] + t['recalled'] - t['paid'] - t['repaid'], 'recallableUncalledMinor': t['recallable'], 'commitmentResidualMinor': 0})
        before, cash = cash, cash + received + row['portfolioDistributionsMinor'] - sum(row[k] for k in ('investmentsMinor', 'feesMinor', 'expensesMinor', 'lpDistributionsMinor'))
        reserve = int(data['minimumLiquidityMinor'][i])
        table = {'paidCallsMinor': received, **{k: row[k] for k in (*CALLS, 'feesMinor', 'expensesMinor', *SALES[:2])}, 'grossPortfolioNetCashMinor': row['portfolioDistributionsMinor'] - row['investmentsMinor'],
                 'lpNetCashMinor': row['lpDistributionsMinor'] - received, 'openingCashMinor': before, 'closingCashMinor': cash, 'recyclingReserveMinor': kept, 'minimumUnrestrictedLiquidityMinor': reserve, 'requiredCashMinor': kept + reserve,
                 'fundingGapMinor': max(0, kept + reserve - cash), **{k: sum(v[k] for v in investors) for k in ('uncalledOriginalCommitmentMinor', 'unpaidCallsMinor', 'unfundedOriginalCommitmentMinor')}, 'cashResidualMinor': 0, 'recyclingResidualMinor': 0}
        dates = {'startDate': p['startDate'], 'endExclusive': p['endExclusive']}
        account = {**dates, **{k: str(v) for k, v in (('openingCashMinor', before), ('actualContributionsMinor', received), ('closingCashMinor', cash), ('closingRecyclingReserveMinor', kept), ('fundingGapMinor', max(0, kept - cash)),
                                                      ('cumulativeRecycledInvestmentMinor', reused), ('cashResidualMinor', 0), ('recyclingResidualMinor', 0))}}
        out.append({'table': {'periodIndex': i, **dates, 'postingDate': data['postingDates'][i], **{k: str(v) for k, v in table.items()}}, 'account': account,
                    'investors': [{k: v if k == 'lpId' else str(v) for k, v in r.items()} for r in investors]})
    return set(), out


def liquidity(periods):
    gaps = [p['table']['endExclusive'] for p in periods if p['table']['fundingGapMinor'] != '0']
    closing = [int(p['table']['closingCashMinor']) for p in periods]
    return {'planStatus': 'unfunded_plan' if gaps else 'funded_plan', 'maxFundingGapMinor': str(max(int(p['table']['fundingGapMinor']) for p in periods)), 'minClosingCashMinor': str(min(closing)), 'endingCashMinor': str(closing[-1]),
            'firstFundingGapDate': gaps[0] if gaps else None}


def differing(found, due):
    """How many fields of two records differ, or of two lists of records."""
    if isinstance(due, list):
        return sum(differing(a, b) for a, b in zip(found, due)) + abs(len(found) - len(due)) if isinstance(found, list) else 1
    return sum(found.get(k) != v for k, v in due.items()) + len(set(found) - set(due))


def rate_is_wrong(found, dated):
    rows = flows(dated)
    turns = changes(rows)
    state = ('undefined', 'no_opposite_sign_cashflows' if rows else 'identically_zero_cashflows') if not turns else ('unavailable', 'nonconventional_cashflows_require_all_root_method') if turns > 1 else \
        ('inconclusive', 'root_outside_declared_log_rate_bounds') if outside_bounds(rows) else ('unique', None)
    if (found['status'], found.get('reason')) != state or (found['annualRate'] is None) != (state[0] != 'unique'):
        return True
    if state[0] != 'unique':
        return False
    growth = 1 + D(found['annualRate'])
    return growth <= NEAR or sign(worth(rows, growth - NEAR)) * sign(worth(rows, growth + NEAR)) >= 0


def return_faults(found, paid, received, rest, data):
    """paid and received by period, and what remains at the end"""
    end, dated = date.fromisoformat(data['valuation']['date']), {}
    for when, a, b in zip(map(date.fromisoformat, data['postingDates']), paid, received):
        dated[when] = dated.get(when, 0) + b - a
    if rest >= 0:
        dated[end] = dated.get(end, 0) + rest
    unknown = {'status': 'unavailable', 'reason': 'negative_fund_nav_requires_liability_allocation'}

    def multiple(value):
        if not sum(paid):
            return {'status': 'undefined', 'reason': 'zero_paid_in', 'numerator': None, 'denominator': None}
        return {**unknown, 'numerator': None, 'denominator': None} if value is None else {'status': 'finite', **frac(F(value, sum(paid)))}
    whole = None if rest < 0 else sum(received) + rest
    due = {'paidInMinor': str(sum(paid)), 'distributedMinor': str(sum(received)), 'residualValueMinor': str(rest), 'dpi': multiple(sum(received)), 'rvpi': multiple(None if rest < 0 else rest), 'tvpi': multiple(whole), 'moic': multiple(whole),
           'cashDates': [{'date': d.isoformat(), 'netAmountMinor': str(v)} for d, v in sorted(dated.items())]}
    return sum(found[k] != v for k, v in due.items()) + (found['irr'] != {**unknown, 'annualRate': None} if rest < 0 else rate_is_wrong(found['irr'], dated))


def due_input(base, s, fee, reserve):
    n = len(s['periods'])
    terms = {'id': 'fees', 'version': '1', 'method': 'original_commitment_ACT365F' if 'annualRatePpm' in fee else 'explicit_amounts', 'annualRatePpm': fee.get('annualRatePpm'), 'amountsMinor': [fee['amount']] * n if 'amount' in fee else None}
    days = s['dates']
    return {'mode': 'deterministic', 'timing': None, 'feeTerms': terms, 'minimumLiquidityMinor': [reserve] * n, 'investmentDetails': copy.deepcopy(s['investments']),
            'postingDates': [(date.fromisoformat(d) + timedelta(days=k)).isoformat() for d, k in zip(days, s['postingDays'])], 'valuation': {**s['marks'], 'sourceId': 'marks', 'date': days[-1]},
            'plan': {**{k: base['plan'][k] for k in ('currency', 'minorDigits', 'allocationPolicy', 'openingPolicy')}, 'startDate': days[0], 'investmentPeriodEndExclusive': days[-1], 'recyclingEndExclusive': days[-1],
                     'recyclingLimitMinor': s['recyclingLimitMinor'], 'lps': copy.deepcopy(s['lps']), 'periods': [{'startDate': a, 'endExclusive': b, **p} for a, b, p in zip(days, days[1:], s['periods'])]}}


def reversed_lists(data):
    return {**data, 'investmentDetails': data['investmentDetails'][::-1], 'plan': {**data['plan'], 'lps': data['plan']['lps'][::-1]}}


def outcome(out):
    return {k: sorted(v, key=lambda r: r['id']) if k == 'investmentDetails' else v for k, v in out.items() if k != 'configurationSha256'}


def refusal_input(base, row):
    data = copy.deepcopy(base)
    for path, value in row['set']:
        target = data
        for key in path[:-1]:
            target = target[key]
        target[path[-1]] = copy.deepcopy(value)
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]
    states = order = 0

    def execute(data):
        out = run(data)
        executions.append((data, out))
        return out

    points = [due_input(base, s, fee, reserve) for s in grid['structures'] for fee in grid['fees'] for reserve in grid['reserves']]
    for data in points:
        out = execute(data)
        states += 'errorCode' in out
        order += outcome(execute(reversed_lists(data))) != outcome(out)
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    tables = investors = fees = returns = computed = unfunded = unique = periods_seen = investor_rows = 0
    for data, out in executions:
        if 'errorCode' in out:
            continue
        computed += 1
        rows, exact_fees = planned(data), fees_of(data)
        codes, periods = books(data, rows)
        if codes:
            states += 1
            continue
        due, plan = liquidity(periods), out['lpPlan']
        periods_seen += len(periods)
        investor_rows += sum(len(p['investors']) for p in periods)
        unfunded += due['planStatus'] == 'unfunded_plan'
        states += any(out['liquidity'][k] != v for k, v in due.items()) or out['mode'] != data['mode'] or out['computationStatus'] != 'computed' or out['timing'] is not None or out['scenarios'] != []
        tables += differing(out['cashFlowTable'], [p['table'] for p in periods])
        investors += sum(differing(a['lps'], b['investors']) + differing({k: v for k, v in a.items() if k != 'lps'}, b['account']) for a, b in zip(plan['periods'], periods)) + abs(len(plan['periods']) - len(periods))
        last = periods[-1]['investors']
        investors += (plan['endingUnfundedOriginalCommitmentMinor'] != str(sum(int(r['unfundedOriginalCommitmentMinor']) for r in last))) + (plan['endingRecallableUncalledMinor'] != str(sum(int(r['recallableUncalledMinor']) for r in last)))
        fees += differing(out['fees'], [{'periodIndex': i, 'exactMinor': frac(v), 'postedMinor': str(round(v)), 'roundingDeltaMinor': frac(round(v) - v)} for i, v in enumerate(exact_fees)])
        v = {k: int(data['valuation'][k]) for k in ('portfolioNavMinor', 'otherAssetsMinor', 'accruedLiabilitiesMinor', 'accruedCarryMinor')}
        nav = v['portfolioNavMinor'] + v['otherAssetsMinor'] + int(due['endingCashMinor']) - v['accruedLiabilitiesMinor'] - v['accruedCarryMinor']
        bridge = {**data['valuation'], 'closingFundCashMinor': due['endingCashMinor'], 'netAssetValueMinor': str(nav), 'residualMinor': '0', 'status': 'negative_nav_requires_liability_allocation' if nav < 0 else 'computed'}
        returns += differing(out['navBridge'], bridge)
        returns += return_faults(out['returns']['gross'], [r['investmentsMinor'] for r in rows], [r['portfolioDistributionsMinor'] for r in rows], v['portfolioNavMinor'], data)
        returns += return_faults(out['returns']['net'], [int(p['table']['paidCallsMinor']) for p in periods], [r['lpDistributionsMinor'] for r in rows], nav, data)
        unique += sum(out['returns'][k]['irr']['status'] == 'unique' for k in ('gross', 'net'))
    return [
        metric('state-mismatch-count', states, 'executions', computed),
        metric('cash-table-mismatch-count', tables, 'fields', periods_seen * 25),
        metric('investor-mismatch-count', investors, 'fields', investor_rows * 10 + periods_seen * 10 + computed * 2),
        metric('fee-mismatch-count', fees, 'periods', periods_seen),
        metric('return-mismatch-count', returns, 'fields', computed * 28),
        metric('list-order-dependence-count', order, 'executions', len(points)),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('unfunded-count', unfunded, 'executions'),
        metric('unique-rate-count', unique, 'returns'),
        unavailable('forecast-error', 'ratio'),
    ]
