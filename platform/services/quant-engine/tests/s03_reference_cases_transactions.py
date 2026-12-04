"""Session 03 hand-derived reference cases for GF-M25 spin-off, GF-M26 carve-out, GF-M27 recapitalization
and GF-M28 purchase-price allocation (with the book step-up comparison).

Expected values are derived independently in each case's reference text; no producer output is copied.
"""
import copy
import json
from pathlib import Path

from build_s02_reference_studies import case, error, mutate

TESTS = Path(__file__).parent


def fixture(name, index=0):
    cases = json.loads((TESTS / f'{name}-fixtures.json').read_text())['cases']
    return copy.deepcopy(cases[index]['input'])


def spin():
    return fixture('spin-off')


def carve():
    return fixture('carve-out')


def recap():
    return fixture('recapitalization')


def ppa():
    return fixture('purchase-allocation')


def stepup():
    return fixture('purchase-allocation-stepup')


def spin_off_cases():
    def usage(c):
        c['pools'][0].update(basis='usage', parentDriver='1', spinDriver='2')

    def shortened(c):
        c['transitionEndExclusive'] = '2026-07-01'

    def deficit(c):
        c['spinOpeningCashMinor'] = '100'
        c['periods'][0]['spinNewCostMinor'] = '400'

    return [
        case('reference-separation', spin(),
             'History: revenue 600/400, direct cost 300/200, IT pool 100 on revenue drivers 600:400 -> 60/40; reported '
             'cost 300+200+100=600 reconciles. Forecast year (365 days, TSA covers all 365): parent 600-300-70-5+20=245; '
             'spin 400-200-20-30-15-20=115; unseparated 1000-500-100=400; documented adjustment eliminated 10 - new 30 - '
             'one-time 5 - 15 = -40; residual 245+115-400+40=0; stranded subset 10; zero opening cash so closing = operating.',
             historicalAllocations__0__parentAllocatedMinor='60', historicalAllocations__0__spinAllocatedMinor='40',
             periods__0__parentOperatingCashMinor='245', periods__0__spinOperatingCashMinor='115',
             periods__0__unseparatedOperatingCashMinor='400', periods__0__documentedSeparationAdjustmentMinor='-40',
             periods__0__combinedResidualMinor='0', periods__0__parentStrandedCostMinor='10',
             periods__0__transitionFeeMinor='20', computationStatus='computed'),
        case('usage-largest-remainder', mutate(spin, usage),
             'Usage drivers 1:2 split 100 as 33 1/3 and 66 2/3; floors 33+66 leave 1 unit for the larger fraction (spin): '
             '33/67. Forecast pool outcomes are explicit, so forecast cash is unchanged at 245/115.',
             historicalAllocations__0__parentAllocatedMinor='33', historicalAllocations__0__spinAllocatedMinor='67'),
        case('shortened-transition', mutate(spin, shortened),
             'TSA ends 2026-07-01: overlap 31+28+31+30+31+30=181 of 365 days; fee 20*181/365=9.92 -> 10. Parent '
             '245-20+10=235, spin 115+20-10=125; the fee nets out across entities so the residual stays 0.',
             periods__0__transitionFeeMinor='10', periods__0__parentOperatingCashMinor='235',
             periods__0__spinOperatingCashMinor='125'),
        case('spin-funding-deficit', mutate(spin, deficit),
             'Spin new standalone cost 400: spin operating 400-200-20-400-15-20=-255; opening 100 -> closing -155, gap 155. '
             'Adjustment 10-400-5-15=-410; residual 245-255-400+410=0. Any gap blocks funding.',
             periods__0__spinOperatingCashMinor='-255', periods__0__spinClosingCashMinor='-155',
             periods__0__spinFundingGapMinor='155', periods__0__combinedResidualMinor='0',
             computationStatus='blocked_funding'),
        case('pool-overallocation', mutate(spin, lambda c: c['periods'][0]['poolOutcomes'][0].update(parentCostMinor='71')),
             'Parent 71 + spin 20 + eliminated 10 = 101 exceeds the 100 unseparated pool.',
             errorCode='POOL_OUTCOME_CONSERVATION', field='poolOutcome'),
        case('missing-reported-cost', mutate(spin, lambda c: c['history'].update(reportedCostMinor='590')),
             'Reported cost 590 is not 300+200+100=600: a missing (or double-counted) cost breaks reconciliation.',
             errorCode='REPORTED_HISTORY_RECONCILIATION', field='history'),
    ]


def carve_out_cases():
    def usage(c):
        c['separation']['pools'][0].update(basis='usage', parentDriver='1', spinDriver='3')

    def unmapped(c):
        c['ledgerLines'].append({'id': 'unknown', 'kind': 'cost', 'perimeter': 'unmapped', 'poolId': None,
                                 'amountMinor': '5'})

    def deficit(c):
        c['separation']['periods'][0]['spinNewCostMinor'] = '400'

    return [
        case('reference-ledger', carve(),
             'Spin ledger lines: revenue 400, direct cost 200 -> direct contribution 200. Shared IT line 100 equals the '
             'pool; revenue drivers allocate 40 to spin -> allocated contribution 160. Standalone forecast spin operating '
             'cash 400-200-20-30-15-20=115 with TSA 20. One unresolved dependency (erp) -> diligence-gap status, count 1.',
             computationStatus='computed_with_diligence_gaps', ledgerResidualMinor='0', unresolvedDiligenceCount=1,
             unresolvedDependencyIds=['erp'], columns__reportedHistory__directContributionMinor='200',
             columns__allocatedHistory__allocatedSharedCostMinor='40',
             columns__allocatedHistory__allocatedContributionMinor='160',
             columns__standaloneForecast__0__operatingCashMinor='115'),
        case('dependency-resolved', mutate(carve, lambda c: c['dependencies'][0].update(status='resolved')),
             'With erp resolved there are no unmapped lines or unresolved dependencies: plain computed, count 0.',
             computationStatus='computed', unresolvedDiligenceCount=0),
        case('usage-allocation', mutate(carve, usage),
             'Usage drivers 1:3 allocate 75 of the 100 pool to spin: allocated contribution 200-75=125; the reported '
             'direct contribution stays 200 because allocation is not reported history.',
             columns__reportedHistory__directContributionMinor='200',
             columns__allocatedHistory__allocatedSharedCostMinor='75',
             columns__allocatedHistory__allocatedContributionMinor='125'),
        case('separation-funding-blocks', mutate(carve, deficit),
             'Spin new cost 400 makes spin operating cash -255 from zero opening cash; separation blocked_funding '
             'overrides the diligence-gap status.',
             computationStatus='blocked_funding', columns__standaloneForecast__0__operatingCashMinor='-255'),
        case('unmapped-line-blocks', mutate(carve, unmapped),
             'An unmapped 5 cost line blocks reconstruction; diligence count = 1 unmapped + 1 unresolved = 2; no columns.',
             computationStatus='blocked_unmapped_ledger', unresolvedDiligenceCount=2, columns=None),
        case('missing-spin-cost-line', mutate(carve, lambda c: c['ledgerLines'].pop(3)),
             'Dropping the spin cost line leaves spin ledger cost 0 against reported spin direct cost 200.',
             errorCode='LEDGER_PERIMETER_RECONCILIATION', field='history'),
        case('shared-pool-mismatch', mutate(carve, lambda c: c['ledgerLines'][4].update(amountMinor='90')),
             'Shared ledger 90 does not equal the declared IT pool 100.',
             errorCode='LEDGER_POOL_RECONCILIATION', field='pools'),
    ]


def recapitalization_cases():
    def reserve_sweep(c):
        c['proposedDebt'].update(reserveCashMinor='10', sweepPpm=1000000)

    def underfunded(c):
        c['proposedDebt']['facilities'][0].update(commitmentMinor='80', openingPrincipalMinor='80')

    return [
        case('reference-full-refinance', recap(),
             'Sources 20 cash + 0 equity + 200 new = 220; payoff 100+5+5=110; mandatory 110+5 fees=115; no gap; '
             'distribution min(100, 220-115-0)=100; retained 5; residual 220-115-100-5=0. Net leverage (200-5)/50=39/10; '
             'headroom 4-39/10=1/10. Debt year 2026 (365 days, ACT/365F, 10%): interest 200*0.1=20; cash 5+50-20=35.',
             sourcesMinor='220', payoffMinor='110', distributionMinor='100', retainedCashMinor='5',
             closingResidualMinor='0', netLeverage={'numerator': '39', 'denominator': '10'},
             suppliedCovenantHeadroom={'numerator': '1', 'denominator': '10'},
             debtSchedule__periods__0__facilities__0__interestPaidMinor='20',
             debtSchedule__periods__0__closingCashMinor='35'),
        case('distribution-capped', mutate(recap, lambda c: c.update(requestedDistributionMinor='1000')),
             'Requested 1000 is capped at the excess 220-115=105; unfulfilled 895; retained 0; leverage 200/50=4.',
             distributionMinor='105', unfulfilledDistributionMinor='895',
             netLeverage={'numerator': '4', 'denominator': '1'}),
        case('reserve-and-sweep', mutate(recap, reserve_sweep),
             'Reserve 10 caps distribution at min(100, 105-10)=95, retaining 10. Year-end cash 10+50-20=40; full sweep '
             'of 40-10=30 reduces principal 200 to 170 and leaves cash at the 10 reserve.',
             distributionMinor='95', debtSchedule__periods__0__facilities__0__sweepPrincipalPaidMinor='30',
             debtSchedule__periods__0__facilities__0__closingPrincipalMinor='170'),
        case('insufficient-refinancing', mutate(recap, underfunded),
             'New debt 80: sources 100 < mandatory 115, gap 15; no distribution (unfulfilled 100), retained 0; '
             'residual 100+15-115=0; no debt schedule. Leverage still defined: 80/50=8/5.',
             fundingGapMinor='15', closingResidualMinor='0', computationStatus='blocked_insufficient_refinancing',
             debtSchedule=None),
        case('nonpositive-ebitda', mutate(recap, lambda c: c.update(covenantEbitdaMinor='0')),
             'Supplied EBITDA 0: net debt / EBITDA is undefined, so no leverage or headroom is reported.',
             netLeverage=None, netLeverageStatus='undefined_nonpositive_ebitda'),
        case('duplicate-payoff', mutate(recap, lambda c: c.update(oldFacilities=c['oldFacilities'] * 2)),
             'The same old facility listed twice would double-count its payoff.',
             errorCode='DUPLICATE_PAYOFF', field='id'),
    ]


def purchase_allocation_cases():
    def life(months):
        return lambda c: c['assets'][0].update(usefulLifeMonths=months)

    return [
        case('reference-allocation', ppa(),
             'Consideration 100 cash + 50 stock + 20 contingent = 170 (5 expense excluded). Net assets 100 - (20 debt + '
             '10 DTL) = 70; goodwill 170-70=100; allocation residual 0. Technology 100 over 3 months, half-even cumulative '
             '33.33->33, 66.67->67, 100: charges 33/34/33, closing book 0, month 1 ends 2026-01-31.',
             considerationMinor='170', netIdentifiableAssetsMinor='70', goodwillMinor='100',
             allocationResidualMinor='0', transactionExpenseExcludedFromConsiderationMinor='5',
             amortizationByMonthMinor=['33', '34', '33'], assets__0__schedule__0__date='2026-01-31',
             computationStatus='computed_provisional'),
        case('noncontrolling-and-previous-interest',
             mutate(ppa, lambda c: c.update(noncontrollingFairValueMinor='30', previousInterestFairValueMinor='10')),
             'Measurement 170 + 30 NCI + 10 previously held = 210; consideration stays 170; goodwill 210-70=140.',
             considerationMinor='170', measurementTotalMinor='210', goodwillMinor='140'),
        case('half-even-eight-month-life', mutate(ppa, life(8)),
             'Life 8, 3-month horizon: cumulative 12.5->12 (even), 25, 37.5->38: charges 12/13/13; closing book 62.',
             amortizationByMonthMinor=['12', '13', '13'], assets__0__schedule__2__closingBookMinor='62',
             assets__0__amortizationResidualMinor='0'),
        case('bargain-review', mutate(ppa, lambda c: c.update(cashConsiderationMinor='0', stockFairValueMinor='0',
                                                               contingentFairValueMinor='0')),
             'Zero consideration against net assets 70: signed residual -70, goodwill 0, 70 needs bargain review.',
             signedResidualMinor='-70', bargainAmountRequiringReviewMinor='70',
             computationStatus='bargain_review_required'),
        case('unresolved-fair-value', mutate(ppa, lambda c: c['assets'][0].update(fairValueMinor=None)),
             'A missing technology fair value is not plugged into goodwill: blocked, goodwill null, no amortization.',
             computationStatus='blocked_unresolved_valuations', goodwillMinor=None,
             unresolvedValuationIds=['technology']),
        case('mid-month-amortization-start', mutate(ppa, lambda c: c.update(amortizationStartDate='2026-01-02')),
             'Month-end straight-line amortization must start on the first of a month.',
             errorCode='PPA_POLICY_DATE', field='policy'),
        case('life-without-policy', mutate(ppa, lambda c: c['assets'][0].update(amortizationPolicy='none')),
             'Policy none with a 3-month life is contradictory; the life policy is unresolved for technology.',
             errorCode='UNRESOLVED_USEFUL_LIFE_POLICY', field='technology'),
    ]


def purchase_allocation_stepup_cases():
    def book(value, months, equity):
        def change(c):
            c['bookAssets'][0].update(bookValueMinor=value, remainingLifeMonths=months)
            c['bookEquityMinor'] = equity
        return change

    return [
        case('reference-stepup', stepup(),
             'Book net 60-15-5=40 = book equity; fair-value net 70 -> adjustment 30; goodwill bridge 170-40-30-100=0. '
             'Book 60 over 3 months = 20/20/20; fair charges 33/34/33; incremental 13/14/13, cumulative 40; charge '
             'bridge 100-60-40=0.',
             computationStatus='computed_provisional', bookNetIdentifiableMinor='40', fairValueNetAdjustmentMinor='30',
             goodwillBridgeResidualMinor='0', chargeBridgeResidualMinor='0',
             months__0__standaloneBookChargeMinor='20', months__0__incrementalChargeMinor='13',
             months__2__cumulativeIncrementalChargeMinor='40'),
        case('shorter-book-life', mutate(stepup, book('60', 2, '40')),
             'Book 60 over 2 months = 30/30/0: incremental 3/4/33, cumulative still 100-60=40.',
             months__0__incrementalChargeMinor='3', months__1__incrementalChargeMinor='4',
             months__2__incrementalChargeMinor='33'),
        case('book-above-fair-value', mutate(stepup, book('120', 3, '100')),
             'Book 120 (equity 120-15-5=100) over 3 months = 40 each: incremental -7/-6/-7, cumulative -20; '
             'adjustment 70-100=-30; goodwill bridge 170-100+30-100=0.',
             fairValueNetAdjustmentMinor='-30', months__0__incrementalChargeMinor='-7',
             months__2__cumulativeIncrementalChargeMinor='-20'),
        case('missing-book-value', mutate(stepup, lambda c: c['bookAssets'][0].update(bookValueMinor=None)),
             'Missing technology carrying value blocks the comparison instead of assuming zero.',
             computationStatus='blocked_book_or_purchase_review', months=None, unresolvedBookIds=['technology']),
        case('bargain-allocation-blocks', mutate(stepup, lambda c: c['allocation'].update(
                cashConsiderationMinor='0', stockFairValueMinor='0', contingentFairValueMinor='0')),
             'Zero consideration makes the allocation a bargain-review case, which blocks the step-up bridge.',
             computationStatus='blocked_book_or_purchase_review', goodwillBridgeResidualMinor=None),
        case('book-equity-mismatch', mutate(stepup, lambda c: c.update(bookEquityMinor='41')),
             'Supplied book equity 41 differs from book net 60-15-5=40.',
             errorCode='TARGET_BOOK_EQUITY_RECONCILIATION', field='bookEquityMinor'),
        case('missing-book-perimeter', mutate(stepup, lambda c: c.update(bookAssets=[])),
             'Every fair-valued asset needs a supplied book counterpart; an empty book asset list is rejected.',
             errorCode='BOOK_PERIMETER_REQUIRED', field='bookAssets_bookLiabilities'),
    ]


MONEY = 'USD posted minor units'
CODE = 'controlled outcome code'
FIELD = 'input rejection field'

STUDIES = {
    'spin-off': {
        'module': 'spin_off', 'entry': 'spin_off', 'cases': spin_off_cases, 'experiment': 'GF-M25',
        'universe': 'Synthetic one-pool parent/SpinCo histories with one explicit standalone forecast year, varying '
                    'allocation driver, transition-service timing, standalone costs and reconciliation defects.',
        'costs': 'Exact integer minor units; largest-remainder pool allocation and half-even day-prorated TSA fees.',
        'horizon': 'Calendar 2025 history and one forecast year starting 2026-01-01.',
        'baseline': 'session03-independent-spin-off-hand-reference',
        'cutoff': lambda c: c['historicalPeriodEndExclusive'],
        'vintage': lambda c: f"{c['historicalPeriodStart']}/{c['historicalPeriodEndExclusive']}",
        'units': {
            'historicalAllocations.0.parentAllocatedMinor': MONEY,
            'historicalAllocations.0.spinAllocatedMinor': MONEY,
            'periods.0.parentOperatingCashMinor': MONEY,
            'periods.0.spinOperatingCashMinor': MONEY,
            'periods.0.unseparatedOperatingCashMinor': MONEY,
            'periods.0.documentedSeparationAdjustmentMinor': MONEY,
            'periods.0.combinedResidualMinor': MONEY,
            'periods.0.parentStrandedCostMinor': MONEY,
            'periods.0.transitionFeeMinor': MONEY,
            'periods.0.spinClosingCashMinor': MONEY,
            'periods.0.spinFundingGapMinor': MONEY,
            'computationStatus': 'tagged spin-off outcome',
            'errorCode': CODE, 'field': FIELD,
        },
    },
    'carve-out': {
        'module': 'carve_out', 'entry': 'carve_out', 'cases': carve_out_cases, 'experiment': 'GF-M26',
        'universe': 'Synthetic five-line segment ledger with one shared pool and one dependency, varying perimeter '
                    'mapping, dependency status, allocation driver and standalone funding.',
        'costs': 'Exact integer minor units; supplied ledger perimeter with no inferred cost base.',
        'horizon': 'Calendar 2025 ledger history and one standalone forecast year starting 2026-01-01.',
        'baseline': 'session03-independent-carve-out-hand-reference',
        'cutoff': lambda c: c['separation']['historicalPeriodEndExclusive'],
        'vintage': lambda c: f"{c['separation']['historicalPeriodStart']}/{len(c['ledgerLines'])}-lines",
        'units': {
            'computationStatus': 'tagged carve-out outcome',
            'ledgerResidualMinor': MONEY,
            'unresolvedDiligenceCount': 'diligence item count',
            'unresolvedDependencyIds': 'dependency identifier list',
            'columns': 'carve-out column set',
            'columns.reportedHistory.directContributionMinor': MONEY,
            'columns.allocatedHistory.allocatedSharedCostMinor': MONEY,
            'columns.allocatedHistory.allocatedContributionMinor': MONEY,
            'columns.standaloneForecast.0.operatingCashMinor': MONEY,
            'errorCode': CODE, 'field': FIELD,
        },
    },
    'recapitalization': {
        'module': 'recapitalization', 'entry': 'recapitalization', 'cases': recapitalization_cases,
        'experiment': 'GF-M27',
        'universe': 'Synthetic single-facility refinancing with one replacement term loan, varying requested '
                    'distribution, reserve/sweep, new debt size and covenant EBITDA.',
        'costs': 'Exact integer minor units and exact rational leverage; supplied fees, no tax or legal inference.',
        'horizon': 'Closing 2026-01-01 with one ACT/365F debt year to 2027-01-01.',
        'baseline': 'session03-independent-recapitalization-hand-reference',
        'cutoff': lambda c: c['closingDate'],
        'vintage': lambda c: f"{c['closingDate']}/{len(c['oldFacilities'])}-old",
        'units': {
            'sourcesMinor': MONEY, 'payoffMinor': MONEY, 'distributionMinor': MONEY, 'retainedCashMinor': MONEY,
            'closingResidualMinor': MONEY, 'unfulfilledDistributionMinor': MONEY, 'fundingGapMinor': MONEY,
            'netLeverage': 'dimensionless exact rational',
            'suppliedCovenantHeadroom': 'dimensionless exact rational',
            'netLeverageStatus': 'tagged leverage definition status',
            'computationStatus': 'tagged recapitalization outcome',
            'debtSchedule': 'debt schedule object',
            'debtSchedule.periods.0.facilities.0.interestPaidMinor': MONEY,
            'debtSchedule.periods.0.facilities.0.sweepPrincipalPaidMinor': MONEY,
            'debtSchedule.periods.0.facilities.0.closingPrincipalMinor': MONEY,
            'debtSchedule.periods.0.closingCashMinor': MONEY,
            'errorCode': CODE, 'field': FIELD,
        },
    },
    'purchase-allocation': {
        'module': 'purchase_allocation', 'entry': 'purchase_allocation', 'cases': purchase_allocation_cases,
        'experiment': 'GF-M28',
        'universe': 'Synthetic one-asset one-liability acquisition with mixed consideration, varying NCI, useful '
                    'life, consideration level, valuation completeness and policy defects.',
        'costs': 'Exact integer minor units; half-even cumulative straight-line amortization; expenses excluded.',
        'horizon': 'Valuation 2026-01-01 with a three-month month-end amortization horizon.',
        'baseline': 'session03-independent-purchase-allocation-hand-reference',
        'cutoff': lambda c: c['valuationDate'],
        'vintage': lambda c: f"{c['valuationDate']}/{c['amortizationStartDate']}",
        'units': {
            'considerationMinor': MONEY, 'measurementTotalMinor': MONEY, 'netIdentifiableAssetsMinor': MONEY,
            'goodwillMinor': MONEY, 'allocationResidualMinor': MONEY, 'signedResidualMinor': MONEY,
            'bargainAmountRequiringReviewMinor': MONEY, 'transactionExpenseExcludedFromConsiderationMinor': MONEY,
            'amortizationByMonthMinor': 'USD posted minor units per month',
            'assets.0.amortizationResidualMinor': MONEY,
            'assets.0.schedule.0.date': 'ISO month-end date',
            'assets.0.schedule.2.closingBookMinor': MONEY,
            'unresolvedValuationIds': 'valuation identifier list',
            'computationStatus': 'tagged purchase-allocation outcome',
            'errorCode': CODE, 'field': FIELD,
        },
    },
    'purchase-allocation-stepup': {
        'module': 'purchase_allocation_stepup', 'entry': 'purchase_allocation_stepup',
        'cases': purchase_allocation_stepup_cases, 'experiment': 'GF-M28',
        'universe': 'Synthetic one-asset acquisition compared with supplied standalone books, varying book value, '
                    'remaining life, completeness, bargain status and equity reconciliation.',
        'costs': 'Exact integer minor units; pre-tax incremental charges with half-even straight-line schedules.',
        'horizon': 'Valuation 2026-01-01 with a three-month month-end comparison horizon.',
        'baseline': 'session03-independent-purchase-allocation-stepup-hand-reference',
        'cutoff': lambda c: c['allocation']['valuationDate'],
        'vintage': lambda c: f"{c['allocation']['valuationDate']}/{c['comparisonPolicy']}",
        'units': {
            'computationStatus': 'tagged step-up outcome',
            'bookNetIdentifiableMinor': MONEY, 'fairValueNetAdjustmentMinor': MONEY,
            'goodwillBridgeResidualMinor': MONEY, 'chargeBridgeResidualMinor': MONEY,
            'months': 'monthly comparison rows',
            'months.0.standaloneBookChargeMinor': MONEY,
            'months.0.incrementalChargeMinor': MONEY, 'months.1.incrementalChargeMinor': MONEY,
            'months.2.incrementalChargeMinor': MONEY, 'months.2.cumulativeIncrementalChargeMinor': MONEY,
            'unresolvedBookIds': 'book identifier list',
            'errorCode': CODE, 'field': FIELD,
        },
    },
}
