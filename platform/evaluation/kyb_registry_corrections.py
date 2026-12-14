"""Replay fixed correction mechanics only; never score matching-quality holdouts."""
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import platform
import subprocess
import sys
from gefi_quant.kyb_registry_correction import registry_snapshot, replay_investigation_reference, compare_registry_correction

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT/'evaluation/fixtures/kyb-registry-corrections-v1.json'


def replay(row):
    before = registry_snapshot(row['before']['source'], row['before']['configuration'])
    after = registry_snapshot(row['after']['source'], row['after']['configuration'], before['snapshotId'])
    annotation = {**row['reviewAnnotation'], 'sourceVersionId': before['sourceVersion']['id'],
                  'snapshotId': before['snapshotId'], 'packetConfigurationSha256': before['packetConfigurationSha256']}
    original = replay_investigation_reference(before, annotation)
    comparison = compare_registry_correction(before, after, row['correction'], annotation)
    reopened = replay_investigation_reference(before, annotation)
    if original != reopened:
        raise ValueError('old_replay_changed')
    return {'id': row['id'], 'before': before, 'after': after, 'annotation': annotation,
            'originalReadback': original, 'reopenedReadback': reopened, 'comparison': comparison}


def run():
    rows = json.loads(FIXTURE.read_text())['cases']
    results = []
    refusals = []
    for row in rows:
        before = deepcopy(row)
        result = replay(row)
        expected = row['expected']
        for field, side in [('beforeGroups', 'before'), ('afterGroups', 'after')]:
            groups = sorted({tuple(x[side+'Members']) for x in result['comparison']['recordMembershipChanges']})
            if [list(g) for g in groups] != expected[field]:
                raise ValueError('membership_expectation_'+field)
        if result['before']['packet']['arithmeticUnattributedShare'] != expected['beforeUnattributed']:
            raise ValueError('before_exposure_expectation')
        new = result['after']['packet']
        if new['arithmeticUnattributedShare'] != expected['afterUnattributed'] or new['numericCoverageStatus'] != expected['afterNumericCoverage'] or new['reviewCoverageStatus'] != expected['afterReviewCoverage']:
            raise ValueError('new_unresolved_expectation')
        if row != before:
            raise ValueError('input_mutated')
        try:
            replay_investigation_reference(result['after'], result['annotation'])
        except ValueError as error:
            if str(error) != 'investigation_reference_source_mismatch':
                raise
            refusals.append({'case': row['id'], 'stage': 'historical_reference_binding', 'reason': str(error)})
        else:
            raise ValueError('old_annotation_rebound_to_new_source')
        historical = deepcopy(row['after']['configuration'])
        historical['informationCutoff'] = row['before']['configuration']['informationCutoff']
        historical['asOfDate'] = row['before']['configuration']['asOfDate']
        try:
            registry_snapshot(row['after']['source'], historical)
        except ValueError as error:
            if str(error) != 'source_revision_not_available_at_cutoff':
                raise
            refusals.append({'case': row['id'], 'stage': 'source_availability_before_trace', 'reason': str(error)})
        else:
            raise ValueError('future_correction_at_old_cutoff')
        results.append(result)
    return {'scope': 'fixed_synthetic_temporal_conformance_not_matching_evaluation_or_actual_review',
            'modelVersion': 'kyb-registry-correction-1.0.0', 'cases': results, 'executedRefusals': refusals,
            'checks': {'sequences': 2, 'snapshots': 4, 'oldReplayMismatchCount': 0,
                       'changedMembershipMissedCount': 0, 'newUnresolvedPresentedCompleteCount': 0,
                       'annotationRebindAcceptedCount': 0, 'futureCorrectionAtOldCutoffAcceptedCount': 0}}


if __name__ == '__main__':
    import argparse
    parser=argparse.ArgumentParser();parser.add_argument('--out', required=True);args=parser.parse_args()
    out=Path(args.out)
    if subprocess.check_output(['git','status','--porcelain'],text=True).strip():
        raise ValueError('clean_committed_source_required')
    source=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
    result=run()
    paths=[FIXTURE, ROOT/'evaluation/protocols/gfm15-kyb-registry-corrections-v1.json', ROOT/'services/quant-engine/gefi_quant/kyb_registry_correction.py', ROOT/'services/quant-engine/gefi_quant/kyb_review_trace.py']
    receipt={'sourceCommit':source,'recordedAt':datetime.now(timezone.utc).isoformat(),'python':sys.version,'platform':platform.platform(),
             'files':{str(p.relative_to(ROOT)):sha256(p.read_bytes()).hexdigest() for p in paths},
             'scope':result['scope'],'note':'Fixed conformance only; not a shared admitted experiment or human review.'}
    out.mkdir(exist_ok=False,parents=True)
    for name,value in [('result.json',result),('receipt.json',receipt)]:
        with (out/name).open('x') as file:json.dump(value,file,indent=2);file.write('\n')
    print(json.dumps({'sourceCommit':source,'checks':result['checks']}))
