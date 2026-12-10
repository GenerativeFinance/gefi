"""Exact public fixture extraction only. Never imports or executes the #735 scorer."""
import argparse
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
from gefi_quant.funding_runoff import funding_runoff_sensitivity
from gefi_quant.liquidity_stress import liquidity_stress

PLATFORM = Path(__file__).resolve().parents[1]
INPUT = PLATFORM / 'evaluation/fixtures/liquidity-decision-inputs-v1.json'
OWNER = PLATFORM / 'services/quant-engine/tests/reference_studies/liquidity-2026-12-03-observed.json'

def build_reference():
    supplied = json.loads(INPUT.read_text())['fundingInput']
    runoff = funding_runoff_sensitivity(deepcopy(supplied))
    records = []
    ids = ['runoff-' + p['profile']['id'] for p in runoff['profiles']]
    def add(id, label, output, context, family, comparisons, incomplete=False):
        records.append({'id':id, 'label':label, 'family':family, 'comparisonIds':comparisons,
            'output':deepcopy(output), 'context':deepcopy(context),
            'sourceCoverage':{'status':'incomplete' if incomplete else 'complete_fixture',
                'basis':'explicit_public_synthetic_adapter_fixture_not_institutional_attestation',
                'missingSources':['unprovided-contractual-obligations-feed'] if incomplete else []}})
    for p in runoff['profiles']:
        profile = p['profile']; id = 'runoff-' + profile['id']
        context = {'asOfDate':supplied['ladder']['asOfDate'], 'horizonEndExclusive':supplied['ladder']['horizonEndExclusive'],
            'scenarioId':profile['id'], 'scenarioOwner':profile['ownerId'], 'scenarioSource':profile['sourceId'],
            'scenarioEffectiveDate':profile['effectiveDate'], 'stressWithdrawalDates':[c['settlementDate'] for c in p['scheduledRunoff']],
            'runoffRates':profile['rates'], 'contractualScenario':supplied['ladder']['scenario'],
            'configurationSha256':runoff['configurationSha256'], 'inputSource':'accepted #691 funding_input fixture'}
        add(id, {'baseline':'10% deposit runoff · no breach','adverse':'50% deposit runoff','severe':'100% deposit runoff · largest recorded gap'}[profile['id']], p['ladder'], context, '691-runoff', ids)
    owner = json.loads(OWNER.read_text())
    for caseId, id, label in [('clustered','clustered','Clustered obligations · accepted reference'), ('leap_ladder','no-breach','No breach within supplied horizon')]:
        row = next(r for r in owner['cases'] if r['id']==caseId)
        assert liquidity_stress(deepcopy(row['input'])) == row['observed']
        c=row['input']; s=c['scenario']
        context={'asOfDate':c['asOfDate'], 'horizonEndExclusive':c['horizonEndExclusive'], 'scenarioId':s['id'],
            'scenarioOwner':s['ownerId'], 'scenarioSource':s['sourceId'], 'scenarioEffectiveDate':s['effectiveDate'],
            'stressWithdrawalDates':[], 'runoffRates':{}, 'contractualScenario':s,
            'configurationSha256':row['observed']['configurationSha256'], 'inputSource':'liquidity-2026-12-03/' + caseId}
        add(id,label,row['observed'],context,id,[id])
        partial='incomplete-' + id
        add(partial,'Incomplete source coverage · ' + ('known breach retained' if id=='clustered' else 'no all-clear'),row['observed'],context,partial,[partial],True)
    sources=[INPUT,OWNER,PLATFORM/'services/quant-engine/gefi_quant/liquidity_stress.py',PLATFORM/'services/quant-engine/gefi_quant/funding_runoff.py',PLATFORM/'services/quant-engine/tests/test_funding_runoff.py']
    return {'version':'liquidity-decision-reference-v1','scope':'public_synthetic_exact_fixture_readback',
        'sourcePins':{str(p.relative_to(PLATFORM)):{'sha256':sha256(p.read_bytes()).hexdigest(),'bytes':len(p.read_bytes())} for p in sources},
        'records':records,'limitations':['Coverage annotations are synthetic presentation context, not an accepted production coverage authority.',
            'Maximum means largest recorded first-obligation gap across named comparable profiles, never unprocessed full-horizon exposure.',
            'No forecast scoring, holdout regeneration, regulatory ratio calculation or project activation.']}

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--output',required=True);args=parser.parse_args()
    Path(args.output).write_text(json.dumps(build_reference(),indent=2)+'\n')
