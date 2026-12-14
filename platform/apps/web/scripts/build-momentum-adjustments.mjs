// Reads #796/#406 artifacts only. Does not import Python, availability checks or signal replay.
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {momentumProjection,momentumSha} from "../src/lib/m8/momentum-adjustments.ts";
const root=fileURLToPath(new URL("../../../..",import.meta.url));
const base="platform/evaluation/results/gfm68-point-in-time-replay/";
const legacy="platform/services/quant-engine/tests/reference_studies/momentum-screener-2026-12-04-observed.json";
export async function buildMomentumAdjustments(){
  const read=p=>readFileSync(root+"/"+p),hash=b=>createHash("sha256").update(b).digest("hex");
  const json=p=>JSON.parse(read(p)),cite=p=>({path:p,sha256:hash(read(p)),bytes:read(p).length});
  if(hash(read(base+"manifest.json"))!=="3b2e53439d24c42b1cc36c0cf350364a716c9089229134dde2582b2039ca9b94")throw new Error("#796 manifest changed");
  const manifest=json(base+"manifest.json");
  for(const [p,v] of Object.entries(manifest.files))if(hash(read(p))!==v.sha256||read(p).length!==v.bytes)throw new Error("Frozen #796 bytes changed: "+p);
  const dataset=json(base+"inputs.json"),records=[],sources={manifest:cite(base+"manifest.json")};
  async function add(reportPath,report,o,kind="study"){
    const s=o.screen,c=s.input,ids=new Set(o.availabilityAudit?.includedRecordIds??[]);
    if(await momentumSha(c)!==s.configurationSha256)throw new Error("Native configuration binding differs");
    const matching=(kind,payload)=>dataset.collections[kind].filter(r=>ids.has(r.recordId)&&Object.entries(payload).every(([k,v])=>r.payload[k]===v));
    const adjustments=c.corporateActions.map(a=>{
      const candidates=matching("corporateActions",a),source=candidates.length===1?candidates[0]:null;
      return {...a,sourceRecord:source?{recordId:source.recordId,publishedAt:source.publishedAt,availableAt:source.availableAt,auditIncluded:ids.has(source.recordId)}:null};
    });
    const period=dataset.periods.find(p=>p.id===o.id);
    const rows=c.securities.map(sec=>{
      const native=s.securities.find(x=>x.id===sec.id),w=native?.priceWindow;
      const boundary=date=>{
        const p=c.prices.find(x=>x.securityId===sec.id&&x.date===date);
        return p?{date:p.date,close:p.close,sourceRecordIds:matching("prices",p).map(r=>r.recordId)}:null;
      };
      const notice=sec.delistDate?matching("delistings",{securityId:sec.id,delistDate:sec.delistDate}):[];
      const label=period?.outcomes.find(x=>x.securityId===sec.id&&x.terminalDelisting===true);
      return {id:sec.id,rawStart:w?boundary(w.startPriceDate):null,rawEnd:w?boundary(w.endPriceDate):null,
        recordedReturn:native?.priceMomentum?.exact??null,pricePosition:(s.rankings.priceOnly.indexOf(sec.id)+1)||null,
        combinedPosition:(s.rankings.combined.indexOf(sec.id)+1)||null,excludedReasons:s.excluded.filter(x=>x.id===sec.id).map(x=>x.reason),
        delistDate:sec.delistDate,delistingNotice:notice.length===1?{recordId:notice[0].recordId,publishedAt:notice[0].publishedAt,
          availableAt:notice[0].availableAt,effectiveDate:sec.delistDate}:null,
        terminal:label?{entryAdjustedPrice:label.entryAdjustedPrice,exitAdjustedPrice:label.exitAdjustedPrice,entryDate:label.entryDate,
          exitDate:label.exitDate,availableAt:label.availableAt,terminalDelisting:true}:null};
    });
    const record={id:kind==="study"?"attempt-"+report.attempt+":"+o.id:"reference:missing-split-adjustment",kind,
      label:kind==="study"?"Attempt "+report.attempt+" · "+report.contract.states.computation+" · "+o.id+" · "+s.asOfDate:"#406 missing-split-adjustment",
      attempt:report.attempt??0,outcome:report.contract?.states.computation??"passed",arm:report.arm??"original_reference",
      sourceRevision:report.sourceRevision,source:cite(reportPath),originId:o.id,cutoff:o.cutoff??s.asOfDate,
      asOfDate:s.asOfDate,modelVersion:s.modelVersion,adapterVersion:o.availabilityAudit?.adapterVersion??null,
      configurationSha256:s.configurationSha256,screenSha256:await momentumSha(s),adjustmentSnapshotSha256:await momentumSha(c.corporateActions),
      adjustmentTraceSha256:await momentumSha(adjustments),projectionSha256:"",adjustments,
      knownMissingAdjustmentIds:kind==="study"?[]:["C"],window:s.window,rankings:s.rankings,rows};
    record.projectionSha256=await momentumSha(momentumProjection(record));records.push(record);
  }
  for(const attempt of [1,2]){
    const p=base+"final-attempt-"+attempt+".json",report=json(p);sources["attempt"+attempt]=cite(p);
    for(const [p,pin] of Object.entries(report.artifacts.sourcePins))if(hash(read(p))!==pin)throw new Error("Accepted producer/reference changed: "+p);
    for(const o of report.observations)await add(p,report,o);
  }
  const old=json(legacy),c=old.cases.find(c=>c.id==="missing-split-adjustment");
  await add(legacy,old,{id:c.id,screen:c.observed},"missing-split-reference");
  sources.inputs=cite(base+"inputs.json");sources.legacy=cite(legacy);
  return JSON.parse(JSON.stringify({schemaVersion:"gefi.web.momentum-adjustment-reader.v1",scope:"retained_authored_synthetic_readback",
    admission:manifest.admission,recoveryNote:manifest.recoveryNote,sources,records}));
}
if(import.meta.url===`file://${process.argv[1]}`){
  const data=await buildMomentumAdjustments();writeFileSync(new URL("../src/lib/m8/momentum-adjustments.json",import.meta.url),JSON.stringify(data,null,1)+"\n");
  console.log(JSON.stringify({records:data.records.length,signalReplayCalls:0,publicationCheckCalls:0}));
}
