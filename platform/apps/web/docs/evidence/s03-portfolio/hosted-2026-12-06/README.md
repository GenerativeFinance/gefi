# Portfolio hosted readback and bounded recovery correction

Refs #107, #94, #96. Preserves existing #460 author/current-main refresh `788eeb5d5d72796a46e5fc066bf0531024fa34b2`. Tested finishing product `33fe0ea8cfab9bc4e245aa53b45af7f02ed2d4ad`; subsequent evidence commit changes no product code. Three files, no financial formula or shared module-workbench change.

## Actual hosted readback and discovered defects

Cloudflare confirmed immutable [54a39938.gefi-1ns.pages.dev](https://54a39938.gefi-1ns.pages.dev) successfully deployed **4c0693cc78d83de7eee8d3ee0cdd4b0b6a5b0c67**, deployment54a39938-be6e-40d3-b4ed-1d90aff1154c, ended2026-12-06 11:05:18Z. This previously untested preview became reachable through connected Chrome. Its normal landing **Demo workspace** → `/home` → **Portfolio (paper)** route was exercised. The later788eeb5d deployment7728376f-7406-48fa-bc40-20f9a47c5893 was still queued before initialization when checked; its acceptance is not inferred from the older preview.

On that exact older preview, the actual 10bps proposal and invalid101/blank fee paths passed at1440/1024/390. Changing a fee removed the previous proposal/Keep action. Invalid raw values remained, aria-invalid became true and focus moved to the fee field. The proposal retained PF01-4C8A0845; review→explicit simulated receipt retained SIM-PF01-4C8A0845. This is a paper simulation, not a broker request or financial transaction.

The stale-price recovery path failed reflow: document width1129 at1024 and692 at390. At390 the blocked panel was322wide but its child table expanded beyond it. Public site.css also retains `.st` badge `white-space:nowrap` after client navigation into the workspace, overflowing the long overview/recovery prose at tablet width. `stale-price-layouts.json` and `stale-price-overflow-390.jpg` retain the failure; the valid proposal alone did not expose it.

The correction bounds the blocked table's width/max-width/min-width and adds one rule scoped only to `.app .pf .st` for readable wrapping across portfolio recovery notices. It preserves scrollable table content. No global public badge behavior or other module styling is changed. Source/evidence coordination was posted on existing #460 before these edits.

A separate real keyboard defect was reproduced in the labelled account example: Return to PF-01 removed its focused button and left BODY focused. `account-recovery-before-focus-fix.json` retains it. A ref now returns focus to the existing account selector, which remains mounted across the recovery.

## Actual finishing-candidate browser checks

Local production Next15.5.29 on localhost4006, Node24.22.3/pnpm10.33.3. Normal public **Open the demo workspace** → Home → Portfolio recreated the stylesheet-loading condition. The narrow Workspace navigation disclosure was opened by keyboard where required; a hidden navigation item was not treated as an application failure.

- **12 price-state checks:** unavailable, loading, stale NVDA and unsupported imported BTC at each of1440×1000,1024×1000,390×1000. Every document scroll width equals viewport width; heading focus is `pf-blocked`. Returning to the complete frozen snapshot restores proposal focus `pf-preview` and the same exact monetary identity.
- At390 the blocked table region is **288px** wide with640px scroll content; keyboard ArrowRight keeps focus in that named region and scrolls14.5px. Content is contained, not clipped away. Actual JSON/JPEG retained.
- **12 account-state/recovery checks:** no account, cash-only/no holdings, permission denied and disconnected **labelled examples** at all three widths. No page overflow; Return to PF-01 restores the proposal controls and focuses the account selector with valueavailable. These are sample UI states, not API denials or permission changes.
- Final current-candidate review→simulated receipt retains SIM-PF01-4C8A0845 and focus `pf-receipt`. No order is sent or stored, and no account/cash/position changes.

Exact accepted arithmetic is unchanged:

`5433.9945 cash + 102755.9000 holdings + 14.1055 fees = 108204.0000 USD`.

The historical price/date/currency, whole-share rounding, residual drift, account/strategy/license/bot separation and unavailable performance remain as in the original accepted implementation. Missing prices withhold full-portfolio totals/weights; a partial subtotal is not promoted to a complete value. The original independently checked monetary tests and separate order-lifecycle evidence remain preserved; none is relabeled as new investment performance.

The first browser matrix was interrupted by a CDP input timeout; the page remained responsive and the action was visible. Incomplete attempts were not counted. Finished test tabs and localhost servers from earlier slices were released, and the complete final matrices above were recorded afresh.

## Actual commands and scope

From `platform`, pinned toolchain:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
GEFI_MODE=demo pnpm --filter @gefi/web exec next start --hostname 127.0.0.1 --port 4006
```

**160/160 tests pass**, zero skips; typecheck/build pass; lint0errors plus one existing `pages-entry.mjs` warning. Full actual outputs are retained. Existing monetary/quantity/oracle tests remain collected. No implementation-mirroring CSS unit test or replacement calculation was added; connected Chrome validates the actual layout/focus failure. The author's standalone browser harness was not rerun or claimed as passing.

## Remaining acceptance

The newly corrected #460 head needs its own exact Pages/public→dashboard→portfolio blocked-state readback and main integration. #107 remains open with `Refs #107` until those gates pass; use `Closes #107` only on the final qualifying main-targeting candidate and verify closure after merge. The older successful deployment is separately attributed above and does not certify the new head.


## Corrected immutable hosted readback after merge

#460 mergedb091e484ea33ad63bf2abcaf6869c426c91bd3ac; GitHub #107 is closed/completed (21:38:07Z). Successful immutable preview https://c5224a87.gefi-1ns.pages.dev, exact709a2e7fb4dbdb632b95f95b533095fdb1dd9767, deployed21:28:32Z. Fresh connected Chrome public landing→Demo workspace→Home→Portfolio passed. Actual1440/1024/390: all12 account refusal/recovery cases withheld proposal controls and returned keyboard focus to the account selector; all12 missing/loading/stale/unsupported-holding price cases fit without document overflow. At390 the blocked table is288client/640content in its named scroll region. Each3width success produced explicitly SIMULATED receipt SIM-PF01-4C8A0845 with10bps fees, frozenNov30prices,5orders and unchangedAAPL, fees14.11USD and endingcash5433.99USD. Exact pre-rounding reconciliation was visible during preview:5433.9945+102755.9000+14.1055=108204.0000USD. Receipt heading receives keyboard focus; no real broker/account/position/payment action is implied. No captured console errors. See corrected-hosted JSON and final-hosted JPEGs. Earlier160-test/type/build evidence remains attributed to its tested source; no new unit execution is claimed by these browser-only records.
