// Cross-check of GF-M77..M80 producer payloads against the Session 01 consumer schema.
// Schema lines copied verbatim from codex/s01/192-disclosure-drafter@c9911f9 platform/apps/api/src/generative/grounding.ts.
// Run: node tests/grounding_payload_crosscheck.mjs <payloads.json> (needs zod ^4). Not a language-model evaluation.
import {z} from 'zod'; import fs from 'node:fs';
const id=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const Period=z.object({start:z.iso.date(),end:z.iso.date()}).strict().refine(p=>p.start<=p.end,'invalid reporting period');
const Fact=z.object({id,metric:id,value:z.string().regex(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/).max(128).nullable(),unit:id,currency:z.string().regex(/^[A-Z]{3}$/).nullable(),basis:z.enum(['historical','forecast','scenario','requirement']),severity:z.enum(['normal','critical']),missingReason:z.string().min(1).max(1024).nullable(),qualifiers:z.array(id).max(16)}).strict().superRefine((f,c)=>{if((f.value===null)!==(f.missingReason!==null))c.addIssue({code:'custom',message:'missing value requires explicit reason'});});
const GroundingPayload=z.object({period:Period,facts:z.array(Fact).max(256),paragraphs:z.array(z.object({id,text:z.string().min(1).max(8192)}).strict()).max(128),limitations:z.array(z.string().min(1).max(1024)).min(1).max(64)}).strict().superRefine((p,c)=>{if(new Set(p.facts.map(f=>f.id)).size!==p.facts.length||new Set(p.paragraphs.map(f=>f.id)).size!==p.paragraphs.length)c.addIssue({code:'custom',message:'duplicate source identity'});});
const zero=(v)=>/^-?0(?:\.0+)?$/.test(v);
let n=0, bad=0;
for (const {case:name,payload} of JSON.parse(fs.readFileSync(process.argv[2],'utf8'))) {
  n++; const r=GroundingPayload.safeParse(payload);
  if(!r.success){bad++;console.log('SCHEMA FAIL',name,JSON.stringify(r.error.issues).slice(0,400));continue;}
  for (const f of payload.facts) {
    // Session 01 scenario policy: direction qualifier must match sign of every non-null delta
    const kind=f.qualifiers.filter(q=>['delta_absolute','delta_percent','delta_percentage_point'].includes(q));
    if(kind.length>1){bad++;console.log('AMBIGUOUS',name,f.id);}
    if(kind.length===1&&f.value!==null){const d=zero(f.value)?'unchanged':f.value.startsWith('-')?'decrease':'increase';if(!f.qualifiers.includes('direction_'+d)){bad++;console.log('SIGN',name,f.id);}}
    if(kind[0]==='delta_percentage_point'&&f.unit!=='percentage_point'){bad++;console.log('PP UNIT',name,f.id);}
    if(kind[0]==='delta_percent'&&f.unit!=='percent'){bad++;console.log('PCT UNIT',name,f.id);}
    // Session 01 memo policy: adverse/covenant_breached must be critical
    if((f.qualifiers.includes('adverse')||f.qualifiers.includes('covenant_breached'))&&f.severity!=='critical'){bad++;console.log('ADVERSE',name,f.id);}
    // Session 01 report policy: performance_metric needs exactly one gross/net and one realised/unrealised
    if(f.qualifiers.includes('performance_metric')){const g=f.qualifiers.filter(q=>q==='gross'||q==='net'),r=f.qualifiers.filter(q=>q==='realised'||q==='unrealised');if(g.length!==1||r.length!==1){bad++;console.log('PERF',name,f.id);}}
  }
}
console.log(JSON.stringify({payloads:n,failures:bad}));
process.exit(bad?1:0);
