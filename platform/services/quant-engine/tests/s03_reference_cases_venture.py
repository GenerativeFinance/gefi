"""Session 03 hand-derived reference cases for GF-M29 growth equity, GF-M30 IPO, GF-M31 startup
(all-equity and scheduled-debt) and GF-M32 VC-method valuation.

Expected values are derived independently in each case's reference text; no producer output is copied.
"""
import copy
import json
from pathlib import Path

from build_s02_reference_studies import case, mutate, error

TESTS = Path(__file__).parent


def fixture(name, index=0):
    cases = json.loads((TESTS / f'{name}-fixtures.json').read_text())['cases']
    return copy.deepcopy(cases[index]['input'])


def tol(path, expected, tolerance):
    return {'path': path, 'expected': expected, 'absoluteTolerance': tolerance}


def ratio(numerator, denominator):
    return {'numerator': str(numerator), 'denominator': str(denominator)}


def growth_equity_cases():
    def base():
        return fixture('growth-equity', 2)

    cases = [
        case('reference-primary-and-secondary', base(),
             'Pre 100 common; investor buys 10 primary + 10 secondary at 10 minor. Issuer cash 50+100-0=150; seller '
             'gets 10*10=100; post-round 100+10=110 units; investor owns 20/110=2/11; remaining-common dilution '
             '10/110=1/11. Exit 1100: primary 1x non-participating claim 100 vs as-converted 10/110*1100=100 is a '
             'tie, so preference is kept (preference-on-tie); residual 1000 over 100 common units gives secondary 100. '
             'Investor 100+100=200 on 200 invested: MOIC 1.',
             issuerClosingCashMinor='150', secondarySellerProceedsMinor='100', postRoundUnits='110',
             investorAsConvertedOwnership=ratio(2, 11), remainingCommonDilutionFraction=ratio(1, 11),
             investorExitProceedsMinor='200', investorMoic=ratio(1, 1),
             exitWaterfall__classes__0__election='preference'),
        case('exit-above-conversion-point', mutate(base, lambda c: c.update(exitEquityProceedsMinor='2200')),
             'Exit 2200: as-converted 10/110*2200=200 > 100 preference, so primary converts; 2200/110=20 per unit, '
             'investor 20 units -> 400 on 200 invested; exactly 365 days ACT/365F, so IRR = 400/200 - 1 = 1.',
             investorExitProceedsMinor='400', exitWaterfall__classes__0__election='converted_common'),
        case('preference-protects-low-exit', mutate(base, lambda c: c.update(exitEquityProceedsMinor='550')),
             'Exit 550: as-converted 50 < preference 100, so primary takes 100; residual 450 over 100 common units: '
             'secondary 45, remaining common 90 units -> 405. Investor 145/200 = 29/40.',
             investorExitProceedsMinor='145', investorMoic=ratio(29, 40), exitWaterfall__classes__2__payoutMinor='405'),
        case('investor-fees-dilute-return', mutate(base, lambda c: c.update(investorFeesMinor='50')),
             'Investor fee 50 raises total investment to 100+100+50=250 with exit proceeds still 200: MOIC 4/5, '
             'IRR over exactly one ACT/365F year = 0.8-1 = -0.2; funding identity 250-100-100-50 = 0.',
             investorMoic=ratio(4, 5), fundingResidualMinor='0'),
        case('issuer-fees-exceed-cash', mutate(base, lambda c: c.update(issuerFeesMinor='151')),
             'Issuer fees 151 exceed opening 50 + primary 100 = 150 by 1: funding gap 1, closing cash -1, status '
             'blocked and no exit proceeds are reported.',
             computationStatus='blocked_issuer_funding', issuerFundingGapMinor='1', issuerClosingCashMinor='-1',
             investorExitProceedsMinor=None),
        case('secondary-exceeds-common', mutate(base, lambda c: c.update(secondaryUnits='100')),
             'Secondary must be strictly fewer than the 100 pre-round common units.',
             **error('GROWTH_SHARE_DOMAIN', 'units')),
        case('exit-not-after-entry', mutate(base, lambda c: c.update(exitDate=c['entryDate'])),
             'Exit date must be strictly after the entry date.', **error('GROWTH_PERIOD_BASIS', 'capitalizationBasis')),
    ]
    cases[1]['checks'].append(tol('investorIrr.annualRate', 1.0, 1e-9))
    cases[3]['checks'].append(tol('investorIrr.annualRate', -0.2, 1e-9))
    return cases


def ipo_cases():
    def base():
        return fixture('ipo', 0)

    return [
        case('reference-conversion-shoe-range', base(),
             'Pre-offering 60*1 + 20*2 = 100 common. Exercised primary 20+3=23, secondary 10+2=12: post 123, '
             'public 35/123, retained 100-12=88. Price 10: primary gross 230, 7% fee 16.1 -> 16 (half-even), issuer '
             'net 230-16-5=209. Price 20: secondary gross 240, fee 16.8 -> 17, seller net 240-17-2=221; '
             'gross minus nets, fees and fixed costs = 0.',
             preOfferingCommonShares='100', postOfferingCommonShares='123', publicOwnership=ratio(35, 123),
             retainedExistingShares='88', priceSensitivity__0__issuerUnderwritingMinor='16',
             priceSensitivity__0__issuerNetProceedsMinor='209', priceSensitivity__1__sellerNetProceedsMinor='221',
             priceSensitivity__1__proceedsResidualMinor='0'),
        case('half-even-underwriting-fee', mutate(base, lambda c: c.update(underwritingFeePpm=50000)),
             '5% of 230 = 11.5, a tie with odd quotient 11 -> 12 (half-even); issuer net 230-12-5=213. At 20: '
             'secondary 240*5% = 12, seller net 240-12-2=226.',
             priceSensitivity__0__issuerUnderwritingMinor='12', priceSensitivity__0__issuerNetProceedsMinor='213',
             priceSensitivity__1__sellerNetProceedsMinor='226'),
        case('issuer-fixed-fee-gap', mutate(base, lambda c: c.update(issuerFixedFeesMinor='300')),
             'Issuer fixed fees 300 with zero opening cash: price 10 net 230-16-300=-86 (gap 86, blocked); price 20 '
             'net 460-32-300=128 >= 0 and seller 221 >= 0, so computed.',
             priceSensitivity__0__computationStatus='blocked_fee_funding', priceSensitivity__0__issuerFundingGapMinor='86',
             priceSensitivity__1__computationStatus='computed'),
        case('two-for-one-split', mutate(base, lambda c: c.update(splitNumerator=2)),
             'A 2:1 split on the converted base doubles pre-offering common to 200 while offered shares stay 23+12: '
             'public 35/(200+23) = 35/223.',
             preOfferingCommonShares='200', publicOwnership=ratio(35, 223)),
        case('fractional-conversion', mutate(base, lambda c: c['securities'][1].update(commonNumerator=1, commonDenominator=3)),
             '20 preferred * 1/3 is not an integral share count.', **error('UNRESOLVED_OR_FRACTIONAL_CONVERSION', 'security')),
        case('secondary-oversale', mutate(base, lambda c: c.update(secondaryShares='99')),
             'Secondary 99 + extra 2 = 101 exceeds the 100 existing shares.', **error('IPO_SHARE_DOMAIN', 'shares')),
        case('descending-price-points', mutate(base, lambda c: c.update(pricePointsMinor=['20', '10'])),
             'Price points must be strictly ascending.', **error('IPO_PRICE_ORDER', 'pricePointsMinor')),
    ]


def startup_cases():
    def base():
        return fixture('startup', 0)

    return [
        case('reference-cohorts-hire-equity', base(),
             'Jan: 10 opening + round(4*50%)=2 new = 12 active, revenue 1200, COGS 25% = 300, opex 100, engineer from '
             'Jan 16: 310*16/31 = 160; NI 1200-300-100-160 = 640. Revenue collected Jan31+15 = Feb 15, so Jan receipts '
             '0; cash 1000+500 equity-300-100-160 = 940. Feb: opening cohort 10*0.9 = 9, Jan cohort 1.8 -> 2, new 2 -> '
             '13; NI 1300-325-100-310 = 565; receipts 1200; equity 1000+640+500+565 = 2705 = cash 1405 + AR 1300.',
             periods__0__activeCustomers=12, periods__0__hiringCostMinor='160', periods__0__netIncomeMinor='640',
             periods__0__closingCashMinor='940', periods__1__cohorts__0__customers=9, periods__1__receiptsMinor='1200',
             periods__1__closingEquityMinor='2705', periods__1__balanceSheetResidualMinor='0'),
        case('no-hire', mutate(base, lambda c: c.update(hires=[])),
             'Without the engineer: Jan NI 1200-300-100 = 800, cash 1000+500-400 = 1100; Feb cash 1100+1200-325-100 = 1875.',
             periods__0__netIncomeMinor='800', periods__1__closingCashMinor='1875'),
        case('higher-churn', mutate(base, lambda c: c.update(churnPpm=500000)),
             'Churn 50% applies from Feb: opening 10 -> 5, Jan cohort 2 -> 1, plus 2 new = 8 active; revenue 800, '
             'COGS 200; NI 800-200-100-310 = 190; cash 940+1200-200-100-310 = 1530.',
             periods__1__activeCustomers=8, periods__1__netIncomeMinor='190', periods__1__closingCashMinor='1530'),
        case('raised-threshold', mutate(base, lambda c: c.update(thresholdMinor='1000')),
             'Cash path 1000, +500 Jan 15 = 1500, Jan 31 -560 = 940, Feb 15 +1200 = 2140, Feb 28 -735 = 1405; first '
             'point below 1000 is Jan 31; minimum 940 needs 1000-940 = 60 more.',
             additionalFundingToThresholdMinor='60', projection__thresholdCrossing__date='2026-01-31'),
        case('stale-source-blocked', mutate(base, lambda c: c.update(sourceObservedOn='2025-12-31')),
             'Source observed 1 day before start exceeds maxAgeDays 0 under the block policy.',
             **error('STALE_INPUT', 'sourceObservedOn')),
        case('debt-policy-unsupported', mutate(base, lambda c: c.update(financingPolicy='automatic_debt')),
             'Only the equity-only financing policy is supported here.', **error('UNSUPPORTED_STARTUP_POLICY', 'policy')),
    ]


def financed_startup_cases():
    def base():
        return fixture('financed-startup', 0)

    def rate(value):
        return lambda c: c['facilities'][0]['ratePath'][0].update(referenceRatePpm=value)

    return [
        case('reference-borrowing-accrual-amortization', base(),
             'Opening cash 100, opex 50/month, no revenue. Draw 500 at Jan start; interest 12% ACT/365F half-even: '
             'Jan 500*0.12*31/365 = 5.096 -> 5, Feb 400*0.12*28/365 = 3.68 -> 4, Mar 300*0.12*31/365 = 3.06 -> 3; '
             'amortization 100/month. Cash 100+500-50-5-100 = 445, 445-154 = 291, 291-153 = 138; principal 200; '
             'equity 100-55-54-53 = -62; 138 + 0 AR - 200 - (-62) = 0.',
             periods__0__interestExpenseMinor='5', periods__0__closingCashMinor='445', periods__1__interestExpenseMinor='4',
             periods__2__interestExpenseMinor='3', periods__2__closingCashMinor='138',
             periods__2__closingDebtPrincipalMinor='200', periods__2__closingEquityMinor='-62',
             periods__2__balanceSheetResidualMinor='0', computationStatus='computed'),
        case('zero-reference-rate', mutate(base, rate(0)),
             'No interest: cash 100+500-150 = 450, 300, 150; equity 100-50*3 = -50.',
             periods__0__interestExpenseMinor='0', periods__2__closingCashMinor='150', periods__2__closingEquityMinor='-50'),
        case('spread-adds-to-reference', mutate(base, lambda c: c['facilities'][0].update(spreadPpm=120000)),
             '24% all-in: Jan 500*0.24*31/365 = 10.19 -> 10, Feb 400*0.24*28/365 = 7.36 -> 7, Mar '
             '300*0.24*31/365 = 6.12 -> 6. Cash 600-160 = 440, 440-157 = 283, 283-156 = 127; equity 100-60-57-56 = -73.',
             periods__0__interestExpenseMinor='10', periods__2__closingCashMinor='127', periods__2__closingEquityMinor='-73'),
        case('small-draw-missed-amortization', mutate(base, lambda c: c['debtActionsByPeriod'][0][0].update(drawMinor='150')),
             'Draw 150: Jan cash 100-50+150 = 200, interest 150*0.12*31/365 = 1.53 -> 2, pay 2+100 -> cash 98, '
             'principal 50. Feb: cash 98-50 = 48, interest 50*0.12*28/365 = 0.46 -> 0, mandatory 50 but only 48 paid: '
             '2 unpaid principal = shortfall; arrears stop the plan before period index 2 of 3.',
             computationStatus='blocked_default_terms_required', blockedPeriodIndex=2, computedHorizonMonths=2,
             periods__1__closingDebtPrincipalMinor='2', periods__1__debtFundingShortfallMinor='2'),
        case('unresolved-settlement-policy', mutate(base, lambda c: c.update(debtSettlementPolicy='silently_move_boundary')),
             'The intramonth settlement convention must be the declared month-end policy.',
             **error('UNRESOLVED_DEBT_SETTLEMENT_POLICY', 'debtSettlementPolicy')),
        case('missing-period-actions', mutate(base, lambda c: c['debtActionsByPeriod'].pop()),
             'Three operating months need three debt action sets.',
             **error('ONE_DEBT_ACTION_SET_PER_PERIOD_REQUIRED', 'debtActionsByPeriod')),
    ]


def vc_valuation_cases():
    def base():
        return fixture('vc-valuation', 1)

    def annual(c):
        c['target'] = {'kind': 'annual_rate', 'valuePpm': 200000, 'dayCount': 'ACT/365F_whole_years'}

    return [
        case('reference-two-round-dilution', base(),
             'Exit EV 1000 revenue * 10x = 10000, no net debt. Retention (1-0.2)(1-0.25) = 3/5. Target 10x: post = '
             '10000*3/5/10 = 600, pre 600-100 = 500; current ownership 100/600 = 1/6, at exit 1/6*3/5 = 1/10; '
             'investor exit proceeds 10000/10 = 1000 = 100*10, residual 0.',
             exitEnterpriseValueExactMinor=ratio(10000, 1), retention=ratio(3, 5), impliedPostMoneyMinor='600',
             impliedPreMoneyMinor='500', requiredCurrentOwnership=ratio(1, 6), requiredExitOwnership=ratio(1, 10),
             targetProceedsResidualExactMinor=ratio(0, 1), feasibility='feasible'),
        case('net-debt-bridge', mutate(base, lambda c: c.update(exitNetDebtMinor='2500')),
             'Equity 10000-2500 = 7500; post 7500*3/5/10 = 450, pre 350.',
             exitEquityValueExactMinor=ratio(7500, 1), impliedPostMoneyMinor='450', impliedPreMoneyMinor='350'),
        case('annual-rate-target', mutate(base, annual),
             '2026-01-01 to 2030-12-31 = 1825 days = 5*365; 20% annual -> 1.2^5 = 7776/3125. Post = 6000*3125/7776 = '
             '390625/162 = 2411.27 -> 2411 (half-even), pre 2311.',
             targetMoic=ratio(7776, 3125), impliedPostMoneyExactMinor=ratio(390625, 162), impliedPostMoneyMinor='2411',
             impliedPreMoneyMinor='2311', prePlusInvestmentResidualMinor='0'),
        case('full-future-dilution', mutate(base, lambda c: c['dilutionRounds'][1].update(dilutionPpm=1000000)),
             'A 100% dilution round leaves zero retention: no implied valuation.',
             computationStatus='undefined', reason='full_future_dilution'),
        case('ownership-above-one', mutate(base, lambda c: c.update(investmentMinor='700')),
             'Post stays 600; investing 700 would need 7/6 ownership; pre 600-700 = -100.',
             feasibility='infeasible_ownership_above_one', impliedPreMoneyMinor='-100'),
        case('dilution-after-exit', mutate(base, lambda c: c['dilutionRounds'][1].update(date='2031-01-01')),
             'Dilution rounds must fall strictly between valuation and exit dates.', **error('DILUTION_DATE_ORDER', 'date')),
        case('moic-with-day-count', mutate(base, lambda c: c['target'].update(dayCount='ACT/365F')),
             'A MOIC target takes no day count; the term combination is unresolved.',
             **error('TARGET_TERMS_REQUIRED', 'target')),
    ]


MONEY = 'USD posted minor units'
EXACT_MONEY = 'USD exact rational minor units'
RATIO = 'dimensionless exact rational'
CODE = 'controlled outcome code'
FIELD = 'input rejection field'

STUDIES = {
    'growth-equity': {
        'module': 'growth_equity', 'entry': 'growth_equity', 'cases': growth_equity_cases,
        'experiment': 'GF-M29',
        'universe': 'one synthetic 100-unit cap table with a combined primary/secondary growth round, supplied exits around the preference breakpoint, fees and invalid share/date terms',
        'costs': 'exact integer minor units and exact rationals; supplied issuer and investor fees only; waterfall largest-remainder posting',
        'horizon': 'single supplied exit exactly 365 days after the 2026-01-01 entry date (ACT/365F)',
        'baseline': 'session03-independent-growth-equity-hand-reference',
        'cutoff': lambda c: c['entryDate'],
        'vintage': lambda c: c['entryDate'] + '/' + c['exitDate'],
        'units': {
            'issuerClosingCashMinor': MONEY, 'secondarySellerProceedsMinor': MONEY, 'postRoundUnits': 'common units',
            'investorAsConvertedOwnership': RATIO, 'remainingCommonDilutionFraction': RATIO,
            'investorExitProceedsMinor': MONEY, 'investorMoic': RATIO,
            'exitWaterfall.classes.0.election': 'tagged preference election',
            'exitWaterfall.classes.2.payoutMinor': MONEY, 'investorIrr.annualRate': 'annual ratio (ACT/365F)',
            'fundingResidualMinor': MONEY, 'computationStatus': 'tagged growth-equity outcome',
            'issuerFundingGapMinor': MONEY, 'errorCode': CODE, 'field': FIELD,
        },
    },
    'ipo': {
        'module': 'ipo', 'entry': 'ipo', 'cases': ipo_cases,
        'experiment': 'GF-M30',
        'universe': 'one synthetic two-class pre-IPO cap table with supplied conversions, exercised over-allotment and a two-point price range, plus fee, split and invalid-term variants',
        'costs': 'exact integer minor units; underwriting fee rounded half-even per side; supplied fixed issuer and seller fees',
        'horizon': 'single 2026-01-01 offering date with a 2026-07-01 lock-up expiry; no post-offering prices',
        'baseline': 'session03-independent-ipo-hand-reference',
        'cutoff': lambda c: c['offeringDate'],
        'vintage': lambda c: c['offeringDate'] + '/' + c['lockupExpiryDate'],
        'units': {
            'preOfferingCommonShares': 'common shares', 'postOfferingCommonShares': 'common shares',
            'publicOwnership': RATIO, 'retainedExistingShares': 'common shares',
            'priceSensitivity.0.issuerUnderwritingMinor': MONEY, 'priceSensitivity.0.issuerNetProceedsMinor': MONEY,
            'priceSensitivity.1.sellerNetProceedsMinor': MONEY, 'priceSensitivity.1.proceedsResidualMinor': MONEY,
            'priceSensitivity.0.computationStatus': 'tagged IPO price-point outcome',
            'priceSensitivity.0.issuerFundingGapMinor': MONEY,
            'priceSensitivity.1.computationStatus': 'tagged IPO price-point outcome',
            'errorCode': CODE, 'field': FIELD,
        },
    },
    'startup': {
        'module': 'startup', 'entry': 'startup_model', 'cases': startup_cases,
        'experiment': 'GF-M31',
        'universe': 'one synthetic two-month subscription startup with opening customers, lead conversion, churn, a mid-month hire and one equity round, plus hire, churn, threshold and invalid-input variants',
        'costs': 'exact integer minor units; customer counts and COGS rounded half-even; day-prorated salary; no taxes or debt',
        'horizon': 'monthly periods from 2026-01-01 through 2026-02-28 with 15-day postpaid collection delay',
        'baseline': 'session03-independent-startup-hand-reference',
        'cutoff': lambda c: c['startDate'],
        'vintage': lambda c: c['scenarioId'] + '/' + c['sourceObservedOn'],
        'units': {
            'periods.0.activeCustomers': 'customers', 'periods.0.hiringCostMinor': MONEY,
            'periods.0.netIncomeMinor': MONEY, 'periods.0.closingCashMinor': MONEY,
            'periods.1.cohorts.0.customers': 'customers', 'periods.1.receiptsMinor': MONEY,
            'periods.1.closingEquityMinor': MONEY, 'periods.1.balanceSheetResidualMinor': MONEY,
            'periods.1.closingCashMinor': MONEY, 'periods.1.activeCustomers': 'customers',
            'periods.1.netIncomeMinor': MONEY, 'additionalFundingToThresholdMinor': MONEY,
            'projection.thresholdCrossing.date': 'ISO calendar date', 'errorCode': CODE, 'field': FIELD,
        },
    },
    'financed-startup': {
        'module': 'financed_startup', 'entry': 'financed_startup_model', 'cases': financed_startup_cases,
        'experiment': 'GF-M31',
        'universe': 'one synthetic three-month pre-revenue startup with a single amortizing term loan, plus rate, spread, draw-size and invalid-term variants',
        'costs': 'exact integer minor units; ACT/365F interest accrued per month and rounded half-even; no fees or sweep',
        'horizon': 'monthly periods from 2026-01-01 through 2026-03-31 with month-end debt settlement',
        'baseline': 'session03-independent-financed-startup-hand-reference',
        'cutoff': lambda c: c['operating']['startDate'],
        'vintage': lambda c: c['operating']['scenarioId'] + '/' + c['operating']['sourceObservedOn'],
        'units': {
            'periods.0.interestExpenseMinor': MONEY, 'periods.0.closingCashMinor': MONEY,
            'periods.1.interestExpenseMinor': MONEY, 'periods.2.interestExpenseMinor': MONEY,
            'periods.2.closingCashMinor': MONEY, 'periods.2.closingDebtPrincipalMinor': MONEY,
            'periods.2.closingEquityMinor': MONEY, 'periods.2.balanceSheetResidualMinor': MONEY,
            'computationStatus': 'tagged financed-startup outcome', 'blockedPeriodIndex': 'period index',
            'computedHorizonMonths': 'months', 'periods.1.closingDebtPrincipalMinor': MONEY,
            'periods.1.debtFundingShortfallMinor': MONEY, 'errorCode': CODE, 'field': FIELD,
        },
    },
    'vc-valuation': {
        'module': 'vc_valuation', 'entry': 'vc_valuation', 'cases': vc_valuation_cases,
        'experiment': 'GF-M32',
        'universe': 'one synthetic VC-method deal (revenue multiple exit, two dilution rounds, 10x MOIC target) with net-debt, annual-rate, dilution, feasibility and invalid-term variants',
        'costs': 'exact rationals; post-money rounded half-even to minor units; no fees',
        'horizon': 'valuation 2026-01-01 to supplied exit 2030-12-31 (five 365-day years)',
        'baseline': 'session03-independent-vc-valuation-hand-reference',
        'cutoff': lambda c: c['valuationDate'],
        'vintage': lambda c: c['valuationDate'] + '/' + c['exitDate'],
        'units': {
            'exitEnterpriseValueExactMinor': EXACT_MONEY, 'retention': RATIO, 'impliedPostMoneyMinor': MONEY,
            'impliedPreMoneyMinor': MONEY, 'requiredCurrentOwnership': RATIO, 'requiredExitOwnership': RATIO,
            'targetProceedsResidualExactMinor': EXACT_MONEY, 'feasibility': 'tagged ownership feasibility',
            'exitEquityValueExactMinor': EXACT_MONEY, 'targetMoic': RATIO,
            'impliedPostMoneyExactMinor': EXACT_MONEY, 'prePlusInvestmentResidualMinor': MONEY,
            'computationStatus': 'tagged VC valuation outcome', 'reason': 'tagged undefined-valuation reason',
            'errorCode': CODE, 'field': FIELD,
        },
    },
}
