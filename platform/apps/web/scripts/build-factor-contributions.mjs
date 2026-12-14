// Read archived bytes only. No producer, panel generator or walk-forward scorer is invoked.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { factorPayloadSha } from "../src/lib/m8/factor-contributions.ts";
const root = fileURLToPath(new URL("../../../..", import.meta.url));
const ref = "platform/services/quant-engine/tests/reference_studies/multifactor-ranking-2026-12-04";
export const sourcePaths = {
  inputs: ref+"-inputs.json", observed: ref+"-observed.json",
  fixture: "platform/evaluation/fixtures/gfm67-contribution-policy.json",
  policy: "platform/evaluation/results/gfm67-contribution-policy/observed.json",
  protocol: "platform/evaluation/protocols/gfm67-ranking-walk-forward-v1.json",
  development: "platform/evaluation/results/gfm67-ranking-walk-forward/development-attempt-1.json",
  final: "platform/evaluation/results/gfm67-ranking-walk-forward/final-attempt-1.json",
  producer: "platform/services/quant-engine/gefi_quant/multifactor_ranking.py",
  walkForward: "platform/services/quant-engine/gefi_quant/ranking_walk_forward.py",
};
export async function buildFactorContributions() {
  const bytes = Object.fromEntries(Object.entries(sourcePaths).map(([k,p]) => [k,readFileSync(root+"/"+p)]));
  const sha = b => createHash("sha256").update(b).digest("hex");
  const cite = k => ({path:sourcePaths[k],sha256:sha(bytes[k]),bytes:bytes[k].length});
  const read = k => JSON.parse(bytes[k]);
  const accepted = {
    inputs:"55953d3016c33fb91c3de21c1888dc6e43d5c22a0b10f6ca6536eed978ee1a6c",
    observed:"8efef45227b4a806042e6814536f34d03faa2d2dd4cb6ea49ec6e097fc53bb13",
    producer:"b793936470d988da2599e5684b6bb72164ed9993dba2416db7b3b47d799da055",
    walkForward:"11d3706623d565ca98672f765ba036df05d2db0f680659cce74fff41f57c2809"
  };
  for(const [key,pin] of Object.entries(accepted))if(sha(bytes[key])!==pin)throw new Error("Frozen #406 source/reference bytes changed: "+key);
  if (sha(bytes.protocol)!=="fca2fefb8b40be9322c6d504d9e81e8bcf8b71c6fd4a96b2a0684898e210920a" ||
      sha(bytes.development)!=="c99bfb1a6b9a235656e8a5b6570f465f96d1298a7a700bd7620db79d9b6d4c21" ||
      sha(bytes.final)!=="68b17292d67744e253ac95bdf869a3ee26c4c27625c062a9c42dfa018a55a0a5")
    throw new Error("Frozen #801 study bytes changed; do not rebuild or rescore.");
  const old = read("observed"), policy = read("policy"), inputs = read("inputs");
  if(policy.fixtureSha256!==sha(bytes.fixture)||old.inputSha256!==sha(bytes.inputs)||
      policy.producerSha256!==sha(bytes.producer)||old.moduleSha256!==sha(bytes.producer))
    throw new Error("Reference input/producer binding changed.");
  const records = [];
  for(const [kind,report] of [["reference",old],["policy",policy]]) {
    for(const c of report.cases) {
      const expected=kind==="reference"?inputs.cases.find(x=>x.id===c.id):null;
      if(expected && JSON.stringify(expected.input)!==JSON.stringify(c.input)) {
        // Object ordering is not part of numerical input identity.
        if(await factorPayloadSha(expected.input)!==await factorPayloadSha(c.input))throw new Error("Reference case input mismatch");
      }
      const configurationSha256=await factorPayloadSha(c.input);
      if(c.observed.configurationSha256 && c.observed.configurationSha256!==configurationSha256)throw new Error("Native configuration mismatch");
      records.push({id:kind+":"+c.id,label:(kind==="reference"?"#406 · ":"Independent policy control · ")+c.id,
        caseId:c.id,source:cite(kind==="reference"?"observed":"policy"),reference:expected?.reference??policy.reference,
        input:c.input,observed:c.observed,configurationSha256,outputSha256:await factorPayloadSha(c.observed)});
    }
  }
  const studies=["development","final"].map(k=>{
    const report=read(k);
    return {stage:k,status:report.contract.states.computation,source:cite(k),protocol:cite("protocol"),
      sourceRevision:report.sourceRevision,protocolCommit:report.protocolCommit,windows:report.dataset.windows,
      metrics:report.contract.metrics,limitations:report.limitations,
      attribution:"Per-security contributions and full normalization outputs are not retained in this walk-forward report. The #406 cases and independent policy control below are separate populations."};
  });
  // The consumer JSON transport maps binary64 -0 to0; frozen original bytes are not rewritten.
  return JSON.parse(JSON.stringify({schemaVersion:"gefi.web.factor-contributions.v1",scope:"public_synthetic_numerical_readback",
    sources:Object.fromEntries(Object.keys(sourcePaths).map(k=>[k,cite(k)])),records,studies}));
}
if(import.meta.url===`file://${process.argv[1]}`) {
  const data=await buildFactorContributions();
  writeFileSync(new URL("../src/lib/m8/factor-contributions.json",import.meta.url),JSON.stringify(data,null,1)+"\n");
  console.log(JSON.stringify({records:data.records.length,studies:data.studies.map(s=>[s.stage,s.status]),producerCalls:0,walkForwardScorings:0}));
}
