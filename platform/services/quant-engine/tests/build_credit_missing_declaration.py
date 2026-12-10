"""Version the explicit missingness contract, reusing the accepted typed shape."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys
QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))
from gefi_quant.credit_oracle_missing import VERSION,score_borrower_consistent_missing
from test_credit_oracle import config


def build():
    old_path=QUANT/'declarations/credit-oracle-1.0.0.json';old=json.loads(old_path.read_bytes())
    inputs=deepcopy(old['inputSchema']);inputs['properties']['requestedAssurance']={'const':'none'}
    observation=inputs['properties']['applicant']['properties']['features']['additionalProperties']
    inputs['properties']['applicant']['properties']['features']['additionalProperties']={'oneOf':[{'type':'null'},observation]}
    outputs=deepcopy(old['outputSchema']['oneOf'][1]);outputs['$schema']='https://json-schema.org/draft/2020-12/schema'
    outputs['$defs']=deepcopy(old['outputSchema']['$defs'])
    outputs['properties']['modelVersion']={'const':VERSION}
    extra={'upstreamModelVersion':{'const':'credit-oracle-1.0.0'},'experimentScope':{'const':'unregistered_missingness_controls_supplement'},
        'missingnessPolicy':{'const':'optional_null_equivalent_to_absence_at_declared_reference'},
        'normalization':{'type':'object','additionalProperties':False,'required':['optionalNullToAbsent','computationInputSha256'],
            'properties':{'optionalNullToAbsent':{'type':'array','maxItems':30,'uniqueItems':True,'items':{'$ref':'#/$defs/id'}},
                'computationInputSha256':{'type':'string','pattern':'^[a-f0-9]{64}$'}}}}
    outputs['properties'].update(extra);outputs['required']+=list(extra)
    spec=importlib.util.spec_from_file_location('credit_missing_closure',PLATFORM/'ci/import_closure.py');closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    def pin(p):return {'path':p.relative_to(PLATFORM).as_posix(),'sha256':sha256(p.read_bytes()).hexdigest()}
    producer=QUANT/'gefi_quant/credit_oracle_missing.py'
    d={'declaration':'model-version-declaration','modelDefinitionId':'model-credit-oracle','experimentId':'GF-M06','issue':119,
        'producer':pin(producer)|{'version':VERSION,'modelVersionId':VERSION.replace('.','_'),'module':'gefi_quant.credit_oracle_missing',
            'entry':'gefi_quant.credit_oracle_missing.score_borrower_consistent_missing','dependencies':[pin(QUANT/p) for p in closure.closure(QUANT,producer)]},
        'capability':'prediction','operationScope':'supplied_logistic_scorecard_with_explicit_optional_null_absence_equivalence_only',
        'upstreamContract':pin(old_path),'units':old['units'],'horizon':old['horizon'],'rounding':old['rounding'],
        'missingValues':{'optional':'An omitted optional feature OR whole-observation null uses the explicit declared reference, marked missing_reference_imputed. Observed zero remains observed zero.',
            'required':'Required omitted OR null observation keeps PD/expected loss unavailable and manual escalation. A nonnull observation with null value is invalid, not reference-imputed.',
            'identity':'Original submitted input digest is configurationSha256. Normalized computationInputSha256 is separate, with sorted optionalNullToAbsent names.'},
        'permittedUse':old['permittedUse'],
        'historicalEvidence':{'version':'credit-oracle-1.0.0','outcome':'inconclusive','scope':'Original29400 synthetic loans, not this supplement',
            'report':old['evidence']['finalAttempt']},
        'limitations':old['limitations']+['No coefficient fit, prediction on registered final populations, final holdout reuse, new empirical study, authorized API/registry admission or FZKML work.',
            'New supplement experiment is not_run. This calculation correction cannot improve/reclassify the retained inconclusive outcome.',
            'Structural schemas reuse the accepted typed shape, extending whole-observation null explicitly. Runtime still checks cross-field policy, dates, ranges and signed64 amounts.'],
        'inputSchema':inputs,'outputSchema':outputs}
    c=config();c['applicant']['features']['tradelines']=None
    e={'scope':'Observed authored synthetic null-optional worked example, not independent oracle or authorized service result.','input':c,'output':score_borrower_consistent_missing(c)}
    for name,value in [(VERSION+'.json',d),(VERSION+'-example.json',e)]:
        (QUANT/'declarations'/name).write_text(json.dumps(value,indent=2,sort_keys=True)+'\n')

if __name__=='__main__':build()
