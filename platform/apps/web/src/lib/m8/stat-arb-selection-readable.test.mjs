import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { statArbSelection } from "./evaluation-evidence.ts";

// Read exact #834 archives only. No Python process, study import, generator,
// null simulation, fit or score code is called by this suite.
const root = new URL("../../../../../evaluation/results/stat-arb-selection-synthetic-v1/", import.meta.url);
const protocolBytes = readFileSync(new URL("registered-protocol.json", root));
const reportBytes = readFileSync(new URL("attempt-002/report.json", root));
const protocol = JSON.parse(protocolBytes), report = JSON.parse(reportBytes);
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const archive = { bytes: reportBytes, sha256: "d45055acf064625c64f92536dedac99135eb88e354f1cddc631a06140391c2f4" };
const registration = { bytes: protocolBytes, sha256: "61f259dfc35f6f240d08069e7cb2572f1efad42839b66edd45c90659c8e0ed99" };
const clone = v => JSON.parse(JSON.stringify(v));
const artifact = value => { const bytes = new TextEncoder().encode(JSON.stringify(value)); return { bytes, sha256: sha(bytes) }; };
const read = value => statArbSelection(registration, value === undefined ? archive : value === null ? null : artifact(value));
const present = window => { assert.equal(window.availability, "recorded"); return window; };

test("exact #834 bytes transfer through the existing evaluation reader without score recomputation", async () => {
  assert.equal(sha(protocolBytes), registration.sha256); assert.equal(sha(reportBytes), archive.sha256);
  const value = await read();
  assert.equal(value.availability, "recorded"); assert.equal(value.mechanicalStatus, "passed");
  assert.equal(value.fullModelExperimentStatus, "not_run"); assert.equal(value.admission, "not_admitted");
  assert.equal(value.provenance.reportSha256, archive.sha256);
  assert.equal(value.provenance.sourceRevision, "50da128fd7bd11a0e13a09c104bfda786e8f71de");
  assert.deepEqual(value.population.recordedCounts, report.counts);
  assert.equal(value.windows.length, 15);
  if (process.env.TEST_STAT_ARB_READER_EVIDENCE_DIR) {
    mkdirSync(process.env.TEST_STAT_ARB_READER_EVIDENCE_DIR, { recursive: true });
    writeFileSync(join(process.env.TEST_STAT_ARB_READER_EVIDENCE_DIR, "readback.json"), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  }
});
test("formation family m is16/14;470 repeated hypotheses never becomes a global correction denominator", async () => {
  const value = await read();
  assert.deepEqual(value.population.seeds, [16901,16902,16903,16904,16905]);
  assert.deepEqual(value.population.pairClasses, { stable:6,unrelated:6,break:2,delist:2 });
  assert.equal(value.population.recordedCounts.uniqueFormationHypotheses, 470);
  for (const window of value.windows) {
    const w = present(window), native = report.folds.find(f => f.seed===w.seed && f.fold===w.fold);
    for (const level of ["inner", "outer"]) {
      assert.deepEqual(w.families[level].eligible.map(c=>c.id),native.freeze[level].eligible.map(c=>c.id));
      assert.deepEqual(w.families[level].excluded,native.freeze[level].excluded);
    }
    assert.equal(w.families.outer.eligibleCount,w.fold===2?14:16);
    assert.equal(w.methods.bh.correctionFamilySizes.outer,w.fold===2?14:16);
    assert.notEqual(w.methods.by.correctionFamilySizes.outer,470);
    assert.equal(w.methods.bh.correctionFamilySizes.inner,16);
  }
});
test("all six correction identities, alpha, null limitation and selection lists remain distinct", async () => {
  const value = await read(), w=present(value.windows[0]);
  assert.equal(w.methods.bh.correction,"benjamini_hochberg");
  assert.equal(w.methods.by.correction,"benjamini_yekutieli");
  assert.equal(w.methods.bonferroni.correction,"bonferroni");
  assert.equal(w.methods.raw_alpha.correction,"uncorrected_alpha");
  assert.equal(w.methods.correlation_top4.correction,"none_correlation_ranking_baseline");
  assert.equal(value.alpha,"0.10"); assert.equal(value.correctionControls,protocol.diagnostic.controls);
  assert.match(value.nullCalibration.limitations,/BH assumptions unverified/);
  for(const [method, decision]of Object.entries(report.folds[0].freeze.decisions)) {
    assert.deepEqual(w.methods[method].selected,decision.selected);
    assert.deepEqual(w.methods[method].innerSelected,decision.innerSelected);
    assert.deepEqual(w.methods[method].innerThresholdScores,decision.thresholdScores);
    assert.equal(w.methods[method].threshold,decision.threshold);
  }
});
test("per-window intervals stay unavailable; native sample sizes/std/coverage do not become pooled confidence bands", async () => {
  const value=await read();
  for(const window of value.windows) {
    const w=present(window), raw=report.folds.find(f=>f.seed===w.seed && f.fold===w.fold);
    assert.equal(w.uncertainty.confidenceInterval,null); assert.equal(w.uncertainty.confidenceLevel,null);
    assert.equal(w.uncertainty.status,"not_recorded");
    assert.match(w.uncertainty.reason,/not interval estimates/);
    assert.deepEqual(w.allCandidateHeldoutStability,raw.allCandidateHeldoutStability);
    assert.deepEqual(w.methods.bh.summary,raw.arms.bh.summary);
    assert.equal(w.methods.bh.observedLedgerBars,43);
    assert.equal(w.methods.bh.uncertainty.confidenceInterval,null);
  }
  const truncated=present(value.windows[1]).allCandidateHeldoutStability.find(c=>c.id==="delist-0");
  assert.deepEqual([truncated.observedBars,truncated.requestedBars,truncated.coverage],[30,44,"delisting_truncated"]);
});
test("missing result preserves declared population/windows and returns unavailable rather than a passed empty report", async () => {
  const value=await read(null);
  assert.equal(value.availability,"unavailable_missing_result"); assert.equal(value.mechanicalStatus,null);
  assert.equal(value.population.pairsPerPanel,16); assert.equal(value.population.recordedCounts,null);
  assert.equal(value.windows.length,15); assert.equal(value.provenance.reportSha256,null);
  for(const w of value.windows) {
    assert.equal(w.availability,"unavailable_missing_result");assert.equal(w.families,null);assert.equal(w.methods,null);
    assert.equal(w.uncertainty.confidenceInterval,null);
  }
});
test("zero-eligible structural window is explicit and never a zero-risk, zero-return or precise estimate", async () => {
  // Hand-authored reader-only regression: no candidate score is produced or
  // replaced in the archive. Empty family requires no score/threshold/summary.
  const r=clone(report), f=r.folds[0];
  for(const level of ["inner","outer"]) {
    const family=f.freeze[level];family.excluded=family.eligible.map(c=>({id:c.id,reason:"synthetic_reader_fixture_unavailable_source"}));family.eligible=[];
  }
  for(const d of Object.values(f.freeze.decisions)) {d.selected=[];d.innerSelected=[];d.thresholdScores=[];d.threshold=null;}
  for(const [method,a] of Object.entries(f.arms)) {
    a.summary=null;
    if(method!=="no_position") {a.selectedPairCount=0;a.selectedUnrelated=[];a.falseDiscoveryProportion=0;a.spreadStability=[];}
  }
  f.allCandidateHeldoutStability=[];r.counts.uniqueFormationHypotheses=438;r.counts.innerThresholdTrials=252;
  const value=await read(r), w=value.windows[0];
  assert.equal(w.availability,"no_eligible_candidates");assert.equal(w.families.outer.eligibleCount,0);
  assert.equal(w.families.outer.excludedCount,16);assert.equal(w.methods.bh.correctionFamilySizes.outer,0);
  assert.deepEqual(w.methods.bh.selected,[]);assert.equal(w.methods.bh.selectionAvailability,"no_eligible_candidates");
  assert.equal(w.methods.bh.summary,null);assert.equal(w.methods.bh.falseDiscoveryProportion,null);
  assert.equal(w.methods.bh.recordedFalseDiscoveryProportion,0);
  assert.equal(w.methods.bh.uncertainty.confidenceInterval,null);assert.equal(w.methods.bh.uncertainty.selectedPairWindows,0);
  assert.notEqual(value.provenance.reportSha256,archive.sha256);
});
test("zero selected pairs with16 eligible candidates is not an empty eligible universe", async () => {
  const r=clone(report), f=r.folds[0];
  f.freeze.decisions.bh.selected=[];
  Object.assign(f.arms.bh,{selectedPairCount:0,selectedUnrelated:[],falseDiscoveryProportion:0,spreadStability:[],summary:null});
  const w=present((await read(r)).windows[0]);
  assert.equal(w.families.outer.eligibleCount,16);
  assert.equal(w.methods.bh.selectionAvailability,"no_candidates_selected");
  assert.equal(w.methods.bh.correctionFamilySizes.outer,16);
  assert.equal(w.methods.bh.falseDiscoveryProportion,null);
  assert.equal(w.methods.bh.summary,null);
  assert.equal(w.methods.bh.uncertainty.confidenceInterval,null);
});
test("no-position measured-zero baseline differs from missing data and an empty eligible family", async () => {
  const value=await read(), w=present(value.windows[0]);
  assert.equal(w.families.outer.eligibleCount,16);
  assert.equal(w.methods.no_position.correctionFamilySizes.outer,null);
  assert.equal(w.methods.no_position.correctionFamilySizes.inner,null);
  assert.equal(w.methods["all_fixed_0.75"].correctionFamilySizes.inner,null);
  assert.equal(w.methods.no_position.selectionAvailability,"not_applicable_baseline");
  assert.equal(w.methods.no_position.summary.netPnlFractionOfInitialCapital,0);
  assert.equal(w.methods.no_position.summary.annualizedSharpeToZeroIIDDiagnostic,null);
  assert.equal(w.methods.no_position.falseDiscoveryProportion,null);
});
test("mismatched protocol/version/producer and byte digests refuse readback", async () => {
  await assert.rejects(()=>statArbSelection(registration,{...archive,bytes:new TextEncoder().encode("{}")}),/artifact_identity/);
  for(const change of [r=>{r.protocolSha256="0".repeat(64);},r=>{r.sources["platform/services/quant-engine/gefi_quant/stat_arb_causal.py"]="0".repeat(64);}]) {
    const r=clone(report);change(r);await assert.rejects(()=>read(r),/source_binding/);
  }
  const p=clone(protocol);p.version="v2";
  await assert.rejects(()=>statArbSelection(artifact(p),archive));
});
test("foreign/duplicate windows, candidate IDs, correction-family counts and selection membership are refused", async () => {
  for(const change of [r=>{r.folds[0].seed=999;},r=>{r.folds[1]=clone(r.folds[0]);},
    r=>{r.folds[0].freeze.outer.declaredCandidateCount=470;},
    r=>{r.folds[0].freeze.outer.eligible[1].id=r.folds[0].freeze.outer.eligible[0].id;},
    r=>{r.folds[0].freeze.decisions.bh.selected.push("unknown-pair");},
    r=>{r.counts.uniqueFormationHypotheses=16;}]) {
    const r=clone(report);change(r);await assert.rejects(()=>read(r),/window|candidate_family|selected_family|recorded_counts/);
  }
});
test("missing per-window sample count or falsely complete truncated coverage cannot become measured certainty", async () => {
  for(const change of [r=>{delete r.folds[0].allCandidateHeldoutStability[0].observedBars;},
    r=>{r.folds[1].allCandidateHeldoutStability.find(c=>c.id==="delist-0").coverage="complete";},
    r=>{r.folds[0].arms.bh.spreadStability[0].ar1=.999;}]) {
    const r=clone(report);change(r);await assert.rejects(()=>read(r));
  }
});
test("archives and failed/passed discovery wrappers remain immutable and retain their separate outcomes", async () => {
  const sums=readFileSync(new URL("SHA256SUMS",root),"utf8").trim().split("\n");
  for(const line of sums) {const [expected,path]=line.split("  ");assert.equal(sha(readFileSync(new URL(path,root))),expected,path);}
  assert.deepEqual([1,2].map(n=>JSON.parse(readFileSync(new URL(`attempt-${n}.json`,root))).status),["failed","passed"]);
  const before=[sha(protocolBytes),sha(reportBytes)];const result=await read();
  assert.ok(Object.isFrozen(result));assert.ok(Object.isFrozen(result.windows));
  assert.deepEqual([sha(protocolBytes),sha(reportBytes)],before);
});

test("async byte verification parses the same immutable protocol snapshot it hashed", async () => {
  const bytes=new Uint8Array(protocolBytes);
  const pending=statArbSelection({bytes,sha256:registration.sha256},archive);
  const text=new TextDecoder().decode(bytes), start=text.indexOf('"alpha": "0.10"');
  assert.ok(start>=0);
  const index=start+'"alpha": "'.length;
  bytes.set(new TextEncoder().encode('0.99'),index);
  const value=await pending;
  assert.equal(value.alpha,"0.10");
  assert.equal(value.provenance.protocolSha256,registration.sha256);
});
