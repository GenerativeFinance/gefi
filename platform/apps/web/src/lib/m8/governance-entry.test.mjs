import { test } from 'node:test';
import assert from 'node:assert/strict';
import { governanceEntry } from './governance-entry.ts';
test('a selected financial run is carried intact instead of becoming the unrelated default governance case', () => {
  const query = {run:'RUN-2292',model:'MDL-0007',compare:'RUN-2291',source:'demo'};
  const before=structuredClone(query);
  assert.deepEqual(governanceEntry(query),{kind:'financial',run:'RUN-2292',model:'MDL-0007',compare:'RUN-2291',source:'demo'});
  assert.deepEqual(query,before);
  assert.equal(governanceEntry({}).kind,'case');
});
test('persisted, missing and repeated identities stay unavailable without sample or default-run substitution', () => {
  for (const query of [{source:'persisted',run:'real-run'},{source:'other'},{run:['RUN-2291','RUN-2292']},{model:'MDL-0007'},{run:''},{compare:'RUN-2291'}]) assert.equal(governanceEntry(query).kind,'unavailable');
});
