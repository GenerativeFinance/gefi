# Cash integration after main reconciliation — 6 December 2026

Refs #88, #82, #94, #96, #101. This adds observations; it does not replace earlier evidence or close broader design issues.

## Content comparison and sources

Merged #448 included the author's original cash work, but main did not include the later reviewed-input editor, selection-generation guards, assumption-source forwarding or cash-route service labels from #444. #444 is therefore not redundant. The integrated #448 privacy/evidence inspector and #466 server-side edited-assumption binding remain intact.

The resumed browser run used production-built UI `a16693759626539de43d1fa51c6c7d96291dcf2f`, which merged main `60aee5472c41bc33550086cdc95a3eceb0fb2b30` into the existing branch. The real API was the isolated validation composition `23e54425773ec218a09bb75d9e998c87e6906b76`: S01 #522 at `7ef2e09a479004f6dc97772e95758765c9eaa593` plus that same main. No backend or migration patch is duplicated in #444.

Main subsequently advanced to `f33630fa`; the cash branch merged it cleanly at `e5b0f15f5c063464d7307dbb06e938b41a987d4f`. The relevant cash editor/review/proxy source is unchanged from the browser-tested composition. Tests and production build below were repeated at e5b0f15f. This distinction prevents attributing a browser run to a later build.

Runtime: Node 24.22.3, pnpm 10.33.3, Next 15.5.29, Python 3.11.14. PostgreSQL **18.6**, queried with `SHOW server_version` on disposable database `gefi_s03_cash_resume_test`. The reused private proxy's startup JSON incorrectly hardcodes 17.12; that string is not the server-version evidence. Loopback API 4817, production web 3827, fixture identity proxy 3828. Fixture bearer identities and operator admission are explicit test arrangements, not a provisioned login or deployment.

## Freshly observed product journey

All product actions used the connected Chrome UI; no headless harness is counted as this run.

1. Selected the authorized portfolio project and returned Burn plan v1. Keyboard Enter opened historical run `b267c7bc-15d0-4c6a-a129-e991ccc5bfa2`. Its output SHA-256 is `9ff4ed49bf765c7fc09c67c4ef00c5f0f576ed515912385688ef1c0bd5142ab7`, closing cash 1,000.00 USD, monthly payments 2,500.00 USD, threshold crossing period 5.
2. Proposed 3,000.00 USD payments with source `Board plan v2 · S03 resumed main integration`. Recorded change `ab38cca9-613b-43d4-90a4-63c9f0c4a639` remained proposed against v1. A proposer approval was attempted, but its final error text was not retained in this resumed run; the earlier independently observed refusal remains separately documented.
3. Switched fixture identity to the independent model administrator, reopened that change through the form and approved it. The UI returned the distinct reviewer `b5b5b5b5-b5b5-4b5b-8b5b-b5b5b5b5b5b5`. Returned as owner and applied it. The v2 snapshot became `0297aaed95a162695dc2393190132e519eaf1949535a2e968cb89734fe50eaf5`.
4. Historical v1 retained its output/digest, displayed **Stale**, and showed both amounts and their sources. Recalculation before admission failed `cash_use_not_authorized` with operator/retry guidance and no new displayed result. After explicit fixture operator admission, the same UI retry succeeded.
5. New run `a6668c00-719d-440a-817f-2cc3203e1d59` is v2, payments 3,000.00 USD and closing **−2,000.00 USD**. Its manifest is `2d7a2b874fb426e649152c1ccd05bb40d2926a609f8b07cc4451387f8eb68676`; output SHA-256 `300bad81f29418795bb11cf426e892624ec7a8b1c0a7d0baaee7a796be2ace86`.
6. Requested review `d9a9ef2d-7b95-4e09-9b24-d72f4063465e`. Each of the two assigned fixture reviewers opened the ordinary authorized cash page under its own identity and approved through the form. After the first approval it remained Pending; after the second it was Approved.
7. Keyboard Enter on Download produced the visible status: downloaded this exact v2 run; SHA-256 matches the response header, approved review and receipt. The status also binds snapshot `0297aaed…` and input digest `6e711e77e642d89a87863bf5dd4740da39fbfe9b95d71ca9e15a00085487a7bb`. This resumed result is a browser-side digest/identity check. An independently read saved-file check is **not** claimed for this new run; earlier actual-file checks remain in the parent evidence directory.

The integrated privacy answers stayed explicit: recipients, permitted-use/retention/training terms and processing region Unknown; privacy and proof not_run. Approval covers the recorded bytes, not model accuracy, privacy protection or deployment promotion.

## Fresh checks and retained limitations

At e5b0f15f: **73/73 web unit tests**, **4/4 runtime/proxy tests**, TypeScript, scoped ESLint and production build passed; zero test skips. Commands: `pnpm --filter @gefi/web test`, `typecheck`, `test:runtime`, `exec eslint src/components/m8/authorized-cash-editor.tsx src/components/m8/authorized-cash-review.tsx src/lib/m8/authorized-cash.ts src/lib/control-proxy.ts`, and `build`. Runtime tests first failed sandboxed `listen EPERM`; the authorized loopback rerun passed all four. [Production build log](build.txt).

The fresh [1440×900 screenshot](cash-1440.jpg) shows keyboard focus, current model version, both run identities and the new financial result. A later 1024 viewport request actually measured **1719×888**, as did a 390 request. The retained image is therefore named [cash-actual-1719.jpg](cash-actual-1719.jpg), not a 1024/390 pass. The connected browser then timed out/reset during rapid A→B→A switching; no completed new race result is claimed. Chrome disappeared from the available browser surfaces during cleanup, so its viewport override could not be reset. The prior exact 1440/1024/390 success/recovery, keyboard-table and delayed-response results are retained under their original revisions. Fresh narrow-layout, timed ABA and independent saved-file checks remain outstanding.

The download-event waiter also stalled/reset the browser tool. Reopening the UI retained the durable approval and a normal Enter download produced the identity status above. A later attempt to inspect Chrome's downloads page was denied by the browser URL policy; no alternate browser-control mechanism was used.

## Hosted status and owner handoffs

Cloudflare's connected API now reports successful deploy stages for the previously queued exact published heads:

| PR | Source | Deployment | Preview |
| --- | --- | --- | --- |
| #444 | 21aeaedcba4f59c9b5dd8ccbea3f8b0bc72a9316 | 721dd3ae-ac54-4216-b61f-089517e5f6e7 | https://721dd3ae.gefi-1ns.pages.dev |
| #498 | 191fe8bafdd7c9d8701659ba4d23035baf927588 | b454bb2c-866f-4666-9651-6dde933ea225 | https://b454bb2c.gefi-1ns.pages.dev |
| #499 | 30be799490bd6c66f4a76f3c39e56ea194e7aaad | 66a37555-cd7e-44df-8cfa-7ff9922f8c46 | https://66a37555.gefi-1ns.pages.dev |

Deployment success is not browser acceptance. The revised #444 head requires its own preview identity. S02 retains Pages/CI ownership; publication is available. At the original observation above, S01 #522 was unmerged. It subsequently merged to main at `62feb951386558ce11becddb21d4290a955083e4`. The existing cash branch also received merged activation PR #535 at `cf2da614`; this update was preserved, not overwritten. The cash branch consumed both and current main `e02c977d` cleanly at implementation revision `fe3624dcd504485551b99a4baae6f11146bbd9bf`. At fe3624dc, **86/86** web unit tests, TypeScript and a new production build passed. The added activation browser evidence retains its own source and runtime in `../s03-model-activation/README.md`; it is not relabelled as the resumed cash run above.

S01 receives the exact API/UI/run/review evidence for #88. Fresh composed browser/hosted acceptance remains outstanding, so no final Closes #88 claim is made. S01 still owns actual recipient/audience, policy terms and processing-region contracts needed for the wider #101 panel; unknown values must not be inferred from a policy/environment digest.
