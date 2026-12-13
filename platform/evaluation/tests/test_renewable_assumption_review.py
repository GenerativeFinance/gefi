"""Retained/revised synthetic assumption probes; no producer or finance changes."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import sys
import unittest
PLATFORM=Path(__file__).resolve().parents[2]
QUANT=PLATFORM/'services/quant-engine'
sys.path.insert(0,str(QUANT))
from gefi_quant.renewable import renewable_v1_1
from gefi_quant.cash import NumericalError
WEB=PLATFORM/'apps/web'


def record(name):
    return json.loads((WEB/'public/evidence/renewable'/f'{name}.json').read_bytes())


class RenewableAssumptionReviewTests(unittest.TestCase):
    def test_revised_capacity_uses_new_input_and_leaves_retained_output_exact(self):
        p=WEB/'public/evidence/renewable/construction-paid.json';raw=p.read_bytes();old=json.loads(raw)
        revised=deepcopy(old['input']);revised['capacityMilliMw']=2000
        new=renewable_v1_1(revised)
        self.assertEqual([g['generationMwh'] for g in old['output']['generation']],[{'numerator':'0','denominator':'1'},{'numerator':'720','denominator':'1'}])
        self.assertEqual([g['generationMwh'] for g in new['generation']],[{'numerator':'0','denominator':'1'},{'numerator':'1440','denominator':'1'}])
        self.assertEqual(old['input']['capacityMilliMw'],1000)
        self.assertEqual(renewable_v1_1(old['input']),old['output'])
        self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(),hashlib.sha256(raw).hexdigest())

    def test_missing_operating_outage_is_rejected_without_defaulting_to_zero(self):
        source=record('construction-paid');candidate=deepcopy(source['input']);del candidate['intervals'][1]['outageHours']
        with self.assertRaises(NumericalError) as caught:renewable_v1_1(candidate)
        self.assertEqual((caught.exception.code,caught.exception.field),('INPUT_FIELDS','interval'))
        self.assertEqual(source['input']['intervals'][1]['outageHours'],0)

    def test_monthly_planning_grid_is_two_30_day_periods_not_calendar_months(self):
        x=record('construction-paid');self.assertEqual([(p['startDate'],p['endExclusive'])for p in x['input']['project']['periods']],[('2026-01-01','2026-01-31'),('2026-01-31','2026-03-02')])
        self.assertEqual(x['input']['annualDegradationPpm'],100000)
        self.assertEqual([p['completedDegradationYears']for p in x['output']['generation']],[0,0])
        self.assertEqual([p['retainedCapacityFraction']for p in x['output']['generation']],[{'numerator':'1','denominator':'1'}]*2)

    def test_ppa_version_does_not_supply_the_physical_assumptions(self):
        for name in ['ppa-full-hedge','ppa-negative-price-suspension']:
            x=record(name);self.assertEqual(x['version'],'renewable-ppa-project-1.0.0')
            for key in ['capacityMilliMw','commercialOperationDate','annualDegradationPpm','intervals']:self.assertNotIn(key,x['input'])
