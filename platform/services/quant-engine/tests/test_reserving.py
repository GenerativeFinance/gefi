import copy,json
from pathlib import Path
import unittest
from gefi_quant.reserving import reserving
from gefi_quant.cash import NumericalError
from reference_study import execute,replay


def config():
    return dict(currency='USD',minorDigits=2,valuationDate='2025-12-31',basis='paid',representation='cumulative',
                accidentYears=[2023,2024,2025],developmentMonths=[12,24,36],triangle=[['100','150','180'],['200','300',None],['300',None,None]],
                paidToDateMinor=['180','300','300'],reportedToDateMinor=['180','350','400'],aPrioriUltimateMinor=['200','400','600'],recoveries=[],
                tail=dict(factor='1',authorId='actuary',sourceId='tail-v1',rationale='Synthetic no-development tail assumption'),overrides=[],
                method='chain_ladder',requestedAssurance='none')


def recovery_case():
    c=config();c['triangle']=[['100','90','120'],['200','220',None],['300',None,None]]
    c.update(paidToDateMinor=['120','220','300'],reportedToDateMinor=['120','240','350'])
    c['recoveries']=[dict(accidentYear=2023,developmentMonth=24,amountMinor='10',authorId='actuary',sourceId='recovery-note',rationale='Documented synthetic net recovery10')]
    return c


class ReservingTests(unittest.TestCase):
    def test_independent_chain_ladder_factors_and_liability_bridge(self):
        r=reserving(config())
        self.assertEqual([v['selectedFactor'] for v in r['factors']],[dict(numerator='3',denominator='2'),dict(numerator='6',denominator='5')])
        self.assertEqual([x['ultimateMinor'] for x in r['cohorts']],['180','360','540'])
        self.assertEqual(r['totals']['outstandingMinor'],'300');self.assertEqual(r['totals']['ibnrMinor'],'150')
        self.assertEqual(r['totals']['caseReserveMinor'],'150');self.assertEqual(r['totals']['bridgeResidualMinor'],'0')

    def test_independent_paid_and_incurred_bf(self):
        c=config();c['method']='bornhuetter_ferguson';r=reserving(c)
        self.assertEqual([x['ultimateMinor'] for x in r['cohorts']],['180','367','567'])
        self.assertEqual(r['cohorts'][1]['rawUltimateMinor'],dict(numerator='1100',denominator='3'))
        self.assertEqual(r['totals']['outstandingMinor'],'334')
        c['basis']='incurred';c.update(triangle=[['120','180','216'],['240','360',None],['360',None,None]],paidToDateMinor=['180','300','300'],reportedToDateMinor=['216','360','360'],aPrioriUltimateMinor=['240','480','720'])
        r=reserving(c);self.assertEqual([x['ultimateMinor'] for x in r['cohorts']],['216','440','680'])
        self.assertEqual(r['totals']['outstandingMinor'],'556');self.assertEqual(r['totals']['ibnrMinor'],'400')

    def test_cumulative_incremental_conversion_and_missing_cells(self):
        c=config();before=reserving(c)
        c['representation']='incremental';c['triangle']=[['100','50','30'],['200','100',None],['300',None,None]]
        self.assertEqual(reserving(c)['cohorts'],before['cohorts'])
        c=config();c['triangle'][0][1]=None;r=reserving(c)
        self.assertEqual(r['computationStatus'],'computed_partial')
        self.assertEqual(r['cohorts'][0]['incrementalMinor'],['100',None,None])
        self.assertEqual(r['factors'][1]['status'],'unavailable_no_pairs')
        self.assertEqual(r['cohorts'][0]['ultimateMinor'],'180');self.assertIsNone(r['totals'])

    def test_recoveries_and_zero_denominators_are_explicit(self):
        c=recovery_case();r=reserving(c)
        self.assertEqual(r['cohorts'][0]['incrementalMinor'],['100','-10','30'])
        self.assertEqual(r['factors'][0]['selectedFactor'],dict(numerator='31',denominator='30'))
        self.assertEqual(r['cohorts'][1]['ultimateMinor'],'293')
        c['recoveries']=[]
        with self.assertRaises(NumericalError):reserving(c)
        c=config();c.update(triangle=[['0','0','0'],['0','0',None],['0',None,None]],paidToDateMinor=['0']*3,reportedToDateMinor=['0']*3)
        r=reserving(c);self.assertEqual(r['factors'][0]['status'],'unavailable_zero_denominator')
        self.assertIsNone(r['cohorts'][1]['ultimateMinor'])

    def test_tail_overrides_prior_and_missing_assumptions(self):
        c=config();c['tail']['factor']='1.1';r=reserving(c)
        self.assertEqual([x['ultimateMinor'] for x in r['cohorts']],['198','396','594'])
        c=config();c['overrides']=[dict(developmentMonth=12,factor='2',authorId='reviewer',sourceId='override-v1',rationale='Independent sensitivity assumption')]
        r=reserving(c);self.assertEqual(r['cohorts'][2]['ultimateMinor'],'720');self.assertEqual(r['overrides'],c['overrides'])
        c['overrides'][0]['rationale']=''
        with self.assertRaises(NumericalError):reserving(c)
        c=config();c['tail']=None;self.assertEqual(reserving(c)['computationStatus'],'unavailable')
        c=config();c['method']='bornhuetter_ferguson';c['aPrioriUltimateMinor'][1]=None
        self.assertIsNone(reserving(c)['cohorts'][1]['ultimateMinor'])

    def test_half_even_per_cohort_and_negative_ibnr_not_clipped(self):
        c=config();c.update(developmentMonths=[12,24],triangle=[['2','3'],['1',None],['3',None]],paidToDateMinor=['3','1','3'],reportedToDateMinor=['3','1','3'])
        r=reserving(c);self.assertEqual([x['ultimateMinor'] for x in r['cohorts']],['3','2','4'])
        c=config();c['reportedToDateMinor'][0]='200';r=reserving(c)
        self.assertEqual(r['cohorts'][0]['ibnrMinor'],'-20');self.assertTrue(r['cohorts'][0]['negativeIbnrReviewRequired'])

    def test_dates_units_invalid_configurations_and_immutability(self):
        c=config();before=copy.deepcopy(c);reserving(c);self.assertEqual(c,before)
        for key,val in [('valuationDate','2025-02-29'),('valuationDate','2025-01-01'),('basis','mixed'),('representation','unknown'),('currency','US'),('developmentMonths',[12,13,36]),('accidentYears',[2023,2023,2025]),('triangle',[[True,'150','180'],['200','300',None],['300',None,None]]),('paidToDateMinor',['-1','300','300'])]:
            d=config();d[key]=val
            with self.subTest(key=key),self.assertRaises(NumericalError):reserving(d)
        c=config();c['requestedAssurance']='proof_required';self.assertEqual(reserving(c)['code'],'UNSUPPORTED_CAPABILITY')

    def test_internal_incremental_gap_preserves_unknown_cumulative(self):
        c=config();c['representation']='incremental';c['triangle'][0]=['100',None,'30']
        c['triangle'][1]=['200','100',None]
        r=reserving(c)
        self.assertEqual(r['cohorts'][0]['status'],'unavailable_incremental_gap')
        self.assertEqual(r['cohorts'][0]['incrementalMinor'],['100',None,'30'])
        self.assertEqual(r['cohorts'][0]['cumulativeMinor'],['100',None,None])

    def test_independent_reference_complete_replay(self):
        spec=json.loads(Path(__file__).with_name('reference_studies').joinpath('reserving-gap-2026-12-03-inputs.json').read_text())
        self.assertEqual(len(execute(spec)),11);self.assertEqual(len(replay('reserving-gap-2026-12-03')),11)
