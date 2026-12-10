"""Independent70-digit oracle expectations and complete observed synthetic scoring."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys
from gefi_quant.credit_oracle import score_borrower
from gefi_quant.credit_oracle_missing import score_borrower_consistent_missing
from test_credit_oracle import config
from test_credit_oracle_missing import reference_cases
ROOT=Path(__file__).resolve().parents[3]/'evaluation/results/credit-missingness-2026-12-07'


def record():
    rows=reference_cases();checks=0
    for row in rows:
        before=deepcopy(row['input']);row['observed']=score_borrower_consistent_missing(row['input']);assert before==row['input']
        for k,v in row['expected'].items():assert row['observed'][k]==v;checks+=1
    c=config();absent=score_borrower(c);c['applicant']['features']['tradelines']=None;null=score_borrower(c)
    return {'scope':'Unregistered authored synthetic missingness/numerical supplement only; no empirical outcome was fitted/scored/reclassified.',
        'oracle':'Independent70-digit Decimal logistic expression from documented coefficients/values/reference values; half-even12-place statistics and whole-minor monetary product. No produced answer or scorer helper used.',
        'tolerance':'0 displayed decimal/integer/state equality, numerical oracle computed at70digits versus accepted40digit logistic',
        'caseCount':len(rows),'checkCount':checks,'cases':rows,
        'legacyReproduction':{'input':c,'nullObservation':null,'sameInputWithOptionalFeatureOmitted':absent}}


if __name__=='__main__':
    value=record();data=(json.dumps(value,indent=2,sort_keys=True)+'\n').encode();p=ROOT/'references.json'
    if sys.argv[1:]==['--verify']:assert p.read_bytes()==data
    elif sys.argv[1:]:raise SystemExit('only --verify supported')
    else:
        ROOT.mkdir(parents=True,exist_ok=True)
        with p.open('xb') as stream:stream.write(data)
    print(json.dumps({'cases':value['caseCount'],'checks':value['checkCount'],'sha256':sha256(data).hexdigest()}))
