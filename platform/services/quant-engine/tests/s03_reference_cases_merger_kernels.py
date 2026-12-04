"""Session 03 hand-derived reference cases for GF-M21 merger post-close forecast and accrual balance
sheets, GF-M22 multi-period and actual-day accretion/dilution, and GF-M28 purchase-accounting journals.

Expected values are derived independently in each case's reference text; no producer output is copied.
All five profiles share one synthetic deal (buyer 500 cash/500 other/200 debt/100 other liabilities/700
equity, 100 units at 10; target book 60/20/40; consideration 100 cash + 50 stock + 20 contingent; one
technology asset FV 100 over 3 months vs book 60 over 3 months; 100 new 12% ACT/365F term loan repaid
30/30/40; 5 transaction + 5 financing fees; Jan-Mar 2026 monthly reports).
"""
import copy
import json
from pathlib import Path

from build_s02_reference_studies import case, error, mutate
from purchase_journal_cases import bind_documents

TESTS = Path(__file__).parent


def fixture(name, index=0):
    cases = json.loads((TESTS / f'{name}-fixtures.json').read_text())['cases']
    return copy.deepcopy(cases[index]['input'])


def forecast():
    return fixture('merger-forecast')


def accrual():
    return fixture('merger-accrual')


def accretion():
    return fixture('accretion-forecast')


def dated():
    s = fixture('accretion-dated-sensitivity')
    return {'forecast': s['sensitivity']['baseForecast'], 'splitEvents': [],
            'shareTimingPolicy': s['shareTimingPolicy'], 'sourceIdentities': s['sourceIdentities']}


def journals():
    return fixture('purchase-journals')


def ratio(numerator, denominator=1):
    return {'numerator': str(numerator), 'denominator': str(denominator)}


def midmonth_close(f):
    """Close 2026-01-16; first fair/book month-end charge 2026-02-28; book charges 0/20/20 by report."""
    tx = f['transaction']
    tx['closingDate'] = '2026-01-16'
    tx['allocation'].update(valuationDate='2026-01-16', amortizationStartDate='2026-02-01')
    f['stepup']['allocation'] = copy.deepcopy(tx['allocation'])
    f['acquisitionDebt']['periods'][0]['startDate'] = '2026-01-16'
    for period, book in zip(f['periods'], ('0', '20', '20')):
        period['targetBookAmortizationIncludedMinor'] = book
    f['periods'][0]['buyerPostCloseNetIncomeMinor'] = '5'


def funding_failure(f):
    f['periods'][0]['buyerPostCloseOperatingCashMinor'] = '-1000'


BASE = ('Closing: fees 5+5=10, uses 100+10=110 = sources 100 debt + 10 existing cash, retained 0; cash 500-10=490; '
        'equity 700+50-10=740. Fair charges round_half_even(100k/3) cumulative 33/67/100 -> 33/34/33 vs book 20/20/20 '
        '-> incremental 13/14/13. Report NI before financing 10+4+2-incremental = 3/2/3. Loan interest '
        '100*12%*31/365=1.02->1, 70*12%*28/365=0.64->1, 40*12%*31/365=0.41->0; operating cash 12+8+2=22 each report.')


def merger_forecast_cases():
    def amort_shield(f):
        for period in f['periods']:
            period['incomeAmortizationTaxShieldPpm'] = 250000

    def cash_yield(f):
        for period in f['periods']:
            period['afterTaxCashYieldPpmPerPeriod'] = 100000

    return [
        case('reference-three-report-postclose', forecast(),
             BASE + ' Report 1 NI 3-1-10 closing fees=-8; cash 490+22-1-30=481; report 2 cash 481+22-31=472; '
             'report 3 cash 472+22-40=454 and loan fully repaid.',
             computationStatus='computed_provisional', closing__closingBalanceSheet__cashMinor='490',
             periods__0__incrementalPretaxAmortizationMinor='13', periods__0__reportedNetIncomePostedMinor='-8',
             periods__0__acquisitionInterestAccruedMinor='1', periods__2__closingCashMinor='454',
             periods__2__acquisitionDebtClosingMinor='0'),
        case('amortization-income-tax-shield', mutate(forecast, lambda f: amort_shield(f)),
             'A 25% income amortization shield keeps 75% of incremental charges: 9.75/10.5/9.75. NI 16-9.75-1-10=-4.75 '
             '-> half-even -5; 16-10.5-1=4.5 -> half-even 4. No cash tax receipt is supplied, so cash is unchanged.',
             periods__1__afterTaxIncrementalAmortizationExactMinor=ratio(21, 2),
             periods__0__reportedNetIncomePostedMinor='-5', periods__1__reportedNetIncomePostedMinor='4'),
        case('lost-cash-yield', mutate(forecast, lambda f: cash_yield(f)),
             '10% after-tax yield on 10 existing cash used = 1 per report, deducted from both income and cash: '
             'NI report 2 = 2-1-1 = 0; closing cash 454-3 = 451.',
             periods__0__lostCashYieldExactMinor=ratio(1), periods__1__reportedNetIncomePostedMinor='0',
             periods__2__closingCashMinor='451'),
        case('midmonth-close-partial-report', mutate(forecast, midmonth_close),
             'Close 2026-01-16: owned 16 of 31 days; units 100+5*16/31=3180/31; synergy 2*16/31=32/31; no month-end '
             'charge in the owned window. NI 10+4+32/31-1 interest(100*12%*16/365=0.53->1)-10 fees = 125/31. Cash '
             '12+8+32/31=652/31 -> 21; closing 490+21-1-30=480.',
             periods__0__ownedPeriodFraction=ratio(16, 31), periods__0__weightedAverageUnitsExact=ratio(3180, 31),
             periods__0__reportedNetIncomeExactMinor=ratio(125, 31), periods__0__closingCashMinor='480'),
        case('first-report-funding-shortfall', mutate(forecast, funding_failure),
             'Operating cash -1000+8+2=-990 takes cash to 490-990=-500; interest 1 and principal 30 unpaid; shortfall '
             '31 + reserve gap 500 = 531; debt schedule stops after report 1 so 2 reports are uncomputed.',
             computationStatus='blocked_debt_funding', uncomputedPeriodCount=2,
             periods__0__fundingShortfallMinor='531'),
        case('book-charge-context-mismatch',
             mutate(forecast, lambda f: f['periods'][0].update(targetBookAmortizationIncludedMinor='19')),
             'Supplied target NI includes 19 of book amortization but the book schedule charges 20 in January.',
             **error('TARGET_BOOK_CHARGE_CONTEXT', 'period')),
        case('new-draw-unsupported',
             mutate(forecast, lambda f: f['acquisitionDebt']['periods'][0]['actions'][0].update(drawMinor='1')),
             'The forecast policy admits no new acquisition-debt draws.',
             **error('UNSUPPORTED_FORECAST_NEW_DRAWS', 'actions')),
    ]


def merger_accrual_cases():
    def dtl_benefit(c):
        c['forecast']['periods'][0]['incomeAmortizationTaxShieldPpm'] = 500000
        c['periodBridges'][0]['liabilityChanges'][1]['changeMinor'] = '-6'

    def payables_plug(c):
        c['periodBridges'][0]['liabilityChanges'][0]['changeMinor'] = '5'

    def impairment(c):
        c['periodBridges'][0]['assetChanges'][3]['changeMinor'] = '-10'

    def bad_role(c):
        c['openingLedger']['assets'][0]['role'] = 'cash'

    return [
        case('reference-three-statement-roll', accrual(),
             BASE + ' Opening ledger reconciles: assets 100+400+100+100=700, liabilities 100+10+20=130, equity 540+200. '
             'Post-close NI excluding already-booked closing fees 3-1=2, 2-1=1, 3-0=3 -> retained 202/203/206. Other '
             'assets +14 receivables less fair charge: 700-19=681, 681-20=661, 661-19=642. Debt 220 static + loan '
             '70/40/0. Report 3: 454+642-220-130-746 = 0.',
             computationStatus='computed_provisional', periods__0__closingBalanceSheet__retainedEarningsMinor='202',
             periods__0__closingBalanceSheet__debtMinor='290', periods__1__closingBalanceSheet__otherAssetsMinor='661',
             periods__2__closingBalanceSheet__cashMinor='454', periods__2__closingBalanceSheet__equityMinor='746',
             periods__2__closingBalanceSheet__residualMinor='0'),
        case('deferred-tax-benefit-half-even', mutate(accrual, dtl_benefit),
             'A 50% amortization shield in report 1 gives exact post-close NI 10+4+2-6.5-1 = 8.5 -> half-even 8 '
             '(difference -1/2). Retained +8 instead of +2 needs an explicit 6 deferred-tax release: liabilities '
             '130-6=124; cash bridge 8+19-6-30+9=0. Retained 208+1+3=212 -> equity 752 after report 3.',
             periods__0__postCloseRetainedEarningsAdditionMinor='8',
             periods__0__retainedEarningsPostingDifferenceExactMinor=ratio(-1, 2),
             periods__0__closingBalanceSheet__otherLiabilitiesMinor='124',
             periods__2__closingBalanceSheet__equityMinor='752'),
        case('payables-change-cannot-be-a-plug', mutate(accrual, payables_plug),
             'An unsupported +5 payables change in report 1: 481+681-290-135-742 = -5; cash bridge '
             '2+19+5-30+9 = 5. No report is computed.',
             forecastBalanceSheetStatus='unavailable_unreconciled_accrual_bridge',
             detail={'periodIndex': 0, 'balanceSheetResidualMinor': '-5', 'cashBridgeResidualMinor': '5'},
             uncomputedPeriodCount=3),
        case('goodwill-impairment-policy-required', mutate(accrual, impairment),
             'A goodwill change needs an impairment policy; the model refuses rather than booking it.',
             forecastBalanceSheetStatus='unavailable_goodwill_impairment_policy_required', detail='goodwill'),
        case('new-borrowing-contract-required',
             mutate(accrual, lambda c: c['forecast']['acquisitionDebt']['periods'][0]['actions'][0].update(drawMinor='1')),
             'A new draw needs explicit borrowing terms; balance sheets are unavailable before the forecast runs.',
             computationStatus='unavailable_accrual_balance_sheets',
             forecastBalanceSheetStatus='unavailable_new_borrowing_contract_required'),
        case('unknown-accrual-policy', mutate(accrual, lambda c: c.update(accrualPolicy='plug_to_cash')),
             'Only the explicit-bridge half-even policy is defined.', **error('ACCRUAL_POLICY', 'accrualPolicy')),
        case('undefined-asset-role', mutate(accrual, bad_role),
             'Cash is carried by the forecast, not as a ledger asset role.',
             **error('ACCRUAL_ACCOUNT_ID_OR_ROLE', 'assets')),
    ]


EPS = ('Reported NI -8/1/3 on 105 weighted units (100 buyer + 50/10 = 5 issued, owned all period); standalone '
       '10/100 = 1/10.')


def accretion_forecast_cases():
    def split(c):
        c['splitEvents'] = [{'date': '2026-03-01', 'numerator': 2, 'denominator': 1}]

    def zero(c):
        c['forecast']['periods'][0].update(buyerFullPeriodNetIncomeMinor='0', buyerPostCloseNetIncomeMinor='0')

    return [
        case('reference-three-report-eps', accretion(),
             EPS + ' EPS -8/105; change -8/105-1/10=-37/210; relative -37/21. Break-even synergy 2+(105/10+8)/1 = 41/2, '
             'ceiling 21; report 3 EPS 3/105=1/35; residual at break-even 0.',
             periods__0__standaloneEps=ratio(1, 10), periods__0__proFormaEps=ratio(-8, 105),
             periods__0__relativeChange=ratio(-37, 21), periods__0__breakEvenFullPeriodAfterTaxSynergyMinor=ratio(41, 2),
             periods__0__integerSynergyMinorAtOrAboveBreakEven='21', periods__0__breakEvenEpsResidual=ratio(0),
             periods__2__proFormaEps=ratio(1, 35)),
        case('report-boundary-split', mutate(accretion, split),
             '2:1 split at 2026-03-01 doubles report-3 units: 210 weighted, 200 standalone; EPS 3/210=1/70, '
             'standalone 10/200=1/20; relative (1/70-1/20)/(1/20) = -5/7.',
             periods__2__cumulativeSplitFactor=ratio(2), periods__2__standaloneEps=ratio(1, 20),
             periods__2__proFormaEps=ratio(1, 70), periods__2__relativeChange=ratio(-5, 7)),
        case('integer-break-even-synergy',
             mutate(accretion, lambda c: c['forecast']['periods'][0].update(fullPeriodAfterTaxSynergyMinor='21')),
             'Synergy 21 adds 19 to report-1 NI: 10+4+21-13-1-10 = 11; EPS 11/105 vs 1/10: change 1/210, relative 1/21.',
             periods__0__proFormaEps=ratio(11, 105), periods__0__relativeChange=ratio(1, 21)),
        case('zero-standalone-baseline', mutate(accretion, zero),
             'Standalone NI 0: NI 0+4+2-13-1-10 = -18; relative change undefined; break-even 2+(0+18) = 20.',
             periods__0__relativeChange=None, periods__0__relativeChangeStatus='undefined_zero_baseline',
             periods__0__integerSynergyMinorAtOrAboveBreakEven='20'),
        case('funding-blocked-no-eps', mutate(accretion, lambda c: funding_failure(c['forecast'])),
             'Report-1 operating cash -990 leaves mandatory debt service unpaid; no EPS is reported.',
             computationStatus='blocked_debt_funding', periods=None),
        case('split-off-report-boundary',
             mutate(accretion, lambda c: c.update(splitEvents=[{'date': '2026-01-02', 'numerator': 2, 'denominator': 1}])),
             'This contract applies splits only at report starts.',
             **error('SPLIT_REPORT_BOUNDARY_REQUIRED', 'date')),
        case('zero-split-numerator',
             mutate(accretion, lambda c: c.update(splitEvents=[{'date': '2026-02-01', 'numerator': 0, 'denominator': 1}])),
             'Split ratio terms must be integers in [1, 1000000].', **error('INVALID_INTEGER', 'splitNumerator')),
    ]


def accretion_dated_cases():
    def midsplit(c):
        c['splitEvents'] = [{'date': '2026-01-20', 'numerator': 2, 'denominator': 1}]

    def reverse(c):
        c['splitEvents'] = [{'date': '2026-02-15', 'numerator': 1, 'denominator': 2}]

    return [
        case('reference-intraperiod-split', mutate(dated, midsplit),
             EPS + ' 2:1 on 2026-01-20: 19 days at 100/105 units then 12 days at 200/210. Buyer (1900+2400)/31 = 4300/31; '
             'total (1995+2520)/31 = 4515/31. Standalone 10*31/4300 = 31/430; EPS -8*31/4515 = -248/4515; relative '
             '-37/21 (both bases scale together); break-even 2+4515/430+8 = 41/2. Report 2: 210 units.',
             periods__0__weightedStandaloneBuyerUnits=ratio(4300, 31), periods__0__weightedAverageUnits=ratio(4515, 31),
             periods__0__standaloneEps=ratio(31, 430), periods__0__proFormaEps=ratio(-248, 4515),
             periods__0__relativeChange=ratio(-37, 21), periods__0__segments__1__days=12,
             periods__1__weightedAverageUnits=ratio(210)),
        case('midmonth-close-actual-days', mutate(dated, lambda c: midmonth_close(c['forecast'])),
             'Close 2026-01-16: 15 days at 100 units, 16 days at 105 -> 3180/31; standalone units 100. NI 125/31 '
             '(10+4+32/31-1-10). EPS 125/3180 = 25/636. Break-even 2+(318/31-125/31)/(16/31) = 2+193/16 = 225/16, '
             'ceiling 15.',
             periods__0__weightedStandaloneBuyerUnits=ratio(100), periods__0__weightedAverageUnits=ratio(3180, 31),
             periods__0__proFormaEps=ratio(25, 636), periods__0__breakEvenFullPeriodAfterTaxSynergyMinor=ratio(225, 16),
             periods__0__integerSynergyMinorAtOrAboveBreakEven='15'),
        case('intraperiod-reverse-split', mutate(dated, reverse),
             '1:2 on 2026-02-15 halves units for 14 of 28 February days: buyer (100+50)/2 = 75, total (105+52.5)/2 = '
             '315/4; report-2 NI 1 -> EPS 4/315. Report 3 stays at 52.5 = 105/2.',
             periods__1__weightedStandaloneBuyerUnits=ratio(75), periods__1__weightedAverageUnits=ratio(315, 4),
             periods__1__proFormaEps=ratio(4, 315), periods__1__closingSplitFactor=ratio(1, 2),
             periods__2__weightedAverageUnits=ratio(105, 2)),
        case('funding-blocked-no-eps', mutate(dated, lambda c: funding_failure(c['forecast'])),
             'Report-1 operating cash -990 leaves mandatory debt service unpaid; no EPS is reported.',
             computationStatus='blocked_debt_funding', periods=None),
        case('retrospective-policy-rejected',
             mutate(dated, lambda c: c.update(shareTimingPolicy='retrospective_restatement_inferred')),
             'Only the prospective actual-day policy is defined.',
             **error('SHARE_TIMING_POLICY_REQUIRED', 'shareTimingPolicy')),
        case('split-at-horizon-end',
             mutate(dated, lambda c: c.update(splitEvents=[{'date': '2026-04-01', 'numerator': 2, 'denominator': 1}])),
             'The horizon is [2026-01-01, 2026-04-01); a split on the exclusive end is outside it.',
             **error('DATED_SPLIT_ORDER_OR_HORIZON', 'date')),
    ]


def purchase_journals_cases():
    def higher_book(c):
        c['stepup']['bookAssets'][0]['bookValueMinor'] = '90'
        c['stepup']['bookEquityMinor'] = '70'
        bind_documents(c)

    def longer_life(c):
        c['stepup']['allocation']['assets'][0]['usefulLifeMonths'] = 6
        bind_documents(c)

    def no_financing_fee(c):
        c['policy']['financingFeesMinor'] = '0'
        bind_documents(c)

    def tamper(c):
        c['evidence'][0]['content'] += ' edited'

    return [
        case('reference-opening-fees-and-amortization', journals(),
             'Goodwill 170-(100-20-10)=100. Opening debits: technology 100-60=40, goodwill 100, target book equity 40 '
             '= 180; credits: debt 20-15=5, deferred tax 10-5=5, cash 100, stock 50, contingent 20 = 180. Fees 5 and 5. '
             'Incremental amortization 33-20, 34-20, 33-20 = 13/14/13.',
             computationStatus='computed_provisional', openingAdjustmentJournal__debitTotalMinor='180',
             openingAdjustmentJournal__lines__0__debitMinor='40', openingAdjustmentJournal__lines__1__debitMinor='100',
             openingAdjustmentJournal__residualMinor='0', closingExpenseJournals__1__debitTotalMinor='5',
             incrementalAmortizationJournals__1__incrementalChargeMinor='14'),
        case('higher-book-carrying-value', mutate(journals, higher_book),
             'Book technology 90 (equity 70): step-up 10, equity elimination 70, goodwill still 100 -> debits 180; '
             'book charge 30/month -> incremental 3/4/3.',
             openingAdjustmentJournal__debitTotalMinor='180', openingAdjustmentJournal__lines__0__debitMinor='10',
             openingAdjustmentJournal__lines__2__debitMinor='70',
             incrementalAmortizationJournals__1__incrementalChargeMinor='4'),
        case('longer-fair-life', mutate(journals, longer_life),
             'Fair life 6: cumulative half-even 100/6=16.67->17, 33.33->33, 50 -> charges 17/16/17 vs book 20 -> '
             '-3/-4/-3; month 1 debits the asset adjustment 3 and credits expense 3.',
             incrementalAmortizationJournals__0__incrementalChargeMinor='-3',
             incrementalAmortizationJournals__1__incrementalChargeMinor='-4',
             incrementalAmortizationJournals__0__debitTotalMinor='3'),
        case('zero-financing-fee', mutate(journals, no_financing_fee),
             'A zero financing fee produces an empty, explicitly zero journal.',
             closingExpenseJournals__1__debitTotalMinor='0', closingExpenseJournals__1__journalStatus='no_adjustment_zero'),
        case('missing-policy', mutate(journals, lambda c: c.update(policy=None)),
             'No accounting policy -> no journals.', computationStatus='blocked_accounting_policy_required',
             openingAdjustmentJournal=None),
        case('stale-fair-value-context',
             mutate(journals, lambda c: c['stepup']['allocation']['assets'][0].update(fairValueMinor='101')),
             'Fair value changed to 101 after the evidence was bound; only the fair-value context differs.',
             computationStatus='blocked_stale_evidence_context', detail=['fair_value:technology']),
        case('undefined-journal-basis',
             mutate(journals, lambda c: c['policy'].update(basis='inferred_gaap_or_ifrs')),
             'Only the 100% book-equity-elimination basis is defined.', **error('PURCHASE_JOURNAL_POLICY', 'basis')),
        case('tampered-evidence-content', mutate(journals, tamper),
             'Edited content no longer matches its declared content digest.',
             **error('EVIDENCE_CONTENT_DIGEST_MISMATCH', 'synthetic-document-1')),
    ]


USD = 'USD posted minor units'
EXACT_USD = 'USD exact rational minor units'
EPS_UNIT = 'exact rational USD minor units per weighted share'
UNITS = 'exact rational weighted shares'
COMMON = {'errorCode': 'controlled outcome code', 'field': 'input rejection field'}

STUDIES = {
    'merger-forecast': {
        'module': 'merger_forecast', 'entry': 'merger_forecast', 'cases': merger_forecast_cases,
        'experiment': 'GF-M21',
        'universe': 'Synthetic one-asset mixed-consideration acquisition with three monthly post-close reports, '
                    'varying tax shields, lost cash yield, mid-month close, funding and contract defects.',
        'costs': 'Exact rationals posted half-even to integer minor units; 5 transaction and 5 financing fees expensed '
                 'once; ACT/365F loan interest rounded half-even.',
        'horizon': 'Closing 2026-01-01 (or 2026-01-16) with monthly reports to 2026-04-01.',
        'baseline': 'session03-independent-merger-forecast-hand-reference',
        'cutoff': lambda c: c['transaction']['closingDate'],
        'vintage': lambda c: f"{c['transaction']['closingDate']}/{len(c['periods'])}-reports",
        'units': {**COMMON, 'computationStatus': 'tagged merger forecast outcome',
                  'closing.closingBalanceSheet.cashMinor': USD,
                  'periods.0.incrementalPretaxAmortizationMinor': USD,
                  'periods.0.reportedNetIncomePostedMinor': USD, 'periods.1.reportedNetIncomePostedMinor': USD,
                  'periods.0.acquisitionInterestAccruedMinor': USD, 'periods.0.closingCashMinor': USD,
                  'periods.2.closingCashMinor': USD, 'periods.2.acquisitionDebtClosingMinor': USD,
                  'periods.0.fundingShortfallMinor': USD,
                  'periods.1.afterTaxIncrementalAmortizationExactMinor': EXACT_USD,
                  'periods.0.lostCashYieldExactMinor': EXACT_USD,
                  'periods.0.reportedNetIncomeExactMinor': EXACT_USD,
                  'periods.0.ownedPeriodFraction': 'dimensionless exact rational',
                  'periods.0.weightedAverageUnitsExact': UNITS,
                  'uncomputedPeriodCount': 'report count'},
    },
    'merger-accrual': {
        'module': 'merger_accrual', 'entry': 'merger_accrual_forecast', 'cases': merger_accrual_cases,
        'experiment': 'GF-M21',
        'universe': 'Synthetic post-close ledger over the reference merger forecast with explicit receivable, '
                    'fair-charge and deferred-tax bridges, varying plugs, impairment, new borrowing and policy defects.',
        'costs': 'Exact integer minor units; post-close income posted half-even to retained earnings; no equity flows.',
        'horizon': 'Closing 2026-01-01 with monthly balance sheets to 2026-04-01.',
        'baseline': 'session03-independent-merger-accrual-hand-reference',
        'cutoff': lambda c: c['forecast']['transaction']['closingDate'],
        'vintage': lambda c: f"{c['forecast']['transaction']['closingDate']}/{len(c['forecast']['periods'])}-reports",
        'units': {**COMMON, 'computationStatus': 'tagged merger accrual outcome',
                  'forecastBalanceSheetStatus': 'tagged balance-sheet availability status',
                  'detail': 'unavailability detail', 'uncomputedPeriodCount': 'report count',
                  'periods.0.closingBalanceSheet.retainedEarningsMinor': USD,
                  'periods.0.closingBalanceSheet.debtMinor': USD,
                  'periods.0.closingBalanceSheet.otherLiabilitiesMinor': USD,
                  'periods.1.closingBalanceSheet.otherAssetsMinor': USD,
                  'periods.2.closingBalanceSheet.cashMinor': USD, 'periods.2.closingBalanceSheet.equityMinor': USD,
                  'periods.2.closingBalanceSheet.residualMinor': USD,
                  'periods.0.postCloseRetainedEarningsAdditionMinor': USD,
                  'periods.0.retainedEarningsPostingDifferenceExactMinor': EXACT_USD},
    },
    'accretion-forecast': {
        'module': 'accretion_forecast', 'entry': 'accretion_dilution_forecast', 'cases': accretion_forecast_cases,
        'experiment': 'GF-M22',
        'universe': 'Synthetic three-report EPS comparison over the reference merger forecast, varying a '
                    'report-boundary split, synergy, zero baseline and funding, plus split-term defects.',
        'costs': 'Exact rational EPS and break-even synergy; integer ceiling for the posted break-even.',
        'horizon': 'Closing 2026-01-01 with monthly reports to 2026-04-01.',
        'baseline': 'session03-independent-accretion-forecast-hand-reference',
        'cutoff': lambda c: c['forecast']['transaction']['closingDate'],
        'vintage': lambda c: f"{c['forecast']['transaction']['closingDate']}/{len(c['splitEvents'])}-splits",
        'units': {**COMMON, 'computationStatus': 'tagged accretion forecast outcome',
                  'periods': 'report rows (null when blocked)',
                  'periods.0.standaloneEps': EPS_UNIT, 'periods.0.proFormaEps': EPS_UNIT,
                  'periods.2.standaloneEps': EPS_UNIT, 'periods.2.proFormaEps': EPS_UNIT,
                  'periods.0.relativeChange': 'dimensionless exact rational',
                  'periods.2.relativeChange': 'dimensionless exact rational',
                  'periods.0.relativeChangeStatus': 'tagged relative-change status',
                  'periods.0.breakEvenFullPeriodAfterTaxSynergyMinor': EXACT_USD,
                  'periods.0.integerSynergyMinorAtOrAboveBreakEven': USD,
                  'periods.0.breakEvenEpsResidual': EPS_UNIT,
                  'periods.2.cumulativeSplitFactor': 'dimensionless exact rational'},
    },
    'accretion-dated': {
        'module': 'accretion_dated', 'entry': 'accretion_dilution_dated_forecast', 'cases': accretion_dated_cases,
        'experiment': 'GF-M22',
        'universe': 'Synthetic actual-day share-weighted EPS over the reference merger forecast, varying '
                    'intraperiod forward/reverse splits, a mid-month close and funding, plus policy/horizon defects.',
        'costs': 'Exact rational actual-day share weights, EPS and break-even synergy; no fractional-share rounding.',
        'horizon': 'Closing 2026-01-01 (or 2026-01-16) with monthly reports to 2026-04-01.',
        'baseline': 'session03-independent-accretion-dated-hand-reference',
        'cutoff': lambda c: c['forecast']['transaction']['closingDate'],
        'vintage': lambda c: f"{c['sourceIdentities']['transaction']}/{c['forecast']['transaction']['closingDate']}",
        'units': {**COMMON, 'computationStatus': 'tagged dated accretion outcome',
                  'periods': 'report rows (null when blocked)',
                  'periods.0.weightedStandaloneBuyerUnits': UNITS, 'periods.0.weightedAverageUnits': UNITS,
                  'periods.1.weightedStandaloneBuyerUnits': UNITS, 'periods.1.weightedAverageUnits': UNITS,
                  'periods.2.weightedAverageUnits': UNITS,
                  'periods.0.standaloneEps': EPS_UNIT, 'periods.0.proFormaEps': EPS_UNIT,
                  'periods.1.proFormaEps': EPS_UNIT,
                  'periods.0.relativeChange': 'dimensionless exact rational',
                  'periods.1.closingSplitFactor': 'dimensionless exact rational',
                  'periods.0.segments.1.days': 'calendar days',
                  'periods.0.breakEvenFullPeriodAfterTaxSynergyMinor': EXACT_USD,
                  'periods.0.integerSynergyMinorAtOrAboveBreakEven': USD},
    },
    'purchase-journals': {
        'module': 'purchase_journals', 'entry': 'purchase_accounting_journals', 'cases': purchase_journals_cases,
        'experiment': 'GF-M28',
        'universe': 'Synthetic one-asset one-liability purchase journals with digest-bound synthetic evidence, '
                    'varying book value, fair life and fees, plus missing/stale/tampered inputs.',
        'costs': 'Exact integer minor units; half-even cumulative straight-line schedules; fees expensed, no tax inferred.',
        'horizon': 'Valuation 2026-01-01 with three month-end incremental amortization journals.',
        'baseline': 'session03-independent-purchase-journals-hand-reference',
        'cutoff': lambda c: c['stepup']['allocation']['valuationDate'],
        'vintage': lambda c: f"{c['stepup']['allocation']['valuationDate']}/{len(c['evidence'])}-documents",
        'units': {**COMMON, 'computationStatus': 'tagged purchase journal outcome',
                  'detail': 'blocking evidence keys', 'openingAdjustmentJournal': 'journal (null when blocked)',
                  'openingAdjustmentJournal.debitTotalMinor': USD, 'openingAdjustmentJournal.residualMinor': USD,
                  'openingAdjustmentJournal.lines.0.debitMinor': USD,
                  'openingAdjustmentJournal.lines.1.debitMinor': USD,
                  'openingAdjustmentJournal.lines.2.debitMinor': USD,
                  'closingExpenseJournals.1.debitTotalMinor': USD,
                  'closingExpenseJournals.1.journalStatus': 'tagged journal status',
                  'incrementalAmortizationJournals.0.incrementalChargeMinor': USD,
                  'incrementalAmortizationJournals.1.incrementalChargeMinor': USD,
                  'incrementalAmortizationJournals.0.debitTotalMinor': USD},
    },
}
