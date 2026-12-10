---
title: SAFE & Note Conversion
slug: safe-note-conversion
category: Venture / Growth
featured: false
risk: low
maturity: Beta
federated: false
price: 99
jurisdictions: [US, UK]
lead: Model SAFE and convertible-note conversion economics, compare pre-money and post-money treatment, and quantify dilution at a priced financing using the instrument's actual contractual definitions.
metrics:
  - { label: "Forms",            value: "YC + NVCA standard" }
  - { label: "Treatments",       value: "Pre- vs post-money" }
  - { label: "Regression suite", value: "On conversion math" }
  - { label: "Runs",             value: "Audit-trailed" }
analytics: true
demo:
  output: table
  cta: Convert
  lead: Enter the instrument and the qualifying round. The two treatments are shown together — same cap, same discount, different founder dilution.
  columns: [Treatment, Conversion price, Founder dilution]
  row_labels: [Pre-money SAFE, Post-money SAFE, Discount only, Cap only, Note with interest]
  row_count: 5
  fields:
    - name: principal
      type: number
      label: Principal
      value: 1500000
      min: 0
      step: 50000
      unit: USD
    - name: cap
      type: number
      label: Valuation cap
      value: 12000000
      min: 0
      step: 500000
      unit: USD
    - name: discount
      type: number
      label: Discount
      value: 20
      min: 0
      max: 50
      unit: "%"
    - name: round_pre
      type: number
      label: Qualifying round pre-money
      value: 30000000
      min: 0
      step: 1000000
      unit: USD
---

## What it does

SAFE & Note Conversion models how early-stage financing instruments convert into equity at a future priced round. It compares pre-money and post-money SAFE economics, calculates accrued convertible-note balances, applies valuation caps and discounts, and translates conversion prices into shares and ownership.

The model is designed for founders, venture investors, finance teams, and cap-table operators who need to understand dilution before signing a bridge instrument or closing a priced round. It is a scenario and reconciliation tool: the executed agreement and the company's legally maintained capitalization records remain authoritative.

## Why it matters

A SAFE and a convertible note both defer the price at which an early investor receives equity, but they are not the same instrument. A SAFE is generally a contractual right to future equity, without interest or a maturity date. A convertible note is debt: principal and usually interest are outstanding, and a maturity date creates a repayment, extension, or conversion decision if the expected financing does not happen.

A valuation cap is a ceiling on the valuation used to calculate the conversion price; it is not a promise that the company is worth that amount. A discount reduces the next round's share price for the converting investor. Where an agreement includes both a cap and a discount, the model must apply the contractual selection rule—often the lower price, but never assumed without checking the document.

## Instrument comparison

| Feature | SAFE | Convertible note |
|---|---|---|
| Legal character | Contractual right to future equity; generally not debt | Debt / loan that may convert into equity |
| Interest | Normally none | Accrues if specified |
| Maturity date | Normally none | Yes; terms govern repayment, extension, or conversion |
| Conversion trigger | Defined equity financing and/or liquidity or dissolution event | Qualified financing and any other triggers defined in the note |
| Cap / discount | Depends on the SAFE form | Depends on the note |
| Creditor priority | Typically behind creditors and outstanding debt in a liquidity or dissolution event under standard YC SAFE terms | Depends on security, subordination, and insolvency law; debt claim generally ranks ahead of equity |
| Key modeling risk | Pre-/post-money definition, other convertibles, option-pool treatment, side letters | Interest accrual, conversion balance, maturity, cap-table definition, default and repayment terms |

A SAFE should not be modeled as a zero-interest convertible note. In particular, do not add interest or a maturity date to a SAFE unless the instrument is not in fact a SAFE and the contract says otherwise.

## Core conversion workflow

1. **Identify the instrument and governing form.** Select the actual instrument type and version (for example, a YC post-money valuation-cap SAFE, an older pre-money SAFE, a discount SAFE, an MFN SAFE, or a negotiated convertible promissory note).
2. **Capture the complete terms.** Record purchase amount, cap, discount, interest convention, issue date, maturity, financing threshold, conversion triggers, and any side letters or amendments.
3. **Build the conversion capitalization.** Reconcile issued shares, options, promised options, unissued option pool, warrants, other SAFEs, convertible notes, and any pool increase. Each instrument's agreement may define this denominator differently.
4. **Calculate eligible conversion prices.** Calculate the priced-round share price, cap price, and discount price only where the instrument permits them. Apply the contractual election or “more shares” rule.
5. **Convert the balance into shares.** For a note, include accrued interest only when the contract makes it part of the converting balance. For a SAFE, use the purchase amount and the applicable SAFE conversion mechanics.
6. **Reconcile the post-financing cap table.** Show shares and ownership for founders, existing shareholders, each converting instrument, new-money investors, and the option pool. Show pre- and post-financing ownership, not just the investor's share count.

## Calculation methodology

### Convertible-note balance

For a simple-interest note using an ACT/365 day-count convention:

\[
\text{Accrued Interest}=P\times r\times\frac{d}{365}
\]

\[
\text{Conversion Balance}=P+\text{Accrued Interest}
\]

Where `P` is principal, `r` is the annual interest rate as a decimal, and `d` is the number of elapsed days. The production calculation must allow the user to select the contract's actual day-count and compounding convention (for example, ACT/365, 30/360, simple interest, or compounding). It must not silently substitute simple interest when the executed note specifies otherwise.

### Priced-round, discount, and cap prices

\[
\text{Round Price}=\frac{\text{Round Pre-money Valuation}}{\text{Round Price Capitalization}}
\]

\[
\text{Discount Price}=\text{Round Price}\times(1-\text{Discount Rate})
\]

\[
\text{Cap Price}=\frac{\text{Valuation Cap}}{\text{Contract-defined Cap Capitalization}}
\]

\[
\text{Conversion Price}=\text{Contractual Selection of Eligible Prices}
\]

If the contract says the investor receives the lower of the cap price and discounted round price, use the lower eligible price. If the contract has only a cap or only a discount, do not introduce the other mechanism. The capitalization denominator is instrument-specific and must be visible in the calculation detail.

\[
\text{Conversion Shares}=\frac{\text{Conversion Balance}}{\text{Conversion Price}}
\]

### Post-money SAFE ownership

For a standard post-money valuation-cap SAFE, a useful headline estimate before dilution from the priced financing is:

\[
\text{Implied SAFE Ownership}\approx\frac{\text{Purchase Amount}}{\text{Post-money Valuation Cap}}
\]

For example, $500,000 invested on a $5,000,000 post-money cap implies approximately 10% before dilution by the subsequent priced round. This shortcut is not a complete post-financing cap table: the priced round, new or increased option pool, and contract-specific capitalization definition still affect final ownership.

### Pre-money SAFE ownership

A pre-money SAFE does not provide the same fixed ownership estimate. Other pre-money SAFEs can dilute one another, and the capitalization definition and option-pool treatment can change the share count. The model therefore needs the full set of outstanding pre-money instruments and the applicable contract definition; a single-investment amount divided by a cap is not a reliable final ownership answer.

## Illustrative examples

### Example A — post-money SAFE

An investor purchases a post-money valuation-cap SAFE for $500,000 with a $5,000,000 post-money cap. The headline ownership estimate is 10% before the priced round. If a later Series A issues new shares, that 10% is diluted by the new-money investors and any option-pool increase treated as part of that financing. The SAFE's cap is post all SAFE money covered by its definition, but is not post the Series A money.

### Example B — convertible note with interest, cap, and discount

Assume a $500,000 note, 8% simple annual interest, 18 months outstanding, a $8,000,000 valuation cap, a 20% discount, a $20,000,000 priced-round pre-money valuation, and 10,000,000 shares in the relevant pre-financing capitalization.

- Accrued interest: $60,000.
- Conversion balance: $560,000.
- Illustrative round price: $2.00 per share.
- Discount price: $1.60 per share.
- Cap price: $0.80 per share.
- If the note says to use the lower of the cap and discount prices, the conversion price is $0.80 and the note converts into 700,000 shares.

This is deliberately simplified. Actual note documents may define the capitalization denominator differently, include or exclude accrued interest, use a different day-count convention, or provide different treatment for a down round, maturity, or change of control.

## Pre-money versus post-money: what the comparison must show

The side-by-side view should make the following differences explicit:

- **Ownership certainty:** a post-money cap SAFE makes the amount of ownership sold more transparent at signing; a pre-money SAFE's eventual ownership depends more heavily on the total amount and terms of other pre-money SAFEs.
- **Other convertibles:** the YC post-money SAFE capitalization includes other SAFEs, convertible notes, and similar convertibles; the original pre-money SAFE definition excludes them from that denominator.
- **Option pool:** the original pre-money SAFE includes the financing-related option-pool increase in its capitalization definition; the standard post-money SAFE excludes the new or increased pool adopted in the priced financing, while including the pre-existing pool and specified options.
- **Next-round dilution:** post-money SAFE ownership is not post-Series A ownership. The new priced-round shares and applicable pool increase dilute the SAFE holder.
- **Round valuation below the cap:** a cap is a maximum conversion valuation, not a minimum. Where the financing price gives the holder more shares under the executed form, the financing price may be used instead of the cap price.

These are not generic defaults for every SAFE. The exact executed version controls.

## Important edge cases

- **Multiple instruments:** model each SAFE and note separately, including issue date, cap, discount, MFN, interest, and side-letter rights. Do not aggregate instruments with different terms into one blended row.
- **MFN clauses:** identify the later instruments that can trigger the clause, the comparison date, and whether the holder may adopt the whole later form or only specified terms. Do not assume MFN means cherry-picking.
- **Qualified-financing threshold:** distinguish a financing that meets the contractual minimum from a financing that does not. A SAFE or note may not convert on every equity issuance.
- **Maturity without a financing:** show principal and interest due, extension options, holder/company election rights, and any contractual conversion fallback. Never assume automatic conversion at maturity.
- **Liquidity event / acquisition:** model the agreement's cash-out, as-converted, or other election mechanics, plus creditor priority and any debt repayment before equity distributions.
- **Dissolution / insolvency:** distinguish contractual payment rights from recoverable proceeds. A SAFE is generally junior to creditors and outstanding debt under standard YC terms; actual outcomes depend on the agreement and applicable law.
- **Down round:** show the round-price outcome and the cap/discount outcome independently; do not apply anti-dilution protection unless the instrument actually contains it.
- **Option-pool top-up:** identify whether the pool increase is pre-money or post-money and who bears the dilution under the financing documents.
- **Rounding and fractional shares:** retain full precision through intermediate calculations; apply share-rounding rules only at the final issuance step and disclose the rule used.
- **Currency:** calculate in the instrument's denomination. If displaying a reporting currency, show the FX rate, source, and timestamp separately; do not silently mix currencies.
- **Amendments and waivers:** use the latest signed amendment and record which investors consented. An unsigned draft must not overwrite executed terms.

## Outputs

A model run should return:

- Conversion price by method (round, discount, and cap), with the selected contractual method identified.
- Accrued interest and conversion balance for each note.
- Conversion shares by instrument and by investor.
- Pre-money and post-money ownership for founders, existing holders, convertibles, new investors, and the option pool.
- A side-by-side pre-money SAFE versus post-money SAFE scenario, with assumptions and dilution bridge.
- Sensitivity tables across financing valuation, new-money size, cap, discount, and interest rate.
- Warnings for missing capitalization definitions, conflicting terms, unmodeled side letters, maturity exposure, or unsupported jurisdictional assumptions.
- A calculation trace containing input values, formula version, precision/rounding policy, timestamps, and a reproducible run identifier.

## Controls and limitations

This model provides financial scenario analysis, not legal, tax, accounting, valuation, or investment advice. It does not determine whether an instrument is enforceable, whether a security offering is exempt from registration, or whether a UK advance subscription agreement or convertible loan note qualifies for EIS or SEIS relief. Those questions require jurisdiction-specific professional advice and review of the executed documents.

For UK issuers, do not treat a US-style SAFE, an advance subscription agreement (ASA), and a convertible loan note as interchangeable. HMRC's EIS/SEIS relief depends on statutory qualifying conditions and qualifying share issues; the instrument's label alone does not establish eligibility. For US issuers, securities-offering exemptions and state “blue sky” requirements must be assessed independently.

## References

- [Y Combinator — SAFE documents, forms, and user guide](https://www.ycombinator.com/safe)
- [Y Combinator — Post-money SAFE user guide (PDF)](https://www.ycombinator.com/assets/ycdc/Primer%20for%20post-money%20safe%20v1.1-2af8129e12effd9638eeab383b7309142c8f415e5cdb0bc210d573f779177a1c.pdf)
- [U.S. SEC — What different types of securities are issued to startup investors?](https://www.sec.gov/files/startup-securities-building-blocks.pdf)
- [British Business Bank — What are convertible loan notes?](https://www.british-business-bank.co.uk/business-guidance/guidance-articles/finance/what-are-convertible-loan-notes)
- [HMRC — Apply to use the Enterprise Investment Scheme](https://www.gov.uk/guidance/venture-capital-schemes-apply-for-the-enterprise-investment-scheme)
- [NVCA — Model Legal Documents](https://nvca.org/model-legal-documents/)

Research reviewed: 7 December 2026. External references are educational sources, not incorporated contract terms.
