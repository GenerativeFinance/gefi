"""Required release gate: integrity alone cannot approve unresolved rights."""
import argparse
import json
from pathlib import Path
from package import repository_root, verify, scanner


def blocking_reason(report, assessment):
    """Name what actually blocks, from the producer findings and the owner assessment."""
    reasons=sorted({f['reason'] for f in report['blockingFindings']}|{f['reason'] for f in assessment.get('failures',[])})
    return 'Unresolved: '+', '.join(reasons)+'.' if reasons else 'Owner assessment status is '+assessment['status']+'.'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--contracts',type=Path,default=None,help='candidate checkout holding the scanner; defaults to this repository')
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args(); out=args.out
    inventory=json.loads((out/'inventory.json').read_text())
    expected=json.loads((out/'expected-build.json').read_text())
    verify((out/'inspection-only.tar').read_bytes(),inventory,expected,scanner(args.contracts or repository_root(),expected['sourceRevision']))
    assessment=json.loads((out/'owner-assessment.json').read_text())
    report=json.loads((out/'report.json').read_text())
    if assessment['candidateDigest']!=inventory['candidate']['sha256'] or assessment['sourceRevision']!=expected['sourceRevision']:
        raise ValueError('assessment_build_mismatch')
    blocked=bool(report['blockingFindings']) or assessment['status']!='metadata_and_permissions_accepted'
    result={'status':'blocked' if blocked else 'passed','requiredGateSatisfied':not blocked,
            'sourceRevision':expected['sourceRevision'],'candidateDigest':inventory['candidate']['sha256'],
            'reason':blocking_reason(report,assessment) if blocked else None}
    (out/'release-gate.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result));return 2 if blocked else 0


if __name__=='__main__':raise SystemExit(main())
