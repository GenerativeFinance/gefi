"""Session 03 GF-M experiment measurements: venture group.

GF-M31 startup, GF-M32 VC valuation, GF-M38 runway, GF-M46 real-estate underwriting, GF-M47 lease vs
buy, GF-M48 debt schedule and GF-M49 working-capital forecast. Each function implements its frozen
protocol in ``gfm_protocols/``: it executes the declared perturbation grid through ``run`` and
recomputes every invariant from inputs and outputs with integers and exact Fractions. Engine residual,
check and summary fields are never read where the protocol forbids it.

In these protocols an execution is "computed" when its output carries no ``errorCode`` (the real-estate
blocked partial path included), so ``ok`` below is used rather than the shared ``computed`` helper.
"""
import calendar
import copy
from datetime import date, timedelta

from gfm_s03_common import F, cases_of, computed, metric, rational  # noqa: F401


def ok(out):
    return 'errorCode' not in out


def half_even(numerator, denominator=1):
    """Round numerator / denominator half to even (Fraction rounding is banker's rounding)."""
    return round(F(numerator, denominator))


def day(text):
    return date.fromisoformat(text)


def add_months(start, offset):
    total = start.month - 1 + offset
    return date(start.year + total // 12, total % 12 + 1, 1)


def mutated(data, change):
    data = copy.deepcopy(data)
    change(data)
    return data


def executions(spec, observed, grid):
    """Reference cases (input, output) followed by the grid executions."""
    return [(case['input'], observed[case['id']]) for case in spec['cases']] + grid


def hiring_by_month(hires, start, horizon):
    """Recomputed hiring cost per month: half-even(monthly cost x active days / month days) per hire."""
    end = add_months(start, horizon)
    totals = [0] * horizon
    for hire in hires:
        first = day(hire['startDate'])
        last = day(hire['endExclusive']) if hire['endExclusive'] is not None else end
        cost = int(hire['monthlyCostMinor'])
        for i in range(horizon):
            a, b = add_months(start, i), add_months(start, i + 1)
            active = max(0, (min(b, last) - max(a, first)).days)
            totals[i] += half_even(cost * active, (b - a).days)
    return totals


def first_crossing(points, below):
    for index, point in enumerate(points):
        if below(int(point['closingMinor'])):
            return {'status': 'observed', 'date': point['date'], 'pointIndex': index}
    return {'status': 'not_reached', 'date': None, 'pointIndex': None}


def crossing_differs(reported, expected):
    return any(reported.get(key) != expected[key] for key in ('status', 'date', 'pointIndex'))


def points_continuity(points, opening_cash):
    """Residuals of a dated cash series: roll-forward per point, continuity, and the opening point."""
    worst = abs(int(points[0]['closingMinor']) - opening_cash)
    previous = None
    for point in points:
        o, i, x, c = (int(point[k]) for k in ('openingMinor', 'inflowsMinor', 'outflowsMinor', 'closingMinor'))
        worst = max(worst, abs(o + i - x - c))
        if previous is not None:
            worst = max(worst, abs(o - previous))
        previous = c
    return worst


def ratio_value(value):
    return F(int(value['numerator']), int(value['denominator']))


# --- GF-M31 startup ------------------------------------------------------------------------

def gf_m31(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {'reference-cohorts-hire-equity', 'no-hire'})
    reference = base['reference-cohorts-hire-equity']
    points = []
    zero = {}
    for name in ('reference-cohorts-hire-equity', 'no-hire'):
        def zero_revenue(d):
            d['openingCustomers'] = grid['zeroRevenue']['openingCustomers']
            for period in d['periods']:
                period['leads'] = grid['zeroRevenue']['leadsEveryPeriod']
        data = mutated(base[name], zero_revenue)
        zero[name] = run(data)
        points.append((data, zero[name]))
    hire_start = {}
    for start in grid['hireStartDates']:
        data = mutated(reference, lambda d: d['hires'][0].update(startDate=start))
        hire_start[start] = run(data)
        points.append((data, hire_start[start]))

    cash = linkage = hiring = F(0)
    cohort_violations = gap_violations = periods_seen = 0
    done = [(d, o) for d, o in executions(spec, observed, points) if ok(o)]
    for data, out in done:
        funding = lambda a, b: sum(int(f['amountMinor']) for f in data['funding'] if a <= f['date'] < b)
        prev_cash = int(data['openingCashMinor'])
        prev_ar = sum(int(i['unpaidMinor']) for i in data['openingInvoices'])
        prev_equity = int(data['openingCashMinor']) + prev_ar
        start = day(data['startDate'])
        expected_hiring = hiring_by_month(data['hires'], start, len(data['periods']))
        previous_cohorts = None
        for i, (p, driver) in enumerate(zip(out['periods'], data['periods'])):
            periods_seen += 1
            f = funding(p['startDate'], p['endExclusive'])
            rev, cogs, opex, hire = (int(p[k]) for k in ('recognizedRevenueMinor', 'costOfRevenueMinor', 'operatingExpenseMinor', 'hiringCostMinor'))
            receipts, closing_cash = int(p['receiptsMinor']), int(p['closingCashMinor'])
            cash = max(cash, abs(prev_cash + receipts + f - cogs - opex - hire - closing_cash))
            ni, ar, equity = int(p['netIncomeMinor']), int(p['closingReceivablesMinor']), int(p['closingEquityMinor'])
            linkage = max(linkage, abs(rev - cogs - opex - hire - ni), abs(prev_ar + rev - receipts - ar),
                          abs(int(p['openingReceivablesMinor']) - prev_ar), abs(prev_equity + ni + f - equity),
                          abs(closing_cash + ar - equity))
            prev_cash, prev_ar, prev_equity = closing_cash, ar, equity
            hiring = max(hiring, abs(hire - expected_hiring[i]))
            # Cohort retention, recomputed from drivers and the previous period's cohorts.
            new = half_even(int(driver['leads']) * int(driver['conversionPpm']), 1_000_000)
            if i == 0:
                carried = [('opening', int(data['openingCustomers']))]
            else:
                carried = [(c['cohort'], half_even(int(c['customers']) * (1_000_000 - int(data['churnPpm'])), 1_000_000))
                           for c in previous_cohorts]
            expected = carried + [(str(i), new)]
            reported = [(c['cohort'], int(c['customers'])) for c in p['cohorts']]
            active = int(p['activeCustomers'])
            cohort_violations += (int(p['newCustomers']) != new or reported != expected
                                  or active != sum(n for _, n in reported)
                                  or rev != active * int(data['monthlyPriceMinor'])
                                  or cogs != half_even(rev * (1_000_000 - int(data['grossMarginPpm'])), 1_000_000))
            previous_cohorts = p['cohorts']
        series = out['projection']['points']
        cash = max(cash, points_continuity(series, int(data['openingCashMinor'])),
                   abs(int(series[-1]['closingMinor']) - prev_cash))
        threshold = int(data['thresholdMinor'])
        lowest = min(int(pt['closingMinor']) for pt in series)
        gap_violations += (int(out['additionalFundingToThresholdMinor']) != max(0, threshold - lowest)
                           or crossing_differs(out['projection']['thresholdCrossing'], first_crossing(series, lambda n: n < threshold))
                           or crossing_differs(out['projection']['zeroCashCrossing'], first_crossing(series, lambda n: n <= 0)))
    runway = lambda out: F(int(out['projection']['staticRunway']['numerator']), int(out['projection']['staticRunway']['denominator']))
    final_cash = lambda out: int(out['periods'][-1]['closingCashMinor'])
    return [
        metric('cash-roll-forward-residual-max', cash, 'USD minor units', len(done)),
        metric('statement-linkage-residual-max', linkage, 'USD minor units', periods_seen),
        metric('cohort-retention-violation-count', cohort_violations, 'periods', periods_seen),
        metric('hiring-proration-residual-max', hiring, 'USD minor units', periods_seen),
        metric('funding-gap-violation-count', gap_violations, 'executions', len(done)),
        metric('static-runway-reference', runway(observed['reference-cohorts-hire-equity']), 'months'),
        metric('static-runway-zero-revenue', runway(zero['reference-cohorts-hire-equity']), 'months'),
        metric('funding-gap-max', max(int(o['additionalFundingToThresholdMinor']) for _, o in done), 'USD minor units'),
        metric('threshold-crossing-count', sum(o['projection']['thresholdCrossing']['status'] == 'observed' for _, o in done), 'executions'),
        metric('hire-start-sensitivity', final_cash(hire_start['2026-02-01']) - final_cash(hire_start['2026-01-01']), 'USD minor units'),
    ]


# --- GF-M32 VC valuation -------------------------------------------------------------------

def vc_terms(data):
    """Input-derived enterprise value V, exit equity Q, retention R and target multiple G."""
    v = F(int(data['exitMetricMinor']) * int(data['exitMultiplePpm']), 1_000_000)
    q = max(F(0), v - int(data['exitNetDebtMinor']))
    r = F(1)
    for row in data['dilutionRounds']:
        r *= F(1_000_000 - int(row['dilutionPpm']), 1_000_000)
    target = data['target']
    if target['kind'] == 'moic':
        g = F(int(target['valuePpm']), 1_000_000)
    else:
        days = (day(data['exitDate']) - day(data['valuationDate'])).days
        if days % 365:
            raise RuntimeError('GF-M32: computed annual-rate execution without whole 365-day years')
        g = F(1_000_000 + int(target['valuePpm']), 1_000_000) ** (days // 365)
    return v, q, r, g


def gf_m32(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {'reference-two-round-dilution', 'annual-rate-target'})
    reference, annual = base['reference-two-round-dilution'], base['annual-rate-target']
    points, at = [], {}

    def point(key, data):
        at[key] = run(data)
        points.append((data, at[key]))
    for name, rounds in grid['dilutionRounds'].items():
        point(('rounds', name), mutated(reference, lambda d: d.update(dilutionRounds=copy.deepcopy(rounds))))
    for multiple in grid['exitMultiplePpm']:
        point(('multiple', multiple), mutated(reference, lambda d: d.update(exitMultiplePpm=multiple)))
    for exit_date in grid['holdingPeriodExitDates']:
        point(('annual', exit_date), mutated(annual, lambda d: d.update(exitDate=exit_date)))
        point(('moic', exit_date), mutated(reference, lambda d: d.update(exitDate=exit_date)))

    pre_plus = algebra = ownership = F(0)
    status_violations = flagged = 0
    done = [(d, o) for d, o in executions(spec, observed, points) if ok(o)]
    valued = 0
    for data, out in done:
        v, q, r, g = vc_terms(data)
        investment = int(data['investmentMinor'])
        algebra = max(algebra, abs(rational(out['exitEnterpriseValueExactMinor']) - v), abs(rational(out['exitEquityValueExactMinor']) - q))
        ownership = max(ownership, abs(rational(out['targetMoic']) - g), abs(rational(out['retention']) - r))
        undefined = q == 0 or r == 0
        if out['computationStatus'] == 'undefined':
            status_violations += (not undefined or out['reason'] != ('no_exit_equity' if q == 0 else 'full_future_dilution')
                                  or any(out[k] is not None for k in ('impliedPreMoneyMinor', 'impliedPostMoneyMinor', 'requiredCurrentOwnership')))
            flagged += 1
            continue
        if out['computationStatus'] != 'computed':
            status_violations += 1
            continue
        valued += 1
        post, pre = rational(out['impliedPostMoneyExactMinor']), rational(out['impliedPreMoneyExactMinor'])
        current, at_exit = rational(out['requiredCurrentOwnership']), rational(out['requiredExitOwnership'])
        pre_plus = max(pre_plus, abs(int(out['impliedPreMoneyMinor']) + investment - int(out['impliedPostMoneyMinor'])),
                       abs(pre + investment - post), abs(int(out['impliedPostMoneyMinor']) - half_even(post)))
        algebra = max(algebra, abs(post - q * r / g) if not undefined else abs(post), abs(q * at_exit - investment * g))
        ownership = max(ownership, abs(current - F(investment) / post), abs(at_exit - current * r))
        feasible = F(investment) / post <= 1
        status_violations += undefined or out['feasibility'] != ('feasible' if feasible else 'infeasible_ownership_above_one')
        flagged += out['feasibility'] == 'infeasible_ownership_above_one'
    post_of = lambda key: rational(at[key]['impliedPostMoneyExactMinor'])
    return [
        metric('pre-plus-investment-residual-max', pre_plus, 'USD minor units', valued),
        metric('valuation-algebra-residual-max', algebra, 'USD minor units', len(done)),
        metric('ownership-reconciliation-residual-max', ownership, 'ratio', len(done)),
        metric('status-classification-violation-count', status_violations, 'executions', len(done)),
        metric('multiple-sensitivity', post_of(('multiple', 12_000_000)) - post_of(('multiple', 8_000_000)), 'USD minor units'),
        metric('dilution-sensitivity', post_of(('rounds', 'none')) - post_of(('rounds', 'threeRounds')), 'USD minor units'),
        metric('holding-period-sensitivity', post_of(('annual', '2032-12-30')) - post_of(('annual', '2028-12-31')), 'USD minor units'),
        metric('required-exit-ownership-reference', rational(observed['reference-two-round-dilution']['requiredExitOwnership']), 'ratio'),
        metric('undefined-or-infeasible-count', flagged, 'executions'),
    ]


# --- GF-M38 runway -------------------------------------------------------------------------

def runway_expected_flows(data):
    """Recomputed net cash change per month and pending receipts, from the inputs only."""
    cash = data['cash']
    start, horizon = day(cash['startDate']), int(cash['horizonMonths'])
    end = add_months(start, horizon)
    bounds = [add_months(start, i) for i in range(horizon + 1)]
    month_of = lambda d: next(i for i in range(horizon) if bounds[i] <= d < bounds[i + 1])
    net = [0] * horizon
    pending = 0
    receipt = int(cash['monthlyReceiptsMinor'])
    for i in range(horizon):
        last_day = bounds[i + 1] - timedelta(days=1)
        net[i] -= int(cash['monthlyPaymentsMinor'])
        posted = last_day + timedelta(days=int(cash['collectionDelayDays']))
        if posted < end:
            net[month_of(posted)] += receipt
        else:
            pending += receipt
        if i + 1 < horizon:
            receipt = half_even(receipt * (1_000_000 + int(cash['growthPpm'])), 1_000_000)
    for event in list(data['funding']) + list(cash['events']):
        net[month_of(day(event['date']))] += int(event['amountMinor'])
    for i, cost in enumerate(hiring_by_month(data['hires'], start, horizon)):
        net[i] -= cost
    return net, pending


def gf_m38(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    reference = cases_of(spec, {'reference-hires-and-seed'})['reference-hires-and-seed']
    points, growth = [], {}
    for value in grid['growthPpm']:
        data = mutated(reference, lambda d: d['cash'].update(growthPpm=value))
        growth[value] = run(data)
        points.append((data, growth[value]))
    for value in grid['collectionDelayDays']:
        data = mutated(reference, lambda d: d['cash'].update(collectionDelayDays=value))
        points.append((data, run(data)))
    zero_burn = grid['zeroBurn']
    data = mutated(reference, lambda d: (d['cash'].update(monthlyPaymentsMinor=zero_burn['monthlyPaymentsMinor']), d.update(hires=copy.deepcopy(zero_burn['hires']))))
    points.append((data, run(data)))

    continuity = conservation = hiring = F(0)
    crossing_violations = months = 0
    done = [(d, o) for d, o in executions(spec, observed, points) if ok(o)]
    for data, out in done:
        projection, cash = out['projection'], data['cash']
        opening = int(cash['openingCashMinor'])
        series, periods = projection['points'], projection['periods']
        continuity = max(continuity, points_continuity(series, opening), abs(int(series[0]['openingMinor']) - opening),
                         abs(int(periods[0]['openingMinor']) - opening), abs(int(series[-1]['closingMinor']) - int(periods[-1]['closingMinor'])))
        previous = None
        for p in periods:
            o, c = int(p['openingMinor']), int(p['closingMinor'])
            continuity = max(continuity, abs(o + int(p['inflowsMinor']) - int(p['outflowsMinor']) - c))
            if previous is not None:
                continuity = max(continuity, abs(o - previous))
            previous = c
        net, pending = runway_expected_flows(data)
        months += len(periods)
        conservation = max(conservation, abs(int(projection['pendingReceiptsMinor']) - pending),
                           *(abs(int(p['closingMinor']) - int(p['openingMinor']) - x) for p, x in zip(periods, net)))
        expected_hiring = hiring_by_month(data['hires'], day(cash['startDate']), int(cash['horizonMonths']))
        hiring = max(hiring, *(abs(int(a) - b) for a, b in zip(out['hiringCostByPeriodMinor'], expected_hiring)))
        threshold = int(cash['thresholdMinor'])
        crossing_violations += crossing_differs(projection['thresholdCrossing'], first_crossing(series, lambda n: n < threshold))
        crossing_violations += crossing_differs(projection['zeroCashCrossing'], first_crossing(series, lambda n: n <= 0))
        burn = int(cash['monthlyPaymentsMinor']) - int(cash['monthlyReceiptsMinor'])
        runway = projection['staticRunway']
        if burn > 0:
            crossing_violations += (runway['status'] != 'finite' or int(runway['numerator']) != opening or int(runway['denominator']) != burn)
        else:
            crossing_violations += runway['status'] != 'unbounded'
    ref = observed['reference-hires-and-seed']['projection']
    return [
        metric('balance-continuity-residual-max', continuity, 'USD minor units', len(done)),
        metric('cash-conservation-residual-max', conservation, 'USD minor units', months),
        metric('hiring-proration-residual-max', hiring, 'USD minor units', months),
        metric('crossing-logic-violation-count', crossing_violations, 'crossings', 2 * len(done)),
        metric('static-runway-reference', F(int(ref['staticRunway']['numerator']), int(ref['staticRunway']['denominator'])), 'months'),
        metric('forecast-horizon-days', (day(ref['endExclusive']) - day(ref['startDate'])).days, 'calendar days'),
        metric('threshold-crossing-count', sum(o['projection']['thresholdCrossing']['status'] == 'observed' for _, o in done), 'executions'),
        metric('zero-cash-crossing-count', sum(o['projection']['zeroCashCrossing']['status'] == 'observed' for _, o in done), 'executions'),
        metric('stale-input-age-max', max(int(o['dataFreshness']['ageDays']) for _, o in done), 'calendar days'),
        metric('growth-sensitivity', int(growth[100_000]['projection']['periods'][-1]['closingMinor'])
               - int(growth[-100_000]['projection']['periods'][-1]['closingMinor']), 'USD minor units'),
    ]


# --- GF-M46 real-estate underwriting --------------------------------------------------------

def gf_m46(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    reference = cases_of(spec, {'reference-levered-two-year-hold'})['reference-levered-two-year-hold']
    points, at = [], {}

    def point(key, data):
        at[key] = run(data)
        points.append((data, at[key]))

    def each_line(field, value):
        def change(d):
            for period in d['periods']:
                for line in period['rentRoll']:
                    line[field] = value
        return change
    for value in grid['occupancyPpm']:
        point(('occupancy', value), mutated(reference, each_line('occupancyPpm', value)))
    for value in grid['concessionsMinor']:
        point(('concessions', value), mutated(reference, each_line('concessionsMinor', value)))
    for ppm in grid['expenseInflationPpm']:
        inflated = F(100 * (1_000_000 + ppm), 1_000_000)
        if inflated.denominator != 1:
            raise RuntimeError('GF-M46: declared expense inflation is not a whole minor amount')
        point(('inflation', ppm), mutated(reference, lambda d: d['periods'][1].update(propertyOperatingExpensesMinor=str(inflated.numerator))))
    for draw in grid['loanDrawMinor']:
        def lever(d):
            d['facilities'][0]['commitmentMinor'] = str(draw)
            d['periods'][0]['debtActions'][0]['drawMinor'] = str(draw)
            d['equityContributionMinor'] = str(1000 - draw)
        point(('leverage', draw), mutated(reference, lever))
    refinancing = grid['refinancing']

    def refinance(d):
        d['facilities'].append(copy.deepcopy(refinancing['addedFacility']))
        d['periods'][0]['debtActions'] += copy.deepcopy(refinancing['year1Actions'])
        d['periods'][1]['debtActions'] = copy.deepcopy(refinancing['year2Actions'])
    point(('refinancing',), mutated(reference, refinance))

    rent = noi_residual = cash = exit_residual = F(0)
    periods_seen = exits = 0
    done = [(d, o) for d, o in executions(spec, observed, points) if ok(o)]
    reference_noi = [int(p['noiMinor']) for p in observed['reference-levered-two-year-hold']['periods']]
    financing_only = {id(at[key]) for key in at if key[0] in ('leverage', 'refinancing')}
    for data, out in done:
        equity = int(data['equityContributionMinor'])
        acquisition = int(data['purchasePriceMinor']) + int(data['acquisitionCostsMinor']) + int(data['initialCapexMinor'])
        opening = equity - acquisition
        distributions = operating = 0
        for t, (p, inp) in enumerate(zip(out['periods'], data['periods'])):
            periods_seen += 1
            gross = sum(int(line['annualRentMinor']) for line in inp['rentRoll'])
            occupied = sum(half_even(int(line['annualRentMinor']) * int(line['occupancyPpm']), 1_000_000) for line in inp['rentRoll'])
            concessions = sum(int(line['concessionsMinor']) for line in inp['rentRoll'])
            rent = max(rent, abs(int(p['grossPotentialRentMinor']) - gross), abs(int(p['occupiedGrossRentMinor']) - occupied),
                       abs(int(p['concessionsMinor']) - concessions),
                       abs(int(p['effectiveRentMinor']) - (int(p['occupiedGrossRentMinor']) - int(p['concessionsMinor']))))
            noi = int(p['noiMinor'])
            noi_residual = max(noi_residual, abs(noi - (occupied - concessions + int(inp['otherIncomeMinor']) - int(inp['propertyOperatingExpensesMinor']))))
            if id(out) in financing_only:
                noi_residual = max(noi_residual, abs(noi - reference_noi[t]))
            debt, capex = p['debt'], int(inp['capexMinor'])
            distribution, closing = int(p['investorDistributionMinor']), int(p['closingCashMinor'])
            cash = max(cash, abs(opening + noi - capex + int(debt['drawsMinor']) - int(debt['cashPaidMinor']) - distribution - closing),
                       abs(int(debt['openingCashMinor']) - opening))
            opening = closing
            distributions += distribution
            operating += noi - capex
        last = out['periods'][-1]['debt']['facilities']
        tail = sum(int(f['closingPrincipalMinor']) + int(f['unpaidInterestMinor']) + int(f['unpaidFeesMinor']) for f in last)
        exit_residual = max(exit_residual, abs(int(out['outstandingDebtAndArrearsBeforeExitMinor']) - tail))
        if out.get('exit') is None:
            continue
        exit_equity = int(out['exit']['equityExitAfterPayoffRequirementMinor'])
        cash = max(cash, abs(sum(int(c['amountMinor']) for c in out['investorCashFlows']) - (-equity + distributions + exit_equity)),
                   abs(sum(int(c['amountMinor']) for c in out['propertyCashFlows']) - (-acquisition + operating + int(out['exit']['netSaleMinor']))))
        caps = [data['exitCapRatePpm'], *data['exitCapScenariosPpm']]
        entries = [out['exit'], *out['exitSensitivities']]
        if len(caps) != len(entries):
            exit_residual = max(exit_residual, F(abs(len(caps) - len(entries))))
        for cap, entry in zip(caps, entries):
            exits += 1
            gross, selling, net = int(entry['grossSaleMinor']), int(entry['sellingCostsMinor']), int(entry['netSaleMinor'])
            value = int(entry['equityExitAfterPayoffRequirementMinor'])
            exit_residual = max(exit_residual, abs(gross - half_even(int(data['exitNextYearNoiMinor']) * 1_000_000, int(cap))),
                                abs(selling - (half_even(gross * int(data['sellingCostPpm']), 1_000_000) + int(data['exitFixedCostMinor']))),
                                abs(net - (gross - selling)), abs(value - (opening + net - tail)),
                                abs(int(entry['exitFundingGapMinor']) - max(0, -value)))
    by_cap = {e['exitCapRatePpm']: int(e['equityExitAfterPayoffRequirementMinor']) for e in observed['reference-levered-two-year-hold']['exitSensitivities']}
    coc = lambda out: ratio_value(out['periods'][0]['cashOnCash'])
    return [
        metric('rent-roll-reconciliation-residual-max', rent, 'USD minor units', periods_seen),
        metric('noi-definition-residual-max', noi_residual, 'USD minor units', periods_seen),
        metric('cash-flow-residual-max', cash, 'USD minor units', periods_seen),
        metric('exit-reconciliation-residual-max', exit_residual, 'USD minor units', exits),
        metric('investor-irr-reference', observed['reference-levered-two-year-hold']['investorIrr']['annualRate'], 'annual rate'),
        metric('exit-cap-sensitivity', by_cap[125_000] - by_cap[100_000], 'USD minor units'),
        metric('leverage-sensitivity', coc(at[('leverage', 800)]) - coc(at[('leverage', 400)]), 'ratio'),
        metric('vacancy-noi-sensitivity', int(at[('occupancy', 800_000)]['periods'][0]['noiMinor']) - reference_noi[0], 'USD minor units'),
        metric('unfunded-scenario-count', sum(o['computationStatus'] != 'funded_scenario' for _, o in done), 'executions'),
    ]


# --- GF-M47 lease vs buy ---------------------------------------------------------------------

def lease_buy_streams(data):
    n = len(data['periods'])
    terminate = data['terminationPeriodIndex']
    start, step = day(data['valuationDate']), int(data['periodDays'])
    dates = [(start + timedelta(days=i * step)).isoformat() for i in range(n + 1)]
    buy = [int(data['purchaseCostMinor'])] + [int(p['buyMaintenanceMinor']) for p in data['periods']]
    buy[n] -= int(data['purchaseResidualMinor'])
    lease = [int(data['leaseUpfrontMinor']) + int(data['leaseDepositMinor'])]
    for i, p in enumerate(data['periods'], 1):
        lease.append(int(p['leasePaymentMinor']) + int(p['leaseMaintenanceMinor']) + int(p['replacementServiceMinor'])
                     + (int(data['terminationFeeMinor']) if i == terminate else 0))
    lease[terminate if terminate is not None else n] -= int(data['leaseDepositRefundMinor'])
    return dates, lease, buy


def present(stream, factor):
    return sum((F(c) / factor ** i for i, c in enumerate(stream)), F(0))


def gf_m47(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    reference = cases_of(spec, {'reference-three-period-residual'})['reference-three-period-residual']
    points, at = [], {}

    def point(key, data):
        at[key] = run(data)
        points.append((data, at[key]))
    for rate in grid['discountRatePpmPerPeriod']:
        point(('rate', rate), mutated(reference, lambda d: d.update(discountRatePpmPerPeriod=rate)))
    for residual in grid['purchaseResidualMinor']:
        point(('residual', residual), mutated(reference, lambda d: d.update(purchaseResidualMinor=residual)))
    equal = grid['equivalentStreams']

    def equivalent(d):
        for key in ('leaseUpfrontMinor', 'leaseDepositMinor', 'leaseDepositRefundMinor', 'purchaseResidualMinor'):
            d[key] = equal[key]
        for period in d['periods']:
            period['leasePaymentMinor'] = period['buyMaintenanceMinor']
    point(('equivalent',), mutated(reference, equivalent))

    mismatches = flows = decisions = 0
    pv_residual = break_even = F(0)
    done = [(d, o) for d, o in executions(spec, observed, points) if ok(o)]
    reference_scenarios = {s['residualMinor']: rational(s['buyPresentCostExactMinor']) for s in observed['reference-three-period-residual']['residualSensitivities']}
    for data, out in done:
        dates, lease, buy = lease_buy_streams(data)
        n = len(data['periods'])
        reported = out['cashFlows']
        mismatches += len(reported) != n + 1
        for row, d, l, b in zip(reported, dates, lease, buy):
            flows += 1
            mismatches += row['date'] != d or int(row['leaseCostMinor']) != l or int(row['buyCostMinor']) != b
        factor = F(1_000_000 + int(data['discountRatePpmPerPeriod']), 1_000_000)
        lease_pv, buy_pv = present(lease, factor), present(buy, factor)
        pv_residual = max(pv_residual, abs(rational(out['leasePresentCostExactMinor']) - lease_pv),
                          abs(rational(out['buyPresentCostExactMinor']) - buy_pv),
                          abs(rational(out['leaseMinusBuyExactMinor']) - (lease_pv - buy_pv)),
                          abs(int(out['leasePresentCostMinor']) - half_even(lease_pv)),
                          abs(int(out['buyPresentCostMinor']) - half_even(buy_pv)))
        residual, horizon = int(data['purchaseResidualMinor']), factor ** n
        target = rational(out['breakEvenTerminalResidualExactMinor'])
        break_even = max(break_even, abs(buy_pv + F(residual) / horizon - target / horizon - lease_pv))
        for scenario in out['residualSensitivities']:
            scenario_buy = buy_pv + F(residual - int(scenario['residualMinor'])) / horizon
            break_even = max(break_even, abs(rational(scenario['buyPresentCostExactMinor']) - scenario_buy),
                             abs(rational(scenario['leaseMinusBuyExactMinor']) - (lease_pv - scenario_buy)))
        difference = lease_pv - buy_pv
        label = 'buy' if difference > 0 else 'lease' if difference < 0 else 'equal'
        decisions += (out['lowerPresentCost'] != label or out['tax'].get('status') != 'excluded_by_explicit_pre_tax_policy'
                      or out['accounting'].get('status') != 'unavailable')
    for residual in grid['purchaseResidualMinor']:
        break_even = max(break_even, abs(rational(at[('residual', residual)]['buyPresentCostExactMinor']) - reference_scenarios[residual]))
    ref = observed['reference-three-period-residual']
    spread = [rational(ref['leaseMinusBuyExactMinor'])] + [rational(s['leaseMinusBuyExactMinor']) for s in ref['residualSensitivities']]
    return [
        metric('cash-flow-construction-mismatch-count', mismatches, 'cash flows', flows),
        metric('present-cost-residual-max', pv_residual, 'USD minor units', len(done)),
        metric('break-even-residual-max', break_even, 'USD minor units', len(done)),
        metric('decision-and-tax-boundary-violation-count', decisions, 'executions', len(done)),
        metric('present-cost-difference-reference', rational(ref['leaseMinusBuyExactMinor']), 'USD minor units'),
        metric('break-even-residual-reference', rational(ref['breakEvenTerminalResidualExactMinor']), 'USD minor units'),
        metric('discount-rate-sensitivity', rational(at[('rate', 150_000)]['leaseMinusBuyExactMinor']) - rational(at[('rate', 50_000)]['leaseMinusBuyExactMinor']), 'USD minor units'),
        metric('residual-sensitivity-range', max(spread) - min(spread), 'USD minor units'),
    ]


# --- GF-M48 debt schedule --------------------------------------------------------------------

def year_fraction(start, end, convention):
    if convention == 'ACT/360':
        return F((end - start).days, 360)
    if convention == 'ACT/365F':
        return F((end - start).days, 365)
    if convention != 'ACT/ACT_ISDA':
        raise RuntimeError(f'GF-M48: unexpected day count {convention}')
    total, cursor = F(0), start
    while cursor < end:
        boundary = min(end, date(cursor.year + 1, 1, 1))
        total += F((boundary - cursor).days, 366 if calendar.isleap(cursor.year) else 365)
        cursor = boundary
    return total


def expected_interest(principal, start, end, facility):
    path = [(day(q['effectiveDate']), int(q['referenceRatePpm'])) for q in facility['ratePath']]
    current = [rate for when, rate in path if when <= start][-1]
    boundaries = [(when, rate) for when, rate in path if start < when < end] + [(end, current)]
    cursor, accrued = start, F(0)
    for boundary, following in boundaries:
        effective = max(current, int(facility['referenceFloorPpm'])) + int(facility['spreadPpm'])
        accrued += F(principal * effective, 1_000_000) * year_fraction(cursor, boundary, facility['dayCount'])
        cursor, current = boundary, following
    return half_even(accrued)


def gf_m48(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    reference = cases_of(spec, {'reference-two-facility-waterfall'})['reference-two-facility-waterfall']
    points, at = [], {}

    def point(key, data):
        at[key] = run(data)
        points.append((data, at[key]))

    def facility(d, identity):
        return next(f for f in d['facilities'] if f['id'] == identity)

    def action(period, identity):
        return next(a for a in period['actions'] if a['facilityId'] == identity)
    for convention in grid['dayCount']:
        point(('dayCount', convention), mutated(reference, lambda d: [f.update(dayCount=convention) for f in d['facilities']]))
    boundary = grid['yearBoundaryPeriod']

    def year_boundary(d):
        d['periods'][0].update(startDate=boundary['startDate'], endExclusive=boundary['endExclusive'])
        for f in d['facilities']:
            f['dayCount'] = boundary['dayCount']
    point(('yearBoundary',), mutated(reference, year_boundary))
    negative = grid['negativeReference']
    for floor in negative['revolverReferenceFloorPpm']:
        def floored(d):
            revolver = facility(d, 'revolver')
            revolver['ratePath'] = [{'effectiveDate': '2020-01-01', 'referenceRatePpm': negative['revolverReferenceRatePpm']}]
            revolver['referenceFloorPpm'] = floor
        point(('floor', floor), mutated(reference, floored))
    for draw in grid['revolverDrawMinor']:
        point(('draw', draw), mutated(reference, lambda d: action(d['periods'][0], 'revolver').update(drawMinor=draw)))
    for sweep in grid['sweepPpm']:
        point(('sweep', sweep), mutated(reference, lambda d: d.update(sweepPpm=sweep)))
    point(('secondPeriod',), mutated(reference, lambda d: d['periods'].append(copy.deepcopy(grid['secondPeriod']))))

    principal_residual = cash_residual = accrual = F(0)
    commitment_violations = order_violations = facility_periods = periods_seen = 0
    done = [(d, o) for d, o in executions(spec, observed, points) if ok(o)]
    for data, out in done:
        terms = {f['id']: f for f in data['facilities']}
        prior = {f['id']: {'principal': int(f['openingPrincipalMinor']), 'interest': int(f['openingUnpaidInterestMinor']),
                           'fees': int(f['openingUnpaidFeesMinor'])} for f in data['facilities']}
        prev_cash = int(data['openingCashMinor'])
        reserve, sweep = int(data['reserveCashMinor']), int(data['sweepPpm'])
        for p, inp in zip(out['periods'], data['periods']):
            periods_seen += 1
            start, end = day(inp['startDate']), day(inp['endExclusive'])
            rows = sorted(p['facilities'], key=lambda r: int(terms[r['facilityId']]['priority']))
            requested = {a['facilityId']: a for a in inp['actions']}
            draws = sum(int(r['drawMinor']) for r in rows)
            paid_keys = ('feesPaidMinor', 'interestPaidMinor', 'mandatoryPrincipalPaidMinor', 'sweepPrincipalPaidMinor')
            paid = sum(int(r[k]) for r in rows for k in paid_keys)
            unpaid = sum(int(r[due]) - int(r[got]) for r in rows for due, got in
                         (('feesDueMinor', 'feesPaidMinor'), ('interestDueMinor', 'interestPaidMinor'), ('mandatoryPrincipalDueMinor', 'mandatoryPrincipalPaidMinor')))
            opening_cash, closing_cash, operating = int(p['openingCashMinor']), int(p['closingCashMinor']), int(inp['operatingCashFlowMinor'])
            cash_residual = max(cash_residual, abs(opening_cash + operating + draws - paid - closing_cash), abs(opening_cash - prev_cash),
                                abs(int(p['operatingCashFlowMinor']) - operating), abs(int(p['drawsMinor']) - draws), abs(int(p['cashPaidMinor']) - paid),
                                abs(int(p['fundingShortfallMinor']) - (unpaid + max(0, reserve - closing_cash))))
            prev_cash = closing_cash
            buckets = {}
            for r in rows:
                buckets[r['maturityDate']] = buckets.get(r['maturityDate'], 0) + int(r['closingPrincipalMinor'])
            reported_buckets = {k: int(v) for k, v in p['remainingMaturityConcentrationMinor'].items()}
            for key in set(buckets) | set(reported_buckets):
                principal_residual = max(principal_residual, abs(reported_buckets.get(key, 0) - buckets.get(key, 0)))
            available = opening_cash + operating + draws
            for r in rows:
                facility_periods += 1
                f, state, ask = terms[r['facilityId']], prior[r['facilityId']], requested[r['facilityId']]
                maturity, commitment = day(f['maturityDate']), int(f['commitmentMinor'])
                opening, draw, closing = int(r['openingPrincipalMinor']), int(r['drawMinor']), int(r['closingPrincipalMinor'])
                before = int(r['principalBeforePaymentMinor'])
                principal_residual = max(principal_residual,
                                         abs(opening + draw - int(r['mandatoryPrincipalPaidMinor']) - int(r['sweepPrincipalPaidMinor']) - closing),
                                         abs(opening - state['principal']), abs(before - (opening + draw)),
                                         abs(int(r['unpaidInterestMinor']) - (int(r['interestDueMinor']) - int(r['interestPaidMinor']))),
                                         abs(int(r['unpaidFeesMinor']) - (int(r['feesDueMinor']) - int(r['feesPaidMinor']))))
                basis = opening + draw
                undrawn = commitment - basis if maturity > start else 0
                raw_fee = F(undrawn * int(f['undrawnFeePpm']), 1_000_000) * year_fraction(start, end, f['dayCount'])
                accrual = max(accrual, abs(int(r['accruedInterestMinor']) - expected_interest(basis, start, end, f)),
                              abs(int(r['accruedFeesMinor']) - (half_even(raw_fee) + int(ask['fixedFeeMinor']))),
                              abs(int(r['interestDueMinor']) - (state['interest'] + int(r['accruedInterestMinor']))),
                              abs(int(r['feesDueMinor']) - (state['fees'] + int(r['accruedFeesMinor']))))
                requested_draw = int(ask['drawMinor'])
                capacity = max(0, commitment - opening) if maturity > start else 0
                expected_capacity = commitment - closing if maturity > end else 0
                commitment_violations += (before > commitment or draw != min(requested_draw, capacity)
                                          or int(r['deniedDrawMinor']) != requested_draw - draw or closing < 0
                                          or int(r['undrawnCapacityMinor']) != expected_capacity)
                prior[r['facilityId']] = {'principal': closing, 'interest': int(r['unpaidInterestMinor']), 'fees': int(r['unpaidFeesMinor'])}
            # Waterfall recomputed: fees, interest, mandatory principal by priority, then the sweep.
            expected_paid = {}
            for r in rows:
                f = terms[r['facilityId']]
                before = int(r['principalBeforePaymentMinor'])
                mandatory = before if day(f['maturityDate']) == end else min(int(requested[r['facilityId']]['scheduledPrincipalMinor']), before)
                row = {}
                for key, due in (('feesPaidMinor', int(r['feesDueMinor'])), ('interestPaidMinor', int(r['interestDueMinor'])),
                                 ('mandatoryPrincipalPaidMinor', mandatory)):
                    row[key] = min(due, max(0, available))
                    available -= row[key]
                expected_paid[r['facilityId']] = row
            budget = half_even(max(0, available - reserve) * sweep, 1_000_000)
            for r in rows:
                f, row = terms[r['facilityId']], expected_paid[r['facilityId']]
                remaining = int(r['principalBeforePaymentMinor']) - row['mandatoryPrincipalPaidMinor']
                row['sweepPrincipalPaidMinor'] = min(remaining, budget) if f['prepayAllowed'] else 0
                budget -= row['sweepPrincipalPaidMinor']
                order_violations += any(int(r[k]) != v for k, v in row.items())
    ref = observed['reference-two-facility-waterfall']['periods'][0]
    senior = lambda out: next(r for r in out['periods'][0]['facilities'] if r['facilityId'] == 'senior')
    revolver = lambda out: next(r for r in out['periods'][0]['facilities'] if r['facilityId'] == 'revolver')
    cost = senior(observed['reference-two-facility-waterfall'])['annualizedAccrualCost']
    buckets = [int(v) for v in ref['remainingMaturityConcentrationMinor'].values()]
    return [
        metric('principal-roll-forward-residual-max', principal_residual, 'USD minor units', facility_periods),
        metric('cash-roll-forward-residual-max', cash_residual, 'USD minor units', periods_seen),
        metric('accrual-residual-max', accrual, 'USD minor units', facility_periods),
        metric('commitment-limit-violation-count', commitment_violations, 'facility periods', facility_periods),
        metric('repayment-order-violation-count', order_violations, 'facility periods', facility_periods),
        metric('effective-financing-cost-senior', F(int(cost['numerator']), int(cost['denominator'])), 'ratio'),
        metric('maturity-concentration-max-share', F(max(buckets), sum(buckets)), 'ratio'),
        metric('sweep-allocation-total', sum(int(r['sweepPrincipalPaidMinor']) for r in ref['facilities']), 'USD minor units'),
        metric('funding-shortfall-max', max(int(p['fundingShortfallMinor']) for _, o in done for p in o['periods']), 'USD minor units'),
        metric('capacity-exhaustion-denied-draw', int(revolver(at[('draw', '70000')])['deniedDrawMinor']), 'USD minor units'),
        metric('day-count-interest-sensitivity', int(senior(at[('dayCount', 'ACT/365F')])['accruedInterestMinor'])
               - int(senior(observed['reference-two-facility-waterfall'])['accruedInterestMinor']), 'USD minor units'),
    ]


# --- GF-M49 working-capital forecast ----------------------------------------------------------

RATIO_FLOWS = (('dso', 'creditSalesMinor', 'receivablesMinor'), ('dio', 'costOfSalesMinor', 'inventoryMinor'),
               ('dpo', 'creditPurchasesMinor', 'payablesMinor'))


def gf_m49(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    reference = cases_of(spec, {'reference-q1-three-month-chain'})['reference-q1-three-month-chain']
    points, at = [], {}

    def point(key, data):
        at[key] = run(data)
        points.append((data, at[key]))
    for scale in grid['creditSalesScalePpm']:
        def grow(d):
            for period in d['periods']:
                period['creditSalesMinor'] = str(int(period['creditSalesMinor']) * scale // 1_000_000)
        point(('growth', scale), mutated(reference, grow))
    for field, shift in grid['januaryToFebruaryShiftMinor'].items():
        def delay(d):
            d['periods'][0][field] = str(int(d['periods'][0][field]) - int(shift))
            d['periods'][1][field] = str(int(d['periods'][1][field]) + int(shift))
        point(('shift', field), mutated(reference, delay))
    rebase = grid['leapYearRebase']

    def leap(d):
        old, new = f"{rebase['fromYear']}-", f"{rebase['toYear']}-"
        for period in d['periods']:
            for key in ('startDate', 'endExclusive'):
                if period[key].startswith(old):
                    period[key] = new + period[key][len(old):]
    point(('leap',), mutated(reference, leap))
    for name, fields in grid['zeroDenominatorFebruary'].items():
        point(('zero', name), mutated(reference, lambda d: d['periods'][1].update(fields)))

    balances = cash = conversion = F(0)
    ratio_violations = undefined_count = ratios_seen = periods_seen = 0
    done = [(d, o) for d, o in executions(spec, observed, points) if ok(o)]
    for data, out in done:
        opening = {k: int(v) for k, v in data['opening'].items()}
        for p, inp in zip(out['periods'], data['periods']):
            periods_seen += 1
            v = {k: int(inp[k]) for k in inp if k.endswith('Minor')}
            closing = {k: int(x) for k, x in p['closing'].items()}
            balances = max(balances,
                           abs(closing['receivablesMinor'] - (opening['receivablesMinor'] + v['creditSalesMinor'] - v['collectionsMinor'] - v['receivableWriteoffsMinor'])),
                           abs(closing['inventoryMinor'] - (opening['inventoryMinor'] + v['inventoryPurchasesMinor'] - v['costOfSalesMinor'] - v['inventoryWritedownsMinor'])),
                           abs(closing['payablesMinor'] - (opening['payablesMinor'] + v['creditPurchasesMinor'] - v['supplierPaymentsMinor'])))
            wc_open = opening['receivablesMinor'] + opening['inventoryMinor'] - opening['payablesMinor']
            wc_close = closing['receivablesMinor'] + closing['inventoryMinor'] - closing['payablesMinor']
            balances = max(balances, abs(int(p['closingWorkingCapitalMinor']) - wc_close), abs(int(p['openingWorkingCapitalMinor']) - wc_open),
                           abs(int(p['changeWorkingCapitalMinor']) - (int(p['closingWorkingCapitalMinor']) - int(p['openingWorkingCapitalMinor']))))
            income = v['creditSalesMinor'] - v['costOfSalesMinor'] - v['receivableWriteoffsMinor'] - v['inventoryWritedownsMinor']
            generated = int(p['cashGeneratedMinor'])
            cash = max(cash, abs(generated - (v['collectionsMinor'] - v['supplierPaymentsMinor'] - (v['inventoryPurchasesMinor'] - v['creditPurchasesMinor']))),
                       abs(generated - (income - int(p['changeWorkingCapitalMinor']))))
            days = (day(inp['endExclusive']) - day(inp['startDate'])).days
            conversion = max(conversion, F(abs(int(p['periodDays']) - days)))
            ratios = p['ratios']
            finite = {}
            for name, flow, balance in RATIO_FLOWS:
                entry = ratios[name]
                ratios_seen += 1
                undefined_count += entry['status'] == 'undefined'
                if v[flow] == 0:
                    ratio_violations += (entry['status'] != 'undefined' or entry.get('reason') != 'zero_denominator'
                                         or entry['numerator'] is not None or entry['denominator'] is not None)
                    continue
                if entry['status'] != 'finite':
                    ratio_violations += 1
                    continue
                finite[name] = ratio_value(entry)
                conversion = max(conversion, abs(finite[name] - F((opening[balance] + closing[balance]) * days, 2 * v[flow])))
            cycle = ratios['cashConversionCycle']
            ratios_seen += 1
            undefined_count += cycle['status'] == 'undefined'
            if len(finite) == 3:
                if cycle['status'] != 'finite':
                    ratio_violations += 1
                else:
                    conversion = max(conversion, abs(ratio_value(cycle) - (finite['dso'] + finite['dio'] - finite['dpo'])))
            else:
                ratio_violations += cycle['status'] != 'undefined'
            opening = closing
        balances = max(balances, *(abs(int(out['closing'][k]) - opening[k]) for k in opening))
    working_capital = lambda out: sum(int(out['closing'][k]) for k in ('receivablesMinor', 'inventoryMinor')) - int(out['closing']['payablesMinor'])
    peak_gap = lambda out: max(int(p['fundingGapLevelMinor']) for p in out['periods'])
    ref = observed['reference-q1-three-month-chain']
    return [
        metric('balance-roll-forward-residual-max', balances, 'USD minor units', periods_seen),
        metric('cash-reconciliation-residual-max', cash, 'USD minor units', periods_seen),
        metric('period-length-conversion-residual-max', conversion, 'days', periods_seen),
        metric('undefined-ratio-violation-count', ratio_violations, 'ratios', ratios_seen),
        metric('growth-shock-sensitivity', working_capital(at[('growth', 1_100_000)]) - working_capital(at[('growth', 900_000)]), 'USD minor units'),
        metric('collection-delay-sensitivity', peak_gap(at[('shift', 'collectionsMinor')]) - peak_gap(ref), 'USD minor units'),
        metric('payment-delay-sensitivity', peak_gap(at[('shift', 'supplierPaymentsMinor')]) - peak_gap(ref), 'USD minor units'),
        metric('leap-february-dso-difference', ratio_value(at[('leap',)]['periods'][1]['ratios']['dso']) - ratio_value(ref['periods'][1]['ratios']['dso']), 'days'),
        metric('undefined-ratio-count', undefined_count, 'ratios'),
    ]


MEASURES = {'GF-M31': gf_m31, 'GF-M32': gf_m32, 'GF-M38': gf_m38, 'GF-M46': gf_m46, 'GF-M47': gf_m47, 'GF-M48': gf_m48, 'GF-M49': gf_m49}
