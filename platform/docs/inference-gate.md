# Inference gate (#1574)

`apps/api/src/generative/inference-gate.ts` stands in front of any language model. **It is off.** `INFERENCE_APPROVALS` is empty, no route imports it, and no provider binding exists in the platform. Calculations and manual drafting do not depend on it.

## Before a call

A call needs exactly one current approval. The approval names the model, its reviewed licence, jurisdictions, data classes, purposes, cost cap, expiry and release evidence. The gate then reads the caller's project permission, client consent, access revision and spend. Anything missing blocks the call before evidence is retrieved, and no other provider is tried. Access is read again just before the call and just after it; a change in between withholds the answer.

Data classes stop at `synthetic` and `public`, the widest default in #1257 row 5. A wider class needs the owner's answer there.

## What the assistant may do

`ASSISTANT_OPERATIONS` lists three read-only operations. `WITHHELD_OPERATIONS` names the six it never has: approve, execute a payment, promote a model, change permissions, release a report, submit an application. The answer schema has no field for an action.

## What an answer may say

`assistance-claims.ts` accepts value, comparison and prose claims, or an abstention.

- A value must match the cited fact in digits, unit, currency, period and basis. 4.5 is not accepted for 4.48.
- A comparison is recalculated from both facts as exact decimals, so 4.48% is below a 4.49% minimum and nothing else is accepted.
- Prose may carry a figure only as a `{{sourceId/factId}}` placeholder. Loose digits, number words, links and hidden characters are refused. Only a short list of plain words and punctuation may stand beside a placeholder, so `-{{…}}`, `({{…}})`, `{{…}} bn` and `{{…}} Mrd.` are all refused. A forecast or scenario figure is labelled as one, and figures of different periods in one sentence each show theirs.
- Prose never names a currency, a scale or a period, because the figure carries its own. Words that turn a sign round, such as "a loss of" or "fell by", are refused unless the cited figure's own name has the word, as `net_loss` does. The refusal is `figure_altered`, and it applies to a person's paragraph too. The writer rewords it, or states the change as a value or a comparison.
- A missing figure, disagreeing sources or a source replaced during the call are refused. One bad claim refuses the whole answer.

Every answer is a draft that needs a person's review.

## Release

`releaseStatus` enables a model only when each of the 30 registered cases ran once and passed for that exact model, prompt and suite. The cases are 18 on claim support and abstention and 12 on document boundaries. The research set the issue calls R25 is not in this repository; these cases were written for the issue.

## Limits

- **No model has been measured.** The cases feed written replies to the checker, and in the boundary cases the reply assumes the model obeyed the document. Accuracy, abstention rate, cost and reviewer disagreement for a real model are not known.
- The checker cannot judge a claim in words that carries no figure, such as "the outlook is sound". It only requires that the claim cite a fact. That is left to the reviewer.
- The lists of currencies, periods and direction words are English. In another language, words away from the figure can still mislead, and English wording can too ("cash, at its worst, was …"). That is left to the reviewer.
- `skipCache` and `collectLog: false` are sent on each request. Whether the gateway honours them must be checked against the real gateway.
- There is no derived index yet, so its expiry and deletion are not tested.
