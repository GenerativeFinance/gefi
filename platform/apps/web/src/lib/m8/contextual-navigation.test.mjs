import test from 'node:test';
import assert from 'node:assert/strict';
import { contextualFinancialHref } from './contextual-navigation.ts';

test('financial navigation preserves both exact identities without carrying unrelated query data', () => {
 const input='source=demo&model=MDL-0007&run=LOCAL-RUN-one&compare=RUN-2292&email=private&token=secret';
 const output=contextualFinancialHref('/reviews','/models/builder',input);
 assert.equal(output,'/reviews?model=MDL-0007&source=demo&run=LOCAL-RUN-one&compare=RUN-2292');
 assert.equal(contextualFinancialHref('/scenarios','/reviews',output.split('?')[1]),'/scenarios?model=MDL-0007&source=demo&run=LOCAL-RUN-one&compare=RUN-2292');
 assert.equal(input,'source=demo&model=MDL-0007&run=LOCAL-RUN-one&compare=RUN-2292&email=private&token=secret');
});
test('nonfinancial routes and absent run identity never acquire a financial context', () => {
 for(const destination of ['/workspace/access','/collaboration','/reviews/cash','https://example.com/reviews']) assert.equal(contextualFinancialHref(destination,'/reviews','run=RUN-2292'),destination);
 assert.equal(contextualFinancialHref('/reviews','/home','run=RUN-2292'),'/reviews');
 assert.equal(contextualFinancialHref('/reviews','/models/builder','model=MDL-0007&source=demo'),'/reviews');
});
test('unknown object identities survive for explicit recovery rather than becoming another run', () => {
 assert.equal(contextualFinancialHref('/reviews','/scenarios','model=unknown&source=persisted&run=missing%2Fversion&compare=missing-two'),'/reviews?model=unknown&source=persisted&run=missing%2Fversion&compare=missing-two');
});
