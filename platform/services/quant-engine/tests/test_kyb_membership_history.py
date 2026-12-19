"""GF-M15 (#128): entity membership across registry corrections, kyb-graph-1.0.0 against kyb-graph-1.1.0.

The registry-correction history on main (kyb-registry-correction-1.0.0, via kyb-review-trace-1.0.0) resolves
entities with kyb-graph-1.0.0. These tests hold two things:

- on the retained link/split correction fixtures, kyb-graph-1.1.0 resolves every snapshot exactly as 1.0.0
  does, so the recorded membership history reads the same under the newer version;
- a registry revision that only adds a second registered record with the same name moves an unchanged
  registry-less record between entities in 1.0.0, decided by record-id order alone. 1.1.0 keeps that record
  apart and records both candidates for review. A membership change of this kind in a 1.0.0 correction history
  is therefore not evidence about the moved record.

Synthetic, fictional records only. No producer, declaration or retained result changes.
"""
import copy
import json
from pathlib import Path
import unittest

from gefi_quant import kyb_graph as v100
from gefi_quant import kyb_graph_110 as v110
from gefi_quant.kyb_registry_correction import registry_snapshot
from gefi_quant.kyb_source_freshness import GRAPH_FIELDS

PLATFORM = Path(__file__).resolve().parents[3]
CORRECTIONS = json.loads((PLATFORM / 'evaluation/fixtures/kyb-registry-corrections-v1.json').read_text())['cases']
TIE_RULE = 'tied_name_match_conflicting_identifiers'


def graph_input(configuration):
    return {**{k: copy.deepcopy(configuration[k]) for k in GRAPH_FIELDS}, 'requestedAssurance': 'none'}


def membership(out):
    return sorted(tuple(e['memberRecordIds']) for e in out['entities'])


def group_of(out, record_id):
    return next(tuple(e['memberRecordIds']) for e in out['entities'] if record_id in e['memberRecordIds'])


def org(rid, name, registry=None, reg_id=None):
    return {'id': rid, 'type': 'organisation', 'name': name, 'jurisdiction': 'SYN', 'registry': registry,
            'registryId': reg_id, 'sourceId': 'registry-v1', 'observedDate': '2026-01-01'}


class KybMembershipHistoryTests(unittest.TestCase):
    def test_retained_correction_snapshots_resolve_identically_under_1_1_0(self):
        self.assertEqual({c['id'] for c in CORRECTIONS}, {'link', 'split'})
        for case in CORRECTIONS:
            groups = {}
            for side in ('before', 'after'):
                with self.subTest(case=case['id'], side=side):
                    cfg = case[side]['configuration']
                    old = v100.analyse_kyb_graph(graph_input(cfg))
                    new = v110.analyse_kyb_graph(graph_input(cfg))
                    strip = lambda r: {k: v for k, v in r.items() if k not in ('modelVersion', 'rules')}
                    self.assertEqual(strip(old), strip(new))
                    self.assertNotIn(TIE_RULE, {c['rule'] for c in new['matchCandidates']})
                    # The snapshot the correction history stores carries the same membership.
                    packet = registry_snapshot(case[side]['source'], cfg)['packet']
                    for entity in packet['relevantEntities']:
                        self.assertIn(tuple(entity['memberRecordIds']), membership(new))
                    groups[side] = [group_of(new, rid) for rid in case['correction']['recordIds']]
            linked = {side: g[0] == g[1] for side, g in groups.items()}
            expected = {'link': {'before': False, 'after': True}, 'split': {'before': True, 'after': False}}
            self.assertEqual(linked, expected[case['id']])

    def test_adding_a_same_name_registered_record_moves_an_unchanged_record_only_in_1_0_0(self):
        before = [org('S', 'Subject Trading', 'REG', 'S'), org('A', 'Alpha Holdings', 'REG', 'A'),
                  org('A2', 'Alpha Holdings Ltd')]
        cfg = graph_input(CORRECTIONS[0]['before']['configuration'])
        cfg.update(records=before, ownershipEdges=[], subject='S')
        for module in (v100, v110):
            self.assertEqual(group_of(module.analyse_kyb_graph(copy.deepcopy(cfg)), 'A2'), ('A', 'A2'))
        # The next registry revision adds a different registered company with the same name. Records A and A2
        # are byte-identical in both revisions.
        for added_id, old_group in (('0X', ('0X', 'A2')), ('ZX', ('A', 'A2'))):
            with self.subTest(added=added_id):
                after = copy.deepcopy(cfg)
                after['records'].append(org(added_id, 'Alpha Holdings', 'REG', added_id))
                old = v100.analyse_kyb_graph(copy.deepcopy(after))
                new = v110.analyse_kyb_graph(copy.deepcopy(after))
                # 1.0.0: A2 follows the smaller record id, so its history depends on how the new record is named.
                self.assertEqual(group_of(old, 'A2'), old_group)
                self.assertNotIn(TIE_RULE, {c['rule'] for c in old['matchCandidates']})
                # 1.1.0: A2 stays apart whatever the id, and both competing candidates go to review.
                self.assertEqual(group_of(new, 'A2'), ('A2',))
                review = sorted((c['recordA'], c['recordB']) for c in new['matchCandidates']
                                if c['rule'] == TIE_RULE and c['decision'] == 'review')
                self.assertEqual(review, sorted([tuple(sorted(('A', 'A2'))), tuple(sorted((added_id, 'A2')))]))
                self.assertFalse(any(c['mergeOutcome'] == 'merged' and 'A2' in (c['recordA'], c['recordB'])
                                     for c in new['matchCandidates']))


if __name__ == '__main__':
    unittest.main()
