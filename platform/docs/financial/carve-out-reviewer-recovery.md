# Carve-Out reviewer context and retained-result reopening — Refs #139

Continues existing #808 at `c8360ce354641c89e46a1a028e3ddbd9149aa44d` in isolated
`codex/s08/139-reviewer-recovery`, with current main `8ff9ab76ee1520882232de18c9179b89ba06f41b`.
The existing comparison, reconciliation, frozen receipt and expiry replay, producer/declaration and
authorization stay unchanged. The shared route merge preserves both main's `ipoScenario` reader and #808's
`comparison` parameter. Reviewer-context parameters apply only to the Carve-Out branch.

## Reviewer recovery

At `/evaluation/owner-reference?profile=carve-out-reference&observation=unmapped-line-blocks#case-result`,
the warning identifies **unknown**, kind **cost**, **5 USD minor units (USD0.05)**. Financial columns remain
null. “Review the unmapped source line” opens a read-only context for that exact input and result, with the
original perimeter, amount, open ERP dependency, receipt link and JSON input/output pointers. Viewing the
context does not assign a perimeter, resolve diligence, approve a result or call a calculation service.

“Return to this retained result” preserves the case, selected allocation comparison and a combined selection
digest of case/model-version/input/output identities. A changed input with unchanged output cannot masquerade
as the original selection. Wrong/ambiguous digest or line identifiers show unavailable, with no automatic
baseline substitution. The case picker remains the explicit recovery path. “Reopen this retained result”
produces the same identity-bound link after ordinary navigation, reload, Back and Forward.

The new source/return links and case-picker GET use document navigation. The initial production-browser
run on `569b4f3a` found the retained-result URL showing the source-context subtree after history restoration;
that failed observation is preserved. The keyed selection boundary and native navigation fixes are included
in `4aab31750d2ee0b8c56322eede458eb1c7de802d`, which passed the full recovery matrix. The existing allocation
comparison component and its submitted fields are unchanged.

## Expiry is not inferred

#808's `expired-transition` is a **contractual TSA term** ending2026-01-01 at the forecast start. Its retained
zero fee and135 minor-unit standalone cash remain unchanged. The new notice links to the original source,
separate expiry change specification and actual observed replay. It explicitly distinguishes this from
source-evidence expiration.

The receipt supplies **no dated evidence-validity/expiry declaration**. Therefore source context reports
`unavailable_no_dated_validity_metadata`, never “current”, “expired evidence” or renewed approval. An actual
expired-evidence journey remains blocked on an owner-supplied source/version binding, validity interval,
review-as-of clock and reviewed expiration/use policy. Historical values must remain attributable under that
future contract; a term-end date alone cannot supply it. No date or authority is invented here.

## Reproduction and actual scope

From `platform/apps/web`, Node24.22.3:

```sh
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/carve-out-review-context.test.mjs src/lib/m8/carve-out-reference.test.mjs src/lib/m8/carve-out-allocation-comparison.test.mjs
node --import ./scripts/ts-extension-hook.mjs scripts/check-carve-out-review-context.mjs
npm test
npm run typecheck
npm run lint
npm run build
```

Six new tests cover exact source rows, expiry distinction, link/identity round-trip, source substitution with
identical output, missing/ambiguous context and immutability. The nine original reference/comparison tests
remain collected and unchanged. Independent fixed expectations are the already-retained unknown cost5,
unmapped/null financial columns, unresolved ERP, expired term fee0 and standalone cash135. No producer,
allocation comparison replay, registered experiment or holdout is rerun by the new checker.

Actual final-source results: **477/477** normal web tests; **15/15** focused tests (six new, nine unchanged);
**18/18** expected/observed retained-readback checks; **11/11** unchanged Python producer/declaration methods.
Typecheck and production Next build pass (169 generated routes). Lint has zero errors and one existing
unrelated unused-variable warning. Frozen offline install initially lacked a cached dependency; frozen
network installation succeeded. The restricted build initially could not fetch Google Fonts; the authorized
network-enabled production build passed. The initial new-helper type error was corrected before final execution.

Supported in-app browser against the final production build passed at **1440/1024/390**: exact unmapped
cost/source pointer, keyboard source/return focus, identity disclosure, same-result reload/Back/Forward,
Evaluation-and-back reopening, mismatched identity withholding and explicit case-picker recovery. Expired-TSA
context retains fee0/cash135 and missing evidence-validity state at every width. No page overflow or captured
browser errors; narrow source table is keyboard scrollable. These are local public-fixture checks, not Pages
or authenticated project acceptance. Full expected/observed values, commands/logs, failed initial observation,
final browser observations, screenshots and digests are in
`evidence/carve-out-reviewer-recovery/{readback,browser,verification,sha256}.json`.

## Hosted packaging follow-up

The first published head `304c259076df88f4c34f206376ccbe18f38fcce1` failed the
[container-stack job](https://github.com/GenerativeFinance/gefi/actions/runs/48194168558/job/147929453265)
at **clean-build / web Next webpack compilation**, before service startup or outage smoke. API199+web-runtime4
checks had passed in that job (one separate API integration test was skipped). The runner's emitted error tail
identifies the Carve-Out import chain. Both the original #808 reader and new source-context helper import the
same frozen public receipt outside `apps/web`; `Dockerfile.web` did not copy `services` into its build context.
The bounded fix copies only that exact JSON receipt into its required path. No runtime capability, workflow,
numerical calculation, registry or authorization is changed.

The exact receipt SHA-256 and both relative import targets were independently checked against the Docker COPY
source/destination. Local Docker is unavailable (`command not found`), so that check is static, not a claimed
image build. CLI download of the uploaded hosted failure artifact returned HTTP403 (user API rate limit);
the connector job log was available and inspected. The original hosted failure and artifact remain retained
on GitHub. Full image/startup acceptance requires the subsequent hosted container-stack result.

The subsequent run [48194837049](https://github.com/GenerativeFinance/gefi/actions/runs/48194837049/job/147931772786)
again failed web compilation, now with the existing allocation-comparison module in its import chain. That
module also imports `evaluation/fixtures/carve-out-allocation-policies-v1.json` outside the copied app. The
follow-up includes only that exact second public JSON file. A complete scan of relative static JSON imports
under `apps/web/src` now verifies that every target exists and is covered by a Docker COPY source; the three
external consumer imports resolve to these two files. This is a static packaging check, not a substitute for
the next actual hosted image build. Both prior failed runs remain visible.

Original receipt SHA-256 remains `3468f2af36684370b76d051a209c6c69e041457c233ce985baeb2418900de6ea`.
Original comparison artifact remains `37134ea16bab20ddd101bb3bf9f6fd948400f198a4f448626374a5086d4414a9`.
All source/result metadata is public synthetic evidence, not a fallback for an unavailable tenant result.

Owner coordination is recorded on #808 comment7534864026 and the direct Session14 coordination note.
Only new context helper/component/tests/checker and bounded changes to the result component/route are owned
by this slice. #139 remains open for the actual evidence-validity contract, reviewed mapping/policy and
source authority, authorized activation/durable tenant receipts, full monthly accrual/working-capital
relationships, actual TSA tracking, and any permitted empirical validation.
