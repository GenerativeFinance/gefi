"""Independent fixture arithmetic and retained-UI assertions; no browser execution."""
from pathlib import Path
from decimal import Decimal, ROUND_HALF_UP
from fractions import Fraction
import json
root=Path(__file__).resolve().parent
raw=json.loads((root/'fixture-observations.json').read_text())
actions=json.loads((root/'candidate-actions.json').read_text())
views=json.loads((root/'candidate-view-checks.json').read_text())
briefs=json.loads((root/'candidate-brief-checks.json').read_text())
states=json.loads((root/'candidate-observations.json').read_text())
checks=[]
def check(name,expected,observed):
    checks.append({'check':name,'expected':expected,'observed':observed,'matches':expected==observed})
p=raw['sponsorship']
expected={'target':sum(m['budgetCents'] for m in p['milestones']), 'committed':sum(a['amountCents'] for a in p['pledges'] if a['agreement']=='draft'), 'available':p['collectedCents']-p['paidCents'], 'paid':p['paidCents']}
for row in raw['observed']['rows']: check('derived '+row['key'],expected[row['key']],row['cents'])
share=Fraction(expected['committed'],expected['target'])
percent=int((Decimal(share.numerator)*100/Decimal(share.denominator)).quantize(Decimal('1'),rounding=ROUND_HALF_UP))
check('rounded committed percentage',percent,raw['observed']['committedShare'])
check('unique pledge ids',len({a['id'] for a in p['pledges']})==len(p['pledges']),raw['observed']['checks'][0]['holds'])
check('committed within target',expected['committed']<=expected['target'],raw['observed']['checks'][1]['holds'])
check('available + paid within committed',expected['available']+expected['paid']<=expected['committed'],raw['observed']['checks'][2]['holds'])
check('no available/paid while unavailable',expected['available']==0 and expected['paid']==0,raw['observed']['checks'][3]['holds'])
check('duplicate identity check refuses',False,raw['duplicate']['observed']['checks'][0]['holds'])
status_sets={'all':None,'open':{'open'},'active':{'claimed','submitted','changes_requested'},'closed':{'accepted','rejected','withdrawn','deadline_passed'},'disputed':{'disputed'}}
live=[b for b in raw['bounties'] if b['status'] in status_sets['active']|{'open'}]
for key,statuses in status_sets.items():
    shown=[b for b in raw['bounties'] if statuses is None or b['status'] in statuses]
    desired={'platformCount':len(raw['bounties']),'liveCount':len(live),'livePledgedCents':sum(b['budgetCents'] for b in live),'shownCount':len(shown),'shownPledgedCents':sum(b['budgetCents'] for b in shown)}
    check('bounty filter '+key,desired,raw['totals'][key])
check('required action count',42,len(actions))
for a in actions:
    check(a['label']+' outcome',a['expected'],a['observed'])
    check(a['label']+' recovery focus','journey-result',a['focus'])
    if a['label'].startswith('request-changes-'):
        acceptance=next(b['acceptance'] for b in raw['bounties'] if b['id']=='BNT-0009')
        check(a['label']+' selected task',True,'BNT-0009' in a['message'] and acceptance in a['message'] and 'days-sales-outstanding' not in a['message'])
    if a['label'].startswith('repeat-request-refused-'): check(a['label']+' submission retained',True,'Submission in review' in a['status'])
for row in views:
    w=str(row['width'])
    for key,cents in expected.items():
        money='USD '+format(Decimal(cents)/100,',.2f')
        check(w+' UI '+key,True,money in row['amounts'][key])
    check(w+' focus selector',True,row['filterRecovery']['focused'])
    check(w+' visible keyboard focus',True,row['filterRecovery']['visibleFocus'])
    check(w+' no investment action',0,row['investmentButtons'])
    check(w+' hidden simulation controls excluded',0,row['hiddenActors'])
    check(w+' instrument round trip keeps accepted',True,'Accepted' in row['preservedStatus'])
    check(w+' instrument round trip keeps full log',14,row['preservedLogCount'])
    check(w+' payment remains unavailable',True,'payment integration unavailable. Nothing was escrowed or paid.' in row['reward'])
for b in briefs:
    w=str(b['width']); money='USD '+format(Decimal(b['budget'].replace(',','')),',.2f')
    check(w+' invalid fields named',True,'Requested amount (USD)' in b['errors'] and 'Ownership and rights' in b['errors'])
    check(w+' error link focus','brief-rights',b['rightsFocus'])
    check(w+' edit focus','brief-instrument',b['editFocus'])
    check(w+' exact reviewed amount',True,money in b['review'])
    check(w+' local visibility disclosed',True,'only you' in b['review'] and 'not sent to GeFi' in b['review'])
    check(w+' same draft not duplicated',True,'No duplicate was added' in b['duplicate'] and money in b['duplicate'])
for s in states: check(s['label']+' contained',True,s['scrollWidth']<=s['width'])
check('browser console errors',[],json.loads((root/'candidate-console-errors.json').read_text()))
report={'sourceRevision':raw['sourceRevision'],'browserActions':len(actions),'browserStates':len(states),'exactCommittedShare':str(share),'checks':len(checks),'mismatches':sum(not c['matches'] for c in checks),'observations':checks}
(root/'independent-verification.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({k:report[k] for k in ['sourceRevision','browserActions','browserStates','checks','mismatches']}))
assert report['mismatches']==0
