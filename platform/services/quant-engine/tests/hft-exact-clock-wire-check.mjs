// Node JSON consumer conformance, not a deployed TypeScript/API integration.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
const path = process.argv[2];
const bytes = fs.readFileSync(path);
const example = JSON.parse(bytes);
let checks = 0;
function equal(a, b) { assert.deepEqual(a, b); checks++; }
equal(JSON.parse('{"time":9007199254740993}').time, 9007199254740992);
const input = JSON.parse(JSON.stringify(example.input));
equal(input.sampleTimesNs, ['9007199254740992', '9007199254740993']);
equal(input.messages[1].timestampNs, '9007199254740993');
equal(BigInt(input.messages[1].timestampNs) > BigInt(input.sampleTimesNs[0]), true);
const result = JSON.parse(JSON.stringify(example.output));
const [first,last] = result.signalByDelay[0].samples;
equal(first.sampleTimeNs, input.sampleTimesNs[0]);
equal(last.sampleTimeNs, input.sampleTimesNs[1]);
equal(first.mid.exact, {numerator:'100',denominator:'1'});
equal(first.label.midChange.exact, {numerator:'1',denominator:'2'});
equal(last.label, null);
equal(last.labelStatus, 'unavailable_declared_coverage_end');
equal(result.signalByDelay[0].labelledCount, 1);
equal(result.signalByDelay[0].meanSquaredError.exact, {numerator:'1',denominator:'4'});
function clocks(value, key='') {
  if (Array.isArray(value)) return value.forEach(v => clocks(v,key));
  if (value !== null && typeof value === 'object') return Object.entries(value).forEach(([k,v])=>clocks(v,k));
  if (key.endsWith('Ns') || ['seq','missingMessages'].includes(key)) {
    equal(typeof value,'string'); equal(BigInt(value).toString(),value);
  }
}
clocks(input);clocks(result);
console.log(JSON.stringify({status:'passed',checks,node:process.version,
  exampleSha256:crypto.createHash('sha256').update(bytes).digest('hex'),
  scope:'local JSON decimal-string wire conformance; no API activation or market performance'},null,2));
