"""Session 03 GF-M experiment measurements: project group (GF-M42..GF-M45).

Each function executes the registered population (every frozen study case plus the declared
perturbation grid) and measures the registered metrics. Invariants are recomputed here from the
supplied inputs and the returned outputs with integers and exact Fractions; they never read the
engine's own residual fields (cashResidualMinor, principalResidualMinor, unitResidual,
collectionResidualMinor) or its check summaries.
"""
import copy
from datetime import date

from gfm_s03_common import F, cases_of, computed, metric, rational  # noqa: F401

PPM = 1_000_000
PAID = (('feesDueMinor', 'feesPaidMinor'), ('interestDueMinor', 'interestPaidMinor'),
        ('mandatoryPrincipalDueMinor', 'mandatoryPrincipalPaidMinor'))
OPERATING = ('revenueMinor', 'cashOperatingCostMinor', 'taxPaidMinor', 'workingCapitalIncreaseMinor', 'maintenanceCapexMinor')


def day(text):
    return date.fromisoformat(text)


def half_even(value):
    """Round an exact Fraction to the nearest integer, ties to even."""
    value = F(value)
    q, r = divmod(value.numerator, value.denominator)
    twice = 2 * r
    return q + int(twice > value.denominator or (twice == value.denominator and q % 2 != 0))


def finite_ratio(value):
    """Exact value of a {status, numerator, denominator} ratio, or None when it is not finite."""
    if not isinstance(value, dict) or value.get('status', 'finite') != 'finite' or value.get('numerator') is None:
        return None
    return rational(value)


def operating_cfads(period):
    return (int(period['revenueMinor']) - int(period['cashOperatingCostMinor']) - int(period['taxPaidMinor'])
            - int(period['workingCapitalIncreaseMinor']) - int(period['maintenanceCapexMinor']))


def paid_total(facility):
    return sum(int(facility[k]) for k in ('feesPaidMinor', 'interestPaidMinor', 'mandatoryPrincipalPaidMinor', 'sweepPrincipalPaidMinor'))


def unpaid_total(facilities):
    return sum(int(f[due]) - int(f[paid]) for f in facilities for due, paid in PAID)


def debt_rows(period):
    """Facility rows of a project-finance period (nested under debt) or of a debt-schedule period."""
    return period['debt']['facilities'] if 'debt' in period else period['facilities']


def period_cash_residual(opening, operating, period, distribution, closing):
    rows = debt_rows(period)
    return abs(opening + operating + sum(int(f['drawMinor']) for f in rows) - sum(paid_total(f) for f in rows) - distribution - closing)


def roll_forward_residual(periods, inputs, facilities, tail, tail_fields=('closingPrincipalMinor',)):
    """Principal roll-forward, period chaining, draw accounting, paid <= due and the debt tail.

    ``periods`` are output periods, ``inputs`` the matching input periods (with debtActions or actions),
    ``facilities`` the input facilities. Returns (max residual, facility periods covered).
    """
    worst, covered = 0, 0
    previous = {f['id']: int(f['openingPrincipalMinor']) for f in facilities}
    for period, source in zip(periods, inputs):
        actions = {a['facilityId']: a for a in source.get('debtActions', source.get('actions', []))}
        for row in debt_rows(period):
            covered += 1
            identity = row['facilityId']
            opening, draw, closing = int(row['openingPrincipalMinor']), int(row['drawMinor']), int(row['closingPrincipalMinor'])
            worst = max(worst,
                        abs(opening + draw - int(row['mandatoryPrincipalPaidMinor']) - int(row['sweepPrincipalPaidMinor']) - closing),
                        abs(opening - previous[identity]),
                        abs(draw + int(row['deniedDrawMinor']) - int(actions[identity]['drawMinor'])),
                        *(max(0, int(row[paid]) - int(row[due])) for due, paid in PAID))
            previous[identity] = closing
    if periods:
        last = sum(int(row[k]) for row in debt_rows(periods[-1]) for k in tail_fields)
        worst = max(worst, abs(int(tail) - last))
    return worst, covered


# --- shared project-finance kernel invariants ---------------------------------------------------

def pf_cash(config, out, cfads):
    """Cash-waterfall residual of a project_finance output against recomputed CFADS per input period."""
    worst, cash = 0, int(config['openingCashMinor'])
    for k, period in enumerate(out['periods']):
        source = config['periods'][k]
        operating = cfads[k] - int(source['constructionCapexMinor']) + int(source['equityContributionMinor'])
        closing = int(period['closingCashMinor'])
        worst = max(worst, period_cash_residual(cash, operating, period, int(period['sponsorDistributionMinor']), closing))
        cash = closing
    return worst


def pf_flows(config, out, cfads):
    """Project and sponsor cash-flow reconciliation by date over the output periods."""
    project, sponsor = {}, {}
    for k, period in enumerate(out['periods']):
        source = config['periods'][k]
        end, start = source['endExclusive'], source['startDate']
        project[end] = project.get(end, 0) + cfads[k] - int(source['constructionCapexMinor'])
        sponsor[start] = sponsor.get(start, 0) - int(source['equityContributionMinor'])
        sponsor[end] = sponsor.get(end, 0) + int(period['sponsorDistributionMinor'])
    worst = 0
    for flows, expected in ((out['projectCashFlows'], project), (out['sponsorCashFlows'], sponsor)):
        reported = {}
        for row in flows:
            reported[row['date']] = reported.get(row['date'], 0) + int(row['amountMinor'])
        for when in set(reported) | set(expected):
            worst = max(worst, abs(reported.get(when, 0) - expected.get(when, 0)))
    return worst


def pf_coverage(config, out, cfads):
    """Violations of the declared DSCR / LLCR / covenant definitions (GF-M42)."""
    violations = 0
    dscr_min, llcr_min = F(int(config['dscrMinimumPpm']), PPM), F(int(config['llcrMinimumPpm']), PPM)
    factor = 1 + F(int(config['loanDiscountRatePpmPerPeriod']), PPM)
    inputs = config['periods']
    breaches, operation_dscr = [], []
    for k, period in enumerate(out['periods']):
        source = inputs[k]
        rows = debt_rows(period)
        service = sum(int(f['interestDueMinor']) + int(f['mandatoryPrincipalDueMinor']) for f in rows)
        bad = int(period['debtServiceDueMinor']) != service
        dscr = F(cfads[k], service) if service else None
        reported = period['dscr']
        if dscr is None:
            bad |= reported.get('status') != 'undefined' or reported.get('numerator') is not None
        else:
            bad |= reported.get('status') != 'finite' or finite_ratio(reported) != dscr
        principal = sum(int(f['principalBeforePaymentMinor']) for f in rows)
        llcr, llcr_status = None, 'undefined'
        if principal:
            maturity = max(day(f['maturityDate']) for f in rows if int(f['principalBeforePaymentMinor']))
            window = [q for q in inputs[k:] if day(q['endExclusive']) <= maturity]
            if window and day(window[-1]['endExclusive']) == maturity:
                eligible = [cfads[k + j] if q['phase'] == 'operation' else 0 for j, q in enumerate(window)]
                llcr = sum(F(e) / factor ** (j + 1) for j, e in enumerate(eligible)) / principal
                llcr_status = 'finite'
            else:
                llcr_status = 'unavailable'
        reported = period['llcr']
        bad |= reported.get('status') != llcr_status or (llcr is not None and finite_ratio(reported) != llcr)
        if source['phase'] == 'construction':
            covenant = 'not_tested_construction'
        elif (dscr is not None and dscr < dscr_min) or (llcr is not None and llcr < llcr_min):
            covenant = 'breach'
        elif principal and llcr is None:
            covenant = 'unavailable'
        elif not principal and dscr is None:
            covenant = 'not_applicable_no_debt'
        else:
            covenant = 'compliant_with_declared_definitions'
        bad |= period['covenantStatus'] != covenant
        if covenant == 'breach':
            breaches.append(source['endExclusive'])
        if source['phase'] == 'operation' and dscr is not None:
            operation_dscr.append(dscr)
        violations += bool(bad)
    violations += out['breachDates'] != breaches
    expected_min = min(operation_dscr) if operation_dscr else None
    reported_min = rational(out['minimumOperationDscr']) if out['minimumOperationDscr'] is not None else None
    violations += reported_min != expected_min
    return violations


def pf_reserve(config, out):
    """Reserve, distribution, trap and funding-shortfall constraint violations (GF-M42)."""
    violations = 0
    target = int(config['reserveCashMinor'])
    for k, period in enumerate(out['periods']):
        source = config['periods'][k]
        cash, reserve = int(period['closingCashMinor']), int(period['closingReserveMinor'])
        distribution, shortfall = int(period['sponsorDistributionMinor']), int(period['fundingShortfallMinor'])
        trapped = period['covenantStatus'] in ('breach', 'unavailable', 'not_tested_construction') or shortfall > 0
        violations += bool(
            reserve < 0 or reserve > target or reserve != min(target, max(0, cash))
            or int(period['reserveShortfallMinor']) != target - reserve
            or distribution > int(source['permittedDistributionMinorMax'])
            or (distribution > 0 and cash < target)
            or (distribution > 0 and trapped)
            or shortfall != unpaid_total(debt_rows(period)) + max(0, target - (cash + distribution)))
    return violations


def min_operation_dscr(out):
    values = [finite_ratio(p['dscr']) for p in out['periods'] if p['phase'] == 'operation']
    values = [v for v in values if v is not None]
    return min(values) if values else None


def funding_total(periods):
    return sum(int(p['fundingShortfallMinor']) for p in periods)


# --- GF-M42 project finance -----------------------------------------------------------------------

def gf_m42_grid(base):
    points = []
    for scale in (800000, 900000, 1000000, 1100000):
        data = copy.deepcopy(base)
        for p in data['periods']:
            if p['phase'] == 'operation':
                p['revenueMinor'] = str(half_even(F(int(p['revenueMinor']) * scale, PPM)))
        points.append((('revenue', scale), data))
    data = copy.deepcopy(base)
    ops = [i for i, p in enumerate(data['periods']) if p['phase'] == 'operation']
    values = [{k: data['periods'][i][k] for k in OPERATING} for i in ops]
    for position, i in enumerate(ops):
        data['periods'][i].update(values[position - 1] if position >= 1 else {k: '0' for k in OPERATING})
    points.append((('delay', 1), data))
    data = copy.deepcopy(base)
    for p in data['periods']:
        for action in p['debtActions']:
            action.update(drawMinor='0', scheduledPrincipalMinor='0')
        if p['phase'] == 'construction':
            p['equityContributionMinor'] = '1110'
    points.append((('zero-service', None), data))
    return points


def gf_m42(protocol, spec, run, observed):
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    executions = [(case['id'], case['input'], observed[case['id']]) for case in spec['cases']]
    grid = {}
    for key, data in gf_m42_grid(inputs['reference-sculpted-two-year-loan']):
        out = run(data)
        grid[key] = out
        executions.append((key, data, out))
    paths = [(key, data, out) for key, data, out in executions if 'periods' in out]
    cfads_res = coverage = roll = cash = reserve = periods = facility_periods = 0
    undefined = 0
    for key, data, out in paths:
        cfads = [operating_cfads(p) for p in data['periods']]
        periods += len(out['periods'])
        cfads_res = max([cfads_res] + [abs(int(p['cfadsMinor']) - cfads[k]) for k, p in enumerate(out['periods'])])
        coverage += pf_coverage(data, out, cfads)
        worst, covered = roll_forward_residual(out['periods'], data['periods'], data['facilities'], out['debtTailMinor'])
        roll, facility_periods = max(roll, worst), facility_periods + covered
        cash = max(cash, pf_cash(data, out, cfads), pf_flows(data, out, cfads))
        reserve += pf_reserve(data, out)
        undefined += sum(p['dscr'].get('status') == 'undefined' for p in out['periods'])
    study = [out for key, data, out in paths if isinstance(key, str)]
    minima = [m for m in (min_operation_dscr(out) for out in study) if m is not None]
    sensitivity = rational(grid[('revenue', 900000)]['minimumOperationDscr']) - rational(grid[('revenue', 1000000)]['minimumOperationDscr'])
    return [
        metric('cfads-reconciliation-residual-max', cfads_res, 'USD minor units', periods),
        metric('coverage-definition-violation-count', coverage, 'periods', periods),
        metric('debt-roll-forward-residual-max', roll, 'USD minor units', facility_periods),
        metric('cash-waterfall-residual-max', cash, 'USD minor units', periods),
        metric('reserve-constraint-violation-count', reserve, 'periods', periods),
        metric('minimum-operation-dscr', min(minima), 'ratio'),
        metric('breach-date-count', sum(len(out['breachDates']) for out in study), 'periods'),
        metric('funding-deficit-max', max(funding_total(out['periods']) for _, _, out in paths), 'USD minor units'),
        metric('debt-tail-max', max(int(out['debtTailMinor']) for _, _, out in paths), 'USD minor units'),
        metric('revenue-dscr-sensitivity', sensitivity, 'ratio'),
        metric('undefined-dscr-period-count', undefined, 'periods'),
    ]


# --- GF-M43 infrastructure ------------------------------------------------------------------------

def infrastructure_terms(c):
    """Effective end, included periods and recomputed (active, quantity, price, revenue) per included period."""
    end = day(c['terminationDate'] if c['terminationDate'] is not None else c['concessionEndExclusive'])
    completion = day(c['completionDate'])
    included, terms = [], []
    for period, driver in zip(c['project']['periods'], c['operatingDrivers']):
        a, b = day(period['startDate']), day(period['endExclusive'])
        if a >= end:
            continue
        active = max(0, (min(b, end) - max(a, completion)).days)
        quantity = F(int(driver['fullPeriodUnits']) * int(driver['utilizationPpm']) * active, PPM * (b - a).days)
        tariff = int(driver['tariffMinorPerUnit'])
        price = min(tariff, int(driver['tariffCapMinorPerUnit'])) if driver['tariffCapMinorPerUnit'] is not None else tariff
        included.append(period)
        terms.append((active, quantity, price, half_even(quantity * price)))
    return end, included, terms


def infrastructure_cfads(c, included, terms):
    compensation, handback = int(c['terminationCompensationMinor']), int(c['handbackCostMinor'])
    values = []
    for k, (period, (_, _, _, revenue)) in enumerate(zip(included, terms)):
        last = k == len(included) - 1
        values.append(revenue + (compensation if last else 0) - int(period['cashOperatingCostMinor']) - int(period['taxPaidMinor'])
                      - int(period['workingCapitalIncreaseMinor']) - (int(period['maintenanceCapexMinor']) + (handback if last else 0)))
    return values


def timeline_violations(c, out, end, included, terms):
    rows, pf = out['operatingTimeline'], out['projectFinance']['periods']
    violations = abs(len(rows) - len(included)) + max(0, len(pf) - len(rows))
    for k, row in enumerate(rows):
        bad = False
        if k < len(included):
            active, quantity, _, _ = terms[k]
            bad |= (row['startDate'], row['endExclusive']) != (included[k]['startDate'], included[k]['endExclusive'])
            bad |= row['activeDays'] != active or rational(row['quantityExact']) != quantity
            bad |= active == 0 and int(row['operatingRevenueMinor']) != 0
        else:
            active = None
        if k + 1 < len(rows):
            bad |= row['endExclusive'] != rows[k + 1]['startDate']
            bad |= row['terminationCompensationMinor'] != '0' or row['handbackCostMinor'] != '0'
        else:
            bad |= day(row['endExclusive']) != end
        bad |= day(row['startDate']) >= end
        if k < len(pf) and active is not None:
            bad |= (pf[k]['startDate'], pf[k]['endExclusive']) != (row['startDate'], row['endExclusive'])
            bad |= pf[k]['phase'] != ('operation' if active > 0 else 'construction')
        violations += bool(bad)
    return violations


def gf_m43(protocol, spec, run, observed):
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    base = inputs['reference-capped-toll-handback']
    executions = [(case['id'], case['input'], observed[case['id']]) for case in spec['cases']]
    spike = copy.deepcopy(base)
    for p in spike['project']['periods']:
        if p['startDate'] == '2027-01-01':
            p['maintenanceCapexMinor'] = str(int(p['maintenanceCapexMinor']) + 30)
    termination = copy.deepcopy(base)
    termination.update(terminationDate='2028-01-01', terminationCompensationMinor='40')
    for p in termination['project']['periods']:
        if p['startDate'] == '2027-01-01':
            for action in p['debtActions']:
                if action['facilityId'] == 'loan':
                    action['scheduledPrincipalMinor'] = '80'
    grid = {}
    for key, data in (('maintenance-spike', spike), ('early-termination', termination)):
        grid[key] = run(data)
        executions.append((key, data, grid[key]))
    paths = [(key, data, out) for key, data, out in executions if 'operatingTimeline' in out and 'projectFinance' in out]
    timeline = revenue = eol = cash = npv = rows = periods = npv_points = 0
    for key, c, out in paths:
        end, included, terms = infrastructure_terms(c)
        cfads = infrastructure_cfads(c, included, terms)
        pf = out['projectFinance']
        timeline += timeline_violations(c, out, end, included, terms)
        rows += len(out['operatingTimeline'])
        for k, row in enumerate(out['operatingTimeline'][:len(terms)]):
            revenue = max(revenue, abs(int(row['operatingRevenueMinor']) - terms[k][3]), abs(int(row['appliedTariffMinorPerUnit']) - terms[k][2]))
        periods += len(pf['periods'])
        eol = max([eol] + [abs(int(p['cfadsMinor']) - cfads[k]) for k, p in enumerate(pf['periods'])])
        last = out['operatingTimeline'][-1]
        eol = max(eol, abs(int(last['terminationCompensationMinor']) - int(c['terminationCompensationMinor'])),
                  abs(int(last['handbackCostMinor']) - int(c['handbackCostMinor'])))
        config = dict(c['project'], periods=included)
        worst, _ = roll_forward_residual(pf['periods'], included, c['project']['facilities'], pf['debtTailMinor'])
        cash = max(cash, pf_cash(config, pf, cfads), worst)
        if out['projectNpvMinor'] is not None:
            npv_points += 1
            factor = 1 + F(int(c['discountRatePpmPerPeriod']), PPM)
            expected = sum(F(cfads[k] - int(p['constructionCapexMinor'])) / factor ** (k + 1) for k, p in enumerate(included))
            npv = max(npv, abs(rational(out['projectNpvMinor']) - expected))
    reference = rational(observed['reference-capped-toll-handback']['projectNpvMinor'])
    return [
        metric('timeline-ordering-violation-count', timeline, 'periods', rows),
        metric('revenue-reconciliation-residual-max', revenue, 'USD minor units', rows),
        metric('end-of-life-cfads-residual-max', eol, 'USD minor units', periods),
        metric('cash-waterfall-residual-max', cash, 'USD minor units', periods),
        metric('npv-reconciliation-residual-max', npv, 'USD minor units', npv_points),
        metric('completion-delay-npv-sensitivity', rational(observed['mid-year-completion']['projectNpvMinor']) - reference, 'USD minor units'),
        metric('tariff-cap-npv-sensitivity', rational(observed['tariff-cap-removed']['projectNpvMinor']) - reference, 'USD minor units'),
        metric('maintenance-spike-npv-sensitivity', rational(grid['maintenance-spike']['projectNpvMinor']) - reference, 'USD minor units'),
        metric('early-termination-npv-sensitivity', rational(grid['early-termination']['projectNpvMinor']) - reference, 'USD minor units'),
        metric('funding-gap-max', max(funding_total(out['projectFinance']['periods']) for _, _, out in paths), 'USD minor units'),
        metric('covenant-breach-count', sum(len(out['projectFinance']['breachDates']) for _, _, out in paths), 'periods'),
    ]


# --- GF-M44 renewable -----------------------------------------------------------------------------

def renewable_terms(c):
    """Recomputed (H, Y, retain, envelope, G, P, S) per interval."""
    capacity, cod = int(c['capacityMilliMw']), day(c['commercialOperationDate'])
    degradation = int(c['annualDegradationPpm'])
    terms = []
    for period, x in zip(c['project']['periods'], c['intervals']):
        a, b = day(period['startDate']), day(period['endExclusive'])
        hours = max(0, (b - max(a, cod)).days) * 24
        years = max(0, a.year - cod.year - int((a.month, a.day) < (cod.month, cod.day)))
        retain = (1 - F(degradation, PPM)) ** years
        envelope = F(capacity, 1000) * hours
        generation = (F(capacity, 1000) * (hours - int(x['outageHours'])) * F(int(x['capacityFactorPpm']), PPM)
                      * (1 - F(int(x['curtailmentPpm']), PPM)) * retain)
        share = int(x['contractSharePpm'])
        price = F(share * int(x['contractPriceMinorPerMwh']) + (PPM - share) * int(x['merchantPriceMinorPerMwh']), PPM)
        terms.append({'hours': hours, 'years': years, 'retain': retain, 'envelope': envelope, 'generation': generation,
                      'price': price, 'settlement': half_even(generation * price)})
    return terms


def gf_m44_grid(base):
    points = []
    for cf in (225000, 275000):
        data = copy.deepcopy(base)
        for x in data['intervals']:
            x['capacityFactorPpm'] = cf
        points.append((('cf', cf), data))
    for scenario in (('low-resource-low-price', 200000, '1000'), ('high-resource-negative-merchant', 300000, '-1000')):
        data = copy.deepcopy(base)
        for x in data['intervals']:
            x.update(capacityFactorPpm=scenario[1], merchantPriceMinorPerMwh=scenario[2])
        points.append((('matched', scenario[0]), data))
    data = copy.deepcopy(base)
    data['intervals'] = data['intervals'][:1]
    data['project']['periods'] = data['project']['periods'][:1]
    data['project']['periods'][0].update(startDate='2028-01-01', endExclusive='2029-01-01')
    data['project']['periodDays'] = 366
    data['commercialOperationDate'] = '2028-01-01'
    for f in data['project']['facilities']:
        f['maturityDate'] = '2029-01-01'
    points.append((('leap-year', None), data))
    return points


def gf_m44(protocol, spec, run, observed):
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    executions = [(case['id'], case['input'], observed[case['id']]) for case in spec['cases']]
    grid = {}
    for key, data in gf_m44_grid(inputs['reference-two-year-wind-farm']):
        grid[key] = run(data)
        executions.append((key, data, grid[key]))
    paths = [(key, data, out) for key, data, out in executions if 'generation' in out and 'projectFinance' in out]
    dims = generation = envelope = bridge = cash = intervals = periods = 0
    negative = 0
    for key, c, out in paths:
        terms = renewable_terms(c)
        pf = out['projectFinance']
        for k, (row, t, x) in enumerate(zip(out['generation'], terms, c['intervals'])):
            intervals += 1
            reported = rational(row['generationMwh'])
            bad = (row['activeHours'] != t['hours'] or row['outageHours'] != int(x['outageHours'])
                   or row['completedDegradationYears'] != t['years'] or rational(row['retainedCapacityFraction']) != t['retain']
                   or rational(row['physicalEnvelopeMwh']) != t['envelope'] or row['energyUnit'] != 'MWh'
                   or rational(row['blendedPriceMinorPerMwh']) != t['price'])
            if k < len(pf['periods']):
                bad |= pf['periods'][k]['phase'] != ('operation' if t['hours'] > 0 else 'construction')
            dims += bool(bad)
            generation = max(generation, abs(reported - t['generation']))
            envelope += bool(reported < 0 or reported > t['envelope']
                             or rational(row['generationEnvelopeExcessMwh']) != max(F(0), reported - t['envelope']))
            s = t['settlement']
            bridge = max(bridge, abs(rational(row['electricitySettlementExactMinor']) - t['generation'] * t['price']),
                         abs(int(row['electricitySettlementMinor']) - s), abs(int(row['negativeSettlementPaymentMinor']) - max(0, -s)),
                         abs(int(row['realizedCreditCashMinor']) - int(x['realizedCreditCashMinor'])))
            negative += int(row['negativeSettlementPaymentMinor'])
        cfads = []
        for t, x, p in zip(terms, c['intervals'], c['project']['periods']):
            s = t['settlement']
            cfads.append(max(0, s) + int(x['realizedCreditCashMinor']) - (int(p['cashOperatingCostMinor']) + max(0, -s))
                         - int(p['taxPaidMinor']) - int(p['workingCapitalIncreaseMinor']) - int(p['maintenanceCapexMinor']))
        periods += len(pf['periods'])
        bridge = max([bridge] + [abs(int(p['cfadsMinor']) - cfads[k]) for k, p in enumerate(pf['periods'])])
        worst, _ = roll_forward_residual(pf['periods'], c['project']['periods'], c['project']['facilities'], pf['debtTailMinor'])
        cash = max(cash, pf_cash(c['project'], pf, cfads), worst)
    minima = [m for m in (min_operation_dscr(out['projectFinance']) for _, _, out in paths) if m is not None]
    sensitivity = (rational(grid[('cf', 275000)]['projectFinance']['minimumOperationDscr'])
                   - rational(grid[('cf', 225000)]['projectFinance']['minimumOperationDscr']))
    return [
        metric('dimensional-conversion-violation-count', dims, 'intervals', intervals),
        metric('generation-recomputation-residual-max', generation, 'MWh', intervals),
        metric('envelope-exceedance-count', envelope, 'intervals', intervals),
        metric('settlement-cash-bridge-residual-max', bridge, 'USD minor units', intervals),
        metric('cash-waterfall-residual-max', cash, 'USD minor units', periods),
        metric('minimum-operation-dscr', min(minima), 'ratio'),
        metric('capacity-factor-dscr-sensitivity', sensitivity, 'ratio'),
        metric('funding-need-low-resource-low-price',
               funding_total(grid[('matched', 'low-resource-low-price')]['projectFinance']['periods']), 'USD minor units'),
        metric('funding-need-max', max(funding_total(out['projectFinance']['periods']) for _, _, out in paths), 'USD minor units'),
        metric('negative-settlement-payment-total', negative, 'USD minor units'),
    ]


# --- GF-M45 real-estate development ---------------------------------------------------------------

def move_a1(data):
    feb, mar = data['months'][1], data['months'][2]
    contract = next(z for z in feb['contracts'] if z['id'] == 'a1')
    receipt = next(z for z in feb['receipts'] if z['id'] == 'r1')
    feb['contracts'] = [z for z in feb['contracts'] if z['id'] != 'a1']
    feb['receipts'] = [z for z in feb['receipts'] if z['id'] != 'r1']
    mar['contracts'].insert(0, contract)
    mar['receipts'].insert(0, receipt)


def delay_phase_a(data):
    for phase in data['phases']:
        if phase['id'] == 'a':
            phase['completionDate'] = '2026-03-01'


def offending_contracts(c):
    """(offending contracts, contracts examined): dated before availability or overselling the phase."""
    phases = {p['id']: p for p in c['phases']}
    sold, offending, examined = {}, 0, 0
    for period, month in zip(c['debt']['periods'], c['months']):
        start = day(period['startDate'])
        for z in month['contracts']:
            examined += 1
            phase = phases.get(z['phaseId'])
            if phase is None:
                continue
            sold[z['phaseId']] = sold.get(z['phaseId'], 0) + int(z['units'])
            offending += start < day(phase['completionDate']) or sold[z['phaseId']] > int(phase['units'])
    return offending, examined


def month_cost(month):
    return int(month['landCostMinor']) + int(month['otherCashCostsMinor']) + sum(int(z['amountMinor']) for z in month['phaseCosts'])


def gf_m45(protocol, spec, run, observed):
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    base = inputs['reference-three-home-scheme']
    executions = [(case['id'], case['input'], observed[case['id']]) for case in spec['cases']]
    sale, unchanged, following = copy.deepcopy(base), copy.deepcopy(base), copy.deepcopy(base)
    move_a1(sale)
    delay_phase_a(unchanged)
    delay_phase_a(following)
    move_a1(following)
    grid = {}
    for key, data in (('sale-delay', sale), ('construction-delay-unchanged-sales', unchanged),
                      ('construction-delay-following-sales', following)):
        grid[key] = run(data)
        executions.append((key, data, grid[key]))
    offending = examined = 0
    for _, c, out in executions:
        bad, seen = offending_contracts(c)
        examined += seen
        if out.get('errorCode') != 'SALE_BEFORE_AVAILABILITY_OR_OVERSELL':
            offending += bad
    paths = [(key, data, out) for key, data, out in executions if 'months' in out and 'debtSchedule' in out]
    units = cost = collection = cash = 0
    unit_rows = month_rows = debt_periods = 0
    for key, c, out in paths:
        phases = {p['id']: p for p in c['phases']}
        contracted, values, receipts_to_date, equity_to_date = {}, {}, 0, 0
        spent = {}
        for m, (row, month, period) in enumerate(zip(out['months'], c['months'], c['debt']['periods'])):
            month_rows += 1
            end = day(period['endExclusive'])
            for z in month['contracts']:
                contracted[z['phaseId']] = contracted.get(z['phaseId'], 0) + int(z['units'])
                values[z['id']] = int(z['units']) * int(z['priceMinorPerUnit'])
            for z in month['phaseCosts']:
                spent[z['phaseId']] = spent.get(z['phaseId'], 0) + int(z['amountMinor'])
            collected = sum(int(z['amountMinor']) for z in month['receipts'])
            receipts_to_date += collected
            equity_to_date += int(month['equityContributionMinor'])
            for u in row['units']:
                unit_rows += 1
                phase = phases[u['phaseId']]
                total = int(phase['units'])
                done = contracted.get(u['phaseId'], 0)
                units += bool(int(u['contractedUnits']) != done or int(u['unsoldUnits']) != total - done
                              or int(u['contractedUnits']) > total or int(u['unsoldUnits']) < 0
                              or int(u['completedUnits']) != (total if day(phase['completionDate']) <= end else 0))
            cost = max(cost, abs(int(row['cashCostMinor']) - month_cost(month)))
            collection = max(collection, abs(int(row['collectedCashMinor']) - collected),
                             abs(int(row['contractedValueToDateMinor']) - sum(values.values())),
                             abs(int(row['receivableMinor']) - (sum(values.values()) - receipts_to_date)))
            cash = max(cash, abs(int(row['equityContributedToDateMinor']) - equity_to_date))
        all_contracted = {}
        for month in c['months']:
            for z in month['contracts']:
                all_contracted[z['phaseId']] = all_contracted.get(z['phaseId'], 0) + int(z['units'])
        units += int(out['unsoldUnits']) != sum(int(p['units']) - all_contracted.get(p['id'], 0) for p in c['phases'])
        for row in out['phaseBudgets']:
            phase = phases[row['phaseId']]
            spend, budget = spent.get(row['phaseId'], 0), int(phase['constructionBudgetMinor'])
            cost = max(cost, abs(int(row['spentMinor']) - spend), abs(int(row['budgetMinor']) - budget),
                       abs(int(row['varianceMinor']) - (spend - budget)))
        total_value = sum(int(z['units']) * int(z['priceMinorPerUnit']) for month in c['months'] for z in month['contracts'])
        total_receipts = sum(int(z['amountMinor']) for month in c['months'] for z in month['receipts'])
        collection = max(collection, abs(int(out['uncollectedContractMinor']) - (total_value - total_receipts)))
        observed_periods = out['debtSchedule']['periods']
        debt_periods += len(observed_periods)
        opening, equity, peak = int(c['debt']['openingCashMinor']), 0, None
        reserve = int(c['debt']['reserveCashMinor'])
        for k, period in enumerate(observed_periods):
            month = c['months'][k]
            operating = sum(int(z['amountMinor']) for z in month['receipts']) - month_cost(month) + int(month['equityContributionMinor'])
            closing = int(period['closingCashMinor'])
            cash = max(cash, abs(int(period['operatingCashFlowMinor']) - operating),
                       period_cash_residual(opening, operating, period, 0, closing))
            opening = closing
            equity += int(month['equityContributionMinor'])
            need = equity - closing + unpaid_total(period['facilities']) + reserve
            peak = need if peak is None else max(peak, need)
        worst, _ = roll_forward_residual(observed_periods, c['debt']['periods'], c['debt']['facilities'], out['debtTailMinor'],
                                         ('closingPrincipalMinor', 'unpaidInterestMinor', 'unpaidFeesMinor'))
        cash = max(cash, worst, abs(int(out['peakEquityNeedAtScheduledServiceMinor']) - max(0, peak)))
        if out['developerProfitMinor'] is not None:
            financing = sum(int(f['interestPaidMinor']) + int(f['feesPaidMinor']) for p in observed_periods for f in p['facilities'])
            total_cost = sum(month_cost(month) for month in c['months'])
            total_equity = sum(int(month['equityContributionMinor']) for month in c['months'])
            final = max(0, int(observed_periods[-1]['closingCashMinor']) - reserve)
            cash = max(cash, abs(int(out['developerProfitMinor']) - (total_receipts - total_cost - financing)),
                       abs(int(out['finalDistributionMinor']) - final),
                       abs(rational(out['developerMoic']) * total_equity - int(out['finalDistributionMinor'])))
    reference = observed['reference-three-home-scheme']
    peak_ref = int(reference['peakEquityNeedAtScheduledServiceMinor'])
    return [
        metric('unit-conservation-violation-count', units, 'phase months', unit_rows),
        metric('cost-budget-residual-max', cost, 'USD minor units', month_rows),
        metric('sale-before-availability-count', offending, 'contracts', examined),
        metric('collection-reconciliation-residual-max', collection, 'USD minor units', month_rows),
        metric('development-cash-residual-max', cash, 'USD minor units', debt_periods),
        metric('peak-equity-need-reference', peak_ref, 'USD minor units'),
        metric('developer-profit-reference', int(reference['developerProfitMinor']), 'USD minor units'),
        metric('developer-irr-reference', reference['developerIrr']['annualRate'], 'annual rate'),
        metric('terminal-debt-exposure-max', max(int(out['debtTailMinor']) for _, _, out in paths), 'USD minor units'),
        metric('sale-timing-equity-sensitivity',
               int(grid['sale-delay']['peakEquityNeedAtScheduledServiceMinor']) - peak_ref, 'USD minor units'),
        metric('construction-delay-equity-sensitivity',
               int(grid['construction-delay-following-sales']['peakEquityNeedAtScheduledServiceMinor']) - peak_ref, 'USD minor units'),
    ]


MEASURES = {'GF-M42': gf_m42, 'GF-M43': gf_m43, 'GF-M44': gf_m44, 'GF-M45': gf_m45}
