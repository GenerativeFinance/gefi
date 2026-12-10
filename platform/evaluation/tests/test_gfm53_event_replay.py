from copy import deepcopy
from fractions import Fraction as F
import unittest

from gfm53_event_replay import (accepted_references, calculation_output, canonical, compare, config, dec,
    duplicate_controls, load_registered, number, paper_audit, paper_ledger,
    produce, public_events, reference_events, rehash, sensitivity,
    sensitivity_reference, sha, source_bars, stamp)


class BreakoutEventReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.spec,cls.data=load_registered()
        cls.manual=cls.data['manual']['input']

    def test_independent_half_even_decimal_and_zero_sign(self):
        self.assertEqual(dec(F(1,2000000000000)),'0.000000000000')
        self.assertEqual(dec(F(3,2000000000000)),'0.000000000002')
        self.assertEqual(dec(-F(1,2000000000000)),'0.000000000000')
        self.assertEqual(dec(F(1,3)),'0.333333333333')

    def test_hand_levels_confirmation_and_outcome_are_independent(self):
        events,suppressed=reference_events(self.manual)
        self.assertEqual(len(events),2)
        self.assertEqual(suppressed,1)
        up,down=events
        self.assertEqual((up['_t'],up['_level'],up['_resolved']),(3,F('10.6'),5))
        self.assertEqual((down['_t'],down['_level'],down['_resolved']),(6,F('10.5'),8))
        self.assertEqual(up['outcome']['directionalReturn'],dec(-F(1,27)))
        raw=produce(deepcopy(self.manual))
        self.assertEqual(raw['events'],public_events(events))
        self.assertEqual(raw['confirmationScore']['status'],'unavailable')

    def test_prefixes_do_not_backdate_confirmation_or_outcomes(self):
        at_event,_=reference_events(self.manual,3)
        self.assertEqual(at_event[0]['signalState'],'pending')
        self.assertIsNone(at_event[0]['stateObservedAt'])
        self.assertIsNone(at_event[0]['outcome'])
        waiting,_=reference_events(self.manual,4)
        self.assertEqual(waiting[0]['signalState'],'pending')
        confirmed,_=reference_events(self.manual,5)
        self.assertEqual(confirmed[0]['stateObservedAt'],'2027-02-06')
        self.assertIsNone(confirmed[0]['outcome'])
        complete,_=reference_events(self.manual,6)
        self.assertEqual(complete[0]['outcome']['availableAt'],'2027-02-07')
        for cut in (3,4,5,6):
            expected,_=reference_events(self.manual,cut)
            self.assertEqual(produce({**self.manual,'asOfIndex':cut})['events'],public_events(expected))

    def test_future_values_do_not_change_earlier_state_or_levels(self):
        base={**deepcopy(self.manual),'asOfIndex':4}
        changed=deepcopy(base)
        for bar in changed['bars'][5:]:
            for key in ('high','low','close'):
                bar[key]=dec(F(bar[key])*2)
            bar['volume']='99999'
        a,b=produce(base),produce(changed)
        self.assertEqual(a['configurationSha256'],sha(canonical(base)))
        self.assertEqual(b['configurationSha256'],sha(canonical(changed)))
        self.assertNotEqual(a['configurationSha256'],b['configurationSha256'])
        self.assertEqual(calculation_output(a),calculation_output(b))
        self.assertEqual(reference_events(base,4),reference_events(changed,4))

    def test_resolution_bar_is_still_suppressed(self):
        c=deepcopy(self.manual)
        self.assertEqual(produce({**c,'asOfIndex':5})['suppressedDuplicateCrossings'],1)
        ref,_=reference_events(c)
        self.assertEqual([r['_t'] for r in ref if r['direction']=='up'],[3])
        self.assertEqual([r['_t'] for r in ref if r['direction']=='down'],[6])

    def test_duplicate_daily_timestamps_and_order_are_refused(self):
        checks=[]
        controls=duplicate_controls(self.data,self.data['panels'][0],checks)
        self.assertEqual(len(controls),3)
        self.assertTrue(all(c['matches'] for c in checks))
        self.assertEqual({c['kind'] for c in controls},{'identical','conflicting','out-of-order'})
        self.assertTrue(all(c['producerRefusal']=='BAR_ORDER' for c in controls))

    def test_source_clock_and_digest_refusals(self):
        panel=deepcopy(self.data['panels'][0]);panel['rows'][8]['bar']['close']='1'
        with self.assertRaisesRegex(ValueError,'digest'):source_bars(panel)
        panel=deepcopy(self.data['panels'][0]);panel['rows'][8]['availableAt']=panel['rows'][7]['availableAt'];rehash(panel['rows'][8])
        with self.assertRaisesRegex(ValueError,'source_clock'):source_bars(panel)

    def test_source_prefix_matches_date_only_asof(self):
        panel=self.data['panels'][0]
        cut=8
        direct=config(self.data,panel,cutoff=stamp(panel['rows'][cut]['availableAt']))
        self.assertEqual(len(direct['bars']),cut+1)
        full=config(self.data,panel,as_of=cut)
        a,b=produce(direct),produce(full)
        self.assertEqual(a['configurationSha256'],sha(canonical(direct)))
        self.assertEqual(b['configurationSha256'],sha(canonical(full)))
        self.assertNotEqual(a['configurationSha256'],b['configurationSha256'])
        self.assertEqual(calculation_output(a),calculation_output(b))

    def test_next_bar_paper_entry_does_not_use_later_confirmation(self):
        event=produce(self.manual)['events'][0]
        ledger=paper_ledger(self.manual['bars'],[event],3,'rawEvent',10)
        trade=ledger[0]
        self.assertEqual((trade['decisionDate'],trade['entryDate'],trade['exitDate']),('2027-02-04','2027-02-05','2027-02-07'))
        self.assertEqual(number(trade['gross']),-F(3,55))
        self.assertEqual(number(trade['cost']),F(1,1000))
        self.assertEqual(number(trade['net']),-F(611,11000))
        self.assertNotEqual(number(trade['gross']),-F(1,27))  # kernel's event-close outcome
        checks=[];paper_audit(self.manual['bars'],[event],ledger,3,'rawEvent',10,checks,'manual')
        self.assertTrue(all(c['matches'] for c in checks))

    def test_confirmation_cannot_enter_after_horizon_exhaustion(self):
        event=produce(self.manual)['events'][0]
        row=paper_ledger(self.manual['bars'],[event],3,'confirmedOnly',10)[0]
        self.assertEqual(row['status'],'not_entered_horizon_exhausted')
        self.assertIsNone(row['entryDate'])
        self.assertIsNone(row['net'])
        self.assertEqual(number(row['knownCost']),0)

    def test_censored_trade_keeps_only_known_entry_fee(self):
        events=produce(self.manual)['events']
        raw=paper_ledger(self.manual['bars'],events,6,'rawEvent',20)
        self.assertEqual(raw[0]['status'],'awaiting_outcome')
        self.assertEqual(raw[1]['status'],'awaiting_outcome')
        self.assertIsNone(raw[0]['gross']);self.assertIsNone(raw[0]['net'])
        self.assertEqual(number(raw[0]['knownCost']),F(1,1000))
        confirmed=paper_ledger(self.manual['bars'],events,6,'confirmedOnly',20)
        self.assertEqual(confirmed[0]['status'],'awaiting_outcome')
        self.assertEqual(confirmed[1]['status'],'not_entered_failed')
        self.assertEqual(number(confirmed[1]['knownCost']),0)

    def test_original_baseline_sensitivity_and_receipts_remain_valid(self):
        cases=accepted_references()
        self.assertEqual(len(cases),3)
        self.assertTrue(all(c['status']=='passed' for c in cases))
        expected=sensitivity_reference(self.manual,[0,10,60])
        observed=sensitivity(self.manual,[0,10,60])
        checks=[];compare(observed,expected,'manual','sensitivity-errors',checks)
        self.assertTrue(all(c['matches'] for c in checks))
        self.assertEqual(len(expected['cells']),3)
        self.assertEqual(expected['breakEven'][0]['baseline']['observations'],3)

    def test_retained_attempt_binds_provenance_prefixes_and_paper_description(self):
        import json
        from pathlib import Path
        from gfm53_event_replay import FIXTURE, PROTOCOL, describe_paper, provenance
        path=Path(__file__).resolve().parents[1]/'results/gfm53-event-replay/attempt-1.json'
        report=json.loads(path.read_bytes())
        self.assertEqual(sha(path.read_bytes()),'b6ee1acea3ad0644f056b5edc84564f04703b2e11c51da7efd0faa78d8af399e')
        self.assertEqual(report['sourceRevision'],'40a6133635a28a363c08a954272eb1e96efe7969')
        self.assertEqual(report['protocolSha256'],sha(PROTOCOL.read_bytes()))
        self.assertEqual(report['fixtureSha256'],sha(FIXTURE.read_bytes()))
        self.assertEqual(report['status'],'passed')
        self.assertEqual(report['admission'],'not_admitted')
        self.assertEqual(report['fullModelExperimentStatus'],'not_run')
        self.assertEqual(len(report['checks']),62786)
        self.assertTrue(all(c['matches'] for c in report['checks']))
        self.assertEqual(report['producerCalls'],283)
        for panel in report['panels']:
            raw=next(p for p in self.data['panels'] if p['id']==panel['id'])
            c=config(self.data,raw)
            self.assertEqual(sha(canonical(c)),panel['configSha256'])
            self.assertEqual(provenance(raw,c,panel['output']['events']),panel['provenance'])
            for prefix in panel['prefixes']:
                self.assertEqual(prefix['requestSha256'],sha(canonical({**c,'asOfIndex':prefix['asOfIndex']})))
                self.assertEqual(prefix['output']['configurationSha256'],prefix['requestSha256'])
                self.assertEqual(sha(canonical(prefix['output'])),prefix['outputSha256'])
        self.assertEqual(describe_paper(path),json.loads((path.parent/'paper-by-regime.json').read_bytes()))


if __name__=='__main__':unittest.main()
