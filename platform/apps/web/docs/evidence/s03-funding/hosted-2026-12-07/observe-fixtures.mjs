import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { SPONSORSHIP, BOUNTIES, sponsorshipAmounts, bountyTotals } from '../../../../src/lib/m8/funding-programme.ts';
const duplicate = { ...SPONSORSHIP, pledges: [...SPONSORSHIP.pledges, SPONSORSHIP.pledges[0]] };
const totals = Object.fromEntries(['all','open','active','closed','disputed'].map(filter => {
  const result = bountyTotals(BOUNTIES, filter);
  return [filter, { platformCount: result.platformCount, liveCount: result.liveCount, livePledgedCents: result.livePledgedCents, shownCount: result.shown.length, shownPledgedCents: result.shownPledgedCents }];
}));
const source = new URL('../../../../src/lib/m8/funding-programme.ts', import.meta.url);
console.log(JSON.stringify({ sourceRevision: '931fb3a238f6f0e11bf39c5079bcecf49ce230be', node: process.version, sourceSha256: createHash('sha256').update(readFileSync(source)).digest('hex'), sponsorship: SPONSORSHIP, bounties: BOUNTIES, observed: sponsorshipAmounts(SPONSORSHIP), totals, duplicate: { inputPledgeIds: duplicate.pledges.map(p => p.id), observed: sponsorshipAmounts(duplicate) } }, null, 2));
