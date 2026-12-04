"""Session 03 hand-derived reference cases for GF-M46..M49 property and corporate-finance producers
(real-estate acquisition underwriting, lease vs buy, explicit-contract debt schedule and working capital).

Expected values are derived independently in each case's reference text; no producer output is copied.
Specifications: each module docstring, REAL-ESTATE-HANDOFF.md, LEASE-BUY-HANDOFF.md, DEBT-HANDOFF.md and
issues #158-#161. Anchors: hand rent roll / NOI / waterfall arithmetic and closed-form quadratic IRRs (real
estate), exact 10% discount factors 1/1.1^t (lease vs buy), ACT/360 accrual with intra-period resets and a
priority waterfall (debt), and opening + flows - outflows roll-forwards with average-balance day ratios
(working capital).
"""
import copy, json
from math import sqrt
from pathlib import Path
from build_s02_reference_studies import case, mutate, error

TESTS = Path(__file__).parent


def fixture(name, index=0):
    data = json.loads((TESTS / f'{name}-fixtures.json').read_text())
    return copy.deepcopy(data['cases'][index]['input'])


def r(numerator, denominator):
    return {'numerator': str(numerator), 'denominator': str(denominator)}


def finite(numerator, denominator):
    return {'status': 'finite', **r(numerator, denominator)}


def tol(path, expected, tolerance):
    return {'path': path, 'expected': expected, 'absoluteTolerance': tolerance}


def outcome(model):
    return {'computationStatus': f'tagged {model} outcome',
            'errorCode': 'controlled outcome code', 'field': 'input rejection field'}


def quadratic_irr(c0, c1, c2):
    """Annual IRR of c0 at t=0, c1 at t=1, c2 at t=2: positive root x=1/(1+r) of c2 x^2 + c1 x + c0 = 0."""
    x = (-c1 + sqrt(c1 * c1 - 4 * c2 * c0)) / (2 * c2)
    return 1 / x - 1


# ---------------------------------------------------------------- GF-M46 real estate
def real_estate_cases():
    levered = lambda: fixture('real-estate', 0)

    def vacancy(c):
        c['periods'][0]['rentRoll'][0]['occupancyPpm'] = 900000

    reference = case('reference-levered-two-year-hold', levered(),
             'Price 1000, equity 400, 600 drawn at close on a 10% ACT/365F interest-only loan (365-day years). '
             'Each year rent 200 at 100% occupancy, opex 100 -> NOI 100; interest 600*0.1=60 = debt service; '
             'DSCR 100/60=5/3; break-even occupancy (opex+service-other+concessions)/GPR=(100+60)/200=4/5; '
             'cash-on-cash (NOI-capex-service-fees)/equity=40/400=1/10; entry cap 100/1000=1/10. Cash -600+100+600-60=40 '
             'distributed each year. Exit 2028-01-01: 100/0.10=1000 gross, no costs, less 600 payoff -> 400 to equity; '
             'at a 12.5% cap 100/0.125=800 -> 200. Investor flows -400, 40, 440 and property flows -1000, 100, 1100 '
             'both solve to exactly 10%. Funded: no acquisition, operating or exit gap.',
             periods__0__noiMinor='100', periods__0__dscr=finite(5, 3),
             periods__0__noiDebtServiceBreakEvenOccupancy=finite(4, 5), periods__0__cashOnCash=finite(1, 10),
             periods__1__investorDistributionMinor='40', entryCapRate=r(1, 10),
             exit__equityExitAfterPayoffRequirementMinor='400',
             exitSensitivities__1__equityExitAfterPayoffRequirementMinor='200',
             computationStatus='funded_scenario')
    reference['checks'] += [tol('investorIrr.annualRate', 0.1, 1e-9), tol('propertyIrr.annualRate', 0.1, 1e-9)]

    selling = case('selling-cost-two-percent', mutate(levered, lambda c: c.update(sellingCostPpm=20000)),
             'Selling cost 2% of the 1000 gross sale = 20 -> net 980, equity 380 after the 600 payoff. Investor flows '
             '-400, 40, 420: 21x^2+2x-20=0 with x=1/(1+r) -> x=(-2+sqrt(1684))/42, r=0.0759142264...',
             exit__netSaleMinor='980')
    selling['checks'].append(tol('investorIrr.annualRate', quadratic_irr(-400, 40, 420), 1e-9))

    return [
        reference,
        case('year-one-vacancy', mutate(levered, vacancy),
             'Year-1 occupancy 90%: occupied rent 200*0.9=180, NOI 80; cash -600+80+600-60=20 distributed; '
             'DSCR 80/60=4/3; entry cap 80/1000=2/25.',
             periods__0__investorDistributionMinor='20', periods__0__dscr=finite(4, 3), entryCapRate=r(2, 25)),
        selling,
        case('equity-shortfall-blocks-path', mutate(levered, lambda c: c.update(equityContributionMinor='300')),
             'Equity 300 + debt 600 < price 1000: acquisition gap 100. Year-1 cash 300-1000+100+600=0 cannot pay the 60 '
             'interest, a missed mandatory payment before the final period -> path stops '
             '(blocked_default_terms_required); debt and arrears before exit 600+60=660.',
             acquisitionFundingGapMinor='100', computationStatus='blocked_default_terms_required',
             outstandingDebtAndArrearsBeforeExitMinor='660'),
        case('exit-below-payoff', mutate(levered, lambda c: c.update(exitNextYearNoiMinor='20')),
             'Exit NOI 20 at a 10% cap -> 200 gross; 0 cash + 200 - 600 payoff = -400 -> exit funding gap 400; '
             'no investor return is reported for an unfunded scenario.',
             exit__exitFundingGapMinor='400', investorIrr__status='unavailable'),
        case('noi-after-interest-policy', mutate(levered, lambda c: c.update(noiDefinition='noi_after_interest')),
             'Only NOI excluding debt service, capex and income tax is declared.',
             **error('UNRESOLVED_UNDERWRITING_POLICY', 'policy')),
        case('non-prepayable-loan-at-exit', mutate(levered, lambda c: c['facilities'][0].update(prepayAllowed=False)),
             'The loan matures 2030-01-01, after the 2028-01-01 exit, and forbids prepayment: payoff terms are missing.',
             **error('EXIT_PAYOFF_TERMS_REQUIRED', 'loan')),
    ]


# ---------------------------------------------------------------- GF-M47 lease vs buy
def lease_buy_base():
    periods = [('2027-01-01', '3300', '110'), ('2028-01-01', '3630', '121'), ('2028-12-31', '3993', '1331')]
    return {
        'currency': 'USD', 'minorDigits': 2, 'valuationDate': '2026-01-01', 'periodDays': 365,
        'discountRatePpmPerPeriod': 100000,
        'economicPolicy': 'unlevered_pre_tax_no_accounting_policy',
        'servicePolicy': 'equivalent_service_horizon_explicit_replacements',
        'purchaseCostMinor': '10000', 'purchaseResidualMinor': '2662',
        'leaseUpfrontMinor': '500', 'leaseDepositMinor': '1331', 'leaseDepositRefundMinor': '1331',
        'terminationPeriodIndex': None, 'terminationFeeMinor': '0',
        'periods': [{'date': d, 'leasePaymentMinor': pay, 'leaseMaintenanceMinor': '0',
                     'replacementServiceMinor': '0', 'buyMaintenanceMinor': maint} for d, pay, maint in periods],
        'residualScenariosMinor': ['0', '3993'],
    }


def lease_buy_cases():
    base = lease_buy_base

    def terminate(c):
        c.update(terminationPeriodIndex=2, terminationFeeMinor='121')
        c['periods'][2].update(leasePaymentMinor='0', replacementServiceMinor='2662')

    return [
        case('reference-three-period-residual', base(),
             'Grid 2026-01-01 + 365k days: 2027-01-01, 2028-01-01, 2028-12-31 (2028 leap). DF at 10%: 1/1.1, 1/1.21, '
             '1/1.331. Lease flows 500+1331 deposit=1831, 3300, 3630, 3993-1331 refund=2662 -> PV 1831+3000+3000+2000=9831. '
             'Buy flows 10000, 110, 121, 1331-2662 residual=-1331 -> PV 10000+100+100-1000=9200. Lease-buy=631>0 -> buy. '
             'Buy without residual 11200; break-even residual (11200-9831)*1.331=1822139/1000. Residual 0 -> buy PV '
             '11200; residual 3993 -> 11200-3000=8200, lease-buy 1631.',
             cashFlows__3={'date': '2028-12-31', 'leaseCostMinor': '2662', 'buyCostMinor': '-1331'},
             leasePresentCostExactMinor=r(9831, 1), buyPresentCostExactMinor=r(9200, 1),
             leaseMinusBuyExactMinor=r(631, 1), lowerPresentCost='buy',
             breakEvenTerminalResidualExactMinor=r(1822139, 1000),
             residualSensitivities__0__buyPresentCostExactMinor=r(11200, 1),
             residualSensitivities__1__leaseMinusBuyExactMinor=r(1631, 1)),
        case('zero-discount-rate', mutate(base, lambda c: c.update(discountRatePpmPerPeriod=0)),
             'Undiscounted: lease 1831+3300+3630+2662=11423; buy 10000+110+121-1331=8900; '
             'break-even residual 11562-11423=139.',
             leasePresentCostMinor='11423', buyPresentCostMinor='8900', breakEvenTerminalResidualExactMinor=r(139, 1)),
        case('no-purchase-residual', mutate(base, lambda c: c.update(purchaseResidualMinor='0')),
             'Without the 2662 residual (PV 2000) buy costs 11200 > lease 9831: lease-buy -1369 -> lease; the '
             'break-even residual is independent of the supplied residual, still 1822139/1000.',
             lowerPresentCost='lease', leaseMinusBuyExactMinor=r(-1369, 1),
             breakEvenTerminalResidualExactMinor=r(1822139, 1000)),
        case('early-termination-with-replacement', mutate(base, terminate),
             'Terminate at period 2 with fee 121; deposit 1331 refunded then: t2 lease 3630+121-1331=2420 (PV 2000); '
             'period 3 replacement service 2662 (PV 2000). Lease PV 1831+3000+2000+2000=8831 < buy 9200 -> lease.',
             cashFlows__2={'date': '2028-01-01', 'leaseCostMinor': '2420', 'buyCostMinor': '121'},
             leasePresentCostMinor='8831', lowerPresentCost='lease'),
        case('refund-exceeds-deposit', mutate(base, lambda c: c.update(leaseDepositRefundMinor='1332')),
             'A refund of 1332 against a 1331 deposit is impossible.',
             **error('LEASE_DEPOSIT_OR_TERMINATION_TERMS', 'lease')),
        case('leap-year-grid-date', mutate(base, lambda c: c['periods'][2].update(date='2029-01-01')),
             'The third 365-day step from 2026-01-01 is 2028-12-31 because 2028 is a leap year; 2029-01-01 is off-grid.',
             **error('REGULAR_DATE_GRID_REQUIRED', 'periods')),
    ]


# ---------------------------------------------------------------- GF-M48 debt
def debt_base():
    def facility(fid, kind, priority, commitment, opening, policy, maturity, spread, undrawn, path):
        return {'id': fid, 'kind': kind, 'priority': priority, 'commitmentMinor': commitment,
                'openingPrincipalMinor': opening, 'openingUnpaidInterestMinor': '0', 'openingUnpaidFeesMinor': '0',
                'drawPolicy': policy, 'prepayAllowed': True, 'maturityDate': maturity, 'referenceFloorPpm': 0,
                'spreadPpm': spread, 'undrawnFeePpm': undrawn, 'dayCount': 'ACT/360',
                'ratePath': [{'effectiveDate': d, 'referenceRatePpm': p} for d, p in path],
                'prepaymentFeePolicy': 'none', 'interestCapitalization': 'none',
                'arrearsPolicy': 'stop_on_missed_mandatory'}

    return {
        'currency': 'USD', 'minorDigits': 2, 'openingCashMinor': '20000', 'reserveCashMinor': '1000',
        'sweepPpm': 500000, 'waterfall': 'facility_priority_fees_interest_principal_then_sweep',
        'facilities': [
            facility('revolver', 'revolver', 1, '100000', '40000', 'up_to_commitment', '2028-01-01', 36000, 7200,
                     [('2020-01-01', 0)]),
            facility('senior', 'term', 0, '360000', '360000', 'none', '2030-01-01', 0, 0,
                     [('2020-01-01', 100000), ('2026-01-16', 200000)]),
        ],
        'periods': [{'startDate': '2026-01-01', 'endExclusive': '2026-02-01', 'operatingCashFlowMinor': '3000',
                     'actions': [
                         {'facilityId': 'revolver', 'drawMinor': '10000', 'scheduledPrincipalMinor': '0',
                          'fixedFeeMinor': '100'},
                         {'facilityId': 'senior', 'drawMinor': '0', 'scheduledPrincipalMinor': '5000',
                          'fixedFeeMinor': '0'}]}],
    }


def debt_cases():
    base = debt_base
    p0 = 'periods__0__'

    def reset_at_end(c):
        c['facilities'][1]['ratePath'][1]['effectiveDate'] = '2026-02-01'

    def ck(**checks):
        return {p0 + k: v for k, v in checks.items()}

    return [
        case('reference-two-facility-waterfall', base(),
             'Jan 2026, 31 days ACT/360; facilities sorted by priority (senior 0, revolver 1). Senior 360000: 10% for 15 '
             'days then 20% for 16 days = 1500+3200=4700. Revolver 40000+10000 draw = 50000 at 3.6%: 50000*0.036*31/360=155; '
             'undrawn 50000 at 0.72%: 31, plus fixed 100 -> fees 131. Cash 20000+3000+10000=33000; senior interest 4700 and '
             'scheduled 5000, revolver fees 131 and interest 155 -> 23014; sweep 50% of (23014-1000 reserve)=11007 to the '
             'senior -> closing 355000-11007=343993, cash 12007. Paid 20993; residual 0. Senior cost 4700/(360000*31/360)='
             '47/310; revolver (155+131)/(50000*31/360)=1287/19375. Remaining by maturity: 2028 revolver 50000, 2030 senior 343993.',
             **ck(facilities__0__accruedInterestMinor='4700', facilities__0__sweepPrincipalPaidMinor='11007',
                  facilities__0__closingPrincipalMinor='343993', facilities__1__accruedFeesMinor='131',
                  facilities__1__accruedInterestMinor='155',
                  facilities__1__annualizedAccrualCost={'status': 'finite', **r(1287, 19375), 'unit': 'annual_ratio'},
                  closingCashMinor='12007', cashResidualMinor='0',
                  remainingMaturityConcentrationMinor={'2028-01-01': '50000', '2030-01-01': '343993'}),
             fundingStatus='covered'),
        case('no-cash-sweep', mutate(base, lambda c: c.update(sweepPpm=0)),
             'Sweep 0: mandatory flows unchanged, senior closes at 360000-5000=355000 and cash stays 23014.',
             **ck(facilities__0__closingPrincipalMinor='355000', closingCashMinor='23014')),
        case('rate-reset-at-period-end', mutate(base, reset_at_end),
             'Reset effective 2026-02-01 = period end, not inside it: 10% for all 31 days -> 360000*0.1*31/360=3100. '
             'Cash before sweep 23014+1600=24614; sweep 50% of 23614=11807; cash 12807.',
             **ck(facilities__0__accruedInterestMinor='3100', facilities__0__sweepPrincipalPaidMinor='11807',
                  closingCashMinor='12807')),
        case('reserve-above-cash', mutate(base, lambda c: c.update(reserveCashMinor='30000')),
             'Reserve 30000 above the 23014 left after mandatory service: no sweep, reserve shortfall 30000-23014=6986.',
             **ck(facilities__0__sweepPrincipalPaidMinor='0', fundingShortfallMinor='6986'), fundingStatus='shortfall'),
        case('opening-overdraft-arrears', mutate(base, lambda c: c.update(openingCashMinor='-5000')),
             'Cash -5000+3000+10000=8000: senior interest 4700, then 3300 of the 5000 scheduled principal; revolver fees 131 '
             'and interest 155 unpaid. Mandatory unpaid 1700+131+155=1986; plus reserve gap 1000 -> shortfall 2986.',
             **ck(unpaidMandatoryMinor='1986', facilities__1__unpaidInterestMinor='155', fundingShortfallMinor='2986')),
        case('maturity-inside-period', mutate(base, lambda c: c['facilities'][1].update(maturityDate='2026-01-15')),
             'A maturity strictly inside the period needs an explicit period boundary.',
             **error('MATURITY_PERIOD_BOUNDARY_REQUIRED', 'senior')),
        case('ambiguous-priority', mutate(base, lambda c: c['facilities'][0].update(priority=0)),
             'Revolver and senior both at priority 0: the waterfall order is ambiguous (reported on the second, senior).',
             **error('AMBIGUOUS_PRIORITY', 'senior')),
    ]


# ---------------------------------------------------------------- GF-M49 working capital
def working_capital_base():
    return {
        'currency': 'USD', 'minorDigits': 2, 'startDate': '2026-04-01', 'endExclusive': '2026-05-01',
        'opening': {'receivablesMinor': '1000', 'inventoryMinor': '1200', 'payablesMinor': '800'},
        'creditSalesMinor': '3000', 'collectionsMinor': '2600', 'receivableWriteoffsMinor': '100',
        'inventoryPurchasesMinor': '1800', 'costOfSalesMinor': '1500', 'inventoryWritedownsMinor': '60',
        'creditPurchasesMinor': '1500', 'supplierPaymentsMinor': '1300',
    }


def days(numerator, denominator):
    return {'status': 'finite', **r(numerator, denominator), 'unit': 'days'}


def working_capital_cases():
    base = working_capital_base
    return [
        case('reference-april-roll-forward', base(),
             '30 days. AR 1000+3000-2600-100=1300; inventory 1200+1800-1500-60=1440; AP 800+1500-1300=1000. '
             'DSO (1000+1300)*30/(2*3000)=23/2; DIO (1200+1440)*30/(2*1500)=132/5; DPO (800+1000)*30/(2*1500)=18; '
             'CCC 23/2+132/5-18=199/10. WC 1400 -> 1740, change 340. Cash 2600-1300-(1800-1500 cash purchases)=1000; '
             'income 3000-1500-100-60=1340; 1000-1340+340=0 residual. Cash event on the last day 2026-04-30.',
             closing={'receivablesMinor': '1300', 'inventoryMinor': '1440', 'payablesMinor': '1000'},
             ratios__dso=days(23, 2), ratios__dio=days(132, 5), ratios__dpo=days(18, 1),
             ratios__cashConversionCycle=days(199, 10), changeWorkingCapitalMinor='340', cashGeneratedMinor='1000',
             operatingIncomeBeforeOtherExpensesMinor='1340', reconciliationResidualMinor='0',
             cashEvent__date='2026-04-30'),
        case('zero-cost-of-sales', mutate(base, lambda c: c.update(costOfSalesMinor='0')),
             'No cost of sales: DIO denominator 0 -> undefined (not zero days), so the cycle is undefined. Inventory '
             '1200+1800-60=2940, WC 1300+2940-1000=3240, change 1840.',
             ratios__dio={'status': 'undefined', 'reason': 'zero_denominator', 'numerator': None,
                          'denominator': None, 'unit': 'days'},
             ratios__cashConversionCycle={'status': 'undefined', 'reason': 'component_undefined', 'numerator': None,
                                          'denominator': None, 'unit': 'days'},
             changeWorkingCapitalMinor='1840'),
        case('thirty-one-day-period', mutate(base, lambda c: c.update(endExclusive='2026-05-02')),
             '31 days, same balances: DSO 2300*31/6000=713/60, DIO 2640*31/3000=682/25, DPO 1800*31/3000=93/5; '
             'CCC (3565+8184-5580)/300=6169/300. Cash event 2026-05-01.',
             periodDays=31, ratios__cashConversionCycle=days(6169, 300), cashEvent__date='2026-05-01'),
        case('all-purchases-on-credit', mutate(base, lambda c: c.update(creditPurchasesMinor='1800')),
             'All 1800 purchases on credit: AP 800+1800-1300=1300, no cash purchases -> cash 2600-1300=1300; '
             'DPO (800+1300)*30/3600=35/2; WC 1300+1440-1300=1440, change 40 (1300=1340-40).',
             ratios__dpo=days(35, 2), cashGeneratedMinor='1300', changeWorkingCapitalMinor='40'),
        case('collections-exceed-receivables', mutate(base, lambda c: c.update(collectionsMinor='4000')),
             'AR 1000+3000-4000-100=-100 < 0 is impossible.', **error('NEGATIVE_CLOSING_BALANCE', 'closing')),
        case('credit-purchases-exceed-total', mutate(base, lambda c: c.update(creditPurchasesMinor='1801')),
             'Credit purchases 1801 exceed total purchases 1800.',
             **error('CREDIT_PURCHASES_EXCEED_TOTAL', 'creditPurchasesMinor')),
    ]


STUDIES = {
    'real-estate': {
        'module': 'real_estate', 'entry': 'underwrite_acquisition', 'cases': real_estate_cases,
        'experiment': 'GF-M46',
        'universe': 'Synthetic single-unit USD acquisition financed 40/60 with a 10% interest-only loan over two 365-day '
                    'years, with vacancy, selling-cost, equity-shortfall, low-exit and invalid-policy perturbations.',
        'costs': 'Integer minor units with half-even rent/exit rounding, exact rational ratios, explicit selling costs; '
                 'IRRs as ACT/365F floats against closed-form quadratic roots.',
        'horizon': 'Acquisition 2026-01-01, two annual periods, exit at 2028-01-01 on next-year NOI and a cap rate.',
        'baseline': 'session03-independent-real-estate-hand-reference',
        'cutoff': lambda c: c['acquisitionDate'],
        'vintage': lambda c: c['currency'] + '@' + c['acquisitionDate'],
        'units': {
            'periods.0.noiMinor': 'USD minor units per 365-day year',
            'periods.0.dscr': 'tagged exact rational coverage ratio',
            'periods.0.noiDebtServiceBreakEvenOccupancy': 'tagged exact rational occupancy fraction',
            'periods.0.cashOnCash': 'tagged exact rational annual yield',
            'periods.0.investorDistributionMinor': 'USD minor units',
            'periods.1.investorDistributionMinor': 'USD minor units',
            'entryCapRate': 'dimensionless exact rational',
            'exit.equityExitAfterPayoffRequirementMinor': 'USD minor units',
            'exitSensitivities.1.equityExitAfterPayoffRequirementMinor': 'USD minor units',
            'exit.netSaleMinor': 'USD minor units',
            'exit.exitFundingGapMinor': 'USD minor units',
            'acquisitionFundingGapMinor': 'USD minor units',
            'outstandingDebtAndArrearsBeforeExitMinor': 'USD minor units',
            'investorIrr.annualRate': 'annual rate ACT/365F (float)',
            'propertyIrr.annualRate': 'annual rate ACT/365F (float)',
            'investorIrr.status': 'tagged IRR status',
            **outcome('real-estate underwriting'),
        },
    },
    'lease-buy': {
        'module': 'lease_buy', 'entry': 'lease_vs_buy', 'cases': lease_buy_cases,
        'experiment': 'GF-M47',
        'universe': 'Synthetic three-period USD lease (upfront, refundable deposit) versus purchase (maintenance, '
                    'residual) with rate, residual, early-termination and invalid-term perturbations.',
        'costs': 'Exact rational present costs at an explicit per-period rate, posted half-even; pre-tax, unlevered, no fees beyond inputs.',
        'horizon': 'Valuation 2026-01-01 with three 365-day periods ending 2028-12-31.',
        'baseline': 'session03-independent-lease-buy-hand-reference',
        'cutoff': lambda c: c['valuationDate'],
        'vintage': lambda c: c['currency'] + '@' + c['valuationDate'],
        'units': {
            'cashFlows.2': 'USD minor-unit dated cash flows',
            'cashFlows.3': 'USD minor-unit dated cash flows',
            'leasePresentCostExactMinor': 'USD minor units exact rational',
            'buyPresentCostExactMinor': 'USD minor units exact rational',
            'leaseMinusBuyExactMinor': 'USD minor units exact rational',
            'breakEvenTerminalResidualExactMinor': 'USD minor units exact rational',
            'residualSensitivities.0.buyPresentCostExactMinor': 'USD minor units exact rational',
            'residualSensitivities.1.leaseMinusBuyExactMinor': 'USD minor units exact rational',
            'leasePresentCostMinor': 'USD posted minor units',
            'buyPresentCostMinor': 'USD posted minor units',
            'lowerPresentCost': 'tagged lease-buy decision',
            'errorCode': 'controlled outcome code', 'field': 'input rejection field',
        },
    },
    'debt': {
        'module': 'debt', 'entry': 'debt_schedule', 'cases': debt_cases,
        'experiment': 'GF-M48',
        'universe': 'Synthetic USD senior term loan with an intra-period rate reset plus a drawn revolver with undrawn '
                    'and fixed fees, under sweep, reset-timing, reserve, overdraft and invalid-contract perturbations.',
        'costs': 'ACT/360 exact rational accrual posted half-even per facility; priority waterfall fees-interest-principal '
                 'then a 50% sweep above reserve; no prepayment fees.',
        'horizon': 'One monthly period 2026-01-01 to 2026-02-01 (31 days).',
        'baseline': 'session03-independent-debt-hand-reference',
        'cutoff': lambda c: c['periods'][0]['startDate'],
        'vintage': lambda c: '+'.join(sorted(f['id'] for f in c['facilities'])) + '@' + c['periods'][0]['startDate'],
        'units': {
            'periods.0.facilities.0.accruedInterestMinor': 'USD posted minor units',
            'periods.0.facilities.0.sweepPrincipalPaidMinor': 'USD posted minor units',
            'periods.0.facilities.0.closingPrincipalMinor': 'USD posted minor units',
            'periods.0.facilities.1.accruedFeesMinor': 'USD posted minor units',
            'periods.0.facilities.1.accruedInterestMinor': 'USD posted minor units',
            'periods.0.facilities.1.unpaidInterestMinor': 'USD posted minor units',
            'periods.0.facilities.1.annualizedAccrualCost': 'tagged exact rational annual cost ratio',
            'periods.0.closingCashMinor': 'USD posted minor units',
            'periods.0.cashResidualMinor': 'USD posted minor units',
            'periods.0.fundingShortfallMinor': 'USD posted minor units',
            'periods.0.unpaidMandatoryMinor': 'USD posted minor units',
            'periods.0.remainingMaturityConcentrationMinor': 'USD posted minor units by maturity date',
            'fundingStatus': 'tagged funding status',
            'errorCode': 'controlled outcome code', 'field': 'input rejection field',
        },
    },
    'working-capital': {
        'module': 'working_capital', 'entry': 'working_capital_period', 'cases': working_capital_cases,
        'experiment': 'GF-M49',
        'universe': 'Synthetic one-month USD receivables/inventory/payables roll-forward with zero-COGS, 31-day, '
                    'all-credit-purchase and impossible-balance perturbations.',
        'costs': 'Integer minor-unit roll-forwards; exact rational average-balance day ratios; no fees.',
        'horizon': 'A single period from 2026-04-01 to its exclusive end (30 or 31 days); cutoff is the exclusive end.',
        'baseline': 'session03-independent-working-capital-hand-reference',
        'cutoff': lambda c: c['endExclusive'],
        'vintage': lambda c: c['currency'] + '@' + c['startDate'],
        'units': {
            'closing': 'USD minor-unit closing balances',
            'ratios.dso': 'tagged exact rational days',
            'ratios.dio': 'tagged exact rational days',
            'ratios.dpo': 'tagged exact rational days',
            'ratios.cashConversionCycle': 'tagged exact rational days',
            'changeWorkingCapitalMinor': 'USD minor units',
            'cashGeneratedMinor': 'USD minor units',
            'operatingIncomeBeforeOtherExpensesMinor': 'USD minor units',
            'reconciliationResidualMinor': 'USD minor units',
            'cashEvent.date': 'ISO cash-event date',
            'periodDays': 'calendar days',
            'errorCode': 'controlled outcome code', 'field': 'input rejection field',
        },
    },
}
