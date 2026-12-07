"""Worked synthetic interface cases; no OCR execution or accuracy experiment."""
import copy,json
from fractions import Fraction
from gefi_quant.trade_doc_ocr_recovery import capture_review_packet
base={'lines':[{'line':'AMOUNT: USD 150','confidence':'0.95','valueBox':[.1,.1,.8,.2]}],
      'labels':{'AMOUNT':'amount'},'page':1,'minConfidence':'0.9','requestedAssurance':'none'}
cases=[]
for name in ('missing_confidence','missing_box','below_display_boundary','equal_threshold','zero_threshold','erased','proof_required'):
    c=copy.deepcopy(base)
    if name=='missing_confidence': del c['lines'][0]['confidence']
    if name=='missing_box': del c['lines'][0]['valueBox']
    if name=='below_display_boundary': c['lines'][0]['confidence']='0.899999999999'
    if name=='equal_threshold': c['lines'][0]['confidence']='0.9'
    if name=='zero_threshold': c['lines'][0]['confidence']=c['minConfidence']='0'
    if name=='erased': c['lines'][0]['line']='AMOUNT: '
    if name=='proof_required': c['requestedAssurance']='proof_required'
    expected={'missing_confidence':'review_required','missing_box':'value_box_unavailable',
              'below_display_boundary':'review_required','equal_threshold':'confidence_gate_passed',
              'zero_threshold':'confidence_gate_passed','erased':'empty_value','proof_required':'UNSUPPORTED_CAPABILITY'}[name]
    before=copy.deepcopy(c);out=capture_review_packet(c);assert c==before
    observed=out.get('code') or out['unresolved'].get('amount') or out['fields'][0]['reviewStatus']
    assert observed==expected,(name,observed,expected)
    if name=='below_display_boundary': assert Fraction(c['lines'][0]['confidence'])<Fraction(c['minConfidence'])
    cases.append({'case':name,'input':c,'expected':expected,'observed':observed,'output':out})
print(json.dumps({'scope':'synthetic_interface_cases_not_ocr_accuracy','cases':cases,'checks':len(cases),'mismatches':0},indent=2))
