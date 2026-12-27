# Tax Residency Classifier — research and model limitations

**Catalogue model:** GF-M16 / `tax-residency-classifier`  
**Research checked:** 8 December 2026  
**Purpose:** design and validation guidance for a decision-support model; not tax advice or a legal opinion.

## Executive summary

Tax residence is a jurisdiction-specific legal status, not a universal day-count label. The classifier must first apply each jurisdiction's domestic law independently, preserve potentially concurrent residence outcomes, and only then apply a verified, applicable double-taxation treaty to a separate treaty-residence question. It must not collapse these layers into one global result.

The current GF-M16 implementation is deliberately a deterministic rule-reference engine: callers supply facts and dated rule-set configurations; current test fixtures use synthetic rules, not legal rules of actual jurisdictions. Its output marks `notTaxAdvice: true` and `reportability: not_assessed`. The existing handoff explicitly says it does not implement domicile, ordinary residence, split-year or other domestic tests, treaty applicability or CRS/FATCA reportability, and that its synthetic agreement figures are not an expert-validated accuracy benchmark. Those boundaries should remain explicit in the product until separately implemented and evidenced.

## 1. Problem definition and outputs

### Distinguish the legal questions

1. **Domestic residence, per jurisdiction and per tax period.** Is the person resident under that jurisdiction's domestic tax legislation? The answer can be yes in more than one jurisdiction.
2. **Treaty residence / tie-breaker.** If both states are domestic-law residents and a relevant treaty applies, which state is treated as the person's residence for the purposes of that treaty? Treaty rules do not erase the underlying domestic-law determinations.
3. **Tax obligations and source taxation.** Residence is not a complete tax computation. Non-residents may still owe tax on locally sourced income, property or other specified connections.
4. **Information-reporting classification.** CRS self-certification, FATCA status, reportable-account determination and TIN collection are distinct workflows. They must not be inferred from a residency classifier without their own statutory and evidentiary process.

Recommended overall result:
- `domesticResidence[]`: one record per jurisdiction, including `resident`, `not_resident`, `part_year`, `indeterminate`, and `not_evaluated`;
- `treatyAnalysis[]`: treaty pair, exact instrument and article, applicability status, ordered steps, decisive rule or unresolved state;
- `taxPeriod`: jurisdiction-specific year/period and split-year segments where supported;
- `evidence[]`: facts, source identifiers, document dates, validity periods and verification state;
- `missingFacts[]`, `conflicts[]`, `warnings[]`, `limitations[]`;
- `asOfDate`, rule-pack versions, source snapshots and content digests;
- `notTaxAdvice: true`; `reportability: not_assessed` unless a separately authorised reporting engine is run.

Avoid a single scalar confidence score that could imply legal certainty. Prefer per-test evidence quality and explicit review status. A measured probability is permissible only after a separately designed, expert-labelled validation study with a defined target, population and calibration analysis.

## 2. Treaty framework: OECD Model Article 4

For an individual who is resident in both contracting states under Article 4(1), the OECD Model Tax Convention 2017 Article 4(2) orders the tests as follows:

1. **Permanent home available.** Residence is allocated to the state where a permanent home is available. If available in both, continue.
2. **Centre of vital interests.** Compare the person's closer personal and economic relations. Relevant factual considerations in the OECD Commentary include family and social relations, occupation, political/cultural/other activities, place of business and the place from which property is administered.
3. **Habitual abode.** If the centre cannot be determined, or no permanent home is available in either state, assess habitual abode. The Commentary says to consider frequency, duration and regularity of stays as part of the settled routine; habitual abode can exist in both states and is not reducible to a simple greater-days comparison.
4. **Nationality.** If habitual abode exists in both or neither, the Model proceeds to nationality.
5. **Mutual agreement.** If nationality is in both or neither state, the competent authorities resolve the case under the treaty's mutual agreement procedure.

**Important treaty-version caveat:** actual treaties do not all reproduce the OECD Model text. Some treaties use different wording, omit or modify steps, use a competent-authority-only rule, or have special protocols. The engine must load the exact bilateral instrument and applicable amendments/protocols for the relevant tax period. The OECD Model is a reference template, not a substitute for the signed treaty text.

A treaty tie-breaker must never run just because two domestic tests both return resident. First verify that both states are contracting jurisdictions, the person falls within the treaty's resident definition, the relevant tax is covered, the article applies to the person and period, and the applicable version is effective. If any step cannot be verified, return an explicit `treaty_not_assessed` or `treaty_applicability_unverified` state rather than assume.

## 3. Domestic law is not one global 183-day test

The threshold, measurement window, day-count convention, residence categories, exceptions, tax year and significance of personal ties vary by jurisdiction. Examples below are research anchors, not a comprehensive or automatically current legal ruleset.

| Jurisdiction | Official rule source and key structure | Modeling implications |
|---|---|---|
| United States | IRS: green-card test or substantial-presence test. For 2026, substantial presence requires at least 31 current-year days and a weighted 183-day sum: all 2026 days + one-third of 2025 + one-sixth of 2024. Exempt-day categories and the closer-connection exception may apply. | Store each year's physical days separately; apply weights exactly; capture immigration status, exempt individual status, tax home, closer-connection evidence and elections/treaty positions. A raw 183-day annual count is wrong. |
| United Kingdom | Statutory Residence Test (SRT): automatic overseas tests, automatic UK tests and sufficient-ties test; tax year is 6 April–5 April. The SRT has home/work conditions, prior-year status and ties; split-year treatment may apply. | Do not approximate the SRT with 183 days. Model day counting, work hours, homes, family/accommodation/work/country ties, prior three-year status, exceptional circumstances, deeming and split-year cases. |
| Switzerland | Federal Tax Administration's 2025 tax-system guide describes personal affiliation: tax residence on a stay of at least 30 days with gainful activity or 90 days without gainful activity, disregarding temporary interruption; unlimited tax liability follows personal affiliation. Economic affiliation can produce limited tax liability even without personal residence. | Capture intent/permanent establishment of abode and actual centre of life separately from day thresholds; distinguish unlimited personal affiliation from limited economic affiliation; note cantonal/communal dimensions and relevant treaty rules. |
| Canada | CRA Income Tax Folio S5-F1-C1 applies a facts-and-circumstances analysis. Dwelling, spouse/common-law partner and dependants are almost always significant ties; secondary ties are assessed collectively. Deemed-resident and treaty deemed-non-resident rules also exist. | No simple 183-day classifier. Collect ties, departure/arrival timeline, intention, continuity, residential ties abroad, deemed residence categories and treaty override analysis. |
| United Arab Emirates | Cabinet Decision No. 85 of 2022 (effective 1 March 2023) provides alternative natural-person routes: usual/primary residence plus centre of financial and personal interests; at least 183 days in a relevant consecutive 12 months; or at least 90 days plus specified nationality/residence-permit and home/employment/business conditions. Ministerial Decision No. 27 of 2023 contains implementing details and exceptions. | Use a rolling consecutive 12-month window, not only calendar-year totals; model all alternative branches, permit category, permanent-place availability, work/business and exceptional circumstances. Confirm official current text and any amendments before production. |
| Singapore | IRAS guidance includes 183 days in the preceding calendar year, a three-consecutive-year administrative concession and a qualifying employment period that straddles two calendar years (subject to exclusions). | Model assessment-year links, employment and continuous periods; do not treat every rule as a simple 183 days in one calendar year. |

Jurisdiction content must always identify: statute/rule reference, official source, territorial and taxpayer scope, effective dates, tax period, day counting, exceptions, definitions, administrative concessions, split-year treatment, and known interactions with treaties.

### Day-count engineering

- Define whether arrival and departure dates count, transit days count, partial days count, and how exceptional or exempt days are treated for each specific test.
- Use local calendar dates and the jurisdiction's legally relevant timezone, not server UTC dates.
- Keep raw stay intervals and derived counted-day sets. Deduplicate dates and detect impossible overlaps; retain third-country stays and explicitly identify unaccounted periods.
- Apply the exact legally relevant period: calendar year, tax year, fiscal year, rolling 12 months, or another defined window.
- Support leap years and year-boundary stays. Do not assume a 365-day year.
- Keep separate counters for physical presence, workdays, work hours, overnight stays and test-specific deemed days.
- Record source and confidence for each interval (passport/immigration record, travel evidence, employer records, user declaration). A missing day must not silently become an absent day where it could change the result.

## 4. Domestic-rule examples and official source notes

### United States

The IRS's 2026 Form 1040-C instructions state that a non-US citizen can be a resident alien through the green-card test or substantial-presence test. The 2026 weighted test uses 31 days in 2026 plus the three-year weighted total (2026 × 1, 2025 × 1/3, 2024 × 1/6) reaching 183. Some days are excluded. The IRS also describes a closer-connection exception where current-year presence is under 183 days and tax-home/closer-connection conditions are met; Form 8840 is relevant. Treaty-based dual-resident positions have separate filing implications.

### United Kingdom

HMRC's RDR3 guidance updated 11 June 2026 describes the SRT's sequential structure. The automatic overseas tests include prior UK residence and very low day counts, or full-time overseas work with UK presence below 91 days and fewer than 31 UK workdays over three hours, subject to conditions. The sufficient-ties table depends on UK day count and residence in the prior three tax years. The split-year rules can divide a tax year into UK and overseas parts. Production implementation should use the detailed HMRC manual and statutory provisions, not only a summary page.

### Switzerland

The FTA 2025 *The Swiss Tax System* guide explains unlimited tax liability through personal affiliation and minimum presence periods of 30 days with gainful employment or 90 days without, disregarding temporary interruption. It separately describes limited tax liability through economic affiliation. These thresholds are only one part of the Swiss assessment and should not be represented as the complete Swiss residence test.

### Canada

CRA Folio S5-F1-C1 emphasizes the totality of relevant facts, including residential ties, length, object, intention and continuity of stays. Dwelling places, spouse/partner and dependants are usually significant ties. Secondary ties include property, social/economic connections, immigration status, provincial health coverage, driver licence, vehicle registration and similar connections. A person can be domestically resident in more than one place, with treaty provisions potentially resolving dual residence.

### United Arab Emirates

Cabinet Decision No. 85 of 2022 Article 4 provides three natural-person alternatives, including the usual/primary residence and centre-of-interests test, 183 days in a consecutive 12-month period, and a 90-day route with qualifying status plus permanent place of residence or employment/business. Ministerial Decision No. 27 of 2023 defines usual/primary residence by habitual/normal residence and centre of financial and personal interests by the closest or most significant personal/economic interests. Its permanent-residence definition concerns a furnished dwelling continuously available with a continuous right of occupation and a degree of permanence/stability. The published English texts are explicitly unofficial translations; use the controlling Arabic legal text and official implementation material for legal-grade deployment.

### Singapore

IRAS guidance states that foreigners may qualify through at least 183 days in the preceding calendar year, continuous presence/work over three consecutive years, or qualifying employment that straddles two calendar years and totals at least 183 days, with exclusions for certain roles. A valid work pass of at least one year is also addressed, subject to review at tax clearance. Rules and administrative concessions need a dated source snapshot.

## 5. CRS and FATCA: keep outside the classifier

CRS is an information-exchange due-diligence regime; it is not a universal domestic residence code and it is not a synonym for FATCA. OECD CRS material expects self-certification to capture all tax-residence jurisdictions and applicable TINs. The OECD portal notes that domestic tax law defines residence, that multiple simultaneous residences can exist, and that residence permission or citizenship alone does not automatically establish or extinguish tax residence.

Recommended separation:
- **Tax residency classifier:** evaluates domestic tax-residence tests and treaty analysis.
- **CRS due diligence component:** collects and validates the customer's self-certification, TINs, residence addresses and related documentary evidence under CRS requirements applicable to the reporting institution and account.
- **FATCA component:** independently evaluates US-person status, indicia, documentation and reporting obligations under US FATCA law and applicable intergovernmental agreement.
- **Reportability component:** applies account type, entity classification, controlling-person rules, reportable-jurisdiction lists and reporting-year criteria. It must return its own rule version, reasons and status.

The model page's current lead mentions CRS/FATCA reportability, but the implementation handoff says reportability is not assessed. Product copy should therefore be qualified until integration exists: describe the model as surfacing reporting-relevant residency facts, not determining CRS/FATCA reportability.

## 6. Recommended architecture and data contract

### Rule packs

Each rule pack should be immutable and include:
- jurisdiction, legal hierarchy, tax type and taxpayer class;
- legal citation (instrument, section/article, official language, official URL);
- effective-from / effective-to and publication / retrieval timestamps;
- tax-period convention and exact date-count rules;
- one or more independently testable domestic rules with ordered predicates;
- exemptions, concessions, elections, split-year and deemed-day handling;
- legal interpretation notes and mandatory review/escalation conditions;
- source snapshot digest, reviewer, approval state and next review date.

A rule pack's effective date must be distinct from the date the source was downloaded. Historical classifications must replay the law effective for the historical period, not the newest rule set. If no valid rule pack exists for the requested period, return `RULE_SET_NOT_EFFECTIVE` or an explicit unsupported/unknown status.

### Evidence and provenance

Every material fact should have:
- stable `factId`, fact type, jurisdiction, date/range, value and unit;
- `sourceId`, source type, issuer, issued-at, observed-at and recorded-at;
- verification state (user-declared, document-extracted, independently verified, disputed);
- extraction method and reviewer where applicable;
- links to the exact tests that consumed the fact.

Do not let language-model extraction convert an inferred fact into a verified fact. Preserve original document excerpts and user declarations, with access control and audit history. Contradictory evidence should be surfaced instead of silently resolved.

### Decision pipeline

1. Validate identity scope, tax period and `asOfDate`.
2. Select the legal rule packs that are effective for the assessed period; return versions and source digests.
3. Validate and normalize stays and evidence without mutating inputs.
4. Run all applicable domestic tests separately for every requested jurisdiction.
5. Preserve each jurisdiction's decision, reasons, evidence and missing facts.
6. For pairs of domestic-resident states, verify exact treaty availability, scope, effective protocol and applicability.
7. Execute only the treaty's actual ordered tie-breaker; preserve a step-by-step trace.
8. Return domestic and treaty outcomes separately; unresolved cases remain unresolved and may require competent-authority agreement.
9. Do not run CRS/FATCA reportability unless the separate module is requested and supported.
10. Produce a signed or content-addressed audit artifact for reproducibility.

### Status vocabulary

Use unambiguous states:
- `resident`, `not_resident`, `part_year_resident`, `dual_resident`;
- `indeterminate_missing_facts`, `indeterminate_conflicting_evidence`;
- `treaty_not_applicable`, `treaty_applicability_unverified`, `treaty_resolved`, `unresolved_mutual_agreement_required`;
- `unsupported_jurisdiction`, `unsupported_taxpayer_class`, `unsupported_period`;
- `rule_set_not_effective`, `rule_set_stale`, `manual_review_required`.

Avoid treating unknown, not evaluated, and not resident as interchangeable.

## 7. Validation and evaluation plan

The existing synthetic test suites are useful for deterministic engine correctness, not legal accuracy. Preserve the existing 183/182, leap-year, missing-days, overlap, date-boundary, future-record withholding, tie-breaker-order, immutability and order-independence tests.

Before any claim such as “94% agreement” is used as a production/legal accuracy metric, preregister:
- target population, jurisdictions, taxpayer classes, tax periods and treaty pairs;
- expert adjudication protocol, reviewer qualifications, disagreement resolution and inter-rater analysis;
- source evidence requirements and handling of unavailable records;
- train/validation/test split by person and time, avoiding leakage between related cases;
- rule-pack snapshot and code version, frozen before scoring;
- exact-match outcome metrics, per-jurisdiction sensitivity/specificity, macro and micro agreement, confidence intervals, abstention rate, coverage and error severity;
- separate results for domestic classification and treaty tie-breakers;
- subgroup analysis by mover type, employment/self-employment, family/home profile, day-count boundary and evidence quality;
- drift monitoring and mandatory revalidation after material legal amendments.

Boundary test families should include threshold −1 / exact / +1, leap days, 31 December / 1 January, partial arrival/departure days, rolling windows, multiple overlapping stays, exempt days, cross-border commuters, work-hour thresholds, multiple homes, spouses/dependants in different countries, split-year transitions, treaty amendments and unresolved MAP cases.

A model that correctly abstains when facts or law are incomplete is not necessarily worse than a model that always returns a label. Report decision coverage and abstention performance alongside accuracy.

## 8. Safety, privacy and user experience

- State prominently that outputs are decision support, not legal/tax advice, and that the user may have concurrent domestic tax residence.
- Never tell a user they have “moved tax residence” solely because they crossed a day threshold or received a residence permit / certificate.
- Show each rule, factual inputs, source date, source jurisdiction and why it was decisive or not decisive.
- Provide a human review route for ambiguous ties, conflicting sources, treaty gaps, high-impact cases and potential filing consequences.
- Treat passport/travel records, family details, employment, homes, financial interests and tax identifiers as sensitive personal data. Minimize collection, encrypt at rest/in transit, enforce least-privilege access, retention limits, tenant isolation, deletion/export controls and audit trails.
- Never collect TINs or passport documents merely to run a basic illustrative residence calculation when they are not necessary.
- Separate user-provided assumptions from verified documents and make corrections traceable.

## 9. Product alignment and implementation gaps

The existing catalogue copy describes a treaty trace and CRS/FATCA reportability. The model page also declares US, UK and EU as jurisdictions, while its demo treats “EU” as if it were a treaty counterparty. This is a conceptual issue: the EU is not a single tax-residency jurisdiction or a single bilateral treaty state for individual income-tax residence. Model jurisdictions should be sovereign states / specifically identified tax jurisdictions, not the EU as a catch-all, and any EU-level rules should be described separately.

The demo's fields (days A/B, a generic treaty selector and permanent-home availability) are an illustrative UI only. They cannot faithfully demonstrate the range of domestic tests above. A realistic case needs at least a selected pair of jurisdictions, period, travel intervals, work and personal/economic ties, relevant domestic-law facts, exact treaty instrument and an evidence panel. Missing inputs should generate explicit abstention, not guessed values.

### Existing implementation facts

The checked-in handoff `platform/services/quant-engine/TAX-RESIDENCY-HANDOFF.md` documents:
- deterministic `classify_tax_residency` / `evaluate_residency_cases`, version `tax-residency-1.0.0`;
- synthetic caller-declared dated rule sets for exactly two jurisdictions;
- day-count thresholds and the configured OECD-style tie-breaker order only;
- date cutoffs, withheld future-record facts, unaccounted-day handling, overlap detection and full traces;
- `reportability: not_assessed`, no NLP extraction, and `experimentStatus: not_run`;
- no real jurisdiction legal rules, treaty-applicability analysis, broader domestic tests or reportability determination;
- tests that passed locally as described by the handoff, with no registered acceptance thresholds or expert-labelled benchmark.

The companion `TAX-RULE-COVERAGE-HANDOFF.md` documents deterministic coverage and boundary-case generation; it also explicitly keeps the legal rule sets synthetic and the experiment not run. These are important engineering safeguards.

## 10. Recommended delivery sequence

**P0 — Product truth and safety**
- Clarify model copy so it does not claim live jurisdiction coverage or CRS/FATCA reportability that is not implemented.
- Replace “EU” with named jurisdictions when a country-level rule pack exists; do not imply one EU-wide personal income-tax residence test.
- Keep the current synthetic demo explicitly labelled as synthetic / illustrative.

**P1 — Exact legal rule packs**
- Establish a jurisdiction inventory and treaty-pair matrix.
- Implement country-specific domestic rule packs only after legal review, including effective dates and historical versions.
- Add tests and source snapshots per rule pack; no generic rule inheritance from a 183-day threshold.

**P2 — Treaty applicability and treaty trace**
- Store actual bilateral treaties, protocols and effective dates.
- Verify each treaty's covered taxes, resident definition, Article 4 text and any bespoke tie-breaker.
- Keep OECD Article 4 as a reference baseline only.

**P3 — Reporting integration**
- Implement CRS and FATCA as distinct compliance modules with their own rules, account-level facts and evidence.
- Add reportability only after the required institutional and account information is available.

**P4 — Expert validation and launch**
- Build adjudicated cases and preregister evaluation.
- Publish limitations, coverage, abstention and confidence intervals.
- Gate production jurisdiction claims on legal sign-off, test evidence and ongoing regulatory maintenance.

## 11. Primary sources

All links below were accessed for this research on 8 December 2026. Official guidance may change; every production rule pack must retain its own retrieved version and recheck schedule.

1. OECD, *Model Tax Convention on Income and on Capital 2017 (Full Version)*, Article 4 and Commentary on Article 4: https://www.oecd.org/content/dam/oecd/en/publications/reports/2019/04/model-tax-convention-on-income-and-on-capital-2017-full-version_g1g972ee/g2g972ee-en.pdf
2. OECD, Tax residency and jurisdiction-specific CRS residence rules: https://www.oecd.org/en/networks/global-forum-tax-transparency/resources/aeoi-implementation-portal/tax-residency.html
3. OECD, *Consolidated text of the Common Reporting Standard (2025)*: https://www.oecd.org/content/dam/oecd/en/publications/reports/2025/04/consolidated-text-of-the-common-reporting-standard-2025_e478bc04/055664b1-en.pdf
4. United States IRS, *Instructions for Form 1040-C (2026)*, substantial presence / closer connection: https://www.irs.gov/instructions/i1040c
5. United States IRS, Determining an individual's tax residency status: https://www.irs.gov/individuals/international-taxpayers/determining-an-individuals-tax-residency-status
6. HMRC, RDR3: Statutory Residence Test (SRT) notes, updated 11 June 2026: https://www.gov.uk/government/publications/rdr3-statutory-residence-test-srt/guidance-note-for-statutory-residence-test-srt-rdr3
7. HMRC, RFIG20520 — sufficient ties table, updated 13 November 2026: https://www.gov.uk/hmrc-internal-manuals/residence-and-fig-regime-manual/rfig20520
8. Swiss Federal Tax Administration, *The Swiss Tax System*, 2025 edition: https://www.estv.admin.ch/dam/en/sd-web/i8eiHb5Gk0xl/ch-steuersystem-en.pdf
9. Canada Revenue Agency, Income Tax Folio S5-F1-C1, Determining an Individual's Residence Status: https://www.canada.ca/en/revenue-agency/services/tax/technical-information/income-tax/income-tax-folios-index/series-5-international-residency/folio-1-residency/income-tax-folio-s5-f1-c1-determining-individual-s-residence-status.html
10. UAE Federal Tax Authority, Cabinet Decision No. 85 of 2022 (English translation marked unofficial), Articles 4–5: https://tax.gov.ae/datafolder/Files/Legislation/Corporate%20Tax/Cabinet%20Decision%2085%20of%202022%20-%20For%20publishing.pdf
11. UAE Federal Tax Authority, Ministerial Decision No. 27 of 2023 (English translation marked unofficial): https://tax.gov.ae/datafolder/Files/Legislation/Corporate%20Tax/Ministerial%20Decision%20No.%2027%20of%202023%20-%20For%20publishing.pdf
12. Singapore IRAS, Working out my tax residency: https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/tax-residency-and-tax-rates/working-out-my-tax-residency

---

**Disclaimer:** This research is intended for product and engineering design. It does not determine any individual's tax residence, does not constitute legal or tax advice, and does not establish current-law coverage for jurisdictions not supported by separately reviewed, versioned rule packs.
