# Contact privacy facts and keyboard recovery

Refs #328, #101. Base mainccc31199f18ca2ee082fa358313da08e152212c2;
final tested source13e67d80a4fb1d2c9994483a97959e920067704a on
`codex/s03/328-contact-policy-scope`. This is public copy and contact-form focus,
not a new privacy policy, provider integration or legal/retention commitment.

## Before and after

Merged #593's pending-fact pattern is preserved. Main nevertheless promised that
contact messages were not used for training and nothing was shared outside GeFi,
while the provider/region/training terms were unconfirmed. Its configurable
contact action forwards the declared fields to a delivery endpoint; that source
does not prove downstream training, access, sharing or deletion behavior.
Main also promised an inbox receipt and a two-working-day reply without an
accepted service/operations commitment.

The public activity panel/table now distinguishes:

- the actual form fields and conditional delivery to the configured endpoint;
- unconfirmed provider/region, recipients/onward sharing, training and retention/deletion terms;
- failed-delivery text retention in the form;
- endpoint acceptance, which does not prove a human read, a meeting or a reply time.

The legal registry now has14 open facts, including contact audience and response
time with Privacy policy owner / Contact operations ownership. Existing as-of
dates remain6Dec2026; this7Dec implementation verification is not owner policy
confirmation. The contact retention row no longer guarantees deletion of service
copies or replies. Both contact-page and form messages agree about acceptance and
unconfirmed reply time. No commercial price, certification, training, region,
recipient, deletion or retention fact was invented or confirmed.

The actual failure→retry→accepted browser path exposed focus on BODY after
the disabled/removed submit control. Settled failed, unavailable and accepted
delivery states now focus the existing status message. Validation still focuses
the first invalid input. This adds no tab stop or delivery/policy authority.

## Actual commands and tests

Node24.22.3, pnpm10.33.3, Next15.5.29 production build. From `platform/`:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web exec eslint 'src/app/(public)/privacy/page.tsx' 'src/app/(public)/legal/page.tsx' 'src/app/(public)/contact/page.tsx' src/components/site/contact-form.tsx src/lib/site/pending-facts.ts
GEFI_MODE=demo pnpm --filter @gefi/web build
```

231/231 existing tests passed, zero failures/skips; scoped lint is clean;
the final production build passes TypeScript and build lint. No redundant
copy-matching unit test was added. The functional focus correction is verified
through actual browser rendering and service responses below.

## Normal-browser acceptance

Connected Chrome/CUA, no headless automation. Configured local web4216 sends only
to the synthetic loopback receiver4217. The receiver accepts only the declared
fictional `visitor@example.test`, never a personal address. No external
provider, contact recipient, OAuth session or production delivery was exercised.

At measured1440×1000,1024×1000,390×1000 on final13e67d80:

1. Invalid email: field validation, focus `c-email`, no delivery.
2. Actual receiver500: “Your request wasn’t sent”, message retained, focus
   on status, and Try again remains available.
3. Same-form keyboard retry with no intervening email edit: receiver200,
   exact local reference, status focused, fields disabled and no meeting/reply
   promise. The receiver's fixed-email check independently establishes the
   submitted fixture identity; browser-tool email reads are redacted and were
   not bypassed.
4. Explicitly empty delivery endpoint on web4226: actual unavailable response,
   no send to the receiver, text preserved and status focused at every width.
5. Privacy table/panel: no page overflow, no contradictory no-training/no-sharing
   guarantee, keyboard focus ring on pending links, and the audience link opens
   its exact legal item with the named owner. Three-width records are retained.

The final six delivery requests are receiver observations10–15: one500 and one200
per width, references11/13/15. Earlier9 setup/probe requests remain in the trace,
excluded from that final-six count. The initial2eca9656 acceptance with BODY focus
is retained in initial-delivery-focus.json; intermediate50548110 corrected accepted
focus, and final13e67d80 also corrects failed/unavailable focus. A probe that
compared a tool-redacted email value was invalidated, not counted as a product
failure; an earlier broad BODY-text focus probe is excluded rather than importing
hydration payloads. Final observations use only focused roles/IDs and visible
messages. Repeated verification is not added to unique test counts.

Before main privacy text/screenshot, full final observations, screenshots, actual
receiver trace, expected fixture identity, source/log hashes and commands are
retained here. Impeccable's bounded check found only existing public-palette
advisories #FAFBFF/#E6F6EF; no palette or component redesign was made.

Reproduction uses the retained local-receiver.mjs, mode file
`/private/tmp/s03-contact-policy-mode.txt` (fail / accept), and:

```sh
CONTACT_WEBHOOK_URL=http://127.0.0.1:4217/fixture GEFI_MODE=demo pnpm --filter @gefi/web exec next start --hostname 127.0.0.1 --port 4216
CONTACT_WEBHOOK_URL= GEFI_MODE=demo pnpm --filter @gefi/web exec next start --hostname 127.0.0.1 --port 4226
```

## Remaining acceptance

Exact-head Pages/landing→dashboard and read-only contact/privacy/legal acceptance
remain pending after publication. Do not submit to an unconfirmed hosted endpoint
or represent this local receiver as actual contact operations. S04 wording review,
Privacy policy owner facts, Contact operations delivery/address/reply terms, and
Commercial owner pricing/usage terms remain required. This cannot close all #101
or #328 criteria. The proposed account/log examples and existing certification
status copy were preserved, not newly verified. #636 independently fixes public
percentage binding and a workspace-section CSS leak; no duplicate implementation
or shared API/schema/CI change is included here.
