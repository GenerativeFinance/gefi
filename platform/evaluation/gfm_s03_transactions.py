"""Session 03 GF-M experiment measurements: transactions group (GF-M25..GF-M30).

Each function implements the measurement methods of its pre-registered protocol in
``gfm_protocols/GF-Mxx.json``. Invariants are recomputed here from the inputs and outputs with
exact integers and Fractions; the producers' own residual fields are never read.
"""
import copy
import datetime

from gfm_s03_common import F, cases_of, computed, metric, rational  # noqa: F401


def ok(out):
    """The execution returned a result rather than a controlled rejection."""
    return 'errorCode' not in out


def half_even(value):
    """Round a Fraction to the nearest integer, ties to even (independent of the engine helper)."""
    value = F(value)
    quotient, remainder = divmod(value.numerator, value.denominator)
    twice = 2 * remainder
    if twice > value.denominator or (twice == value.denominator and quotient % 2):
        quotient += 1
    return quotient


def last_day_of_month(start, months_after):
    index = start.month - 1 + months_after
    year, month = start.year + index // 12, index % 12 + 1
    following = datetime.date(year + month // 12, month % 12 + 1, 1)
    return following - datetime.timedelta(days=1)


def worst(values):
    return max(values, default=F(0))


# --- GF-M25 spin-off ----------------------------------------------------------------------

def spin_input_unreconciled(data):
    h = {k: int(v) for k, v in data['history'].items()}
    pool_cost = {p['id']: int(p['costMinor']) for p in data['pools']}
    if h['reportedRevenueMinor'] != h['parentRevenueMinor'] + h['spinRevenueMinor']:
        return True
    if h['reportedCostMinor'] != h['parentDirectCostMinor'] + h['spinDirectCostMinor'] + sum(pool_cost.values()):
        return True
    for period in data['periods']:
        ids = [x['poolId'] for x in period['poolOutcomes']]
        if sorted(ids) != sorted(pool_cost) or len(set(ids)) != len(ids):
            return True
        for x in period['poolOutcomes']:
            if int(x['parentCostMinor']) + int(x['spinCostMinor']) + int(x['eliminatedMinor']) != int(x['unseparatedCostMinor']):
                return True
            if int(x['parentStrandedSubsetMinor']) > int(x['parentCostMinor']):
                return True
    return False


def gf_m25(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {'reference-separation'})['reference-separation']
    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]
    delay = {}
    for date in grid['transitionEndExclusive']:
        data = copy.deepcopy(base)
        data['transitionEndExclusive'] = date
        delay[date] = run(data)
        executions.append((data, delay[date]))
    data = copy.deepcopy(base)
    next(p for p in data['pools'] if p['id'] == 'it').update(grid['headcountPool'])
    headcount = run(data)
    executions.append((data, headcount))

    allocation, two_entity, rollforward = [], [], []
    covered = 0
    accepted_unreconciled = 0
    deficits = []
    for data, out in executions:
        accepted_unreconciled += ok(out) and spin_input_unreconciled(data)
        if not ok(out):
            continue
        covered += 1
        h = data['history']
        cost = {p['id']: int(p['costMinor']) for p in data['pools']}
        allocated = 0
        for row in out['historicalAllocations']:
            pair = int(row['parentAllocatedMinor']) + int(row['spinAllocatedMinor'])
            allocated += pair
            allocation.append(abs(pair - cost[row['id']]))
        allocation.append(abs(int(h['reportedCostMinor']) - int(h['parentDirectCostMinor']) - int(h['spinDirectCostMinor']) - allocated))
        parent_cash, spin_cash = int(data['parentOpeningCashMinor']), int(data['spinOpeningCashMinor'])
        for period, row in zip(data['periods'], out['periods'], strict=True):
            p = {k: int(v) for k, v in period.items() if k.endswith('Minor')}
            outcomes = period['poolOutcomes']
            unseparated = (p['parentRevenueMinor'] + p['spinRevenueMinor'] - p['parentDirectCostMinor'] - p['spinDirectCostMinor']
                           - sum(int(x['unseparatedCostMinor']) for x in outcomes))
            adjustment = (sum(int(x['eliminatedMinor']) for x in outcomes) - p['spinNewCostMinor']
                          - p['parentOneTimeCostMinor'] - p['spinOneTimeCostMinor'])
            parent_op, spin_op = int(row['parentOperatingCashMinor']), int(row['spinOperatingCashMinor'])
            two_entity.append(abs(parent_op + spin_op - unseparated - adjustment))
            parent_cash += parent_op
            spin_cash += spin_op
            parent_close, spin_close = int(row['parentClosingCashMinor']), int(row['spinClosingCashMinor'])
            rollforward += [abs(parent_close - parent_cash), abs(spin_close - spin_cash),
                            abs(int(row['parentFundingGapMinor']) - max(0, -parent_close)),
                            abs(int(row['spinFundingGapMinor']) - max(0, -spin_close))]
            deficits += [int(row['parentFundingGapMinor']), int(row['spinFundingGapMinor'])]

    def spin_it(out):
        return int(next(a for a in out['historicalAllocations'] if a['id'] == 'it')['spinAllocatedMinor'])

    bases = [spin_it(observed['reference-separation']), spin_it(observed['usage-largest-remainder']), spin_it(headcount)]
    return [
        metric('historical-allocation-residual-max', worst(allocation), 'USD minor units', covered),
        metric('unreconciled-input-acceptance-count', accepted_unreconciled, 'executions', len(executions)),
        metric('two-entity-reconciliation-residual-max', worst(two_entity), 'USD minor units', covered),
        metric('cash-rollforward-residual-max', worst(rollforward), 'USD minor units', covered),
        metric('stranded-cost-exposure', sum(int(r['parentStrandedCostMinor']) for r in observed['reference-separation']['periods']), 'USD minor units'),
        metric('cash-deficit-max', max(deficits), 'USD minor units'),
        metric('separation-delay-sensitivity', int(delay['2027-01-01']['periods'][-1]['spinClosingCashMinor'])
               - int(delay['2026-04-01']['periods'][-1]['spinClosingCashMinor']), 'USD minor units'),
        metric('allocation-basis-spread', max(bases) - min(bases), 'USD minor units'),
    ]


# --- GF-M26 carve-out ---------------------------------------------------------------------

def gf_m26(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {'reference-ledger'})['reference-ledger']
    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]
    points = {}
    for basis in grid['allocationBases']:
        for date in grid['transitionEndExclusive']:
            data = copy.deepcopy(base)
            next(p for p in data['separation']['pools'] if p['id'] == 'it').update(basis)
            data['separation']['transitionEndExclusive'] = date
            points[basis['basis'], date] = run(data)
            executions.append((data, points[basis['basis'], date]))

    perimeter, allocation = [], []
    signs, unmapped_violations = 0, 0
    with_columns, returned = 0, 0
    needs = []
    for data, out in executions:
        if not ok(out):
            continue
        returned += 1
        lines = data['ledgerLines']
        signs += any(int(line['amountMinor']) < 0 for line in lines)
        unmapped = sorted(line['id'] for line in lines if line['perimeter'] == 'unmapped')
        unresolved = sum(d['status'] == 'unresolved' for d in data['dependencies'])
        unmapped_violations += (out['unmappedLedgerIds'] != unmapped
                                or out['unresolvedDiligenceCount'] != len(unmapped) + unresolved
                                or (bool(unmapped) and (out['computationStatus'] != 'blocked_unmapped_ledger'
                                                        or out['columns'] is not None or out['separation'] is not None)))
        if out.get('columns') is None:
            continue
        with_columns += 1

        def total(perimeter_name, kind):
            return sum(int(line['amountMinor']) for line in lines if line['perimeter'] == perimeter_name and line['kind'] == kind)

        history = data['separation']['history']
        reported = out['columns']['reportedHistory']
        revenue, cost, contribution = int(reported['revenueMinor']), int(reported['directCostMinor']), int(reported['directContributionMinor'])
        shared = sum(int(line['amountMinor']) for line in lines if line['perimeter'] == 'shared')
        perimeter += [abs(revenue - total('spin', 'revenue')), abs(cost - total('spin', 'cost')),
                      abs(contribution - (revenue - cost)),
                      abs(total('parent', 'revenue') + total('spin', 'revenue') - int(history['reportedRevenueMinor'])),
                      abs(total('parent', 'cost') + total('spin', 'cost') + shared - int(history['reportedCostMinor']))]
        pool_cost = {p['id']: int(p['costMinor']) for p in data['separation']['pools']}
        rows = out['separation']['historicalAllocations']
        allocated = out['columns']['allocatedHistory']
        allocation += [abs(int(r['parentAllocatedMinor']) + int(r['spinAllocatedMinor']) - pool_cost[r['id']]) for r in rows]
        allocation += [abs(int(allocated['allocatedSharedCostMinor']) - sum(int(r['spinAllocatedMinor']) for r in rows)),
                       abs(int(allocated['allocatedContributionMinor']) - (contribution - int(allocated['allocatedSharedCostMinor'])))]
        values = [revenue, cost, int(allocated['allocatedSharedCostMinor'])]
        values += [int(p['transitionFeeMinor']) for p in out['columns']['standaloneForecast']]
        values += [int(r[k]) for r in rows for k in ('parentAllocatedMinor', 'spinAllocatedMinor')]
        signs += sum(v < 0 for v in values)
        needs += [max(0, -int(p['closingCashMinor'])) for p in out['columns']['standaloneForecast']]

    final = [int(points[b['basis'], '2027-01-01']['columns']['allocatedHistory']['allocatedSharedCostMinor']) for b in grid['allocationBases']]
    forecast = lambda out: int(out['columns']['standaloneForecast'][0]['operatingCashMinor'])
    return [
        metric('perimeter-reconciliation-residual-max', worst(perimeter), 'USD minor units', with_columns),
        metric('allocation-residual-max', worst(allocation), 'USD minor units', with_columns),
        metric('expense-sign-violation-count', signs, 'items', returned),
        metric('unmapped-treatment-violation-count', unmapped_violations, 'executions', returned),
        metric('allocation-method-spread', max(final) - min(final), 'USD minor units'),
        metric('standalone-cash-need-max', max(needs), 'USD minor units'),
        metric('transition-cost-exposure', sum(int(p['transitionFeeMinor']) for p in observed['reference-ledger']['columns']['standaloneForecast']), 'USD minor units'),
        metric('transition-duration-sensitivity', forecast(points['revenue', '2026-04-01']) - forecast(points['revenue', '2027-01-01']), 'USD minor units'),
        metric('unresolved-diligence-count', sum(observed[c['id']]['unresolvedDiligenceCount'] for c in spec['cases'] if ok(observed[c['id']])), 'items'),
    ]


# --- GF-M27 recapitalization ---------------------------------------------------------------

def recap_sources_mandatory(data):
    sources = (int(data['openingCashMinor']) + int(data['equityInjectionMinor'])
               + sum(int(f['openingPrincipalMinor']) for f in data['proposedDebt']['facilities']))
    mandatory = sum(int(f['principalMinor']) + int(f['accruedInterestMinor']) + int(f['prepaymentFeeMinor'])
                    for f in data['oldFacilities']) + int(data['transactionFeesMinor'])
    return sources, mandatory


def gf_m27(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {'reference-full-refinance'})['reference-full-refinance']
    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]
    shocks = {}
    for rate in grid['referenceRatePpm']:
        data = copy.deepcopy(base)
        for facility in data['proposedDebt']['facilities']:
            for quote in facility['ratePath']:
                quote['referenceRatePpm'] = rate
        shocks[rate] = run(data)
        executions.append((data, shocks[rate]))

    funding, schedule = [], []
    distribution_excess = repayment = 0
    returned = scheduled = 0
    coverage = []
    for data, out in executions:
        if not ok(out):
            continue
        returned += 1
        s, m = recap_sources_mandatory(data)
        fees, requested = int(data['transactionFeesMinor']), int(data['requestedDistributionMinor'])
        gap, paid, retained = int(out['fundingGapMinor']), int(out['distributionMinor']), int(out['retainedCashMinor'])
        funding += [abs(int(out['sourcesMinor']) - s), abs(int(out['payoffMinor']) - (m - fees)),
                    abs(gap - max(0, m - s)), abs(s + gap - m - paid - retained)]
        reserve = int(data['proposedDebt']['reserveCashMinor'])
        distribution_excess += (paid < 0 or paid > requested or paid > max(0, s - m - reserve) or (paid > 0 and gap > 0)
                                or paid + int(out['unfulfilledDistributionMinor']) != requested)
        ids = [f['id'] for f in data['oldFacilities']]
        repayment += len(set(ids)) != len(ids)
        debt = out['debtSchedule']
        repayment += gap > 0 and debt is not None
        if debt is None:
            continue
        scheduled += 1
        periods = debt['periods']
        schedule.append(abs(int(periods[0]['openingCashMinor']) - retained))
        schedule.append(abs(sum(int(f['openingPrincipalMinor']) for f in periods[0]['facilities'])
                            - sum(int(f['openingPrincipalMinor']) for f in data['proposedDebt']['facilities'])))
        for k, period in enumerate(periods):
            facilities = period['facilities']
            paid_out = sum(int(f[x]) for f in facilities for x in ('feesPaidMinor', 'interestPaidMinor', 'mandatoryPrincipalPaidMinor', 'sweepPrincipalPaidMinor'))
            schedule.append(abs(int(period['openingCashMinor']) + int(period['operatingCashFlowMinor'])
                                + sum(int(f['drawMinor']) for f in facilities) - paid_out - int(period['closingCashMinor'])))
            if k:
                schedule.append(abs(int(period['openingCashMinor']) - int(periods[k - 1]['closingCashMinor'])))
            for f in facilities:
                principal_paid = int(f['mandatoryPrincipalPaidMinor']) + int(f['sweepPrincipalPaidMinor'])
                schedule.append(abs(int(f['openingPrincipalMinor']) + int(f['drawMinor']) - principal_paid - int(f['closingPrincipalMinor'])))
                repayment += principal_paid > int(f['principalBeforePaymentMinor']) or int(f['closingPrincipalMinor']) < 0
            cost = sum(int(f['accruedInterestMinor']) + int(f['accruedFeesMinor']) for f in facilities)
            if cost > 0:
                coverage.append(F(int(period['operatingCashFlowMinor']), cost))

    reference = observed['reference-full-refinance']
    first = lambda out: out['debtSchedule']['periods'][0]['facilities']
    last = reference['debtSchedule']['periods'][-1]['remainingMaturityConcentrationMinor']
    buckets = [int(v) for v in last.values()]
    shocked = shocks[200000]['debtSchedule']['periods'][-1]
    return [
        metric('funding-balance-residual-max', worst(funding), 'USD minor units', returned),
        metric('distribution-excess-count', distribution_excess, 'executions', returned),
        metric('repayment-violation-count', repayment, 'items', len(executions)),
        metric('debt-schedule-residual-max', worst(schedule), 'USD minor units', scheduled),
        metric('after-financing-cost', sum(int(f['accruedInterestMinor']) + int(f['accruedFeesMinor']) for f in first(reference)), 'USD minor units'),
        metric('rate-shock-cost-sensitivity', sum(int(f['accruedInterestMinor']) for f in first(shocks[200000]))
               - sum(int(f['accruedInterestMinor']) for f in first(shocks[100000])), 'USD minor units'),
        metric('minimum-cash-interest-coverage', min(coverage), 'ratio'),
        metric('covenant-headroom-reference', rational(reference['suppliedCovenantHeadroom']), 'ratio'),
        metric('rate-shock-cash-headroom', int(shocked['closingCashMinor']) - int(base['proposedDebt']['reserveCashMinor']), 'USD minor units'),
        metric('refinancing-concentration', F(max(buckets), sum(buckets)), 'ratio'),
    ]


# --- GF-M28 purchase price allocation -----------------------------------------------------

def gf_m28(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {'reference-allocation'})['reference-allocation']
    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]
    lives, contingent = {}, {}
    for life in grid['usefulLifeMonths']:
        data = copy.deepcopy(base)
        data['horizonMonths'] = grid['usefulLifeHorizonMonths']
        next(a for a in data['assets'] if a['id'] == 'technology')['usefulLifeMonths'] = life
        lives[life] = run(data)
        executions.append((data, lives[life]))
    for amount in grid['contingentFairValueMinor']:
        data = copy.deepcopy(base)
        data['contingentFairValueMinor'] = amount
        contingent[amount] = run(data)
        executions.append((data, contingent[amount]))

    allocation, amortization = [], []
    classification = periods = 0
    allocated = returned = asset_rows = 0
    for data, out in executions:
        if not ok(out):
            continue
        returned += 1
        v = {k: int(data[k]) for k in ('cashConsiderationMinor', 'stockFairValueMinor', 'contingentFairValueMinor',
                                       'noncontrollingFairValueMinor', 'previousInterestFairValueMinor', 'deferredTaxLiabilityMinor')}
        consideration = v['cashConsiderationMinor'] + v['stockFairValueMinor'] + v['contingentFairValueMinor']
        measurement = consideration + v['noncontrollingFairValueMinor'] + v['previousInterestFairValueMinor']
        missing = [a['id'] for a in data['assets'] if a['fairValueMinor'] is None]
        missing += [x['id'] for x in data['liabilities'] if x['fairValueMinor'] is None]
        if out['netIdentifiableAssetsMinor'] is not None:
            allocated += 1
            net = (sum(int(a['fairValueMinor']) for a in data['assets'] if a['fairValueMinor'] is not None)
                   - sum(int(x['fairValueMinor']) for x in data['liabilities'] if x['fairValueMinor'] is not None)
                   - v['deferredTaxLiabilityMinor'])
            allocation += [abs(int(out['considerationMinor']) - consideration), abs(int(out['measurementTotalMinor']) - measurement),
                           abs(int(out['netIdentifiableAssetsMinor']) - net),
                           abs(net + int(out['goodwillMinor']) - int(out['bargainAmountRequiringReviewMinor']) - measurement)]
        if out['goodwillMinor'] is not None:
            goodwill, bargain = int(out['goodwillMinor']), int(out['bargainAmountRequiringReviewMinor'])
            classification += (goodwill < 0 or bargain < 0 or (goodwill > 0 and bargain > 0)
                               or (bargain > 0) != (out['computationStatus'] == 'bargain_review_required'))
        if missing and (out['goodwillMinor'] is not None or out['signedResidualMinor'] is not None):
            classification += 1
        if out['unresolvedValuationIds'] != missing:
            classification += 1
        horizon = int(data['horizonMonths'])
        start = datetime.date.fromisoformat(data['amortizationStartDate'])
        source = {a['id']: a for a in data['assets']}
        monthly = [int(x) for x in out['amortizationByMonthMinor']]
        totals = [0] * len(monthly)
        for asset in out['assets']:
            asset_rows += 1
            item = source[asset['id']]
            fair = int(item['fairValueMinor'])
            life = item['usefulLifeMonths'] if item['amortizationPolicy'] == 'straight_line_month_end' else None
            cumulative = lambda k: half_even(F(fair * min(k, life), life)) if life else 0
            rows = asset['schedule']
            periods += len(rows) != horizon or len(monthly) != horizon
            charged = 0
            for i, row in enumerate(rows):
                charge, book = int(row['chargeMinor']), int(row['closingBookMinor'])
                charged += charge
                amortization += [abs(charge - (cumulative(i + 1) - cumulative(i))), abs(book - (fair - charged))]
                if i < len(totals):
                    totals[i] += charge
                periods += row['date'] != last_day_of_month(start, i).isoformat()
                periods += charge < 0 or book < 0
            amortization.append(abs(fair - charged - int(rows[-1]['closingBookMinor'])))
            if life and life <= horizon:
                periods += int(rows[life - 1]['closingBookMinor']) != 0
        amortization += [abs(m - t) for m, t in zip(monthly, totals)]

    bargains = [int(out['bargainAmountRequiringReviewMinor']) for _, out in executions
                if ok(out) and out['bargainAmountRequiringReviewMinor'] is not None]
    quarter = lambda out: sum(int(x) for x in out['amortizationByMonthMinor'][:3])
    return [
        metric('allocation-residual-max', worst(allocation), 'USD minor units', allocated),
        metric('residual-classification-violation-count', classification, 'executions', returned),
        metric('amortization-schedule-residual-max', worst(amortization), 'USD minor units', returned),
        metric('schedule-period-violation-count', periods, 'items', asset_rows),
        metric('goodwill-contingent-sensitivity', int(contingent['40']['goodwillMinor']) - int(contingent['0']['goodwillMinor']), 'USD minor units'),
        metric('bargain-review-amount-max', max(bargains), 'USD minor units'),
        metric('amortisation-impact-first-quarter', quarter(lives[3]) - quarter(lives[12]), 'USD minor units'),
        metric('unresolved-valuation-flag-count', sum(len(observed[c['id']]['unresolvedValuationIds']) for c in spec['cases'] if ok(observed[c['id']])), 'items'),
    ]


# --- GF-M29 growth equity -----------------------------------------------------------------

NONE_PREFERENCE = {'kind': 'none', 'preferenceMultiplePpm': 0, 'participationCapMultiplePpm': None, 'conversionRight': 'not_applicable'}
GROWTH_BASIS = 'supplied_post_conversion_common_secondary_keeps_common_rights'


def growth_ambiguous(data):
    pre, primary, secondary = int(data['preRoundCommonUnits']), int(data['primaryUnits']), int(data['secondaryUnits'])
    return (secondary >= pre
            or datetime.date.fromisoformat(data['exitDate']) <= datetime.date.fromisoformat(data['entryDate'])
            or primary + secondary == 0
            or (primary == 0 and data['primaryPreference'] != NONE_PREFERENCE)
            or data['capitalizationBasis'] != GROWTH_BASIS)


def gf_m29(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {'reference-primary-and-secondary'})['reference-primary-and-secondary']
    upside = cases_of(spec, {'exit-above-conversion-point'})['exit-above-conversion-point']
    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]
    mixes, timing = {}, {}
    for mix in grid['financingMixes']:
        for proceeds in grid['exitEquityProceedsMinor']:
            data = copy.deepcopy(base)
            data.update({k: copy.deepcopy(v) for k, v in mix.items() if k != 'name'})
            data['exitEquityProceedsMinor'] = proceeds
            mixes[mix['name'], proceeds] = run(data)
            executions.append((data, mixes[mix['name'], proceeds]))
    for date in grid['exitDate']:
        data = copy.deepcopy(upside)
        data['exitDate'] = date
        timing[date] = run(data)
        executions.append((data, timing[date]))

    funding, shares, exits, moic = [], [], [], []
    returned = exited = 0
    ambiguous = 0
    moics = []
    for data, out in executions:
        ambiguous += ok(out) and growth_ambiguous(data)
        if not ok(out):
            continue
        returned += 1
        price, pre = int(data['priceMinorPerUnit']), int(data['preRoundCommonUnits'])
        primary, secondary = int(data['primaryUnits']), int(data['secondaryUnits'])
        opening, fees = int(data['issuerOpeningCashMinor']), int(data['issuerFeesMinor'])
        funding += [abs(int(out['issuerGrossPrimaryMinor']) - primary * price), abs(int(out['secondarySellerProceedsMinor']) - secondary * price),
                    abs(int(out['issuerClosingCashMinor']) - (opening + primary * price - fees)),
                    abs(int(out['issuerFundingGapMinor']) - max(0, fees - opening - primary * price))]
        shares += [abs(int(out['postRoundUnits']) - pre - primary),
                   abs(rational(out['investorAsConvertedOwnership']) * (pre + primary) - (primary + secondary)),
                   abs(rational(out['remainingCommonDilutionFraction']) * (pre + primary) - primary)]
        if out['exitWaterfall'] is not None:
            exited += 1
            classes = out['exitWaterfall']['classes']
            exits += [abs(sum(int(c['payoutMinor']) for c in classes) - int(data['exitEquityProceedsMinor'])),
                      abs(int(out['investorExitProceedsMinor'])
                          - sum(int(c['payoutMinor']) for c in classes if c['classId'] in ('investorPrimary', 'investorSecondary')))]
        if out['investorMoic'] is not None:
            invested = primary * price + secondary * price + int(data['investorFeesMinor'])
            moics.append(rational(out['investorMoic']))
            moic.append(abs(moics[-1] - F(int(out['investorExitProceedsMinor']), invested)))

    def irr(out):
        if out['investorIrr']['status'] != 'unique':
            raise RuntimeError('exit-timing-irr-sensitivity: IRR is not a unique root')
        return out['investorIrr']['annualRate']

    reference = observed['reference-primary-and-secondary']
    mixed = lambda proceeds: rational(mixes['mixed', proceeds]['investorMoic'])
    return [
        metric('funding-reconciliation-residual-max', worst(funding), 'USD minor units', returned),
        metric('share-reconciliation-residual-max', worst(shares), 'units', returned),
        metric('exit-allocation-residual-max', worst(exits), 'USD minor units', exited),
        metric('moic-consistency-residual-max', worst(moic), 'ratio', len(moic)),
        metric('ambiguous-terms-acceptance-count', ambiguous, 'executions', len(executions)),
        metric('dilution-all-primary', rational(mixes['all-primary', '1200']['remainingCommonDilutionFraction']), 'ratio'),
        metric('liquidity-contribution-mixed', int(reference['issuerClosingCashMinor']) - int(base['issuerOpeningCashMinor']), 'USD minor units'),
        metric('downside-recovery-mixed', mixed('600'), 'ratio'),
        metric('investor-moic-range', max(moics) - min(moics), 'ratio'),
        metric('exit-value-moic-sensitivity', mixed('2400') - mixed('600'), 'ratio'),
        metric('exit-timing-irr-sensitivity', irr(timing['2027-01-01']) - irr(timing['2029-01-01']), 'annual rate'),
    ]


# --- GF-M30 IPO ---------------------------------------------------------------------------

def gf_m30(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {'reference-conversion-shoe-range'})['reference-conversion-shoe-range']
    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]
    mixes = {}
    for mix in grid['offeringMixes']:
        data = copy.deepcopy(base)
        data.update({k: v for k, v in mix.items() if k != 'name'})
        mixes[mix['name']] = run(data)
        executions.append((data, mixes[mix['name']]))

    shares, proceeds, isolation = [], [], []
    returned = rows_checked = 0
    for data, out in executions:
        if not ok(out):
            continue
        returned += 1
        split = F(int(data['splitNumerator']), int(data['splitDenominator']))
        pre = sum(int(s['units']) * F(int(s['commonNumerator']), int(s['commonDenominator'])) * split for s in data['securities'])
        primary = int(data['primaryShares']) + int(data['extraPrimaryShares'])
        secondary = int(data['secondaryShares']) + int(data['extraSecondaryShares'])
        reported_pre, post = int(out['preOfferingCommonShares']), int(out['postOfferingCommonShares'])
        offered, retained = int(out['publicOfferedShares']), int(out['retainedExistingShares'])
        shares += [abs(reported_pre - pre), abs(sum(int(s['postSplitCommonShares']) for s in out['convertedSecurities']) - reported_pre),
                   abs(post - pre - primary), abs(offered - (primary + secondary)), abs(post - retained - offered),
                   abs(int(out['lockup']['retainedShares']) - retained),
                   abs(rational(out['publicOwnership']) * post - offered), abs(rational(out['primaryDilutionFraction']) * post - primary)]
        ppm = int(data['underwritingFeePpm'])
        issuer_fixed, seller_fixed = int(data['issuerFixedFeesMinor']), int(data['sellerFixedFeesMinor'])
        opening = int(data['issuerOpeningCashMinor'])
        for price, row in zip(data['pricePointsMinor'], out['priceSensitivity'], strict=True):
            rows_checked += 1
            price = int(price)
            r = {k: int(v) for k, v in row.items() if k.endswith('Minor') or k == 'priceMinorPerShare'}
            proceeds += [abs(r['primaryGrossMinor'] - primary * price), abs(r['secondaryGrossMinor'] - secondary * price),
                         abs(r['issuerUnderwritingMinor'] - half_even(F(r['primaryGrossMinor'] * ppm, 1_000_000))),
                         abs(r['sellerUnderwritingMinor'] - half_even(F(r['secondaryGrossMinor'] * ppm, 1_000_000))),
                         abs(r['primaryGrossMinor'] + r['secondaryGrossMinor'] - r['issuerNetProceedsMinor'] - r['sellerNetProceedsMinor']
                             - r['issuerUnderwritingMinor'] - r['sellerUnderwritingMinor'] - issuer_fixed - seller_fixed),
                         abs(r['sellerFeeGapMinor'] - max(0, -r['sellerNetProceedsMinor'])),
                         abs(r['issuerFundingGapMinor'] - max(0, -r['issuerClosingCashMinor']))]
            issuer_net = primary * price - half_even(F(primary * price * ppm, 1_000_000)) - issuer_fixed
            isolation += [abs(r['issuerClosingCashMinor'] - (opening + issuer_net)), abs(r['issuerNetProceedsMinor'] - issuer_net)]

    reference = observed['reference-conversion-shoe-range']
    unresolved = 0
    for case in spec['cases']:
        out = observed[case['id']]
        unresolved += 1 if not ok(out) else sum(row['computationStatus'] == 'blocked_fee_funding' for row in out['priceSensitivity'])
    return [
        metric('share-conservation-residual-max', worst(shares), 'shares', returned),
        metric('proceeds-reconciliation-residual-max', worst(proceeds), 'USD minor units', rows_checked),
        metric('issuer-cash-isolation-residual-max', worst(isolation), 'USD minor units', rows_checked),
        metric('primary-dilution-reference', rational(reference['primaryDilutionFraction']), 'ratio'),
        metric('net-cash-price-sensitivity', int(reference['priceSensitivity'][-1]['issuerNetProceedsMinor'])
               - int(reference['priceSensitivity'][0]['issuerNetProceedsMinor']), 'USD minor units'),
        metric('net-cash-mix-sensitivity', int(mixes['primary-only']['priceSensitivity'][0]['issuerClosingCashMinor'])
               - int(mixes['secondary-only']['priceSensitivity'][0]['issuerClosingCashMinor']), 'USD minor units'),
        metric('unresolved-structure-count', unresolved, 'items'),
    ]


MEASURES = {'GF-M25': gf_m25, 'GF-M26': gf_m26, 'GF-M27': gf_m27, 'GF-M28': gf_m28, 'GF-M29': gf_m29, 'GF-M30': gf_m30}
