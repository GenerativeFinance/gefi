# GF-M34 — independently worked cap-table reference cases

**Date:** 2026-12-07  
**Status:** Synthetic numerical reference vectors for design and future testing; these are **not results of the live GeFi Cap Table Manager**  
**Companion:** [GF-M34 source-backed research](cap-table-manager-research.md)  
**Required policy:** name the as-of snapshot, inclusion rules and denominator before calculating a percentage.

## Purpose and conventions

These fixtures are arithmetic or state-transition *oracles*, not evidence that GeFi has implemented every instrument or securities-law requirement. The currently implemented Python GF-M34 core is a bounded **single common-share class** with whole-share events; examples involving preferred rights or contract-derived SAFE conversions are proposed future acceptance vectors, **not claims about current capabilities**.

Unless otherwise specified: dates are same-day and correctly ordered, share units are whole shares, cash is USD with exact cents, ownership fractions are calculated exactly, outstanding means issued and not held as treasury, options have no present votes and an unallocated pool has no holder, and there is no tax, FX, fee, secondary transfer, undisclosed security or hidden convertible. A displayed four-decimal percent is informative; the exact rational fraction is authoritative for every arithmetic check. Treat unresolved contractual terms as blocking.

Each case has **input, expected result, invariant, and implementation boundary**. Scope-specific rules such as post-money SAFE company capitalization are *not* interchangeable with the simplified fully diluted policies below.

## CT-01 — outstanding versus known fully diluted

**Input:** Founder owns 8,000,000 common; Investor owns 2,000,000 common; Employee has 500,000 granted unexercised option units; unallocated plan reserve has 500,000 shares; no convertibles.

**Expect:**

| Position | Outstanding shares | Outstanding ownership | Included known-FD units | Known-FD ownership |
|---|---:|---:|---:|---:|
| Founder | 8,000,000 | 80% | 8,000,000 | 72.727272…% (8/11) |
| Investor | 2,000,000 | 20% | 2,000,000 | 18.181818…% (2/11) |
| Employee option | 0 | Not outstanding | 500,000 | 4.545454…% (1/22) |
| Unallocated pool | 0 | Not a holder | 500,000 | 4.545454…% (1/22) |
| **Total** | **10,000,000** | **100%** | **11,000,000** | **100%** |

**Invariants:** outstanding 10m; known FD 11m; no double-counted reserve underlying a granted award; outstanding and FD fractions sum separately to 1. **Boundary:** calling 11m “complete FD” is allowed only once all relevant instruments are fully resolved and this exact inclusion policy is approved.

## CT-02 — plain priced financing, without pool top-up

**Input:** Founder 8m common, Existing investor 2m common; no pool/convertibles. Financing pre-money valuation $40m; primary cash investment $10m; all at same share price.

$$
P_{\mathrm{new}}=\frac{\$40m}{10m}=\$4/\text{share},\quad
N=\frac{\$10m}{\$4}=2.5m,\quad
V_{\mathrm{post}}=\$50m.
$$

**Expected post-closing table:**

| Holder | Shares | Post-closing ownership | Change from pre-round |
|---|---:|---:|---:|
| Founder | 8,000,000 | 64% | −16 percentage points |
| Existing investor | 2,000,000 | 16% | −4 percentage points |
| New investor | 2,500,000 | 20% | +20 percentage points |
| **Total** | **12,500,000** | **100%** | 0 |

**Invariants:** $10m primary cash recorded once; 2.5m newly issued shares; no prior holdings disappear; holder ownership plus unallocated equals 1.

## CT-03 — pre-money versus post-money pool

**Input:** 2,520,000 total existing common/FD shares: Founder 2,016,000; Seed investor 504,000. No prior unallocated pool, options or convertible securities. Pre-money value $25,200,000; new primary cash $6,300,000; target **unallocated** pool **10% of post-round fully diluted shares**, with no subsequent plan grants.

Let $S=2,520,000$, $r=I/V=1/4$, $p=1/10$.

**Policy A — pre-money top-up affects round pricing:**

$$
X_A=\frac{p(1+r)S}{1-p(1+r)}
=\frac{(1/10)(5/4)\cdot 2{,}520{,}000}{1-(1/10)(5/4)}
=360{,}000.
$$

Round pricing shares = 2,520,000 + 360,000 = 2,880,000. Price = $25.2m/2.88m = **$8.75**. New issue = $6.3m/$8.75 = **720,000**. Post-round FD = **3,600,000**.

**Policy B — post-money top-up happens after new investor share issuance:**

$$
X_B=\frac{p(1+r)S}{1-p}
=\frac{(1/10)(5/4)\cdot 2{,}520{,}000}{9/10}
=350{,}000.
$$

Round pricing shares = 2,520,000. Price = **$10.00**. New issue = **630,000**. Post-round FD = **3,500,000**.

| Stakeholder | Before | Pre-money pool shares / post % | Post-money pool shares / post % |
|---|---:|---:|---:|
| Founder | 2,016,000 | 2,016,000 / **56.0%** | 2,016,000 / **57.6%** |
| Seed | 504,000 | 504,000 / **14.0%** | 504,000 / **14.4%** |
| New unallocated pool | 0 | 360,000 / **10.0%** | 350,000 / **10.0%** |
| New investor | 0 | 720,000 / **20.0%** | 630,000 / **18.0%** |
| **Total FD** | **2,520,000** | **3,600,000 / 100%** | **3,500,000 / 100%** |

**Invariants:** each table sums exactly to 100%; new cash $6.3m in both scenarios; changing timing changes investor pricing and founder dilution; previewing either must not modify approved opening holdings. **Boundary:** this is one precisely declared pool-target convention, not a general term-sheet rule; existing pools, grants, multiple closings and SAFE contractual capitalizations require a coupled solve. The current GF-M34 Python round event accepts an **explicit number of new pool shares**, not a target percentage. Solving the target is a proposed adapter enhancement.

## CT-04 — illustrative cap-binding post-money SAFE stack

**Input:** Existing company capitalization of 9,000,000 shares under the *contract-defined* SAFE pre-financing definition, with no options/pool and all contracts eligible. Two independently signed **YC-style post-money-cap SAFEs**, each for $250,000, each at a $5,000,000 post-money valuation cap. Assume cap pricing binds, no price-based round conversion benefit, no MFN, and the particular contractual company-capitalization terms produce a combined **pre-new-money** implied SAFE fraction of 10%.

Each purchase / post-money cap = $250k/$5m = **5%** of this illustrative pre-new-money capitalization. Existing shareholders' remaining fraction = 90%, so hypothetical company capitalization after the conversions and **before** priced new money = 9m / 0.90 = 10m shares.

| Position | Pro-forma units | Pro-forma fraction |
|---|---:|---:|
| Existing common | 9,000,000 | 90% |
| SAFE A (if converted) | 500,000 | 5% |
| SAFE B (if converted) | 500,000 | 5% |
| **Total** | **10,000,000** | **100%** |

**Invariants:** 10% implied dilution comes from the two contracts together, without double-counting; no cash enters on conversion itself (the $500k cash entered when SAFEs were funded); before formal conversion both SAFEs remain contracts, **not currently issued shares**. A subsequent priced issuance and any negotiated pool expansion may dilute the post-money SAFE investors. **Boundary:** if conversion conditions differ, or a lower new-money price produces a different conversion, recalculate using the **actual executed YC agreement**; do not adopt the headline fraction blindly. This is not supported as a full automatic conversion by the current core.

**Primary-source comparator:** [YC SAFE forms / user guide](https://www.ycombinator.com/safe) and [YC calculator](https://www.ycombinator.com/safe/calculator). Their exact company-capitalization policy has priority over this simplified hypothetical.

## CT-05 — cap versus discount, when *both* are contracted

**Input:** Contract authorizes the lower of a conversion price from a **$20,000,000 pre-money cap applied to exactly 10,000,000 eligible pricing shares** and a **20% discount** to a new cash investor's share price of $3.00. Conversion amount $1,000,000.

$$
P_{\mathrm{cap}}=\$20m/10m=\$2,\qquad
P_{\mathrm{discount}}=\$3(1-0.20)=\$2.40.
$$

Cap binds at **$2/share**; convert $1m/$2 into **500,000** shares. Conversion is not an additional $1m of new round primary cash.

**Invariants:** exactly 500k shares; cap is correctly chosen; no money is double-booked. **Boundary:** actual pre-/post-money SAFE forms and note contracts differ in inclusion/priority and discounts may be absent. This *toy* rule is not an assertion that every SAFE permits both treatments.

## CT-06 — convertible note with simple interest

**Input:** Principal $500,000; simple annual contractual rate 8%; exactly two years of interest accrual per agreed basis; no fees, defaults or payments; conversion triggered; approved conversion price $2.90/share; class/rights authorized.

$$
A=\$500{,}000(1+0.08\cdot 2)=\$580{,}000,\qquad
N=\$580{,}000/\$2.90=200{,}000.
$$

**Expected:** principal $500k, accrued interest $80k, conversion obligation $580k, shares **200,000**, remaining converted obligation **$0**, *new cash from conversion* **$0**. If note is still an unresolved instrument or relevant rights/terms cannot be confirmed, settlement is unavailable. **Boundary:** day counts, compounding, trigger and conversion security type depend on the actual note.

## CT-07 — option grant → vest → exercise

**Input:** Founder 900,000 outstanding common; 100,000 **unallocated** plan reserve; no granted awards; strike $1.50 per share. Grant 100,000 option units to Employee from that pool; later vest all, then validly exercise all 100,000 for cash.

| Step | Founder common | Employee common | Employee unexercised award | Unallocated pool | Known FD |
|---|---:|---:|---:|---:|---:|
| Opening | 900,000 | 0 | 0 | 100,000 | 1,000,000 |
| Grant | 900,000 | 0 | 100,000 | 0 | 1,000,000 |
| Vest | 900,000 | 0 | 100,000 | 0 | 1,000,000 |
| Exercise | 900,000 | 100,000 | 0 | 0 | 1,000,000 |

Exercise cash = 100,000×$1.50 = **$150,000**. Outstanding becomes 1m only on exercise. Founder outstanding ownership goes from 100% before exercise (ignoring reserved awards for outstanding view) to 90% after exercise; fully diluted founder share remains 90% across all steps.

**Invariants:** grant and vest do not mint outstanding shares, exercise shifts awards into issued equity exactly once, cash is booked once, FD remains 1m for this policy. **Negative check:** exercise before vesting must fail.

## CT-08 — two option cancellation policies

**Input:** 1,000,000 issued common, Employee holds 100,000 unexercised units and unallocated pool is 0: opening known FD = **1,100,000**. Cancel 50,000 of Employee's **unvested** options.

| Policy | Remaining Employee awards | Unallocated pool | Issued common | Known FD |
|---|---:|---:|---:|---:|
| Return cancelled units to pool | 50,000 | 50,000 | 1,000,000 | 1,100,000 |
| Expire permanently, no return | 50,000 | 0 | 1,000,000 | 1,050,000 |

**Invariants:** returning to pool conserves the original FD denominator, not returning removes 50k potential shares; no event creates issued shares or cash. Check invalid cancellation if requested vested/unvested distribution is inconsistent. **Boundary:** real plan rules determine whether forfeited units return and what happens to vested options.

## CT-09 — zero-sum secondary transfer

**Input:** Holder A 800,000 common; Holder B 200,000 common; transfer 100,000 existing shares from A to B.

**Expected:** A 700,000, B 300,000; issued/outstanding total remains **1,000,000**, no change in FD, ownership A70% B30%; no company primary issuance cash. Transfer 900,000 from an A balance of 800,000 must fail **INSUFFICIENT_SHARES**. **Boundary:** shareholder agreement restrictions, transfer taxes and registration formalities are external legal requirements.

## CT-10 — 2-for-1 split with strike adjustment

**Input:** Founder 900,000 common; Investor 100,000 common; Employee 100,000 option units at $4.00 strike; no unallocated pool, no other classes.

**Expected:** after 2-for-1 split: Founder 1,800,000; Investor 200,000; Employee options 200,000 at **$2.00 strike**; known FD from 1,100,000 to **2,200,000**. Investor and founder fractions unchanged, option aggregate exercise consideration $400,000 before and after. **Negative:** a 1-for-2 reverse split involving an **odd number of shares** should be rejected by a whole-share-only engine without a specified fractional share settlement.

**Invariants:** exact class/balance and economic equivalence, zero unaccounted residual.

## CT-11 — simplified 1× nonparticipating preferred liquidation

**Input:** Single senior, nonparticipating class, **$2m** 1× preference, has **20%** as-converted ownership; common 80%; proceeds $E$ are already net of higher-priority obligations and fees. No dividend, participation or other preference classes.

$$
P_{\mathrm{pref}}(E)=\max\{\min(E,\$2m),\;0.20E\},\qquad
P_{\mathrm{common}}(E)=E-P_{\mathrm{pref}}(E).
$$

| Net equity exit | Preferred | Common | Rationale |
|---|---:|---:|---|
| $1,000,000 | $1,000,000 | $0 | Preference exhausted proceeds |
| $5,000,000 | $2,000,000 | $3,000,000 | 1× preference exceeds conversion value ($1m) |
| $10,000,000 | $2,000,000 | $8,000,000 | Indifferent at switch point |
| $20,000,000 | $4,000,000 | $16,000,000 | 20% conversion exceeds 1× |

**Invariants:** preferred+common = proceeds at each point; never negative or in excess of available cash. **Boundary:** not currently supported by single-common-class GF-M34 engine; actual stacked preferred rights belong with GF-M35 waterfall and executed documents.

## CT-12 — converted claim retired; no fictitious cash inflow

**Input:** CT-06 note conversion had previously funded $500k principal, later accrued $80k, and issues 200,000 shares upon authorized settlement. The preexisting note is recorded in unresolved/claims separately from issued common.

**Expected state transition:** confirm accepted settlement with exact instrument ID, remove/retire the $580k note obligation once, add **200,000 issued shares** exactly once under the authorized class, and set **new cash raised at conversion = $0**. Any issuance adapter that books $580k as “new financing cash” must also expose and neutralize that *notional* in treasury/reporting. Replaying same approved settlement is idempotent (or explicitly blocked without any second effect, if approval policy cannot prove identity). A second conversion with changed terms is rejected.

**Boundary:** existing GF-M34 retirement handoff states that its mapping emits a slice-1 round whose cash counter is notional; the integration layer must not report that counter as real cash.

## CT-13 — unresolved terms and undefined denominator

**Inputs and expected fail-closed results:**

1. Issued 10m common; one unresolved SAFE with **missing executed valuation cap and conversion term**. Known supported common denominator 10m may be shown, but complete FD **unavailable_unresolved_instruments**; priced round should not fabricate conversion rights.
2. All holdings, reserves and awards zero. Denominator 0 → every percentage **null with unavailable_zero_denominator**, not 0%, NaN or infinity.
3. Exact duplicate event ID+payload replayed → no second delta; same ID with conflicting shares → **EVENT_ID_CONFLICT**.
4. Preview with ledger version 4 then another approved commit advances ledger to 5. Trying to commit the stale preview as version 4 → **LEDGER_VERSION_CONFLICT** (or equivalently explicit stale-state rejection). A deliberately altered preview digest → **PREVIEW_DIGEST_MISMATCH**.

**Invariants:** the approved register remains unchanged on every failed request. **Boundary:** actual authenticated approver checks and transactional persistence are not provided by the partial Python research calculation.

## CT-14 — investor pro rata in a new round

**Input:** 10m existing shares, Insider 1m (10%) and Everyone else 9m. Pre-money $40m, total new primary investment $10m, $4/share, 2.5m shares issued; Insider contributes **$1m** of the new money and gets **250,000** new shares, external new investors contribute $9m for 2,250,000 shares. No pool/conversions.

| Position | Pre shares | New shares | Post shares | Post fraction |
|---|---:|---:|---:|---:|
| Insider | 1,000,000 | 250,000 | 1,250,000 | **10%** |
| Everyone else existing | 9,000,000 | 0 | 9,000,000 | **72%** |
| External new | 0 | 2,250,000 | 2,250,000 | **18%** |
| **Total** | **10,000,000** | **2,500,000** | **12,500,000** | **100%** |

**Invariants:** insider ownership exactly maintained under this simple pro-rata example; investment cash $1m + $9m = $10m; no overlapping issuance. **Boundary:** contractual pro-rata rights, oversubscription and top-ups are not established by the initial stake alone; model the approved allocation.

## CT-15 — fractional issuance must not silently round

**Input:** 1,000,000 eligible shares, pre-money valuation **$3,000,000**, primary new investment **$1**. Price $3/share → exact entitlement = **1/3 share**.

**Expected:** under the current whole-share policy: reject with **FRACTIONAL_SHARE_OR_STRIKE_UNSUPPORTED** (or documented equivalent) and record no new shares or proceeds. If future securities permit fractional units, explicitly negotiate precision and cash-in-lieu rules in a separate model version; do not round to 0 or 1 common share without agreement.

## CT-16 — access, approval and concurrency (workflow checks)

**Input:** Company data under Tenant A / Project X, cap table ledger at revision 7, signed supporting board approval for a specific issue, first reader has read-only investor role, second writer has finance-operator role requiring a separate authorized approver. A read-only client tries to apply proposed event; another tenant tries to export holdings; a permitted writer submits a digest-bound version-7 approval after an authorized third party has already committed revision 8.

**Expected:** first write is refused; cross-tenant export returns no holder data; stale commit is refused without partial effect; accepted approval uses verified identity and audit record; sensitive export/read access is recorded according to configured policy. A scenario can always be discarded without touching live ledger. These are **future integration/security tests**, not passing tests of the existing Python-only GF-M34 module.

---

## Consolidated fixture expectation matrix

| Case | Tier | Primary assertion | Current GF-M34 core support? |
|---|---|---|---|
| CT-01 | Denominator | Exact sum of holder + explicit pool fractions | Partial — known common/options/pool |
| CT-02 | Financing | Price, share count and dilution | Yes for explicit shares and whole-share eligible round |
| CT-03 | Pool target | Solve timing-dependent target | Partial — core accepts declared pool top-up **shares**, not target percentage |
| CT-04 | SAFE | Post-money cap-binding share allocation | No — term-specific conversion separate |
| CT-05 | SAFE/Note | Cap versus discount and cash classification | No — conversion policy required |
| CT-06 | Note | Principal+interest settlement | No — term-specific computation required |
| CT-07 | Options | Grant, vest, exercise, FD conservation | Yes for supported whole-share policy |
| CT-08 | Options | Return-to-pool versus expiry | Yes for declared whole-share cancellation |
| CT-09 | Transfer | No issuance and no total-change | Yes for supported common transfers |
| CT-10 | Split | Shares/strike scale exactly | Yes, if no fractional units/strike |
| CT-11 | Waterfall | Preference breakpoint, proceeds conservation | No — class rights belong to GF-M35 |
| CT-12 | Treasury | Conversion notional not new cash | Partial — retirement/mapping, finance-level bridge needed |
| CT-13 | Control | Fail-closed unresolved terms, zero denominator, stale state | Partial — computational errors and optimistic ledger check; no authenticated storage |
| CT-14 | Pro rata | Allocate new issue across several investors | Not as a single documented pro-rata event; implement explicit allocation |
| CT-15 | Precision | No silent fractional issuance | Yes — blocks fractional issuance |
| CT-16 | Governance | Verified access, identity and transactional approval | No — requires service/platform integration |

## Reproduction instructions

1. Obtain an approved policy and complete contract/ledger definition for each scenario. Do not reuse a denominator from another case or contract form.
2. Use exact rational arithmetic for share and price computations. Treat cents and any documented fractional share increments as separate exact units. Compute output fractions before formatting.
3. For supported single-common-class events, map the case into immutable input events accepted by the existing Python GF-M34 functions; independently derive expected totals without calling the same Python producer. Do not force expected results by assuming unsupported preferred/convertible terms.
4. Check event-by-event residuals, nonnegative balances, immutable inputs, approvals/digests and trace IDs. Reference cases containing deliberate rejections must not change the ledger.
5. Only after independent oracle comparison and registered GF-M34 experiment evidence can a production capability be considered for project activation. Neither this document nor the examples claim a successful complete-workload experiment, live run, mathematical proof, securities compliance or legal ownership certification.

**Authoritative research and contract sources:** [GF-M34 research references](cap-table-manager-research.md#8-evidence-and-primary-source-register), especially YC SAFE forms, NVCA model documents, Delaware statute, and executed company instruments. The research source register documents the 2026-12-07 effective-date caveats.
