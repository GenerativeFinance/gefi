"""Write Session 02 GF-M19..GF-M24 reference-study inputs with hand-derived expectations.

Inputs reuse the Session 03 fixture *inputs* (never their expected values or recorded outputs)
plus declared variants. Every expectation below is derived by hand in its reference text, or
for the binary64 GF-M20 lattice from the independent 50-digit recursion in
s02_crr_mpmath_reference.py (mpmath 1.3.0) with an absolute tolerance. Existing study inputs
are never overwritten.
"""
import copy
import json
import sys
from pathlib import Path

from build_s02_reference_studies import case, error

HERE = Path(__file__).parent
FOLDER = HERE / 'reference_studies'
DATE = '2026-12-04'
R = lambda n, d=1: {'numerator': str(n), 'denominator': str(d)}


def inputs(name):
    return [c['input'] for c in json.loads((HERE / f'{name}-fixtures.json').read_text())['cases']]


def variant(base, change):
    data = copy.deepcopy(base)
    change(data)
    return data


def tol(path, expected, tolerance):
    return {'path': path, 'expected': expected, 'absoluteTolerance': tolerance}


def liquidation_cases():
    base = inputs('liquidation')[0]

    def interim(c):
        c.update(openingCashMinor='0', estateCostsMinor='30')
        c['assets'] = [dict(id='plant', bookMinor='100', recoveryPpm=500000, saleCostsMinor='0', realisationDate='2026-09-01'),
                       dict(id='stock', bookMinor='33', recoveryPpm=333333, saleCostsMinor='1', realisationDate='2026-09-01'),
                       dict(id='tie', bookMinor='3', recoveryPpm=500000, saleCostsMinor='0', realisationDate='2026-12-31')]
        c['claims'] = [dict(id='senior', priority=0, allowedClaimMinor='50', contested=False)]

    return [
        case('reference-seniority', base,
             'Opening 20 - costs 20 = 0; plant 100 x 0.8 = 80 gross - 10 sale = 70 net. Senior rank 0 takes 50 of 70; junior gets 20 of 100 '
             '(ratio 1/5, 80 unpaid). Daily cash 0 on 2026-01-01 then 70 on 2026-06-01; no interim gap.',
             assets__0__grossRecoveryMinor='80', assets__0__netRecoveryMinor='70', netEstateCashMinor='70',
             claims__0__paidMinor='50', claims__1__paidMinor='20', claims__1__unpaidUnreservedMinor='80',
             claims__1__cashRecoveryRatio=R(1, 5), retainedResidualMinor='0', maximumInterimFundingGapMinor='0',
             conservationResidualMinor='0', computationStatus='computed'),
        case('contested-senior-reserved', variant(base, lambda c: c['claims'][0].update(contested=True)),
             'Contested senior 50 is reserved at its rank, not paid; junior still receives the remaining 20; senior cash ratio 0/50.',
             paidMinor='20', contestedReserveMinor='50', claims__0__paidMinor='0', claims__0__reservedMinor='50',
             claims__0__cashRecoveryRatio=R(0), conservationResidualMinor='0'),
        case('equal-rank-largest-remainder', variant(base, lambda c: c['claims'][1].update(priority=0)),
             'One rank of 150 shares 70: 50x70/150 = 23.33 and 100x70/150 = 46.67; floors 23+46 = 69, the one remaining unit goes to the '
             'larger fraction (junior) -> 23 / 47.',
             claims__0__paidMinor='23', claims__1__paidMinor='47', paidMinor='70', conservationResidualMinor='0'),
        case('exhausted-estate-funding-gap', variant(base, lambda c: c['assets'][0].update(recoveryPpm=0)),
             'Zero recovery: net 0 - 10 sale costs = -10; estate cash -10 -> terminal funding gap 10, interim minimum -10, nothing paid.',
             netEstateCashMinor='-10', terminalFundingGapMinor='10', maximumInterimFundingGapMinor='10', paidMinor='0',
             conservationResidualMinor='0'),
        case('interim-gap-half-even-recoveries', variant(base, interim),
             'Costs 30 at start from zero cash -> interim -30. 2026-09-01: plant 50 + stock 33x0.333333 = 10.999989 -> 11 - 1 = 10 '
             '(cash 30); 2026-12-31: tie 3x0.5 = 1.5 -> 2 half-even (cash 32). Senior paid 32 of 50 = 16/25; no terminal gap.',
             assets__1__grossRecoveryMinor='11', assets__2__grossRecoveryMinor='2', netEstateCashMinor='32',
             cashPointsBeforeDistribution=[{'date': '2026-01-01', 'cashBeforeDistributionsMinor': '-30'},
                                           {'date': '2026-09-01', 'cashBeforeDistributionsMinor': '30'},
                                           {'date': '2026-12-31', 'cashBeforeDistributionsMinor': '32'}],
             maximumInterimFundingGapMinor='30', terminalFundingGapMinor='0', claims__0__cashRecoveryRatio=R(16, 25)),
        case('surplus-retained', variant(base, lambda c: c['claims'][1].update(allowedClaimMinor='10')),
             'Claims 50 + 10 = 60 < 70: both paid in full and 10 is retained, not distributed to an undeclared residual holder.',
             paidMinor='60', retainedResidualMinor='10', claims__1__cashRecoveryRatio=R(1), conservationResidualMinor='0'),
        case('unresolved-priority-blocks', variant(base, lambda c: c['claims'][1].update(priority=None)),
             'An unknown rank blocks every allocation; the full 70 is retained.',
             computationStatus='blocked_unresolved_priorities', paidMinor='0', retainedResidualMinor='70', unresolvedPriorityCount=1),
        case('realisation-after-distribution', variant(base, lambda c: c['assets'][0].update(realisationDate='2027-01-01')),
             'A recovery after the distribution date is outside the estate window.', **error('ASSET_ID_DATE', 'plant')),
        case('negative-priority', variant(base, lambda c: c['claims'][0].update(priority=-1)),
             'Ranks are supplied integers 0..1000.', **error('INVALID_INTEGER', 'priority')),
        case('unsupported-priority-policy', variant(base, lambda c: c.update(priorityPolicy='pro_rata_all')),
             'Only the declared supplied-rank policy is implemented.', **error('LIQUIDATION_POLICY', 'policy')),
    ]


def merger_cases():
    cash, stock, mixed = inputs('merger')

    def stub(c):
        c['closingDate'] = '2026-07-01'
        c['allocation'].update(valuationDate='2026-07-01', amortizationStartDate='2026-07-01')

    stub_mixed = variant(mixed, stub)
    return [
        case('cash-deal', cash,
             'PPA: consideration 300 - (assets 40+160 - debt 50) = goodwill 150. Uses 300 + fees 10+5 = 315 = new debt 100 + cash 215. '
             'Cash 500-215+40 = 325; other assets 500+200-40+150 = 810; debt 200+100+50 = 350; other liabilities 100; equity 700-15 = 685. '
             'Full period: NI 100+40+20-10-10 (10% of 100) -4.3 (2% of 215) -15 = 120.7; OCF-NI = (120-100) + (60-40) '
             '+ amortization 10 = 50; financing 14.3.',
             purchaseAllocation__goodwillMinor='150', sourcesMinor='315', retainedFinancingCashMinor='0',
             closingBalanceSheet__cashMinor='325', closingBalanceSheet__otherAssetsMinor='810', closingBalanceSheet__debtMinor='350',
             closingBalanceSheet__otherLiabilitiesMinor='100', closingBalanceSheet__equityMinor='685', closingBalanceSheet__residualMinor='0',
             proFormaNetIncomeExactMinor=R(1207, 10), proFormaNetIncomeMinor='121', netIncomeToOperatingCashBridgeMinor=R(50),
             periodFinancingExpenseExactMinor=R(143, 10), closingUnitsExact=R(100)),
        case('stock-deal', stock,
             'Stock 300 at price 10 issues 30 units; cash use 15 funds fees. Cash 500-15+40 = 525; debt 250; equity 700+300-15 = 985. '
             'NI 100+40+20-10-0.3-15 = 134.7.',
             closingBalanceSheet__cashMinor='525', closingBalanceSheet__debtMinor='250', closingBalanceSheet__equityMinor='985',
             closingBalanceSheet__residualMinor='0', newUnitsExact=R(30), weightedAverageUnitsExact=R(130),
             proFormaNetIncomeExactMinor=R(1347, 10)),
        case('stub-period-mixed-deal', stub_mixed,
             'Close 2026-07-01: owned fraction 184/365. Weighted units 100 + 15x184/365 = 7852/73. NI 100 - 15 + (40+20-10-10-1.3)x184/365 '
             '= 190729/1825 (posted 105); OCF-NI bridge 20 + (20+10)x184/365 = 2564/73.',
             ownedPeriodFraction=R(184, 365), weightedAverageUnitsExact=R(7852, 73), proFormaNetIncomeExactMinor=R(190729, 1825),
             proFormaNetIncomeMinor='105', netIncomeToOperatingCashBridgeMinor=R(2564, 73), closingBalanceSheet__residualMinor='0'),
        case('retained-excess-financing', variant(cash, lambda c: c.update(newDebtMinor='150')),
             'Sources 365 - uses 315 = 50 retained: cash 375, debt 400; interest 15 -> NI 100+40+20-10-15-4.3-15 = 115.7.',
             retainedFinancingCashMinor='50', sourcesUsesResidualMinor='0', closingBalanceSheet__cashMinor='375',
             closingBalanceSheet__debtMinor='400', closingBalanceSheet__residualMinor='0', proFormaNetIncomeExactMinor=R(1157, 10)),
        case('funding-gap', variant(cash, lambda c: c.update(existingCashUseMinor='200')),
             'Sources 300 < uses 315: blocked with a 15 gap and no closing balance sheet.',
             computationStatus='blocked_insufficient_funding', fundingGapMinor='15', closingBalanceSheet=None),
        case('bargain-purchase-review', variant(cash, lambda c: c['allocation'].update(cashConsiderationMinor='100')),
             'Consideration 100 < net identifiable 150: bargain 50 requires review, so no closing bridge is produced.',
             computationStatus='blocked_purchase_accounting_review', purchaseAllocation__bargainAmountRequiringReviewMinor='50',
             closingBalanceSheet=None),
        case('existing-cash-exceeded', variant(cash, lambda c: c.update(existingCashUseMinor='600')),
             'Cannot use 600 of 500 buyer cash.', **error('EXISTING_CASH_EXCEEDED', 'existingCashUseMinor')),
        case('unbalanced-buyer', variant(cash, lambda c: c['buyer'].update(equityMinor='701')),
             'Buyer 1000 assets != 1001 liabilities+equity.', **error('STANDALONE_BALANCE_SHEET', 'buyer_target')),
        case('noncontrolling-interest-unsupported', variant(cash, lambda c: c['allocation'].update(noncontrollingFairValueMinor='10')),
             'Only new 100% acquisitions are supported.', **error('UNSUPPORTED_PREVIOUS_OR_NCI', 'allocation')),
    ], stub_mixed


def accretion_cases(stub_mixed):
    cash, stock, mixed = inputs('accretion-dilution')
    wrap = lambda t: {'transaction': copy.deepcopy(t)}
    return [
        case('cash-deal', cash,
             'Standalone 100/100 = 1; pro forma 120.7/100 = 1207/1000 (+20.7%). Break-even synergy s: 100 = 120.7 + (s-20) -> s = -0.7.',
             eps__standalone=R(1), eps__proForma=R(1207, 1000), eps__absoluteChange=R(207, 1000), eps__relativeChange=R(207, 1000),
             eps__relativeChangeStatus='defined', breakEvenFullPeriodAfterTaxSynergyMinor=R(-7, 10), breakEvenEpsResidual=R(0)),
        case('stock-deal', stock, 'Pro forma 134.7/130 = 1347/1300; break-even 20 + (130 - 134.7) = 15.3.',
             eps__proForma=R(1347, 1300), eps__relativeChange=R(47, 1300), breakEvenFullPeriodAfterTaxSynergyMinor=R(153, 10)),
        case('mixed-deal', mixed, 'NI 100+40+20-10-10-1.3-15 = 123.7 over 115 units; break-even 20 + (115 - 123.7) = 11.3.',
             eps__proForma=R(1237, 1150), eps__relativeChange=R(87, 1150), breakEvenFullPeriodAfterTaxSynergyMinor=R(113, 10)),
        case('stub-period-dilution', wrap(stub_mixed),
             '(190729/1825)/(7852/73) = 190729/196300, change -5571/196300. Break-even 20 + (7852/73 - 190729/1825)/(184/365) '
             '= 20 + 5571/920 = 23971/920.',
             eps__proForma=R(190729, 196300), eps__absoluteChange=R(-5571, 196300), eps__relativeChange=R(-5571, 196300),
             breakEvenFullPeriodAfterTaxSynergyMinor=R(23971, 920), breakEvenEpsResidual=R(0)),
        case('zero-baseline', wrap(variant(cash['transaction'], lambda t: t['buyer'].update(fullPeriodNetIncomeMinor='0'))),
             'Standalone 0: change 20.7/100 is reported but the percentage is undefined; break-even 20 + (0 - 20.7) = -0.7.',
             eps__standalone=R(0), eps__proForma=R(207, 1000), eps__relativeChange=None,
             eps__relativeChangeStatus='undefined_zero_baseline', breakEvenFullPeriodAfterTaxSynergyMinor=R(-7, 10)),
        case('negative-baseline', wrap(variant(cash['transaction'], lambda t: t['buyer'].update(fullPeriodNetIncomeMinor='-50'))),
             'Standalone -1/2; NI -50 + 20.7 = -29.3 -> pro forma -293/1000, change +207/1000, no percentage on a negative base; '
             'break-even 20 + (-50 - (-29.3)) = -0.7.',
             eps__standalone=R(-1, 2), eps__proForma=R(-293, 1000), eps__absoluteChange=R(207, 1000), eps__relativeChange=None,
             eps__relativeChangeStatus='undefined_negative_baseline', breakEvenFullPeriodAfterTaxSynergyMinor=R(-7, 10)),
        case('blocked-funding', wrap(variant(cash['transaction'], lambda t: t.update(existingCashUseMinor='200'))),
             'The merger bridge is blocked, so no EPS is computed.', computationStatus='blocked_insufficient_funding', eps=None),
        case('extra-field', variant(cash, lambda c: c.update(scenario='x')), 'Only the transaction is accepted.',
             **error('INPUT_FIELDS', 'accretionDilution')),
    ]


def lbo_cases():
    base = inputs('lbo')[0]

    def stub(c):
        c['debt']['periods'][0]['endExclusive'] = '2026-07-01'

    return [
        case('sweep-and-exit', base,
             'Sources 200 + 100 = uses 300. Interest 200 x 10% x 365/365 = 20 paid from OCF 60; 40 swept -> principal 160. '
             'Exit 400 - fees 10 - creditors 160 = 230 equity; MOIC 2.3; one-year IRR 1.3; DSCR 60/20 = 3.',
             entryFundingResidualMinor='0', exitAvailableMinor='400', creditorPayoutMinor='160', equityProceedsMinor='230',
             exitResidualMinor='0', solvencyStatus='covered', moic=R(23, 10), debtServiceCoverage=[R(3)],
             sponsorCashFlows=[{'date': '2026-01-01', 'amountMinor': '-100'}, {'date': '2027-01-01', 'amountMinor': '230'}]),
        case('early-exit-stub', variant(base, stub),
             'Exit after 181 days: interest 200 x 10% x 181/365 = 9.918 -> 10 half-even; sweep 50 -> 150. Equity 400-10-150 = 240, '
             'MOIC 12/5; IRR 2.4^(365/181)-1 = 4.8441900054240188 (mpmath); DSCR 60/10 = 6.',
             exitDate='2026-07-01', creditorPayoutMinor='150', equityProceedsMinor='240', moic=R(12, 5), debtServiceCoverage=[R(6)]),
        case('insolvent-exit', inputs('lbo')[1],
             'Exit 100 - fees 10 = 90 < 160 owed: creditors 90, unpaid 70, equity 0; IRR undefined for a total loss.',
             creditorPayoutMinor='90', unpaidCreditorMinor='70', equityProceedsMinor='0', solvencyStatus='insolvent', moic=R(0)),
        case('exit-costs-exceed-value', variant(base, lambda c: c.update(exitEnterpriseValueMinor='5')),
             'Available 5 pays 5 of 10 exit costs; 5 costs and all 160 debt unpaid.',
             exitCostsPaidMinor='5', unpaidExitCostsMinor='5', creditorPayoutMinor='0', unpaidCreditorMinor='160', solvencyStatus='insolvent'),
        case('unfunded-entry', inputs('lbo')[2], 'Sources 299 != uses 300: blocked before any return.',
             entryFundingResidualMinor='-1', computationStatus='blocked_entry_funding', equityProceedsMinor=None, irr=None),
        case('exit-beyond-periods', variant(base, lambda c: c.update(exitPeriodCount=2)), 'Only one debt period is supplied.',
             **error('EXIT_PERIOD', 'exitPeriodCount')),
        case('unsupported-policy', variant(base, lambda c: c.update(transactionPolicy='interim_dividends')),
             'Interim equity flows are outside the declared policy.', **error('LBO_POLICY', 'transactionPolicy')),
    ]


def mbo_cases():
    none, half, full = inputs('mbo')

    def mixed_management(c):
        c.update(sponsorCashMinor='60', managementCashMinor='20', managementRolloverMinor='20')

    return [
        case('no-incentive-rollover', none,
             'LBO equity 230; common 80:20 -> 184 / 46. Rollover 20 is noncash, so seller cash is 300 - 20 = 280.',
             newCashEquityMinor='80', noncashRolloverMinor='20', cashSellerConsiderationMinor='280',
             stakeholderPayouts={'sponsor': '184', 'managementCommon': '46', 'managementIncentive': '0'}, payoutResidualMinor='0',
             commonOwnership__sponsor=R(4, 5)),
        case('half-vested-incentive', half,
             'Incentive (230-100) x 10% x 50% = 6.5; common 223.5 -> 178.8 / 44.7. Largest remainder of 230: floors 178+44+6 = 228, '
             'two units to fractions .8 and .7 -> 179 / 45 / 6.',
             exactPayoutsMinor__managementIncentive=R(13, 2), exactPayoutsMinor__sponsor=R(894, 5),
             stakeholderPayouts={'sponsor': '179', 'managementCommon': '45', 'managementIncentive': '6'}),
        case('fully-vested-incentive', full,
             'Incentive 13; common 217 -> 173.6 / 43.4; one remaining unit to .6 -> 174 / 43 / 13. Management 56 of 230 = 28/115; '
             'sponsor MOIC 174/80, management 56/20.',
             stakeholderPayouts={'sponsor': '174', 'managementCommon': '43', 'managementIncentive': '13'},
             effectiveManagementProceedsShare=R(28, 115), returnMetrics__sponsor__moic=R(87, 40),
             returnMetrics__management__moic=R(14, 5)),
        case('management-cash-and-rollover', variant(full, mixed_management),
             'Sponsor 60, management 20 cash + 20 rollover: ownership 3/5 : 2/5. Common 217 -> 130.2 / 86.8; remaining unit to .8 -> '
             '130 / 87 / 13; management economic investment 40, payout 100, MOIC 5/2.',
             newCashEquityMinor='80', commonOwnership__management=R(2, 5),
             stakeholderPayouts={'sponsor': '130', 'managementCommon': '87', 'managementIncentive': '13'},
             returnMetrics__management__economicInvestmentIncludingRolloverMinor='40', returnMetrics__management__moic=R(5, 2)),
        case('hurdle-neighbour', variant(full, lambda c: c.update(incentiveHurdleMinor='229')),
             'One unit above the hurdle: (230-229) x 10% = 1/10 exact incentive.', exactPayoutsMinor__managementIncentive=R(1, 10)),
        case('insolvent-exit', variant(none, lambda c: c['transaction'].update(exitEnterpriseValueMinor='100')),
             'LBO equity 0: every stakeholder payout is 0 and the management proceeds share is undefined.',
             stakeholderPayouts={'sponsor': '0', 'managementCommon': '0', 'managementIncentive': '0'},
             effectiveManagementProceedsShare=None),
        case('blocked-entry', variant(none, lambda c: (c.update(sponsorCashMinor='79'), c['transaction'].update(equityInvestmentMinor='99'))),
             'Equity 99 reconciles to the stakeholders but not to entry uses 300; the LBO is blocked, so no payouts.',
             computationStatus='blocked_entry_funding', stakeholderPayouts=None),
        case('rollover-unreconciled', variant(none, lambda c: c.update(managementRolloverMinor='21')),
             'Stakeholder equity 101 != transaction equity 100.', **error('MBO_EQUITY_RECONCILIATION', 'transaction')),
        case('unsupported-allocation-policy', variant(none, lambda c: c.update(allocationPolicy='ratchet')),
             'Only the declared common-then-vested-incentive rule.', **error('MBO_POLICY', 'allocationPolicy')),
    ]


def real_options_cases():
    delay, expand, abandon = inputs('real-options')

    def lattice(c, **changes):
        out = copy.deepcopy(c)
        out.update(annualRiskFreeRatePpm=50000, annualVolatilityPpm=200000)
        out.update(changes)
        return out

    cases = [
        case('zero-vol-delay', delay, 'r = q = 0: exercising now gives 120-100 = 20 and waiting never adds value; first best step 0.',
             optionValueMinor=20.0, restrictedPolicyValueMinor=20.0, incrementalFlexibilityMinor=0.0, rootAction='delay',
             method='deterministic_zero_volatility_limit', physicalProbability=None),
        case('zero-vol-expand', expand, 'Expand to 2x for 80: payoff 100-80 = 20 now; static value 100 -> flexible 120.',
             flexiblePolicyValueMinor=120.0, restrictedPolicyValueMinor=100.0, incrementalFlexibilityMinor=20.0, rootAction='expand'),
        case('zero-vol-abandon', abandon, 'Abandon a 40 asset for salvage 50: +10 now.',
             flexiblePolicyValueMinor=50.0, restrictedPolicyValueMinor=40.0, incrementalFlexibilityMinor=10.0, rootAction='abandon'),
        case('zero-vol-delay-positive-rate', variant(delay, lambda c: c.update(assetValueMinor='100', annualRiskFreeRatePpm=50000)),
             'At 5% the discounted payoff 100 - 100e^(-0.05 i/8) rises with i, so waiting to step 8 is best: 100 - 100e^-0.05.',
             rootAction='continue', decisionBoundary__0__step=8, restrictedPolicyValueMinor=0.0),
        case('one-step-european-call', lattice(delay, assetValueMinor='100', steps=1, exercisePolicy='terminal_only'),
             'u = e^0.2, q = (e^0.05 - e^-0.2)/(e^0.2 - e^-0.2); value e^-0.05 q (100u - 100). Terminal-only delay excludes '
             'initial exercise from the restricted comparison.',
             method='CRR_binomial', incrementalFlexibilityMinor=None,
             restrictedComparisonStatus='initial_exercise_not_in_terminal_only_policy'),
        case('american-abandonment-64', lattice(abandon, assetValueMinor='100', salvageMinor='100', steps=64),
             '64-step CRR put with early exercise exceeds the 64-step European put 5.5423425528 (mpmath reference).',
             rootAction='continue'),
        case('expansion-32', lattice(expand, expansionMultiplierPpm=1500000, exerciseCostMinor='40', annualVolatilityPpm=300000, steps=32),
             'Payoff max(0.5V - 40, 0): an American call without yield is never exercised early; 32-step CRR.',
             rootAction='continue'),
        case('no-arbitrage-grid', lattice(delay, assetValueMinor='100', annualRiskFreeRatePpm=500000, annualVolatilityPpm=10000, steps=1),
             'e^0.5 > u = e^0.01, so q > 1: the grid admits arbitrage.', **error('CRR_NO_ARBITRAGE_GRID_REQUIRED', 'steps')),
        case('ambiguous-delay-salvage', variant(delay, lambda c: c.update(salvageMinor='5')),
             'Salvage only belongs to abandonment.', **error('AMBIGUOUS_ACTION_TERMS', 'action')),
        case('physical-measure-rejected', variant(delay, lambda c: c.update(pricingMeasure='physical')),
             'Only the assumed spanned risk-neutral measure is declared.', **error('REAL_OPTION_DOMAIN_POLICY', 'policy')),
    ]
    # Independent 50-digit references from s02_crr_mpmath_reference.py; 1e-9 bounds binary64 lattice error.
    cases[3]['checks'] += [tol('optionValueMinor', 4.877057549928599, 1e-9),
                           tol('decisionBoundary.0.deterministicExerciseStateMinor', 105.12710963760240, 1e-9)]
    cases[4]['checks'] += [tol('optionValueMinor', 12.162284964623939, 1e-9), tol('riskNeutralUpWeight', 0.5774931963561241, 1e-12)]
    cases[5]['checks'] += [tol('optionValueMinor', 6.077526066883305, 1e-9), tol('flexiblePolicyValueMinor', 106.077526066883305, 1e-9),
                           tol('riskNeutralUpWeight', 0.5093798024844851, 1e-12)]
    cases[6]['checks'] += [tol('optionValueMinor', 13.218958957294652, 1e-9), tol('incrementalFlexibilityMinor', 13.218958957294652, 1e-9)]
    return cases


def lbo_checks(cases):
    cases[0]['checks'].append(tol('irr.annualRate', 1.3, 1e-12))
    cases[1]['checks'].append(tol('irr.annualRate', 4.844190005424019, 1e-10))
    return cases


merger, stub = merger_cases()
STUDIES = {
    'liquidation': ('liquidation', 'liquidation', liquidation_cases),
    'real-options': ('real_options', 'real_options', real_options_cases),
    'merger': ('merger', 'merger', lambda: merger),
    'accretion-dilution': ('accretion_dilution', 'accretion_dilution', lambda: accretion_cases(stub)),
    'lbo': ('lbo', 'lbo', lambda: lbo_checks(lbo_cases())),
    'mbo': ('mbo', 'mbo', mbo_cases),
}

if __name__ == '__main__':
    for name in sys.argv[1:] or STUDIES:
        module, entry, make = STUDIES[name]
        profile = f'{name}-{DATE}'
        path = FOLDER / f'{profile}-inputs.json'
        if path.exists():
            raise ValueError(f'{path.name} exists; version the next study instead')
        path.write_text(json.dumps({'profile': profile, 'module': module, 'entry': entry, 'cases': make()}, indent=2) + '\n')
        print(path.name)
