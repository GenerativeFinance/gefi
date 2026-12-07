"""Evaluate saved observations from normal connected Chrome; does not automate a browser."""
import json
from pathlib import Path
root=Path(__file__).parent
rows=json.loads((root/'browser-observations.json').read_text())
checks=[]
def check(name, expected, observed):
    checks.append({'check':name,'expected':expected,'observed':observed,'passes':expected==observed})
for width in (1440,1024,390):
    group=[r for r in rows if r['width']==width]
    by={r['stage']:r for r in group}
    first=by['initial']
    check(f'{width}: requested viewport',[width,900],[first['width'],first['height']])
    check(f'{width}: initial summary within viewport',True,first['summaryBounds']['bottom']<=900)
    check(f'{width}: no page overflow',True,all(r.get('docWidth',width)<=r.get('clientWidth',width) for r in group))
    for stage,active in [('empty-rationale-blocked','decision-reason'),('critical-condition-blocked','decision-reason'),('blocked-finding-keyboard-link','finding-F-1'),('final-summary-keyboard-focus','findings')]:
        r=by[stage]
        check(f'{width}: {stage} focus',active,r['active']['id'])
        check(f'{width}: {stage} focus visible',True,r['active']['focusVisible'] and 'solid 2px' in r['active']['outline'])
    check(f'{width}: missing rationale error',True,'Add a reason' in ' '.join(by['empty-rationale-blocked']['alerts']))
    check(f'{width}: critical condition blocked',True,'F-1 is critical and open' in ' '.join(by['critical-condition-blocked']['alerts']))
    check(f'{width}: typed rationale survives Back','Acceptable for board planning.',by['citation-back-retained']['reason'])
    check(f'{width}: scoped local draft retained',True,'approved with conditions · not recorded' in by['valid-local-draft']['summary'])
    check(f'{width}: changed run needs new review',True,'Unresolved' in by['changed-run-new-review']['summary'])
    check(f'{width}: historical draft remains visible',True,'RUN-2292 (approved with conditions) stays with that run' in by['changed-run-new-review']['earlier'])
    check(f'{width}: return original draft',True,'approved with conditions · not recorded' in by['return-to-original-kept-draft']['summary'])
    for stage in ('initial','valid-local-draft','return-to-original-kept-draft'):
        findings=by[stage]['findings']
        check(f'{width}: {stage} owner remains unassigned',4,sum('Unassigned · suggested role:' in f['text'] for f in findings))
        check(f'{width}: {stage} unresolved findings remain open',3,sum('Open · needs human review' in f['text'] for f in findings))
        check(f'{width}: {stage} arithmetic is browser-only',1,sum('No arithmetic action required · browser check only' in f['text'] for f in findings))
    table=(root/f'baseline-assumptions-{width}.txt').read_text()
    for expected in ('6% per month','72% of revenue','1% per month'):
        check(f'{width}: baseline assumption {expected}',True,expected in table)
for r in json.loads((root/'citation-retention.json').read_text()):
    check(f"{r['width']}: selected draft outcome survives citation",'approved_with_conditions',r['choice'])
    check(f"{r['width']}: exact typed draft survives citation",f"Keep my {r['width']}px draft while I inspect A-03.",r['reason'])
check('captured console errors',[],json.loads((root/'console-errors.json').read_text()))
result={'savedStates':len(rows),'assertions':len(checks),'failures':sum(not c['passes'] for c in checks),'checks':checks}
print(json.dumps(result,indent=2))
assert result['failures']==0
