"""Assert retained normal-browser observations; this does not drive a browser."""
from pathlib import Path
from urllib.parse import parse_qs,urlparse
import json
root=Path(__file__).resolve().parent
rows=json.loads((root/'observations.json').read_text())
by_name={row['label']:row for row in rows}
checks=[]
def check(label,expected,observed):
    checks.append({'check':label,'expected':expected,'observed':observed,'matches':expected==observed})
for row in rows:
    if 'width' in row: check(row['label']+' document contained',True,row['scrollWidth']<=row['width'])
for label in ['zero-results-no-license-action-1440','zero-results-no-license-action-1024','zero-results-no-license-action-390','settled-class-exclusion-zero-390']:
    row=by_name[label]
    check(label+' count',True,'0 of 6 demo descriptors' in row['main'])
    check(label+' no licence action',False,'Keep license-use draft' in row['main'])
for label in ['clear-returns-search-focus-1440','clear-zero-returns-search-focus-1024','clear-search-focus-390','all-filters-and-query-cleared-focus-390']:
    row=by_name[label]
    check(label+' focus','INPUT',row['focus']['tag'])
    check(label+' restored catalogue',True,'6 of 6 demo descriptors' in row['main'])
for label in ['explicit-return-1440','explicit-return-heading-focus-390']:
    row=by_name[label]
    check(label+' focus','H2',row['focus']['tag'])
    check(label+' named model','Atlas cash-flow & runway v1.3',row['focus']['text'])
for label in ['kept-exact-version-draft-1440','kept-exact-version-draft-1024','kept-version-bound-draft-390']:
    check(label+' retained exact version',True,'Licence-use drafts in this session: MDL-0007@1.3' in by_name[label]['main'])
check('repeating draft avoids duplication',True,'no duplicate was added' in by_name['repeat-draft-1440']['main'])
for label in ['expired-entitlement-1440','expired-price-distinction-390']:
    text=by_name[label]['main']
    check(label+' expiration date',True,'ENT-DEMO-0012 ended Nov 30, 2026' in text)
    check(label+' no renewal',True,'A draft does not renew it' in text)
    check(label+' unavailable price',True,'No approved price or term exists' in text)
reload=by_name['reload-preserves-filters-resets-drafts-1440']
check('reload retains filters',{'domain':['Lending'],'licence':['Expired entitlement'],'model':['MDL-0012']},parse_qs(urlparse(reload['url']).query))
check('reload drops session drafts',False,'Licence-use drafts in this session:' in reload['main'])
for label in ['back-preserves-filter-and-version-1024','back-preserves-filters-and-version-390']:
    check(label,{'q':['Atlas'],'task':['Cash forecasting'],'model':['MDL-0007']},parse_qs(urlparse(by_name[label]['url']).query))
for width in [1024,390]:
    check(f'sample route {width}','/models/builder?model=MDL-0007',by_name[f'sample-target-{width}']['url'].removeprefix('https://d53111c0.gefi-1ns.pages.dev'))
for file in json.loads((root/'main-source-parity.json').read_text())['files']:
    check(file['path']+' equal on inspected main',True,file['equal'])
check('console errors',[],json.loads((root/'console-errors.json').read_text()))
report={'savedStates':len(rows),'checks':len(checks),'mismatches':sum(not item['matches'] for item in checks),'observations':checks}
(root/'observation-verification.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({key:report[key] for key in ['savedStates','checks','mismatches']}))
assert report['mismatches']==0
