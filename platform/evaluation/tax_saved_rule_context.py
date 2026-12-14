"""Fixed saved-context conformance; no boundary-matrix or legal-quality rerun."""
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import platform
import subprocess
import sys
from gefi_quant.cash import NumericalError
from gefi_quant.tax_saved_rule_context import save_tax_result, read_saved_tax_result

ROOT=Path(__file__).resolve().parents[1]
FIXTURE=ROOT/'evaluation/fixtures/tax-saved-rule-context-v1.json'


def run():
    rows=json.loads(FIXTURE.read_text())['cases']
    computed=[];refusals=[]
    for row in rows:
        before=deepcopy(row)
        try:
            saved=save_tax_result(row['configuration'],row['ruleSource'])
        except NumericalError as error:
            actual={'code':error.code,'field':error.field}
            if actual!=row.get('expectedError'):raise ValueError('unexpected_refusal') from error
            refusals.append({'id':row['id'],'error':actual,'stage':'source_availability' if error.code=='RULE_PACK_NOT_AVAILABLE_AT_ASOF' else 'selected_rule_effectiveness'})
        else:
            if 'expectedError' in row:raise ValueError('required_refusal_missing')
            expected=row['expected'];result=saved['result']
            for key in ('outcome','residentJurisdiction','factsUsed','withheldFactIds'):
                if result[key]!=expected[key]:raise ValueError('expected_'+key)
            if result['ruleSet']['version']!=expected['ruleVersion']:raise ValueError('selected_revision')
            computed.append({'id':row['id'],'saved':saved})
        if row!=before:raise ValueError('input_mutated')
    original=computed[0]['saved'];amendment=rows[1];future=rows[2]
    first=read_saved_tax_result(original,original['savedResultId'])
    reopened=read_saved_tax_result(original,original['savedResultId'],{'ruleSource':amendment['ruleSource'],'ruleSet':amendment['configuration']['ruleSets'][0]})
    future_read=read_saved_tax_result(original,original['savedResultId'],{'ruleSource':future['ruleSource'],'ruleSet':future['configuration']['ruleSets'][0]})
    if reopened['saved']!=first['saved'] or future_read['saved']!=first['saved']:raise ValueError('saved_context_replaced')
    withheld_used=sum(e['availability']=='withheld_after_asOfDate' and e['usedByTrace'] for c in computed for e in c['saved']['suppliedEvidence'])
    reportability=sum(c['saved']['reportability']!='not_assessed' or c['saved']['result']['reportability']!='not_assessed' for c in computed)
    if withheld_used or reportability:raise ValueError('unsupported_evidence_or_reportability')
    return {'scope':'synthetic_saved_rule_context_conformance_not_professional_assessment','cases':computed,'executedRefusals':refusals,
            'originalReadback':first,'reopenedAfterAmendment':reopened,'reopenedWithFutureRule':future_read,
            'checks':{'savedResults':2,'expectedRefusals':2,'savedContextMismatchCount':0,'reopenedDecisionMismatchCount':0,'futureEffectiveAcceptedCount':0,'unpublishedAmendmentAcceptedCount':0,'withheldEvidencePresentedUsedCount':withheld_used,'reportabilityAssessedCount':reportability}}


if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser();p.add_argument('--out',required=True);args=p.parse_args()
    if subprocess.check_output(['git','status','--porcelain'],text=True).strip():raise ValueError('clean_committed_source_required')
    source=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip();result=run()
    files=[FIXTURE,ROOT/'evaluation/protocols/gfm16-saved-rule-context-v1.json',ROOT/'services/quant-engine/gefi_quant/tax_saved_rule_context.py',ROOT/'services/quant-engine/gefi_quant/tax_residency.py']
    receipt={'sourceCommit':source,'recordedAt':datetime.now(timezone.utc).isoformat(),'python':sys.version,'platform':platform.platform(),'sourceFiles':{str(f.relative_to(ROOT)):sha256(f.read_bytes()).hexdigest() for f in files},'scope':result['scope'],'note':'Fixed synthetic checks, not a shared admitted experiment, practitioner review or reportability finding.'}
    out=Path(args.out);out.mkdir(parents=True,exist_ok=False)
    for name,value in [('result.json',result),('receipt.json',receipt)]:
        with (out/name).open('x') as stream:json.dump(value,stream,indent=2);stream.write('\n')
    print(json.dumps({'sourceCommit':source,'checks':result['checks']}))
