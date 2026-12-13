"""Development-only image/hash/referral tracing; preserve the failed GF-M12 study."""
from __future__ import annotations

import argparse
from collections import Counter
from copy import deepcopy
from hashlib import sha256
import io
from itertools import combinations
from math import gcd
import json
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
QUANT=HERE.parent/'services/quant-engine'
if str(QUANT) not in sys.path:sys.path.insert(0,str(QUANT))
from PIL import Image, __version__ as PILLOW_VERSION, features  # noqa: E402
import numpy as np  # noqa: E402
from gefi_quant import claim_anomaly as producer  # noqa: E402
import synthetic_claim_image_development as development  # noqa: E402
import gfm12_claim_image_experiment as retained  # noqa: E402

PLAN=HERE/'protocols/gfm12-development-trace-v1.json'
RETAINED_HASHES={'development-attempt-1.json':'dab5e4ad9c3add967ca828bc896c0cc3e2dd824c64c7a64ce594cd27342b67a9',
                 'final-attempt-1.json':'0fbf184795dc550e7b68b9382af56452ec88a88c5c79be5a3f8a425320ea7fca'}


def canonical(v):return json.dumps(v,sort_keys=True,separators=(',',':'),allow_nan=False).encode()
def digest(v):return sha256(canonical(v)).hexdigest()
def rate(n,d):
    if not d:return None
    g=gcd(n,d);return {'numerator':str(n//g),'denominator':str(d//g)}


def retained_readback():
    plan=json.loads(retained.PROTOCOL.read_text());rows=[]
    for name,expected in RETAINED_HASHES.items():
        raw=(retained.RESULTS/name).read_bytes();r=json.loads(raw)
        okay=sha256(raw).hexdigest()==expected and r['contract']==retained.to_contract(plan,r) and r['protocolSha256']==digest(plan)
        okay=okay and r['seed']==(125 if name.startswith('final') else 12501) and r['contract']['states']['computation']=='failed'
        rows.append({'path':'results/gfm12-claim-image-reuse/'+name,'fileSha256':sha256(raw).hexdigest(),
                     'unchangedFailedOutcome':okay,'seed':r['seed'],'chosenThreshold':r['selection']['chosenThreshold'],
                     'states':r['contract']['states'],'holdout':{k:r['holdout'][k] for k in ('model','exactBaseline','labelledPairsScreened')},
                     'referral':r['referral'],'scope':'retained original outcome only; no image generation, threshold selection or final scoring'})
    return rows


def distance(a,b):
    # Separate character/bit comparison, not producer popcount or private helpers.
    x=''.join(f'{int(c,16):04b}' for c in a);y=''.join(f'{int(c,16):04b}' for c in b)
    return sum(i!=j for i,j in zip(x,y))


def prepared(pop):
    rows=[];computed={}
    for m in pop['images']:
        h=retained.phash(pop['payloads'][m['id']]);computed[m['id']]=h
        rows.append({**m,'perceptualHash':None if pop['truth'][m['id']]['variant']=='missing_hash_copy' else h})
    return rows,computed


def config(pop,images,threshold):
    return {'claims':deepcopy(pop['claims']),'images':deepcopy(images),'asOf':pop['spec']['timestamps']['asOf'],
            'currency':'EUR','minorDigits':2,'hashBits':64,'nearDuplicateThreshold':threshold,'maxImageBytes':40000,
            'peerGroups':[{'id':'synthetic','outlierMultiple':'2','minPeers':1}],'requestedAssurance':'none'}


def truth_pairs(pop):
    images={r['id']:r for r in pop['images']}
    return {tuple(sorted((a,b))) for a,b in combinations(sorted(images),2)
            if images[a]['claimId']!=images[b]['claimId'] and pop['truth'][a]['contentReuse'] and pop['truth'][b]['contentReuse']
            and pop['truth'][a]['groupId']==pop['truth'][b]['groupId']}


def confusion(ids,labels):
    tp=sum(labels[x] for x in ids);fp=len(ids)-tp;positive=sum(labels.values());negative=len(labels)-positive
    return {'truePositive':tp,'falsePositive':fp,'falseNegative':positive-tp,'trueNegative':negative-fp,
            'falseInvestigationRate':rate(fp,negative),'falseShareOfQueue':rate(fp,len(ids))}


def run(pop=None,payload_dir=None):
    pop=pop or development.population(payload_dir);plan=json.loads(PLAN.read_text());images,hashes=prepared(pop)
    image_by_id={m['id']:m for m in images};labels={m['claimId']:pop['truth'][m['id']]['requiresReview'] for m in images}
    # Same-claim legitimate edit does not change the original negative claim label.
    labelled=truth_pairs(pop);available=[m['id'] for m in images if m['perceptualHash'] is not None]
    available_labels={p for p in labelled if all(i in available for i in p)}
    image_rows=[]
    for m in images:
        iid=m['id'];raw=pop['payloads'][iid];encoded=Image.open(io.BytesIO(raw));pixel=encoded.convert('RGB');truth=pop['truth'][iid];source=truth['sourceImageId']
        image_rows.append({'imageId':iid,'claimId':m['claimId'],**truth,'fileName':iid+'.jpg','byteSize':len(raw),
                           'payloadSha256':sha256(raw).hexdigest(),'decodedPixelSha256':sha256(pixel.tobytes()).hexdigest(),
                           'dimensions':list(pixel.size),'encodedExifPresent':bool(encoded.getexif()),
                           'suppliedExifPresent':m['exifPresent'],'metadataOrigin':'authored_sidecar_fixture_not_extracted',
                           'computedPerceptualHash':hashes[iid],'suppliedHash':m['perceptualHash'],
                           'sourceBytesEqual':raw==pop['payloads'][source],'hammingDistanceToSource':distance(hashes[iid],hashes[source]),
                           'asOf':pop['spec']['timestamps']['asOf']})
    pair_mismatches=workload_mismatches=missing_reasons=copy_failures=0
    byte_pairs={tuple(sorted((a,b))) for a,b in combinations(available,2) if image_by_id[a]['claimId']!=image_by_id[b]['claimId'] and pop['payloads'][a]==pop['payloads'][b]}
    rows=[]
    for threshold in (0,2,4,8,16):
        cfg=config(pop,images,threshold);observed=producer.screen_claims(cfg)
        actual={tuple(sorted(p['imageIds'])) for p in observed['reusePairs']}
        expected={tuple(sorted((a,b))) for a,b in combinations(available,2) if image_by_id[a]['claimId']!=image_by_id[b]['claimId'] and distance(hashes[a],hashes[b])<=threshold}
        pair_mismatches+=len(actual^expected)
        expected_claims={image_by_id[i]['claimId'] for pair in expected for i in pair}
        actual_claims={q['claimId'] for q in observed['referralQueue']}
        workload_mismatches+=len(actual_claims^expected_claims)
        metric=confusion(actual_claims,labels)
        evaluation=producer.evaluate_screening({'cases':[{'id':'development','input':cfg,'claimLabels':labels,'reusePairs':[list(p) for p in sorted(labelled)]}], 'requestedAssurance':'none'})
        for key in ('truePositive','falsePositive','falseNegative','trueNegative','falseInvestigationRate'):
            workload_mismatches+=evaluation['referral']['rules'][key]!=metric[key]
        found=len(actual&labelled)
        workload_mismatches+=evaluation['retrieval']['rules']['labelledPairsFound']!=found
        workload_mismatches+=evaluation['retrieval']['rules']['labelledPairs']!=len(labelled)
        missing_ids={m['id'] for m in images if m['perceptualHash'] is None}
        missing_reasons+=sum(reason.get('imageId') in missing_ids for q in observed['referralQueue'] for reason in q['reasons'])
        fp_ids=sorted(x for x in actual_claims if not labels[x]);fp_categories=Counter()
        for cid in fp_ids:
            categories={pop['truth'][m['id']]['category'] for m in images if m['claimId']==cid}
            fp_categories[','.join(sorted(categories))]+=1
        source_pairs=[]
        for r in image_rows:
            if r['variant']=='original':continue
            pair=tuple(sorted((r['imageId'],r['sourceImageId'])))
            source_pairs.append({'imageId':r['imageId'],'sourceImageId':r['sourceImageId'],'variant':r['variant'],
                                 'contentReuse':r['contentReuse'],'crossClaim':image_by_id[pair[0]]['claimId']!=image_by_id[pair[1]]['claimId'],
                                 'hashAvailable':r['suppliedHash'] is not None,'distance':r['hammingDistanceToSource'],
                                 'detected':pair in actual,'byteEqual':r['sourceBytesEqual']})
        rows.append({'threshold':threshold,'method':'exact_pHash_bits' if threshold==0 else 'near_duplicate_pHash',
                     'inputConfigurationSha256':observed['configurationSha256'],'producerOutputSha256':digest(observed),
                     'detectedPairs':[list(p) for p in sorted(actual)],'pairCounts':{'truePositives':found,'falsePositives':len(actual-labelled),
                     'falseNegatives':len(labelled-actual),'labelledCrossClaimReusePairs':len(labelled),'hashAvailableLabelledPairs':len(available_labels),
                     'recallAllDeclaredReuse':rate(found,len(labelled)),'recallWithAvailableHashes':rate(found,len(available_labels))},
                     'referral':metric,'referralClaimIds':sorted(actual_claims),'falseInvestigationClaimIds':fp_ids,
                     'falseInvestigationByCategory':dict(sorted(fp_categories.items())),'sourcePairTrace':source_pairs,
                     'abstentionCounts':observed['abstentionCounts'],'action':'refer_for_human_review_not_fraud_finding',
                     'automatedDenial':observed['automatedDenial']})
    for r in image_rows:
        if r['variant']=='exact_copy':copy_failures+=not r['sourceBytesEqual'] or r['hammingDistanceToSource']!=0
    device_changed=deepcopy(pop)
    for truth in device_changed['truth'].values():truth['deviceId']='alternate-metadata-only-device'
    device_invariant=digest(producer.screen_claims(config(device_changed,images,0)))==rows[0]['producerOutputSha256']
    copy_failures+=not device_invariant
    original=retained_readback()
    population={'groups':len(pop['spec']['groups']),'families':len({g['family'] for g in pop['spec']['groups']}),
                'images':len(images),'claims':len(pop['claims']),'syntheticPositiveClaims':sum(labels.values()),
                'syntheticNegativeClaims':len(labels)-sum(labels.values()),'hashAvailableImages':len(available)}
    expected_population={k:v for k,v in plan['population'].items() if k!='source'}
    values={'population-mismatch-count':int(population!=expected_population),'pair-reproduction-count':pair_mismatches,
            'workload-reproduction-count':workload_mismatches,'missing-metadata-reason-count':missing_reasons,
            'copy-identity-count':copy_failures,'archive-change-count':sum(not r['unchangedFailedOutcome'] for r in original)}
    metrics=[{'id':c['metricId'],'value':values[c['metricId']],'unit':'count','denominator':None,'interval':None} for c in plan['criteria']]
    contract={'criteria':plan['criteria'],'metrics':metrics,'criterionOutcomes':{c['id']:retained.criterion_outcome(c,next(m for m in metrics if m['id']==c['metricId'])) for c in plan['criteria']},
              'states':{'computation':retained.contract_status(plan['criteria'],metrics),'proof':'not_run','privacy':'not_run','review':'unreviewed'},'limitations':plan['limitations']}
    return {'profile':plan['id'],'dataKind':'synthetic_development','stage':'development_diagnostic_only','seed':pop['spec']['seed'],
            'protocolSha256':sha256(PLAN.read_bytes()).hexdigest(),'fixtureSha256':sha256(development.FIXTURE.read_bytes()).hexdigest(),
            'deviceObservation':{'metadataOnlyScreeningInvariant':device_invariant,'physicalDeviceValidation':'not_measured'},
            'generatorVersion':development.VERSION,'callerHash':'gfm12-dct-phash-64-v1','producerVersion':producer.VERSION,
            'libraries':{'pillow':PILLOW_VERSION,'numpy':np.__version__,'jpegCodec':features.version_codec('jpg'),'zlibCodec':features.version_codec('zlib')},
            'population':population,'contract':contract,'images':image_rows,'thresholdDiagnostics':rows,
            'byteEqualityDiagnostic':{'admission':'same54 hash-available images for diagnostic comparability; not the accepted exact_hash_baseline',
                                      'detectedPairs':[list(p) for p in sorted(byte_pairs)],'referral':confusion({image_by_id[i]['claimId'] for p in byte_pairs for i in p},labels)},
            'originalFailedStudies':original,'comparisonDecision':{'newHoldoutOpened':False,'thresholdSelected':None,
            'reason':'Development trace of unchanged method only. No independent new method/group-separated evaluation population justifies another holdout yet.'}}


def verify_result(report,payload_dir):
    if report!=run(payload_dir=payload_dir):raise ValueError('development trace/payload/source mismatch')


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--out',type=Path,required=True);parser.add_argument('--payload-dir',type=Path);args=parser.parse_args()
    result=run(payload_dir=args.payload_dir)
    with args.out.open('x') as f:json.dump(result,f,indent=2,allow_nan=False);f.write('\n')
    print(json.dumps({'states':result['contract']['states'],'population':result['population'],
                      'workload':[{'threshold':r['threshold'],'pairCounts':r['pairCounts'],'referral':r['referral']} for r in result['thresholdDiagnostics']]}))
    raise SystemExit(0 if result['contract']['states']['computation']=='passed' else 1)


if __name__=='__main__':main()
