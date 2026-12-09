"""Known synthetic reference readback, NOT an independent/held-out OCR experiment.

Reuses untouched s10 injection labels and caller-extracted values. Fingerprint strings
are hashed into this interface's declared-digest form; no page image is read or hashed.
No thresholds are selected and no original study receipt is overwritten.
"""
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import platform
import statistics
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'services/quant-engine'))
from gefi_quant.trade_document_review import VERSION, review_documents
from gefi_quant.trade_doc_recon import FIELD_KINDS


def convert(bundle):
    base=json.loads((ROOT/'services/quant-engine/tests/reference_studies/trade-document-review-1.0.0-input.json').read_text())
    recon, integrity = bundle['recon'], bundle['integrity']
    out={k:recon[k] for k in ('bundleId','informationCutoff','minConfidence')}
    out['normalization']={k:recon[k] for k in ('currencyMinorDigits','quantityUnits','partySuffixes','requiredDocuments','ruleSet')}
    out['integrity']={k:integrity[k] for k in ('transliterationTable','screeningRegistry','screeningReferences','partyChecks')}
    # Presentation checks have no independent labels in this corpus; do not score them.
    out['presentation']=base['presentation']
    out['documents']=[]
    fingerprint=lambda value:sha256(value.encode()).hexdigest()
    manifests={d['documentId']:d for d in integrity['documents']}
    for d in recon['documents']:
        m=manifests[d['documentId']]
        pages=[dict(sha256=fingerprint(v),lines=[]) for v in m['receivedPages']]
        for f in d['fields']:
            if f['source']['page']<=len(pages):
                pages[f['source']['page']-1]['lines'].append(dict(line=f['field'].upper()+': '+f['rawValue'],confidence=f['confidence'],valueBox=f['source']['bbox']))
        out['documents'].append(dict(documentId=d['documentId'],documentType=d['documentType'],receivedDate=d['receivedDate'],
            artifactSha256=fingerprint('synthetic-document:'+d['documentId']),pageManifest=[fingerprint(v) for v in m['pageManifest']],
            labels={f['field'].upper():f['field'] for f in d['fields']},pages=pages))
    return out


def evaluate(corpus):
    by_type=defaultdict(Counter); by_kind=defaultdict(Counter); discrepancy=Counter(); times=[]; observations=[]
    for bundle in corpus['bundles']:
        start=time.perf_counter_ns(); r=review_documents(convert(bundle));times.append(time.perf_counter_ns()-start)
        normalized={(f['documentId'],f['field']):f for f in r['reconciliation']['fields']}
        types={d['documentId']:d['documentType'] for d in bundle['recon']['documents']}
        for label in bundle['labels']['fieldLabels']:
            f=normalized.get((label['documentId'],label['field']))
            accepted=bool(f and f['status']=='accepted')
            correct=accepted and f['canonical']==label['canonical']
            for counter in (by_type[types[label['documentId']]],by_kind[FIELD_KINDS[label['field']]]):
                counter['labelled']+=1;counter['accepted']+=accepted;counter['correctAccepted']+=bool(correct)
                counter['wrongAccepted']+=accepted and not correct;counter['abstained']+=not accepted
        expected=set(bundle['labels']['discrepancyLabels'])
        checks={ch['ruleId']:ch for ch in r['reconciliation']['checks']}
        outcomes={}
        for rid,ch in checks.items():
            if rid in expected: outcome='caught' if ch['status']=='discrepancy' else 'abstained' if ch['status']=='review_required' else 'missed'
            else: outcome='false_discrepancy' if ch['status']=='discrepancy' else 'unlabelled_review' if ch['status']=='review_required' else 'unlabelled_consistent'
            discrepancy[outcome]+=1;outcomes[rid]=outcome
        observations.append(dict(bundleId=bundle['id'],outcomes=outcomes,withheldFields=sum(e['status']=='review_required' for e in r['fieldEvidence']),unresolved=len(r['unresolvedFields'])))
    def metric(c):
        return dict(c,precision=None if not c['accepted'] else dict(numerator=c['correctAccepted'],denominator=c['accepted']),recall=dict(numerator=c['correctAccepted'],denominator=c['labelled']))
    return dict(profile=VERSION,status='diagnostic_only',experimentStatus='not_run',scope='Known synthetic caller-supplied extraction and injected labels; no pixels or independent holdout.',
                byDocumentType={k:metric(c) for k,c in sorted(by_type.items())},byFieldKind={k:metric(c) for k,c in sorted(by_kind.items())},
                discrepancies=dict(discrepancy),observations=observations,
                latency=dict(stage='Python composition only, not OCR',medianWallNanoseconds=int(statistics.median(times)),samples=len(times),python=platform.python_version(),platform=platform.platform()),
                unavailable=['OCR accuracy/latency for this composition','independently labelled representative bundles','unsupported free-form claim rate','qualified reviewer false-positive handling time','new field matching accuracy on real documents'],
                limitations=['Fingerprint conversion preserves stand-in page IDs; not image byte verification.','Presentation/deadline outputs are not scored: no independent labels in this corpus.','Unlabelled reviews are review-load counts, not adjudicated false positives.','No threshold or empirical pass criterion is selected from this readback.'])


if __name__=='__main__':
    path=ROOT/'services/quant-engine/tests/trade-doc-annotated-bundles-v1.json'
    raw=path.read_bytes();r=evaluate(json.loads(raw));r['inputCorpusSha256']=sha256(raw).hexdigest()
    original=ROOT/'services/quant-engine/tests/results/trade-doc-annotated-bundles-v1-eval.json'
    archive=original.read_bytes();prior=json.loads(archive)
    r['unchangedPriorReference']=dict(sha256=sha256(archive).hexdigest(),fields=prior['fields'],discrepanciesPooled=prior['discrepanciesPooled'],pages=prior['pages'])
    print(json.dumps(r,indent=2))
