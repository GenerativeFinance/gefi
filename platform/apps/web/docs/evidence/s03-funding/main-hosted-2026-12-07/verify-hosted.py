"""Checks saved normal-Chrome readbacks, not browser automation or a financial producer."""
import json
from pathlib import Path
root=Path(__file__).parent
states=json.loads((root/'states.json').read_text())
actions=json.loads((root/'actions.json').read_text())
checks=[]
def check(label,expected,observed):
    checks.append(dict(check=label,expected=expected,observed=observed,passes=expected==observed))
for width in (1440,1024,390):
    rows=[r for r in states if r['width']==width]
    by={r['stage']:r for r in rows}
    acts=[a for a in actions if a['width']==width]
    check(f'{width}: complete journey',14,len(acts))
    for i,a in enumerate(acts):
        check(f'{width}: action{i+1} outcome',a['expected'],a['outcome'])
        check(f'{width}: action{i+1} result focus','journey-result',a['focus'])
        check(f'{width}: action{i+1} visible focus',True,a['focusVisible'] and 'solid 2px' in a['outline'])
    change=next(a for a in acts if a['button']=='Request changes' and a['outcome']=='done')
    check(f'{width}: selected task acceptance',True,all(t in change['message'] for t in ('BNT-0009','DS-0111 v2','every EUR account','C-01')))
    check(f'{width}: second change refused','not_now',[a for a in acts if a['button']=='Request changes'][1]['outcome'])
    for stage in ('accepted','instrument-return-retained'):
        text=by[stage]['text']
        check(f'{width}: {stage} retains claimant',True,'Status: Accepted · claimant Mateo Silva (demo)' in text)
        check(f'{width}: {stage} retains log',True,'Simulation log · 14 steps' in text)
        check(f'{width}: {stage} no money receipt',True,'payment integration unavailable. Nothing was escrowed or paid.' in text)
    check(f'{width}: investment hides actors',0,by['investment']['visibleActorControls'])
    check(f'{width}: investment undefined',True,'Planned · undefined' in by['investment']['text'])
    check(f'{width}: licence planned',True,'Licence revenue' in by['licence']['text'] and 'Planned' in by['licence']['text'])
    sponsor=by['sponsorship']['text']
    for amount in ('USD 30,000.00','USD 12,500.00','USD 0.00','USD 7,500.00'):
        check(f'{width}: sponsorship {amount}',True,amount in sponsor)
    empty=by['empty-filter']['text']
    check(f'{width}: no disputed bounties',True,'Showing 0 of 5' in empty)
    check(f'{width}: platform counts survive filter',True,'5 bounties. 3 are open, claimed or in review, with USD 9,000.00' in empty)
    focus=by['filter-recovery']['focus']
    check(f'{width}: recovery focus','fp-filter',focus['id'])
    check(f'{width}: recovery visible focus',True,focus['visible'] and 'solid 2px' in focus['outline'])
    check(f'{width}: no overflow',True,all(r['docWidth']<=r['clientWidth'] for r in rows))
    check(f'{width}: requested viewport',True,all(r['width']==width and r['height']==900 for r in rows))
    check(f'{width}: brief validation scope',True,'2 problems to fix before review' in by['brief-invalid']['text'] and 'Everything else you entered is kept.' in by['brief-invalid']['text'])
    retained=by['brief-retained']['text']
    check(f'{width}: private brief receipt',True,'reviewed and kept in this tab. Nothing was submitted, awarded or paid.' in retained)
    check(f'{width}: private visibility',True,'only you, in this browser tab' in retained and 'not sent to GeFi' in retained)
for width,amount,identity in ((390,'4,000.50','LOCAL-DRAFT-1'),(1024,'4,000.51','LOCAL-DRAFT-2'),(1440,'4,000.52','LOCAL-DRAFT-3')):
    row=next(r for r in states if r['width']==width and r['stage']=='brief-retained')
    check(f'{width}: exact amount and project identity',True,f'PRJ-014 · Task bounty · USD {amount}' in row['text'] and f'Retained as {identity}' in row['text'])
check('captured console errors',[],json.loads((root/'console-errors.json').read_text()))
result={'states':len(states),'nativeEnterActions':len(actions),'assertions':len(checks),'failures':sum(not c['passes'] for c in checks),'checks':checks}
print(json.dumps(result,indent=2))
assert result['failures']==0
