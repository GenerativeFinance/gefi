# GF-M30 offering arithmetic

`ipo` version `ipo-1.0.0` strictly validates the runtime schema in ipo.py. Canonical int64 money, whole shares, positive integer minor-unit prices; conversion and split ratios are positive integers up to10^6 each. Up to100 identified securities explicitly declare approved conversion to common; unresolved rights or fractional post-split shares fail. Offering and lock-up expiry are ISO actual dates, expiry within3660 days. All offer/share inputs are post-split; conversion is applied before the split. No preferences survive the explicitly approved common conversion.

Primary and extra-primary shares are newly issued. Secondary and extra-secondary shares transfer existing shares and cannot exceed converted existing shares. Over-allotment inputs mean actually exercised quantities under the explicit new-primary/existing-secondary policy; borrowed shares/stabilization are unsupported. One to20 strictly increasing positive price points; no inferred market prices. Gross primary/secondary proceeds, separately half-even-posted ppm underwriting, fixed issuer/seller fees, net proceeds and issuer cash are distinct. Negative issuer cash or seller net proceeds produce fee-funding blocks and exact gaps. Primary issuance alone changes total shares; seller proceeds never enter issuer cash. Share and proceeds residuals must be zero. Lock-up expiry permits sales, it does not predict sales.

Hand reference: common60 plus20 preferred×2 converts to100. Primary20+extra3, secondary10+extra2 produces123 outstanding,35 offered,88 retained. Price10: primary230 less16 underwriting and5 fixed =209 issuer; secondary120 less8 underwriting and2 fixed =110 seller. Price20:460−32−5=423 issuer,240−17−2=221 seller. Independent primary-only/secondary-only cases,2:1 split invariance, unresolved conversion, overselling and fee shortfalls are collected. Combined suite110 methods; monetary and conservation tolerance0.

Remaining: actual conversion approvals/provenance adapters, multi-holder sales/lockups, borrowed greenshoe mechanics, pro forma financial statements, comparable-data dispersion and registered GF-M30 experiment; shared #81/#73/#67/API/UI/access logging. GF-M30 not_run, proof unsupported. Indicative arithmetic is not actual offering pricing.

## ipo-holder-ledger-1.0.0 (#143)

`gefi_quant.ipo_holder_ledger.ipo_holder_ledger`. ipo-1.0.0 reports existing shareholders as one block and leaves multi-holder lock-ups out of scope. This separate producer allocates the same securities, secondary shares and lock-up releases to named holders.

- Every unit of every security belongs to exactly one holder, and holder sales equal the offering's secondary and extra secondary shares. Otherwise the call is refused.
- A holder whose own units convert to a fraction of a share is refused. Cash in lieu is not assumed.
- Dated lock-up tranches cannot exceed the holder's retained shares or run past the offering's lock-up expiry. An expiry is a permission, not a predicted sale.
- Per-holder underwriting is exact. The difference from the rounded ipo-1.0.0 total is reported. Fixed seller fees are not split, because no rule is supplied.

The nested offering result is the unchanged ipo-1.0.0 output. No study was run on this version.
