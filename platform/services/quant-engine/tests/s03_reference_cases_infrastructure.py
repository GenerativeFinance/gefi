"""Session 03 hand-derived reference cases for GF-M42..M45 project-finance, infrastructure-concession,
renewable-generation and real-estate-development producers.

Expected values are derived independently in each case's reference text; no producer output is copied.
Specifications: each module docstring, PROJECT-FINANCE-HANDOFF.md, INFRASTRUCTURE-HANDOFF.md,
RENEWABLE-HANDOFF.md, RE-DEVELOPMENT-HANDOFF.md and issues #154-#157. Anchors: a two-year loan sculpted by hand
to a constant 1.25x DSCR whose LLCR at the loan rate equals the DSCR (project finance), units x utilisation x
operating-day fraction x min(tariff, cap) revenue feeding a CFADS waterfall (infrastructure), MW x hours x
capacity factor x (1-curtailment) x degradation x blended price (renewable), and monthly land/build/financing
cost against collected sales with profit = receipts - cost - interest and MOIC = distribution / equity
(development).
"""
import copy, json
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


def period(start, end, phase, debt, **money):
    row = {'startDate': start, 'endExclusive': end, 'phase': phase,
           'revenueMinor': '0', 'cashOperatingCostMinor': '0', 'taxPaidMinor': '0',
           'workingCapitalIncreaseMinor': '0', 'maintenanceCapexMinor': '0', 'constructionCapexMinor': '0',
           'equityContributionMinor': '0', 'permittedDistributionMinorMax': '1000', 'debtActions': [debt]}
    row.update(money)
    return row


def action(draw='0', principal='0', facility='loan'):
    return {'facilityId': facility, 'drawMinor': draw, 'scheduledPrincipalMinor': principal, 'fixedFeeMinor': '0'}


# ---------------------------------------------------------------- GF-M42 project finance
def sculpted_project():
    """Build 1000 in 2026 (equity 510, 600 drawn at 10% ACT/365F), then two sculpted operating years."""
    data = fixture('project-finance', 0)
    data.update(reserveCashMinor='50', loanDiscountRatePpmPerPeriod=100000)
    data['facilities'][0].update(commitmentMinor='600', dayCount='ACT/365F', spreadPpm=100000)
    data['periods'] = [
        period('2026-01-01', '2027-01-01', 'construction', action(draw='600'),
               constructionCapexMinor='1000', equityContributionMinor='510'),
        period('2027-01-01', '2028-01-01', 'operation', action(principal='160'),
               revenueMinor='500', cashOperatingCostMinor='150', taxPaidMinor='50',
               workingCapitalIncreaseMinor='15', maintenanceCapexMinor='10'),
        period('2028-01-01', '2028-12-31', 'operation', action(principal='440'),
               revenueMinor='800', cashOperatingCostMinor='150', taxPaidMinor='50',
               workingCapitalIncreaseMinor='-15', maintenanceCapexMinor='10'),
    ]
    return data


def project_finance_cases():
    base = sculpted_project

    def opex(c):
        c['periods'][1]['cashOperatingCostMinor'] = '190'

    def minima(ppm):
        return lambda c: c.update(dscrMinimumPpm=ppm, llcrMinimumPpm=ppm)

    return [
        case('reference-sculpted-two-year-loan', base(),
             'CFADS = revenue-opex-tax-WC increase-maintenance: 500-150-50-15-10=275 and 800-150-50+15-10=605. '
             'Sculpting at 1.25x and 10%: service 275/1.25=220 and 605/1.25=484; debt = 220/1.1+484/1.21=200+400=600. '
             'Year 1 interest 600*0.1=60, principal 160; year 2 interest 440*0.1=44, principal 440 (maturity). '
             'DSCR 275/220=605/484=5/4. LLCR at the loan rate equals the sculpted DSCR: (275/1.1+605/1.21)/600='
             '750/600=5/4 and (605/1.1)/440=550/440=5/4; at construction (275/1.21+605/1.331)/600=(7500/11)/600=25/22, '
             'construction CFADS excluded and not covenant-tested. Construction: -1000+510+600 draw-60 interest=50 '
             '= reserve. Year 1: 50+275-220=105, distribute 105-50=55. Year 2: 50+605-484=171, distribute 121. '
             'Project flows -1000 at 2027-01-01; sponsor -510 at 2026-01-01; no debt tail.',
             periods__0__llcr=finite(25, 22), periods__1__dscr=finite(5, 4), periods__1__llcr=finite(5, 4),
             periods__1__sponsorDistributionMinor='55', periods__2__debt__facilities__0__accruedInterestMinor='44',
             periods__2__sponsorDistributionMinor='121', periods__2__cashResidualMinor='0',
             minimumOperationDscr=r(5, 4), projectCashFlows__0__amountMinor='-1000'),
        case('year-one-opex-overrun-breach', mutate(base, opex),
             'Year-1 opex 190: CFADS 235, DSCR 235/220=47/44<1.2 and LLCR (235/1.1+605/1.21)/600=(2350/11+500)/600='
             '157/132<1.2 -> breach dated 2028-01-01, cash trapped: 50+235-220=65 retained. Year 2 compliant at 5/4: '
             '65+605-484=186, distribute 186-50=136.',
             periods__1__covenantStatus='breach', periods__1__llcr=finite(157, 132),
             periods__2__sponsorDistributionMinor='136', breachDates=['2028-01-01']),
        case('zero-loan-discount-rate', mutate(base, lambda c: c.update(loanDiscountRatePpmPerPeriod=0)),
             'Undiscounted LLCR: construction (0+275+605)/600=22/15, year 1 880/600=22/15, year 2 605/440=11/8; '
             'DSCR and cash unchanged.',
             periods__1__llcr=finite(22, 15), periods__2__llcr=finite(11, 8)),
        case('minimum-equals-sculpted-cover', mutate(base, minima(1250000)),
             'Minima 1.25x equal both sculpted DSCR and LLCR (5/4): threshold equality passes, no breach, '
             'distributions unchanged.',
             periods__1__covenantStatus='compliant_with_declared_definitions', breachDates=[]),
        case('minimum-one-ppm-above-cover', mutate(base, minima(1250001)),
             'Minima 1.250001x exceed 5/4 in both operating years: two breaches, all cash trapped. Closing cash '
             '50+275-220=105, then 105+605-484=226.',
             breachDates=['2028-01-01', '2028-12-31'], periods__2__sponsorDistributionMinor='0',
             periods__2__closingCashMinor='226'),
        case('unknown-reserve-policy', mutate(base, lambda c: c.update(reservePolicy='unknown')),
             'Only the declared reserve/covenant policies are supported.',
             **error('UNRESOLVED_PROJECT_COVENANT_POLICY', 'policy')),
        case('broken-period-grid', mutate(base, lambda c: c['periods'][1].update(startDate='2027-01-02')),
             'Year-1 period would be 364 days and non-adjacent to the 365-day grid.',
             **error('PROJECT_PERIOD_GRID', 'period')),
    ]


# ---------------------------------------------------------------- GF-M43 infrastructure concession
def infrastructure_cases():
    base = lambda: fixture('infrastructure', 0)

    def uncapped(c):
        for driver in c['operatingDrivers']:
            driver['tariffCapMinorPerUnit'] = None

    return [
        case('reference-capped-toll-handback', base(),
             'Completion 2027-01-01 ends construction (0 active days). Each operating year 30 trips x 100% x 365/365 at '
             'min(tariff 3, cap 2)=2 -> 60. Final year carries hand-back 10 as maintenance: CFADS 50. Loan 80 (0%) '
             'repays 40+40: DSCR 60/40=3/2 then 50/40=5/4, LLCR 50/40 compliant. Cash -100+30+80=10 reserve; '
             '10+60-40=30 -> distribute 20; 10+50-40=20 -> distribute 10. Project NPV at 0%: -100+60+50=10.',
             operatingTimeline__1__quantityExact=r(30, 1),
             operatingTimeline__1__appliedTariffMinorPerUnit='2', operatingTimeline__1__operatingRevenueMinor='60',
             projectFinance__periods__1__dscr=finite(3, 2), projectFinance__periods__2__cfadsMinor='50',
             projectFinance__periods__1__sponsorDistributionMinor='20', projectNpvMinor=r(10, 1)),
        case('mid-year-completion', mutate(base, lambda c: c.update(completionDate='2027-07-02')),
             'Completion 2027-07-02 (included) leaves 30+31+30+31+30+31=183 operating days in 2027: quantity '
             '30*183/365=1098/73, revenue 2*1098/73=30.08 -> 30. DSCR 30/40 breaches; 10+30-40=0 pays service but '
             'leaves the reserve 10 short. Year 2 full: 0+50-40=10, nothing above reserve. NPV -100+30+50=-20.',
             operatingTimeline__1__activeDays=183, operatingTimeline__1__quantityExact=r(1098, 73),
             operatingTimeline__1__operatingRevenueMinor='30', projectNpvMinor=r(-20, 1)),
        case('tariff-cap-removed', mutate(base, uncapped),
             'No cap: tariff 3 -> 90 a year; CFADS 90 then 80. 10+90-40=60 -> distribute 50; 10+80-40=50 -> 40. '
             'NPV -100+90+80=70.',
             operatingTimeline__1__appliedTariffMinorPerUnit='3',
             projectFinance__periods__1__sponsorDistributionMinor='50', projectNpvMinor=r(70, 1)),
        case('final-year-zero-utilisation', mutate(base, lambda c: c['operatingDrivers'][2].update(utilizationPpm=0)),
             'Final year earns 0, less hand-back 10: CFADS -10. Year-1 LLCR (60-10)/80=5/8<1.2 breaches and traps '
             '10+60-40=30. Final year 30-10=20 pays 20 of the 40 principal due at maturity: debt tail 20, funding '
             'shortfall 20 unpaid + 10 reserve = 30 -> blocked_terminal_debt.',
             projectFinance__periods__1__covenantStatus='breach', projectFinance__debtTailMinor='20',
             projectFinance__periods__2__fundingShortfallMinor='30', computationStatus='blocked_terminal_debt'),
        case('ten-percent-period-discount', mutate(base, lambda c: c.update(discountRatePpmPerPeriod=100000)),
             'Project cash 0, -100, 60, 50 at period indices 0..3: -100/1.1+60/1.21+50/1.331 = '
             '(-121000+66000+50000)/1331 = -5000/1331.',
             projectNpvMinor=r(-5000, 1331)),
        case('compensation-without-termination',
             mutate(base, lambda c: c.update(terminationCompensationMinor='40')),
             'Termination compensation needs a termination date.',
             **error('NO_TERMINATION_COMPENSATION', 'terminationCompensationMinor')),
        case('mid-period-termination', mutate(base, lambda c: c.update(terminationDate='2027-06-01')),
             'Termination must fall on a period boundary; 2027-06-01 splits the 2027 period.',
             **error('CONCESSION_BOUNDARY_OR_REVENUE_PLACEHOLDER', 'period')),
    ]


# ---------------------------------------------------------------- GF-M44 renewable
def wind_farm():
    """2 MW from COD 2026-01-01, two 365-day years, 20,000,000 existing loan at 5% ACT/365F repaid in halves."""
    data = fixture('renewable', 0)
    data.update(capacityMilliMw=2000, commercialOperationDate='2026-01-01', annualDegradationPpm=10000)
    interval = {'capacityFactorPpm': 250000, 'outageHours': 60, 'curtailmentPpm': 20000, 'contractSharePpm': 800000,
                'contractPriceMinorPerMwh': '5000', 'merchantPriceMinorPerMwh': '3000', 'realizedCreditCashMinor': '0'}
    data['intervals'] = [dict(interval), dict(interval)]
    project = data['project']
    project.update(periodDays=365, openingCashMinor='0', reserveCashMinor='0')
    project['facilities'][0].update(commitmentMinor='20000000', openingPrincipalMinor='20000000',
                                    maturityDate='2028-01-01', dayCount='ACT/365F', spreadPpm=50000)
    project['periods'] = [
        period('2026-01-01', '2027-01-01', 'operation', action(principal='10000000'),
               cashOperatingCostMinor='3609800', permittedDistributionMinorMax='100000000'),
        period('2027-01-01', '2028-01-01', 'operation', action(principal='10000000'),
               cashOperatingCostMinor='3413702', permittedDistributionMinorMax='100000000'),
    ]
    return data


def renewable_cases():
    base = wind_farm
    return [
        case('reference-two-year-wind-farm', base(),
             '2 MW x 8760 h envelope = 17520 MWh. Year 1: 2*(8760-60)*0.25*(1-0.02)=4263 MWh; blended price '
             '0.8*5000+0.2*3000=4600 minor/MWh -> 19609800. Year 2 starts one completed anniversary after COD: '
             'retain 0.99 -> 4220.37 MWh=422037/100 -> 19413702. CFADS 19609800-3609800=16000000 and '
             '19413702-3413702=16000000. Service 1000000+10000000 then 500000+10000000: DSCR 16/11 and 32/21; '
             'LLCR at 0% 32000000/20000000=8/5. Distributions 5000000 then 16000000-10500000=5500000.',
             generation__0__physicalEnvelopeMwh=r(17520, 1), generation__0__generationMwh=r(4263, 1),
             generation__0__blendedPriceMinorPerMwh=r(4600, 1), generation__0__electricitySettlementMinor='19609800',
             generation__1__retainedCapacityFraction=r(99, 100), generation__1__generationMwh=r(422037, 100),
             generation__1__electricitySettlementMinor='19413702', projectFinance__periods__0__dscr=finite(16, 11),
             projectFinance__periods__1__dscr=finite(32, 21), projectFinance__periods__0__llcr=finite(8, 5),
             projectFinance__periods__1__sponsorDistributionMinor='5500000'),
        case('negative-merchant-year-one',
             mutate(base, lambda c: c['intervals'][0].update(contractSharePpm=0, merchantPriceMinorPerMwh='-2000')),
             'All-merchant at -2000/MWh: 4263*-2000=-8526000 is a payment added to opex: CFADS '
             '-3609800-8526000=-12135800; no cash for the 11000000 year-1 service -> default stop.',
             generation__0__negativeSettlementPaymentMinor='8526000',
             projectFinance__periods__0__cfadsMinor='-12135800', computationStatus='blocked_default_terms_required'),
        case('mid-year-cod', mutate(base, lambda c: c.update(commercialOperationDate='2026-07-02')),
             'COD 2026-07-02 leaves 183 days = 4392 h: 2*(4392-60)*0.25*0.98=2122.68=53067/25 MWh -> 9764328. No '
             'anniversary by 2027-01-01, so year 2 is undegraded (4263 MWh). Year-1 CFADS 9764328-3609800=6154528 '
             'pays 1000000 interest + 5154528 principal, 4845472 unpaid -> default stop.',
             generation__0__activeHours=4392, generation__0__generationMwh=r(53067, 25),
             generation__1__completedDegradationYears=0,
             projectFinance__periods__0__debt__unpaidMandatoryMinor='4845472',
             computationStatus='blocked_default_terms_required'),
        case('no-degradation', mutate(base, lambda c: c.update(annualDegradationPpm=0)),
             'Zero degradation: year 2 retains 1 -> 4263 MWh, 19609800; CFADS 19609800-3413702=16196098.',
             generation__1__retainedCapacityFraction=r(1, 1), projectFinance__periods__1__cfadsMinor='16196098'),
        case('exceedance-policy', mutate(base, lambda c: c.update(resourcePolicy='P90')),
             'No calibrated exceedance probability is supported.', **error('RESOURCE_POLICY', 'resourcePolicy')),
        case('outage-exceeds-hours', mutate(base, lambda c: c['intervals'][0].update(outageHours=8761)),
             'Outage hours cannot exceed the 8760 active hours.', **error('INVALID_INTEGER', 'outageHours')),
    ]


# ---------------------------------------------------------------- GF-M45 real-estate development
def three_home_scheme():
    """Phases a (2 homes, complete 2026-02-01) and b (1 home, complete 2026-03-01); 600000 loan at 7.2% ACT/360."""
    data = fixture('re-development', 0)
    data['phases'] = [
        {'id': 'a', 'units': '2', 'completionDate': '2026-02-01', 'constructionBudgetMinor': '800000'},
        {'id': 'b', 'units': '1', 'completionDate': '2026-03-01', 'constructionBudgetMinor': '400000'},
    ]
    debt = data['debt']
    debt['facilities'][0].update(commitmentMinor='600000', maturityDate='2026-04-01', spreadPpm=72000)
    months = [('2026-01-01', '2026-02-01', '600000', '0'), ('2026-02-01', '2026-03-01', '0', '0'),
              ('2026-03-01', '2026-04-01', '0', '600000')]
    debt['periods'] = [{'startDate': a, 'endExclusive': b, 'operatingCashFlowMinor': '0',
                        'actions': [action(draw=draw, principal=principal)]} for a, b, draw, principal in months]

    def costs(a, b):
        return [{'phaseId': 'a', 'amountMinor': a}, {'phaseId': 'b', 'amountMinor': b}]

    def contract(cid, phase, price):
        return {'id': cid, 'phaseId': phase, 'units': '1', 'priceMinorPerUnit': price}

    def receipt(rid, cid, value):
        return {'id': rid, 'contractId': cid, 'amountMinor': value}

    data['months'] = [
        {'landCostMinor': '300000', 'otherCashCostsMinor': '20000', 'phaseCosts': costs('600000', '200000'),
         'equityContributionMinor': '600000', 'contracts': [], 'receipts': []},
        {'landCostMinor': '0', 'otherCashCostsMinor': '0', 'phaseCosts': costs('200000', '200000'),
         'equityContributionMinor': '0', 'contracts': [contract('a1', 'a', '900000')],
         'receipts': [receipt('r1', 'a1', '900000')]},
        {'landCostMinor': '0', 'otherCashCostsMinor': '50000', 'phaseCosts': costs('0', '0'),
         'equityContributionMinor': '0', 'contracts': [contract('a2', 'a', '900000'), contract('b1', 'b', '1000000')],
         'receipts': [receipt('r2', 'a2', '900000'), receipt('r3', 'b1', '1000000')]},
    ]
    return data


def re_development_cases():
    base = three_home_scheme

    def slow(c):
        c['months'][2]['contracts'].pop()
        c['months'][2]['receipts'].pop()

    reference = case('reference-three-home-scheme', base(),
             'Jan: land 300000 + build 800000 + other 20000 = 1120000 against equity 600000 and a 600000 draw -> cash '
             '80000; interest 600000*7.2%*31/360=3720 -> 76280. Feb: build 400000, a1 sold and collected 900000; '
             'interest 43200*28/360=3360 -> 572920. Mar: other 50000, a2+b1 collected 1900000; interest 3720 and '
             '600000 principal at maturity -> 1819200 distributed. Cost 1570000, receipts 2800000, financing 10800: '
             'profit 1219200 = 1819200-600000 equity (profit on total cost 1219200/1580800). MOIC 1819200/600000='
             '379/125. Peak equity need max(600000-76280, 600000-572920, ...)=523720. IRR over 90 days ACT/365F: '
             '3.032^(365/90)-1.',
             months__0__cashCostMinor='1120000',
             debtSchedule__periods__0__facilities__0__accruedInterestMinor='3720',
             debtSchedule__periods__1__facilities__0__accruedInterestMinor='3360',
             developerProfitMinor='1219200', finalDistributionMinor='1819200', developerMoic=r(379, 125),
             peakEquityNeedAtScheduledServiceMinor='523720', collectionResidualMinor='0')
    reference['checks'].append(tol('developerIrr.annualRate', (1819200 / 600000) ** (365 / 90) - 1, 1e-9))

    return [
        reference,
        case('phase-b-cost-overrun', mutate(base, lambda c: c['months'][1]['phaseCosts'][1].update(amountMinor='300000')),
             'Feb phase-b build 300000: spent 500000 vs budget 400000 -> variance +100000; cash and profit fall by '
             '100000: profit 1119200, distribution 1719200.',
             phaseBudgets__1__varianceMinor='100000', developerProfitMinor='1119200',
             finalDistributionMinor='1719200'),
        case('slow-absorption-unsold-home', mutate(base, slow),
             'Home b1 neither contracted nor collected: one unit unsold, no terminal inventory value -> profit, '
             'distribution and MOIC unavailable; the loan is still repaid (572920+900000-50000-603720=819200 cash).',
             unsoldUnits='1', months__2__units__1__unsoldUnits='1', developerProfitMinor=None,
             realizationStatus='incomplete_no_inventory_or_receivable_mark_assumed'),
        case('partial-collection', mutate(base, lambda c: c['months'][2]['receipts'][1].update(amountMinor='600000')),
             'b1 contracted at 1000000 but only 600000 collected: receivable 400000, no receivable mark -> '
             'MOIC unavailable.',
             months__2__receivableMinor='400000', uncollectedContractMinor='400000', developerMoic=None),
        case('doubled-loan-rate', mutate(base, lambda c: c['debt']['facilities'][0].update(spreadPpm=144000)),
             '14.4%: interest 86400*31/360=7440, 86400*28/360=6720, 7440 = 21600; profit 2800000-1570000-21600='
             '1208400; January cash 80000-7440=72560 -> peak equity need 527440.',
             developerProfitMinor='1208400', peakEquityNeedAtScheduledServiceMinor='527440'),
        case('sale-before-completion', mutate(base, lambda c: c['phases'][1].update(completionDate='2026-04-01')),
             'b1 is contracted on 2026-03-01 before phase b completes; no presales.',
             **error('SALE_BEFORE_AVAILABILITY_OR_OVERSELL', 'contract')),
        case('over-collection', mutate(base, lambda c: c['months'][2]['receipts'][1].update(amountMinor='1000001')),
             'A 1000001 receipt exceeds the 1000000 b1 contract.', **error('OVER_COLLECTION', 'receipt')),
    ]


def _project_start(c):
    return c['periods'][0]['startDate']


STUDIES = {
    'project-finance': {
        'module': 'project_finance', 'entry': 'project_finance', 'cases': project_finance_cases,
        'experiment': 'GF-M42',
        'universe': 'Synthetic USD project built in 2026 (equity 510, 600 loan at 10%) with two operating years whose '
                    'repayments are sculpted by hand to 1.25x DSCR, plus opex, discount-rate, covenant-threshold and '
                    'invalid-policy/grid perturbations.',
        'costs': 'Integer minor units, ACT/365F interest on 365-day periods, exact rational DSCR/LLCR, no fees or sweep.',
        'horizon': 'Three 365-day periods from 2026-01-01 to the 2028-12-31 loan maturity.',
        'baseline': 'session03-independent-project-finance-hand-reference',
        'cutoff': _project_start,
        'vintage': lambda c: c['currency'] + '@' + _project_start(c),
        'units': {
            'periods.1.covenantStatus': 'tagged covenant status',
            'periods.0.llcr': 'tagged exact rational coverage ratio',
            'periods.1.llcr': 'tagged exact rational coverage ratio',
            'periods.2.llcr': 'tagged exact rational coverage ratio',
            'periods.1.dscr': 'tagged exact rational coverage ratio',
            'periods.1.sponsorDistributionMinor': 'USD minor units',
            'periods.2.sponsorDistributionMinor': 'USD minor units',
            'periods.2.debt.facilities.0.accruedInterestMinor': 'USD minor units',
            'periods.2.cashResidualMinor': 'USD minor units residual',
            'periods.2.closingCashMinor': 'USD minor units',
            'minimumOperationDscr': 'dimensionless exact rational',
            'projectCashFlows.0.amountMinor': 'USD minor units',
            'breachDates': 'ISO period-end dates',
            'errorCode': 'controlled outcome code', 'field': 'input rejection field',
        },
    },
    'infrastructure': {
        'module': 'infrastructure', 'entry': 'infrastructure', 'cases': infrastructure_cases,
        'experiment': 'GF-M43',
        'universe': 'Synthetic USD toll concession (30 vehicle trips a year, tariff 3 capped at 2, hand-back 10) financed '
                    'by equity 30 and an 80 zero-rate loan, with completion, cap, utilisation, discount-rate and '
                    'invalid-termination perturbations.',
        'costs': 'Integer minor units with half-even revenue posting once per period, exact rational quantities and NPV, '
                 'zero-rate debt, no fees.',
        'horizon': 'Three 365-day periods from 2026-01-01 to concession end 2028-12-31.',
        'baseline': 'session03-independent-infrastructure-hand-reference',
        'cutoff': lambda c: c['project']['periods'][0]['startDate'],
        'vintage': lambda c: c['quantityUnit'] + '@' + c['completionDate'],
        'units': {
            'operatingTimeline.1.activeDays': 'operating days',
            'operatingTimeline.1.quantityExact': 'vehicle trips exact rational',
            'operatingTimeline.1.appliedTariffMinorPerUnit': 'USD minor units per vehicle trip',
            'operatingTimeline.1.operatingRevenueMinor': 'USD posted minor units',
            'projectFinance.periods.1.dscr': 'tagged exact rational coverage ratio',
            'projectFinance.periods.1.covenantStatus': 'tagged covenant status',
            'projectFinance.periods.2.fundingShortfallMinor': 'USD minor units',
            'projectFinance.periods.2.cfadsMinor': 'USD minor units',
            'projectFinance.periods.1.sponsorDistributionMinor': 'USD minor units',
            'projectFinance.debtTailMinor': 'USD minor units',
            'projectNpvMinor': 'USD minor units exact rational',
            'computationStatus': 'tagged infrastructure outcome',
            'errorCode': 'controlled outcome code', 'field': 'input rejection field',
        },
    },
    'renewable': {
        'module': 'renewable', 'entry': 'renewable', 'cases': renewable_cases,
        'experiment': 'GF-M44',
        'universe': 'Synthetic 2 MW USD generator from COD 2026-01-01 with 25% capacity factor, outages, curtailment, '
                    '1% annual degradation and an 80/20 contract/merchant price, repaying a 20,000,000 5% loan, with '
                    'negative-price, COD, degradation and invalid-policy/outage perturbations.',
        'costs': 'Exact rational MWh and settlements posted half-even, ACT/365F interest, exact rational DSCR/LLCR, '
                 'no tax-credit inference or fees.',
        'horizon': 'Two 365-day intervals from 2026-01-01 to the 2028-01-01 loan maturity.',
        'baseline': 'session03-independent-renewable-hand-reference',
        'cutoff': lambda c: c['project']['periods'][0]['startDate'],
        'vintage': lambda c: c['project']['currency'] + '@' + c['commercialOperationDate'],
        'units': {
            'generation.0.physicalEnvelopeMwh': 'MWh exact rational',
            'generation.0.generationMwh': 'MWh exact rational',
            'generation.1.generationMwh': 'MWh exact rational',
            'generation.0.blendedPriceMinorPerMwh': 'USD minor units per MWh exact rational',
            'generation.0.electricitySettlementMinor': 'USD posted minor units',
            'generation.1.electricitySettlementMinor': 'USD posted minor units',
            'generation.0.negativeSettlementPaymentMinor': 'USD posted minor units',
            'generation.0.activeHours': 'hours',
            'generation.1.retainedCapacityFraction': 'dimensionless exact rational',
            'generation.1.completedDegradationYears': 'completed COD anniversaries',
            'projectFinance.periods.0.dscr': 'tagged exact rational coverage ratio',
            'projectFinance.periods.1.dscr': 'tagged exact rational coverage ratio',
            'projectFinance.periods.0.llcr': 'tagged exact rational coverage ratio',
            'projectFinance.periods.0.cfadsMinor': 'USD minor units',
            'projectFinance.periods.1.cfadsMinor': 'USD minor units',
            'projectFinance.periods.1.sponsorDistributionMinor': 'USD minor units',
            'projectFinance.periods.0.debt.unpaidMandatoryMinor': 'USD minor units',
            'computationStatus': 'tagged renewable outcome',
            'errorCode': 'controlled outcome code', 'field': 'input rejection field',
        },
    },
    're-development': {
        'module': 're_development', 'entry': 're_development', 'cases': re_development_cases,
        'experiment': 'GF-M45',
        'universe': 'Synthetic three-home USD scheme over three months (land, two build phases, 600000 ACT/360 '
                    'construction loan, completed-unit sales and collections), with overrun, absorption, collection, '
                    'rate and invalid sale/receipt perturbations.',
        'costs': 'Integer minor units, ACT/360 interest posted half-even each month, exact rational MOIC, '
                 'IRR as an ACT/365F float against a closed-form two-flow root; no fees or terminal inventory value.',
        'horizon': 'Monthly periods 2026-01-01 to 2026-04-01 loan maturity and exit.',
        'baseline': 'session03-independent-re-development-hand-reference',
        'cutoff': lambda c: c['debt']['periods'][0]['startDate'],
        'vintage': lambda c: c['debt']['currency'] + '@' + c['debt']['periods'][0]['startDate'],
        'units': {
            'months.0.cashCostMinor': 'USD minor units',
            'months.2.receivableMinor': 'USD minor units',
            'months.2.units.1.unsoldUnits': 'homes',
            'debtSchedule.periods.0.facilities.0.accruedInterestMinor': 'USD posted minor units',
            'debtSchedule.periods.1.facilities.0.accruedInterestMinor': 'USD posted minor units',
            'developerProfitMinor': 'USD minor units',
            'finalDistributionMinor': 'USD minor units',
            'developerMoic': 'dimensionless exact rational',
            'developerIrr.annualRate': 'annual rate ACT/365F (float)',
            'peakEquityNeedAtScheduledServiceMinor': 'USD minor units',
            'collectionResidualMinor': 'USD minor units residual',
            'phaseBudgets.1.varianceMinor': 'USD minor units',
            'unsoldUnits': 'homes',
            'uncollectedContractMinor': 'USD minor units',
            'realizationStatus': 'tagged realization status',
            'errorCode': 'controlled outcome code', 'field': 'input rejection field',
        },
    },
}
