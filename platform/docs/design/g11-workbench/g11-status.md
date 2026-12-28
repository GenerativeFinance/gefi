# G11 · Evidence status: legend, result origin, outcome chip and model status chip

> Board specification for implementation (#1259). Written from repository records, not exported from a design canvas: no Claude Design run produced it. The legend is built at `/resources/evidence-labels` and the model status chip is on the public model pages; what was tested there is listed at the end. The other screens are a specification only. Every mapping row below is generated from `platform/packages/schemas/src/evidence-status.ts` (#1289) into [`data/g11-status.json`](data/g11-status.json); edit the module, not this table.

**Issues:** #1259 #1289 #1280 #328 #96 #94 · **Decided:** the owner answered #1255 part 1 (model display labels) and [part 3](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8030643201) (origin words and roles) on 23 and 24 December 2026. The answers cover the words. They do not settle the rows marked "Open question" below.

**Fixture:** "Fictional fixture" on every screen: Northwind Analytics, PRJ-014 Atlas Runway Plan, MDL-0007 v1.3, RUN-2291, RUN-2292, DS-0102 v3. GF-M32 and GF-M64 are real repository records on synthetic inputs: they carry the origin "Synthetic fixture" and "Repository evidence at `<commit>`", never "Fictional fixture" and never "First-party run".

## Journey

1. Read what a label means — `G11-S01`
2. See where a result came from — `G11-S02`
3. Read an outcome and its reason — `G11-S03`
4. Read a model's evidence on a card or a detail header — `G11-S04`
5. Tell a GeFi check from an author's report — `G11-S05`
6. Read a figure caption — `G11-S06`
7. Keep lifecycle, review, computation, verification and environment apart — `G11-S07`
8. Tell zero from unknown, unavailable and not yet measured — `G11-S08`
9. Look up any machine value — `G11-S09`

## Screens

| ID | Route | Kind | Heading | States |
|---|---|---|---|---|
| G11-S01 | `/resources/evidence-labels` (proposed) | New page | What these labels mean | success, empty, unavailable |
| G11-S02 | shared label, every result route | New component | Where this result came from | first-party, reported, synthetic, demo, open-question |
| G11-S03 | shared chip | New component | Outcome | not_run, blocked, failed, passed, inconclusive, denied, expired, unavailable, unknown |
| G11-S04 | `/models`, `/explore/models` cards; `/models/[slug]`, `/explore/models/[slug]` headers | New component | Model status | one state per model display label, plus not-loaded and disagreement |
| G11-S05 | evidence list rows | New component | GeFi reference check / Reported by the author | first-party, reported |
| G11-S06 | figure caption | New component | Figure kind | constructed, executed, proposed |
| G11-S07 | detail header | Reuse (Shell axes) | Separate chips | lifecycle, review, computation, verification, environment |
| G11-S08 | metric cell | New state | Value states | zero, unknown, unavailable, not-measured |
| G11-S09 | legend appendix | New table | Every machine value | 28 rows |

## Shared rules

- **Words, never colour alone.** Every chip prints its label; colour and icon repeat it. Failed and inconclusive use the same size, weight and position as passed.
- **Every chip links to the legend** (`/resources/evidence-labels#<label-id>`), and prints an evidence date: "Evidence as of `<commit>`" for register rows, the record's own date for a run or study. No date recorded: "Date not recorded".
- **Separate axes.** Availability, lifecycle, project activation, evidence outcome and result origin are separate chips. A value is never moved from one into another (#1289 `axis`).
- **States for every chip.** success (label and evidence date); denied ("Restricted · no access to this result", no value); expired ("Evidence from an earlier model version"); unavailable ("Status unavailable · the evidence service did not answer", never a guess); failure (names its criterion); empty ("No admitted evidence"); unknown ("Not recorded", with a reason).
- **Tokens.** Workspace: background #0B0E1A, surface #121628, primary #6D5BFF, focus #B3AAFF (`apps/web/DESIGN.md`). Public reading surfaces keep `src/app/(public)/site.css`. Reuse the existing `.st` and `.chip` classes and the `/design-system` state gallery (#96) unchanged.
- **Layout.** 1440 px: chips inline after the heading. 1024 px: chips wrap under the heading, same order. 390 px: chips stack one per line, the outcome chip first; the legend table becomes a labelled region that scrolls sideways. Keyboard order follows reading order; every chip link has a visible focus ring (#B3AAFF, 2 px).

### G11-S01 · What these labels mean

- **Route:** `/resources/evidence-labels` (proposed; #1280 PR 1)
- **Lede:** Each label on a GeFi page is listed here with what it means, what it does not mean and an example.

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G11-S01.success` | Legend | One section per model display label and per result-origin word: word, icon, meaning, what it does not mean, one example. Anchors match chip links. | Back to the page you came from |
| `G11-S01.empty` | No labels | Not reachable: the legend is generated from `evidence-status.ts`, which always has rows. Shown only if generation fails: "Labels could not be loaded." | Reload |
| `G11-S01.unavailable` | Not built yet | Until #1280 PR 1 lands, chips link to this specification instead. | Open the specification |

Each section's "does not mean" line, from the module's meanings: "Synthetic experiment passed" does not mean the model runs in your project, is accurate on market data, or is approved; "Runnable in this project" needs an implemented catalogue entry, a passed experiment and an active project activation, and still says nothing about market performance.

### G11-S02 · Where this result came from (result-origin label)

Origin words ([decided by the owner on 24 December 2026](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8030643201)): First-party run (GeFi executed and recorded it) · Reported (from an author, not reproduced by GeFi) · Synthetic fixture (recorded on constructed or fictional inputs) · Demo (illustration, not a stored run). Beside the word, a storage note: "Saved in project PRJ-014" or "Not saved · cleared on reload". The note never says where a calculation ran.

| Existing label | Board | Origin word | Storage note | Status |
|---|---|---|---|---|
| Historical study | G02-S06 | Reported | "Document · not recalculated" | Mapped |
| Research specification | G02-S06 | none (no result is shown) | "No result" | **Open question**: a specification has no origin; propose showing no origin label |
| Demo fixture | G02-S06 | Synthetic fixture | "The same for everyone · not saved per user" | **Open question**: G02-S06 calls RUN-2291 a demo, but it is a recorded run on fictional inputs, which the brief calls Synthetic fixture |
| Browser-local | G02-S06 | First-party run | "Not saved · cleared on reload" | **Open question**: the brief defines First-party run as executed and recorded; a browser-local run is executed, not recorded |
| Authorized run | G02-S06 | First-party run | "Saved in project PRJ-014" | Mapped |
| Historical study or specification | G10-S04 `study` | as the two G02-S06 rows above | as above | as above |
| Demo data | G10-S04 `demo` | Synthetic fixture | "The same for everyone" | Open question (as Demo fixture) |
| Calculated in this tab | G10-S04 `local` | First-party run | "Not saved · cleared on reload" | Open question (as Browser-local) |
| Authorized run | G10-S04 `authorized` | First-party run | "Saved in project PRJ-014" | Mapped |
| Unknown source | G10-S04 `nosource` | none | "Source unknown · no numbers shown" | Mapped to the unknown state, not a fifth word |
| Mixed comparison | G02-S06 `mixed`, G10-S04 `mixed` | each side keeps its own word | the more restrictive note | Mapped (rule, not a word) |

No fifth origin word is added. The owner chose the four words, not which word each open row takes. Until they decide that, the board does not resolve those rows.

### G11-S03 · Outcome chip with a reason line

| State ID | Label | Message |
|---|---|---|
| `G11-S03.not_run` | Not run | "Not run · no attempt is recorded" |
| `G11-S03.blocked` | Blocked | "Blocked · the dataset snapshot could not be read" (reason from the record) |
| `G11-S03.failed` | Failed | "Failed · `<criterion id>` not met" — same size and weight as passed |
| `G11-S03.passed` | Passed, with origin | "Synthetic experiment passed · `<study id>`" — the label always names its origin |
| `G11-S03.inconclusive` | Inconclusive | "Inconclusive · `<criterion id>` could not be decided" — same size and weight as passed |
| `G11-S03.denied` | Restricted | "Restricted · no access to this result" (no value) |
| `G11-S03.expired` | Earlier version | "Evidence from an earlier model version" — the outcome stays, marked older |
| `G11-S03.unavailable` | Unavailable | "Status unavailable · the evidence service did not answer" |
| `G11-S03.unknown` | Not recorded | "Not recorded · `<reason>`" |

### G11-S04 · Model status chip (card and detail header)

The chip text is `modelDisplayLabel(entry, activation)` from `evidence-status.ts`: one of Evidence not loaded · Research specification · No admitted evidence · Reference studies only · Experiment not run · Experiment blocked · Experiment inconclusive · Experiment failed · Synthetic experiment passed · Runnable in this project. The ladder awaits #1255 part 1. A card shows one chip; the detail header shows the chip, then one row per recorded experiment attempt and reference study (G11-S05), each with its own outcome chip.

Worked examples, from records on `main` (`7ea8ec55`, 14 Dec 2026). No figure is typed here; ids, counts and dates come from the cited files.

**GF-M32 VC Method Valuation** (`vc-method-valuation`). Header chip: **Synthetic experiment passed** (catalogue `planned`, so not "Runnable in this project"). Evidence row: experiment GF-M32 v1, study `vc-valuation-2026-12-04`, outcome passed, 24 reference checks and 15 executions (`apps/web/src/lib/m8/vc-valuation-evidence.json`; `evaluation/GFM-EXPERIMENTS-S03.md`, GF-M32 section). Origin: Synthetic fixture. Producer version `vc-valuation-1.0.0`. Evidence date: the register's generation commit once #1277 lands; until then "Date not recorded". Today's public page reads "Not evaluated" (`explore/models/[slug]/page.tsx`); this chip replaces it in #1280.

**GF-M64 Options Volatility Arbitrage Engine** (`options-vol-arb-engine`). Header chip: **Experiment failed**. Evidence rows, side by side, same size, weight and position, the direction named ("The experiment failed; a reference study passed"):

| Record | Kind | Outcome | Source | Date or revision |
|---|---|---|---|---|
| GF-M64 catalogue experiment | Experiment | Failed | `docs/financial/experiment-coverage.md` (disagreement totals paragraph: "GF-M64 failed while `gfm64-dated-paper-hedge` recorded `passed`") | Stated for repository data at `86c8b37e` (13 Dec 2026); attempt id and date not in the repository: "Not recorded" |
| `gfm64-dated-paper-hedge` (GF-M64-HEDGE v1, attempt 1) | Reference study | Passed | `evaluation/results/gfm64-dated-paper-hedge/final-attempt-1.json` | Measured at `afd8b774` (`apps/web/src/lib/m8/gfm64-research.json`) |
| Surface calibration (GF-M64 v1, attempt 1) | Study registered by open PR #790 | Passed, as recorded in `gfm64-research.json` | PR #790 (not merged); not in the coverage view on `main` | `e6fa6a6b`; shown only once #790 merges, as a second pair |

Never one combined status for GF-M64. If #790 merges, GF-M64 shows two pairs.

| State ID | Label | Message |
|---|---|---|
| `G11-S04.notloaded` | Evidence not loaded | "Evidence not loaded" — never "Not evaluated" |
| `G11-S04.disagree` | Disagreement | Both outcomes, side by side, with the direction named |
| `G11-S04.older` | Earlier version | "Evaluated for version X; the current version is not evaluated" |
| `G11-S04.runnable` | Runnable in this project | Only with an implemented catalogue entry, a passed experiment and an active activation for the viewer's project; the experiment label stays beside it |

### G11-S05 · GeFi reference check versus reported by the author

Two row styles, never alike. "GeFi reference check" rows carry an outcome chip and a record link. "Reported by the author, not reproduced by GeFi" rows carry no outcome chip, a "Reported" origin word, and sort below every GeFi row. Example: MDL-0007 v1.3 (Fictional fixture), one GeFi reference check on RUN-2291 and one reported row; no performance metric is shown.

### G11-S06 · Figure captions

Three captions, printed above the figure: "Constructed example · fictional inputs", "Executed result · `<run id>`", "Proposed evaluation · not run". A figure without one of these is not drawn.

### G11-S07 · Separate chips

Lifecycle (catalogue: Research specification; Implemented, needs project activation), review (Review completed ≠ approved), computation (Shell axis "Compute"), verification (only "Not integrated" or "Simulated pass") and financial environment (Shell axis "Environment": research or paper) are separate chips in that order. The Shell's four axes (Data, Compute, Verification, Environment) are kept unchanged.

### G11-S08 · Zero, unknown, unavailable, not yet measured

| State ID | Cell text | Meaning |
|---|---|---|
| `G11-S08.zero` | `0` with its unit | Measured and zero |
| `G11-S08.unknown` | "— · not recorded" | The record does not say |
| `G11-S08.unavailable` | "— · unavailable: `<reason>`" | The protocol registered it as unmeasurable (`value: null`, reason `protocol`) |
| `G11-S08.notmeasured` | "— · not measured in this run: `<reason>`" | This run could not measure it (reason `execution`) |

The two `value: null` reasons come from `docs/financial/experiment-coverage.md` display rules.

## G11-S09 · Mapping table

One display label for every #1289 value; generated from `evidence-status.ts`. No synthetic, demo, sample, planned or not-run value maps to a passed, production or available label (asserted by `evidence-status.test.ts`).

| Vocabulary | Value | Axis | Outcome | Display label |
|---|---|---|---|---|
| outcome | `not_run` | evidence | `not_run` | Not run |
| outcome | `blocked` | evidence | `blocked` | Blocked |
| outcome | `failed` | evidence | `failed` | Failed |
| outcome | `passed` | evidence | `passed` | Passed in a recorded evidence check |
| outcome | `inconclusive` | evidence | `inconclusive` | Inconclusive |
| capability_state | `supported` | capability | `passed` | Supported by this run's recorded artifact |
| capability_state | `unsupported` | capability | `not_run` | Unsupported |
| capability_state | `planned` | capability | `not_run` | Planned |
| capability_state | `not_integrated` | capability | `not_run` | Not integrated |
| capability_state | `unknown` | capability | `inconclusive` | Not recorded |
| public_availability | `run` | availability | `not_run` | Runs in this browser |
| public_availability | `sample` | availability | `not_run` | Sample result shown |
| public_availability | `spec` | availability | `not_run` | Research specification |
| public_availability | `down` | availability | `blocked` | Temporarily unavailable |
| catalogue_availability | `planned` | lifecycle | `not_run` | Research specification |
| catalogue_availability | `implemented` | lifecycle | `not_run` | Implemented, needs project activation |
| activation_status | `active` | activation | `passed` | Activation check passed in this project |
| activation_status | `revoked` | activation | `blocked` | Activation revoked |
| activation_status | `blocked` | activation | `blocked` | Activation blocked |
| ci_evidence_state | `experiment_not_run` | evidence | `not_run` | Experiment not run |
| ci_evidence_state | `experiment_blocked` | evidence | `blocked` | Experiment blocked |
| ci_evidence_state | `experiment_failed` | evidence | `failed` | Experiment failed |
| ci_evidence_state | `experiment_passed` | evidence | `passed` | Synthetic experiment passed |
| ci_evidence_state | `experiment_inconclusive` | evidence | `inconclusive` | Experiment inconclusive |
| ci_evidence_state | `reference_studies_only` | evidence | `not_run` | Reference studies only |
| ci_evidence_state | `no_admitted_evidence` | evidence | `not_run` | No admitted evidence |
| gate_status | `implemented` | gate | `not_run` | Check implemented · `<scope>` |
| gate_status | `blocked` | gate | `blocked` | Release gate blocked |

## Proposed transfer from #96 (not owner-approved)

The comment on #96 proposes moving to this board the parts of #96 AC2 and AC3 that concern statuses read from stored records and CI: keeping zero, unknown, unavailable and not-yet-measured distinct (G11-S08), and keeping lifecycle, review, computation, verification and financial-environment statuses separate (G11-S07). The fixture-graph parts stay with #96. This board implements the proposal as a specification only; the transfer is not recorded as accepted by #96's owner.

## Checked by hand versus design-only

- **Checked by hand (14 Dec 2026, this session):** this file and `data/g11-status.json` against every category of the closing must-not-show list in the #1259 brief. No category appears; the two technologies the brief excludes from boards are not named. Categories are not quoted here so that the lint below stays meaningful. `python3 platform/ci/design_claims.py platform/docs/design/g11-workbench` reports no match (see the #1259 PR).
- **Read from records:** GF-M32 and GF-M64 ids, outcomes, counts and revisions, as cited.
- **Tested in Chromium (24 and 27 December 2026), on the built public pages:**
  - Success path: on GF-M32, the keyboard reaches the status chip with a visible focus ring, and Enter opens the legend at that label. Checked at 1440, 1024, 390 and 320 px, and at double-size zoom. The page does not scroll sideways.
  - Failed evidence: "Experiment failed" on GF-M64 opens the legend at its label.
  - An unknown model address returns 404.
- **Register not loaded:** no reader can reach this state on the built pages. The register is compiled into the site. With an unreadable register, or with one model's row removed, the model page stops with an error on a development server (tried with GF-M09, M10, M32, M35 and M49). The pages are built ahead of time, so the same error stops the build. `model-evidence.test.mjs` and `model-page-view.test.mjs` check the label "Evidence not loaded" itself. Reload as the recovery step therefore stays design-only.
- **Design-only, not tested:** the screens that are not built: first-party beside reported rows, figure captions, separate status chips and metric values.
- **The prompt itself** quotes the banned phrases in its must-not-show list, so it is checked by hand only; `design_claims.py --stdin` reports those quotations by design.
