import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { readSpinOffAssumptions } from "../src/lib/m8/spin-off-assumptions.ts";
const raw=JSON.parse(readFileSync(new URL("../src/lib/m8/spin-off-assumptions-evidence.json",import.meta.url)));
const expected=JSON.parse(readFileSync(new URL("../../../evaluation/fixtures/gfm25-opposing-assumptions-v1.json",import.meta.url)));
const read=await readSpinOffAssumptions(raw),checks=[];
function check(label,wanted,observed){assert.deepEqual(observed,wanted,label);checks.push({label,expected:wanted,observed,passed:true});}
check("reader-state","available",read.state);
for(const side of ["before","after"])for(const [key,wanted] of Object.entries(expected[side]))check(`${side}/${key}`,wanted,read.data[side].facts[key]);
for(const [key,wanted] of Object.entries(expected.delta))check(`delta/${key}`,wanted,read.delta[key]);
check("currency",expected.currency,read.data.currency);check("minor-digits",expected.minorDigits,read.data.minorDigits);
check("decision-scope","review_named_assumptions_not_approval_or_execution",read.decision);
console.log(JSON.stringify({status:"passed",scope:read.data.scope,sourceRevision:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),node:process.version,checked:checks.length,sources:read.data.sources,observed:read,checks},null,2));
