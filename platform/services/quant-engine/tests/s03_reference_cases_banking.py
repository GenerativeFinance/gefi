"""Session 03 hand-derived reference cases for GF-M81..M84 banking-book producers
(expected credit loss, IRRBB, deposit behaviour and Basel RWA).

Expected values are derived independently in each case's reference text; no producer output is copied.
Specifications: each module docstring and BANKING-BOOK-HANDOFF.md. Anchors: PD x LGD x EAD x DF sums (ECL),
closed-form bond/floater PVs and hand NII (IRRBB), hand OLS and Kaplan-Meier (deposits), the BCBS (2005)
explanatory-note corporate IRB weights and standardised weights from the supplied rule pack (Basel).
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


def tol(path, expected, tolerance):
    return {'path': path, 'expected': expected, 'absoluteTolerance': tolerance}


def blocked_case(make):
    return case('proof-required-blocked', mutate(make, lambda c: c.update(requestedAssurance='proof_required')),
                'Complete-workload proof is unsupported (handoff: proof_required -> blocked/UNSUPPORTED_CAPABILITY).',
                computationStatus='blocked', code='UNSUPPORTED_CAPABILITY')


# ---------------------------------------------------------------- GF-M81 ECL
def ecl_cases():
    ifrs9 = lambda: fixture('ecl', 0)
    cecl_sl = lambda: fixture('ecl', 1)
    cecl_imm = lambda: fixture('ecl', 2)

    def dpd(c):
        c['exposures'][0]['daysPastDue'] = 31

    def down_off(c):
        c['scenarios'] = [{'id': 'base', 'weight': '1'}, {'id': 'down', 'weight': '0'}]

    return [
        case('reference-ifrs9-stages-bridge', ifrs9(),
             'Annual grid, EIR 10% -> DF1=10/11, DF2=100/121; weights 0.6/0.4. Weighted lifetime PD = '
             '0.6*(0.02+0.03)+0.4*(0.05+0.06)=0.074. loan-a: 0.074/0.04=1.85<2, dpd 0 -> stage 1, 12-month = period-1 '
             'defaults only: (0.6*0.02*0.4+0.4*0.05*0.5)*1000000/1.1=14800/1.1=148000/11 -> 13455. loan-b: 0.074/0.03=2.47>=2 '
             '-> stage 2 lifetime: 148000/11 + (0.6*0.03*0.4+0.4*0.06*0.5)*500000/1.21 = 1628000/121+960000/121=2588000/121 '
             '-> 21388. loan-c credit-impaired -> stage 3 LGD1*EAD1 = 0.6*400000+0.4*500000=440000. Total posted '
             '13455+21388+440000=474843; exact 4216000/121+440000 so residual 34843-4216000/121=3/121. Bridge: a stage 1->1 '
             'remeasurement 1455; b 1->2 transfer 21388-13000=8388; c new 440000; d derecognised -5000; 30000+444843=474843, residual 0.',
             exposures__0__stage=1, exposures__0__weightedEcl=r(148000, 11), exposures__1__stage=2,
             exposures__1__allowanceMinor='21388', exposures__2__allowanceMinor='440000', allowanceMinor='474843',
             postingRoundingResidual=r(3, 121), bridge__movements__transfer_stage_1_to_2='8388',
             bridge__movements__derecognised='-5000', bridge__residualMinor='0'),
        case('dpd-backstop-transfer', mutate(ifrs9, dpd),
             'loan-a 31 days past due (more than 30, >= backstop 30) while PD ratio 1.85<2: stage 2 by backstop only; '
             'its curves equal loan-b so lifetime ECL 2588000/121 -> 21388. Stage 1->2 transfers (21388-12000)+(21388-13000)=17776.',
             exposures__0__stage=2, exposures__0__stageReasons=['days_past_due_backstop'],
             bridge__movements__transfer_stage_1_to_2='17776'),
        case('downturn-weight-zero', mutate(ifrs9, down_off),
             'Base weight 1: lifetime PD 0.05; loan-b 0.05/0.03=5/3<2 -> stage 1. a and b each 0.02*0.4*1000000/1.1=80000/11 '
             '-> 7273; loan-c base LGD1*EAD1=400000. Total 7273+7273+400000=414546.',
             allowanceMinor='414546', exposures__1__stage=1),
        case('cecl-straight-line-reversion', cecl_sl(),
             'CECL undiscounted, forecast 1 period at PD*LGD=0.04*0.5=0.02, straight-line over 2 periods to 0.01 in equal '
             'thirds (0.02-0.01/3, 0.02-0.02/3), then 0.01. Loss 1000000*0.02+750000*0.05/3+500000*0.04/3+250000*0.01 = '
             '20000+12500+20000/3+2500 = 125000/3 -> 41667; remeasurement vs opening 40000 = 1667.',
             allowanceMinor='41667', exposures__0__weightedEcl=r(125000, 3), bridge__movements__remeasurement='1667'),
        case('cecl-immediate-reversion', cecl_imm(),
             'Immediate reversion after one forecast period: 1000000*0.02 + (750000+500000+250000)*0.01 = 20000+15000 = 35000.',
             allowanceMinor='35000'),
        case('framework-crossover-rejected', mutate(cecl_sl, lambda c: c.update(framework='ifrs9')),
             'A CECL policy (forecast/reversion fields) under framework ifrs9 is a crossover: policy field set mismatch.',
             **error('INPUT_FIELDS', 'policy')),
        case('scenario-weights-not-one', mutate(ifrs9, lambda c: c['scenarios'][1].update(weight='0.5')),
             'Weights 0.6+0.5=1.1 != 1 exactly.', **error('SCENARIO_WEIGHTS_SUM', 'scenarios')),
        blocked_case(ifrs9),
    ]


# ---------------------------------------------------------------- GF-M82 IRRBB
def irrbb_cases():
    book = lambda: fixture('irrbb', 0)
    constant = lambda: fixture('irrbb', 1)

    def sloped_floater(c):
        frn = c['instruments'][1]
        frn['couponPpm'] = 30000
        c.update(baseCurvePpm=[30000, 40000, 50000], instruments=[frn],
                 shocks=[{'id': 'up200', 'kind': 'parallel', 'bps': 200}])

    def floored(c):
        c['floorPpm'] = 0
        c['shocks'] = [{'id': 'down700', 'kind': 'parallel', 'bps': -700}]

    return [
        case('reference-parallel-shocks', book(),
             'Flat 5% annual. Fixed 1000000 6% bullet 3y: 1000000+10000*a(3,5%); FRN 500000 first coupon 5%=f1 -> par; '
             'NMD 800000 at 1% running off 400000/240000/160000 -> flows 408000, 244000, 161600 at 5%. EVE = 7202740000/9261 '
             '= 777749.70 -> 777750. +200bp (7%): fixed 1000000-10000*a(3,7%); FRN worth par at its t=1 reset: 525000/1.07 '
             '= 52500000/107; NMD rate 1%+0.4*2%=1.8% -> 414400, 247200, 162880 at 7%; EVE 728248.67, dEVE -49501.03 -> -49501. '
             'NII (1 period, run-off): base 60000+25000-8000=77000; up 85000-14400=70600 (d -6400 = -0.008*800000); '
             'down 0.2% deposits -> +6400. Steepener [-100,0,100] -> curve 4/5/6%. Behavioural gap buckets <=1, <=2, >2: '
             '500000-400000=100000, -240000 (cum -140000), 1000000-160000 (cum 700000 = 1500000-800000). Principal residual 0.',
             results__0__eveMinor='777750', results__0__niiMinor='77000', results__1__niiMinor='70600',
             results__1__deltaNiiMinor='-6400', results__2__deltaNiiMinor='6400', results__1__deltaEveMinor='-49501',
             results__1__instruments__1__presentValue=r(52500000, 107),
             results__3__shockedCurvePpm=[40000, 50000, 60000], repricingGap__1__cumulativeGapMinor='-140000',
             repricingGap__2__cumulativeGapMinor='700000', results__0__principalReconciliationResidualMinor='0'),
        case('constant-balance-sheet-nii', constant(),
             'Two-period NII with constant balances at a flat 5% (forwards 5%): fixed 2*60000; FRN 2*25000; NMD kept at '
             '800000 by replacing the 400000 run-off at the 1% deposit rate: 2*8000. NII=120000+50000-16000=154000. EVE is '
             'always run-off, so it equals the reference 777750.',
             results__0__niiMinor='154000', results__0__eveMinor='777750'),
        case('zero-spread-floater-par', mutate(book, sloped_floater),
             'Upward curve 3/4/5%, zero-spread FRN with first coupon 3%=f1: worth par 500000 exactly. +200bp: f1=5%, value '
             'at the t=1 reset is par, so PV=(15000+500000)/1.05=10300000/21=490476.19; dEVE=-9523.81 -> -9524.',
             results__0__eve=r(500000, 1), results__1__deltaEveMinor='-9524'),
        case('floored-down-shock', mutate(book, floored),
             '-700bp on 5% floored at 0 -> curve [0,0,0], DF=1: fixed PV = undiscounted 60000+60000+1060000=1180000; '
             'FRN pays its supplied 25000 then 0 forwards, PV 25000+500000=525000.',
             results__1__shockedCurvePpm=[0, 0, 0], results__1__instruments__0__presentValue=r(1180000, 1),
             results__1__instruments__1__presentValue=r(525000, 1)),
        case('unknown-balance-sheet-treatment', mutate(book, lambda c: c.update(balanceSheetTreatment='dynamic')),
             'Only run_off and constant_balance_sheet NII treatments are declared.',
             **error('BALANCE_SHEET_TREATMENT', 'balanceSheetTreatment')),
        blocked_case(book),
    ]


# ---------------------------------------------------------------- GF-M83 deposit behaviour
def deposit_cases():
    panel = lambda: fixture('deposit-behavior', 0)

    def future(c):
        c['rateObservations'].append({'segment': 'retail', 'date': '2027-03-01', 'depositRatePpm': 1, 'policyRatePpm': 1})
        c['accounts'].append({'id': 'late', 'segment': 'retail', 'openDate': '2027-01-05', 'exit': None, 'snapshots': []})

    def migration_closes(c):
        c['accounts'][1]['exit']['kind'] = 'customer_closure'

    def surge_off(c):
        c['accounts'][4]['snapshots'][1]['surgeMinor'] = '0'

    reference = case('reference-beta-km-balances', panel(),
             'Retail rate points <= 2026-12-31 (2027-01-15 excluded): policy changes dx=5000,10000,5000, deposit dy='
             '2000,3000,1000. mean x=20000/3, mean y=2000; Sxx=50000000/3, Sxy=5000000 -> beta 3/10, intercept 2000-0.3*20000/3=0; '
             'residuals 500,0,-500 -> RSS 500000, SE=sqrt(500000/1/(5e7/3))=sqrt(0.03); cumulative 6000/20000=3/10. SME has one '
             'change -> unavailable. KM from 2026-01-01: r1 closure day 100, r2 migration day 140 censored, r3 closure day 200, '
             'r4 (closure 2027 after cutoff) and r5 censored day 364. S(100)=4/5, S(200)=4/5*2/3; at 180 days 4/5; at 365 '
             'nobody at risk -> beyond_follow_up. Migration as exit: 4/5*3/4=3/5 at 180. Balances 2026-06-30: 3000+4000+1000=8000 '
             '(surge 1000); 2026-12-31: 5000+6000=11000 (surge 4000): growth 3/8; ex-surge 7000->7000 growth 0. '
             'Excluded: 1 rate obs, 1 exit, 1 snapshot, 0 late accounts.',
             segments__0__pricingBeta__beta=r(3, 10), segments__0__pricingBeta__interceptPpm=r(0, 1),
             segments__0__pricingBeta__residualSumSquaresPpm2=r(500000, 1), segments__0__pricingBeta__cumulativeBeta=r(3, 10),
             segments__1__pricingBeta__status='unavailable',
             segments__0__retention__atHorizons__1__survival=r(4, 5),
             segments__0__retention__atHorizons__2__status='beyond_follow_up',
             segments__0__retentionMigrationAsExit__1__survival=r(3, 5),
             segments__0__balances__allBalancesMinor__growth=r(3, 8),
             segments__0__balances__excludingSurgeMinor__growth=r(0, 1),
             excludedAfterCutoff={'rateObservations': 1, 'accountEvents': 1, 'balanceSnapshots': 1, 'accountsOpenedAfterCutoff': 0})
    reference['checks'].append(tol('segments.0.pricingBeta.betaStandardError', 0.17320508075688773, 1e-12))  # sqrt(0.03)
    return [
        reference,
        case('future-data-no-leakage', mutate(panel, future),
             'A 2027 rate observation and an account opened 2027-01-05 are after the cutoff: estimates unchanged '
             '(beta 3/10, S(180)=4/5); exclusions become 2 rate obs, 1 exit, 1 snapshot, 1 account.',
             segments__0__pricingBeta__beta=r(3, 10), segments__0__retention__atHorizons__1__survival=r(4, 5),
             excludedAfterCutoff={'rateObservations': 2, 'accountEvents': 1, 'balanceSnapshots': 1, 'accountsOpenedAfterCutoff': 1}),
        case('migration-recorded-as-closure', mutate(panel, migration_closes),
             'r2 day-140 exit is now a customer closure: events 100,140,200 with risk sets 5,4,3 -> S(180)=4/5*3/4=3/5.',
             segments__0__retention__atHorizons__1__survival=r(3, 5)),
        case('earlier-information-cutoff', mutate(panel, lambda c: c.update(informationCutoff='2026-09-30')),
             'Cutoff 2026-09-30 drops the 2026-10-01 and 2027 retail points: two changes (<3) -> beta unavailable; '
             'cumulative (2000+3000)/(5000+10000)=1/3.',
             segments__0__pricingBeta__status='unavailable', segments__0__pricingBeta__cumulativeBeta=r(1, 3)),
        case('surge-flag-removed', mutate(panel, surge_off),
             'r5 cutoff snapshot no longer surge-flagged: ex-surge 7000 -> 11000, growth 4/7.',
             segments__0__balances__excludingSurgeMinor__growth=r(4, 7)),
        case('reference-date-after-cutoff', mutate(panel, lambda c: c.update(balanceReferenceDate='2027-01-01')),
             'The balance reference date must precede the information cutoff.',
             **error('REFERENCE_AFTER_CUTOFF', 'balanceReferenceDate')),
        blocked_case(panel),
    ]


# ---------------------------------------------------------------- GF-M84 Basel RWA
def basel_cases():
    book = lambda: fixture('basel-rwa', 0)
    unresolved = lambda: fixture('basel-rwa', 1)

    def pd_01(c):
        c['exposures'][6]['pd'] = '0.001'

    def sa_only(c):
        del c['exposures'][6]

    def bad_guarantor(c):
        c['exposures'][1]['guarantee'].update(guarantorClass='corporate', guarantorGrade='below_BB')

    reference = case(
        'reference-sa-crm-firb', book(),
        'Pack weights: corp A 50% -> 500000. corp unrated 100%: EAD 500000+0.4*200000=580000, AAA sovereign guarantor 0% '
        'covers 300000 -> 280000*100%=280000. Mortgage LTV 0.75 in (0.6,0.8] band 30% -> 240000. Retail 75%: cash Hc=0 -> '
        '(100000-40000)*0.75=45000. BBB 75%: equity Hc 0.2 + FX 0.08 -> 100000*0.72=72000, E*=228000 -> 171000. Defaulted '
        '150% -> 75000. F-IRB PD 1%, LGD 45%, M 2.5, scaling 1: BCBS (2005) note weight 92.32%. Capital: CET1 300000-20000='
        '280000; T1 330000; total 390000.',
        exposures__0__rwaMinor='500000', exposures__1__rwaMinor='280000', exposures__2__rwaMinor='240000',
        exposures__3__rwaMinor='45000', exposures__4__rwaMinor='171000', exposures__5__rwaMinor='75000',
        capitalBridgeMinor__cet1='280000', capitalBridgeMinor__total='390000')
    reference['checks'].append(tol('exposures.6.riskWeightFloat', 0.9232, 0.00005))
    irb = case('irb-pd-ten-basis-points', mutate(book, pd_01),
               'PD 0.1% (above the 0.03% floor), LGD 45%, M 2.5: BCBS (2005) note corporate weight 29.65%.')
    irb['checks'].append(tol('exposures.6.riskWeightFloat', 0.2965, 0.00005))
    return [
        reference,
        irb,
        case('sa-only-capital-ratios', mutate(book, sa_only),
             'Without the IRB loan RWA = 500000+280000+240000+45000+171000+75000 = 1311000; CET1 ratio 280000/1311000 = '
             '280/1311 = 21.4% >= 4.5%.',
             totalRwaMinor='1311000', capitalRatios__cet1__ratio=r(280, 1311), capitalRatios__cet1__meetsMinimum=True),
        case('guarantee-not-beneficial', mutate(book, bad_guarantor),
             'Guarantor corporate below_BB weighs 150% >= obligor 100%: no substitution, RWA 580000*100%=580000; recorded exception.',
             exposures__1__rwaMinor='580000', dataExceptions__0__code='GUARANTEE_NOT_BENEFICIAL'),
        case('ltv-band-upper-boundary', mutate(book, lambda c: c['exposures'][2].update(ltv='0.9')),
             'LTV 0.90 sits on the upper (inclusive) edge of the (0.8,0.9] band: 40% -> 800000*0.4=320000.',
             exposures__2__rwaMinor='320000'),
        case('unresolved-grade-ineligible-collateral', unresolved(),
             'corp-a grade A_minus_unmapped is not in the pack -> unresolved, excluded, ratios unavailable; crypto collateral '
             'is not eligible -> data exception (first, as guarantees here are beneficial); the mortgage uses ltvBands, which '
             'has no citation in this pack -> missing reference.',
             computationStatus='incomplete_unresolved_classifications', capitalRatios__cet1__status='unavailable',
             unresolvedClassifications__0__exposureId='corp-a', dataExceptions__0__code='INELIGIBLE_COLLATERAL_NOT_RECOGNISED',
             sourceReferences__missing=['ltvBands']),
        case('irb-not-authorised', mutate(book, lambda c: c.update(approvals=[])),
             'F-IRB without an explicit corporate authorisation is rejected on the IRB exposure.',
             **error('APPROACH_NOT_AUTHORISED', 'corp-irb')),
        blocked_case(book),
    ]


def outcome(model):
    return {'computationStatus': f'tagged {model} outcome', 'code': 'capability status code',
            'errorCode': 'controlled outcome code', 'field': 'input rejection field'}


IRRBB_FIXED_CUTOFF = '2026-12-31'  # irrbb inputs carry no date or id; documented fixed FY2026 as-of

STUDIES = {
    'ecl': {
        'module': 'ecl', 'entry': 'ecl', 'cases': ecl_cases,
        'experiment': 'GF-M81',
        'universe': 'Synthetic three-loan IFRS 9 book (stage 1/2/3 with prior allowances) and a one-loan CECL book, '
                    'with backstop, scenario-weight, reversion and invalid-policy perturbations.',
        'costs': 'Exact rational PD x LGD x EAD x DF sums; allowances posted half-even to minor units; no fees.',
        'horizon': 'Annual grid from the 2026-12-31 reporting date: 12-month (stage 1) or 2-4 period lifetime horizons.',
        'baseline': 'session03-independent-ecl-hand-reference',
        'cutoff': lambda c: c['reportingDate'],
        'vintage': lambda c: c['framework'] + '@' + c['reportingDate'],
        'units': {
            'exposures.0.stage': 'IFRS 9 stage number',
            'exposures.1.stage': 'IFRS 9 stage number',
            'exposures.0.stageReasons': 'tagged staging reasons',
            'exposures.0.weightedEcl': 'input-currency minor units exact rational',
            'exposures.1.allowanceMinor': 'input-currency posted minor units',
            'exposures.2.allowanceMinor': 'input-currency posted minor units',
            'allowanceMinor': 'input-currency posted minor units',
            'postingRoundingResidual': 'input-currency minor units exact rational',
            'bridge.movements.transfer_stage_1_to_2': 'input-currency posted minor units',
            'bridge.movements.derecognised': 'input-currency posted minor units',
            'bridge.movements.remeasurement': 'input-currency posted minor units',
            'bridge.residualMinor': 'input-currency posted minor units',
            **outcome('ecl'),
        },
    },
    'irrbb': {
        'module': 'irrbb', 'entry': 'irrbb', 'cases': irrbb_cases,
        'experiment': 'GF-M82',
        'universe': 'Synthetic three-instrument USD banking book (fixed mortgage, zero-spread FRN, behavioural NMD) on '
                    'flat and sloped annual curves under parallel, tenor and floored shocks.',
        'costs': 'Exact rational discount factors and forwards; EVE/NII posted half-even to minor units; no fees or spreads beyond inputs.',
        'horizon': 'Three annual periods for EVE; 1-2 period NII; as-of fixed at 2026-12-31 because the input carries no date.',
        'baseline': 'session03-independent-irrbb-hand-reference',
        'cutoff': lambda c: IRRBB_FIXED_CUTOFF,
        'vintage': lambda c: c['currency'] + '-curve-' + '-'.join(str(z) for z in c['baseCurvePpm']),
        'units': {
            'results.0.eveMinor': 'USD posted minor units',
            'results.0.niiMinor': 'USD posted minor units',
            'results.1.niiMinor': 'USD posted minor units',
            'results.1.deltaNiiMinor': 'USD posted minor units',
            'results.2.deltaNiiMinor': 'USD posted minor units',
            'results.1.deltaEveMinor': 'USD posted minor units',
            'results.0.eve': 'USD minor units exact rational',
            'results.1.instruments.0.presentValue': 'USD minor units exact rational',
            'results.1.instruments.1.presentValue': 'USD minor units exact rational',
            'results.1.shockedCurvePpm': 'annual zero rate ppm by period',
            'results.3.shockedCurvePpm': 'annual zero rate ppm by period',
            'repricingGap.1.cumulativeGapMinor': 'USD posted minor units',
            'repricingGap.2.cumulativeGapMinor': 'USD posted minor units',
            'results.0.principalReconciliationResidualMinor': 'USD posted minor units',
            **outcome('irrbb'),
        },
    },
    'deposit-behavior': {
        'module': 'deposit_behavior', 'entry': 'deposit_behavior', 'cases': deposit_cases,
        'experiment': 'GF-M83',
        'universe': 'Synthetic 2026 EUR retail/SME panel: quarterly rate pairs, five retail accounts with closures, a '
                    'migration, surge-flagged balances and post-cutoff records.',
        'costs': 'Exact rational OLS, Kaplan-Meier and growth ratios; float only for the beta standard error; no fees.',
        'horizon': 'Observations from 2026-01-01 to the 2026 information cutoff; retention horizons 90/180/365 days.',
        'baseline': 'session03-independent-deposit-behavior-hand-reference',
        'cutoff': lambda c: c['informationCutoff'],
        'vintage': lambda c: c['surgeDefinitionId'] + '@' + c['informationCutoff'],
        'units': {
            'segments.0.pricingBeta.beta': 'dimensionless exact rational',
            'segments.0.pricingBeta.interceptPpm': 'deposit-rate ppm exact rational',
            'segments.0.pricingBeta.residualSumSquaresPpm2': 'squared rate ppm exact rational',
            'segments.0.pricingBeta.cumulativeBeta': 'dimensionless exact rational',
            'segments.0.pricingBeta.betaStandardError': 'deposit-rate change per policy-rate change float',
            'segments.0.pricingBeta.status': 'tagged beta estimate status',
            'segments.1.pricingBeta.status': 'tagged beta estimate status',
            'segments.0.retention.atHorizons.1.survival': 'survival probability exact rational',
            'segments.0.retention.atHorizons.2.status': 'tagged retention horizon status',
            'segments.0.retentionMigrationAsExit.1.survival': 'survival probability exact rational',
            'segments.0.balances.allBalancesMinor.growth': 'dimensionless exact rational',
            'segments.0.balances.excludingSurgeMinor.growth': 'dimensionless exact rational',
            'excludedAfterCutoff': 'record counts by kind',
            **outcome('deposit-behavior'),
        },
    },
    'basel-rwa': {
        'module': 'basel_rwa', 'entry': 'basel_rwa', 'cases': basel_cases,
        'experiment': 'GF-M84',
        'universe': 'Synthetic seven-exposure EUR book under an illustrative SA/F-IRB rule pack: CCF, collateral haircuts with '
                    'FX add-on, guarantee, LTV band, defaulted and F-IRB corporate exposures, plus unresolved grades.',
        'costs': 'Exact rational SA RWA posted half-even to minor units; F-IRB float NormalDist weights; no fees.',
        'horizon': 'Point-in-time capital at the 2026-12-31 reporting date with a pack effective from 2026-01-01.',
        'baseline': 'session03-independent-basel-rwa-hand-reference',
        'cutoff': lambda c: c['reportingDate'],
        'vintage': lambda c: c['rulePack']['id'] + '@' + c['rulePack']['version'],
        'units': {
            'exposures.0.rwaMinor': 'EUR posted minor units',
            'exposures.1.rwaMinor': 'EUR posted minor units',
            'exposures.2.rwaMinor': 'EUR posted minor units',
            'exposures.3.rwaMinor': 'EUR posted minor units',
            'exposures.4.rwaMinor': 'EUR posted minor units',
            'exposures.5.rwaMinor': 'EUR posted minor units',
            'exposures.6.riskWeightFloat': 'dimensionless float risk weight',
            'capitalBridgeMinor.cet1': 'EUR posted minor units',
            'capitalBridgeMinor.total': 'EUR posted minor units',
            'totalRwaMinor': 'EUR posted minor units',
            'capitalRatios.cet1.ratio': 'dimensionless exact rational',
            'capitalRatios.cet1.meetsMinimum': 'boolean minimum test',
            'capitalRatios.cet1.status': 'tagged capital ratio status',
            'dataExceptions.0.code': 'data exception code',
            'unresolvedClassifications.0.exposureId': 'exposure identifier',
            'sourceReferences.missing': 'rule-pack reference keys',
            **outcome('basel-rwa'),
        },
    },
}
