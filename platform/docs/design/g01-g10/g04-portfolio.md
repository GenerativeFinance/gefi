# G04 · Investor paper portfolio

> Design specification for implementation. Source: design canvas "GeFi — Financial models, results and privacy", board `G04`, published 10 Dec 2026 and posted on #94. All records are fictional fixtures (Northwind Analytics (demo) / Paper portfolio PF-01). Held commercial functions appear only as decision panels.

**Issues:** #107 #103 #106 #95 #96 #108 #110 #94

## Journey

1. Open the paper portfolio — `G04-S01`
2. Watch instruments — `G04-S02`
3. Read dated transactions — `G04-S03`
4. Check order history — `G04-S04`
5. Compare with the benchmark — `G04-S05`
6. See what drove the return — `G04-S06`
7. Read risk — `G04-S07`
8. Read insights — `G04-S15`
9. Assign models to sleeves — `G04-S08`
10. Preview drift — `G04-S09`
11. Adjust by hand — `G04-S10`
12. Review and simulate — `G04-S11`
13. Held: bots — `G04-S12`
14. Held: external execution — `G04-S13`
15. Held: subscriptions — `G04-S14`

## Screens

| ID | Route | Kind | Heading | States |
|---|---|---|---|---|
| G04-S01 | `/portfolio` | Reuse + new state | Paper portfolio proposals | 10 |
| G04-S02 | `/portfolio/watchlist (proposed)` | New screen | Watchlist | 10 |
| G04-S03 | `/portfolio/transactions (proposed)` | New screen | Transactions | 8 |
| G04-S04 | `/portfolio/orders (proposed)` | Reuse + new state | Order history | 7 |
| G04-S05 | `/portfolio/performance (proposed)` | Reuse + new state | Performance against the benchmark | 8 |
| G04-S06 | `/portfolio/performance/attribution (proposed)` | New screen | What drove the return | 7 |
| G04-S07 | `/portfolio/risk (proposed)` | New screen | Portfolio risk | 7 |
| G04-S08 | `/portfolio/allocations (proposed)` | Reuse + new state | Model and strategy allocations | 10 |
| G04-S09 | `/portfolio#pf-rebalance` | Reuse + new state | Drift preview | 9 |
| G04-S10 | `/portfolio#pf-rebalance · manual override (proposed step)` | Reuse + new state | Manual override | 7 |
| G04-S11 | `/portfolio#pf-rebalance · review and receipt` | Reuse | Review and simulated order receipt | 6 |
| G04-S12 | `/portfolio/bots (proposed, held)` | Gated decision concept | Bots and automatic rebalancing | 3 |
| G04-S13 | `/portfolio/live (proposed, held)` | Gated decision concept | Live orders, brokerage and cash movement | 3 |
| G04-S14 | `/portfolio/allocations · licence and subscription (proposed, held)` | Gated decision concept | Subscriptions and model licence billing | 3 |
| G04-S15 | `/portfolio/insights (proposed)` | New screen | Insights | 6 |

### G04-S01 · Paper portfolio proposals

- **Route:** `/portfolio`
- **Kind:** Reuse + new state
- **Issues:** #107 #95 #96
- **Lede:** See what the paper portfolio PF-01 holds at frozen prices, then open its watchlist, dated transactions, performance, risk, model allocations or a rebalance preview. Nothing here is a brokerage account and no control sends an order or moves money.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S01.available` | PF-01 available | PF-01 · frozen paper portfolio — All six holdings have a frozen price at Nov 30, 2026 close, so value, weight and drift are calculated for every row and the total is shown. | Preview drift → `G04-S09` |
| `G04-S01.missingprice` | Price missing | NVDA has no price in this snapshot — NVDA has no price at the Nov 30, 2026 close, so its value is unavailable and every weight and drift reads “Not calculated”. Holdings value, total valuation and unrealised gain are withheld until every holding has a price; a missing price is never counted as zero. | Show the priced snapshot |
| `G04-S01.loading` | Price loading | NVDA price is loading — Five holdings are priced and the NVDA price is still loading. Totals, weights and drift are calculated once it arrives; until then nothing is shown as zero. If no price arrives, NVDA changes to “No price in this snapshot”. | Show the priced snapshot |
| `G04-S01.stale` | Price stale | NVDA quote is marked stale — The NVDA quote is marked stale. It is not used, so totals are withheld and no rebalance proposal can be made until a current price is available. | Show the priced snapshot |
| `G04-S01.unsupported` | Unsupported holding | Imported BTC position is not supported — An imported position of 0.25 BTC is listed as unsupported. Crypto is not supported by the paper equity/ETF simulator, and fractional units cannot be rounded to whole shares. Totals and the rebalance proposal are withheld rather than calculated without it. | Show the priced snapshot |
| `G04-S01.cashonly` | Cash only | No holdings in this cash-only example — This example account holds 12,750.00 USD in cash and no holdings. No return history or realised profit is recorded. Rebalancing needs supported holdings and targets. Zero holdings is a real zero; performance reads “Insufficient history”, not 0%. | Return to the PF-01 demo portfolio |
| `G04-S01.noaccount` | No account | No paper account in this example — No balances or orders are shown. Account creation is not connected; ask the project owner for the supported account interface. The watchlist stays usable because it does not need an account. | Open watchlist → `G04-S02` |
| `G04-S01.denied` | Permission denied | Permission denied — Your role in this project cannot read paper account PF-01. No balances are shown or inferred, and no orders are submitted. Transactions, orders, performance and allocations for PF-01 need the same access; none of them is shown here as empty. | Return to the PF-01 demo portfolio |
| `G04-S01.disconnected` | Disconnected | Portfolio service disconnected — The portfolio service did not answer. No balance is shown as if it had just been read, and an earlier snapshot is not presented as current. | Return to the PF-01 demo portfolio |
| `G04-S01.switched` | Different account | This link was saved for a different paper account — The link you followed names a project or paper account other than the one open now: PF-01 in Northwind Analytics (demo). No balances from either account are shown until you choose, so figures from one account are never read under the name of another. | Stay in PF-01 |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Value USD | shares × price, per holding, at the price date | USD · 2 decimals · PF_01 in src/lib/m8/fixtures.ts |
| Holdings value | Σ (shares × price) = 26,352.00 + 17,204.00 + 16,198.00 + 13,414.00 + 11,696.00 + 10,590.00 = 95,454.00 | USD · 2 decimals · portfolioValue() |
| Total valuation | Holdings value + cash = 95,454.00 + 12,750.00 = 108,204.00 | USD · 2 decimals · one valuation, Nov 30, 2026 close |
| Weight | Value ÷ total valuation; cash weight = 12,750.00 ÷ 108,204.00 = 11.78%. The seven weights sum to 100.00% | % · 2 decimals · each rounded on its own |
| Target | Fixture target weight per holding; implied cash target = 1 − Σ targets = 5% | % · whole number · PF_01.holdings[].target |
| Drift (pp) | Weight − target, in percentage points. BND: 10.81 − 20 = −9.19. Sum of the seven drifts = 0.00 | pp · 2 decimals, signed · new column |
| Unrealised vs cost | Σ shares × (price − cost) = 2,043.00 + 1,104.00 + 1,358.00 + 2,175.50 − 208.00 − 282.00 = 6,190.50 | USD · not a period return and not realised profit |
| Price status | Priced · No price in this snapshot · Loading · Marked stale · Unsupported. Only “Priced” produces a value | text · DATA_CONDITIONS in src/lib/m8/paper-rebalance.ts |
| Mode | Paper / research example. Live execution is unavailable | text · no brokerage account is connected |
| Shares and Price USD | Whole shares held in the frozen fixture; price = the frozen close per share at the snapshot. Cash has no share count or price, shown as “—” | shares · integer; USD · 2 decimals · PF_01.holdings[].qty and .price |
| Total drift | Σ \|drift\| over the six holdings and cash = 0.65 + 0.90 + 0.03 + 2.40 + 9.19 + 0.21 + 6.78 = 20.16 before any trade; 0.36 after the full proposal at 10 bps (fees 14.1055) | pp · 2 decimals · same figure as the drift preview |
| Snapshot label | “Nov 30, 2026 close” is the price-date label of the frozen fixture, quoted as the page shows it; every other date on these screens is written d Mon yyyy | text · PRICE_DATE_LABEL in src/lib/m8/paper-rebalance.ts |
| Unavailable · Not calculated · 0.00 | “Unavailable”: an input (a price) is absent, so the figure cannot exist. “Not calculated”: the figure depends on an unavailable total. 0.00: a real, recorded zero. The three are never interchanged | text · applies to every tile and cell |
| Bots · Live orders (held card) | 0 executing bots is a real count of zero; “Unavailable” for live orders means the function does not exist, not that there are none | count · text |
| Journal entries | 9 dated entries (2 funding, 6 buys, 1 income) whose running cash ends at 12,750.00 | count · see Transactions |

#### Keyboard and focus

- Tab order: account example selector, value tiles (not focusable), holdings table region (focusable, labelled “PF-01 holdings and exposure”; arrow keys scroll it), row buttons named “Transactions for VTI” etc., the five entry-card buttons in reading order, then the action buttons. Enter or Space activates any button.
- Changing the account example announces the new state title in a polite status region and keeps focus on the selector.
- Row buttons open the journal filtered to the symbol; focus lands on the journal h1; Back returns focus to the same row button.
- The held card has no button; its reason is plain text read in order.
- Disconnected and Permission denied are announced once as alerts (“Portfolio service disconnected”); focus stays on the account selector so the next key press can choose another example. “Return to the PF-01 demo portfolio” moves focus to the h1.
- At 390 and below the navigation is a disclosure button “Workspace navigation” (aria-expanded). Escape closes it and returns focus to the button; choosing a destination moves focus to that page’s h1.

#### Narrow widths (390 / 320)

- 390: value tiles stack two per row; the holdings table scrolls sideways inside its labelled region with the Holding column first; row buttons are 44 px high.
- 320: tiles stack one per row; entry cards one per row; the two sticky actions “View holdings” and “Review rebalance” stay at the bottom.
- 200% zoom (1440 wide behaves like 720): tiles two per row, entry cards two per row, the table keeps its own scroll region and the Total row stays the last row; no page-level horizontal scroll. Cell text stays at 13 px or larger.

#### Reuse

- /portfolio · page.tsx + PortfolioWorkspace — h1 “Paper portfolio proposals”, section “Holdings, strategies, licenses and bots”, account examples selector, four value tiles, “Holdings and asset exposure” table (Holding, Shares, Price USD, Value USD, Weight, Target) — A Drift column, a per-row link to dated transactions, and entry cards to the watchlist, journal, performance, risk and allocations
- StatePanel account examples (no account, cash only, permission denied, service disconnected) — Copy and the recovery button, relabelled from “Return to PF-01 paper fixture” to “Return to the PF-01 demo portfolio” (plain language) — States also say what happens to the new sections (hidden, not empty)
- Shell mobileActions “View holdings” and “Review rebalance” — Both anchors — No change

#### Notes

■ SOURCE eace4cf7: h1, section headings, table columns, account examples and quoted copy. ◆ MERGED #107 (PR #460): holdings, states and recovery focus. ○ PROPOSED: Drift column (and “Not calculated” drift when a price is missing), row links, the watchlist link on a missing price, entry cards, and state .switched (△ proposed fixture; Original 21 asks to verify project/account identity on return — access recovery is owned by #95). States .cashonly, .noaccount, .denied and .disconnected use the existing page copy; return of focus to the account selector was read back on the hosted preview for #107. Original 13 Investor/holdings, Original 05 Investor/allocation, Original 21 Investor/profile. Signed-in tenant paths and screen-reader output were not validated.

### G04-S02 · Watchlist

- **Route:** `/portfolio/watchlist (proposed)`
- **Kind:** New screen
- **Issues:** #107 #106
- **Lede:** Keep a list of instruments you want to follow, whether or not PF-01 holds them. Prices are the same frozen closes used everywhere else in the paper portfolio; a symbol with no price says so instead of showing 0.00.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S02.list` | List | Six symbols, three with a usable price — NVDA, BND and VXUS have a usable price at the Nov 30, 2026 close. IEF has no price in this snapshot, the SCHD quote is marked stale and BTC is not supported. VXUS has no earlier close, so its change reads “Unavailable — one observation”. | Open transactions → `G04-S03` |
| `G04-S02.empty` | Empty | No symbols saved yet — Your watchlist is empty. Add a symbol, or pick one of the six PF-01 holdings offered as suggestions; nothing is added for you. | Show the example list |
| `G04-S02.saved` | Saved locally | VEA saved in this browser — VEA is now the first row and your list has seven symbols. Its price reads “No price in this snapshot” because the Nov 30, 2026 close has none for it. Nothing was sent anywhere, and no order or alert was created. The entry disappears if this browser’s storage is cleared. | Back to the list |
| `G04-S02.returned` | After reload | Your six symbols are still here — The list was read back from this browser’s storage when the page reloaded: the same six symbols and notes, in the same order. Prices are read again from the snapshot, never from storage, so a saved list cannot carry an old price forward. In another browser or on another device the list starts empty. | Back to the list |
| `G04-S02.unknown` | Not recognised | “VAE” is not in the supported instrument list — Symbol to add: “VAE” is not a supported instrument. Your entry is still in the field so you can correct it. Nothing was added and no look-alike symbol was substituted. | Back to the list |
| `G04-S02.duplicate` | Already saved | NVDA is already on your watchlist — NVDA was saved earlier, so no second row was created. The existing NVDA row is marked “Already saved”. | Back to the list |
| `G04-S02.storage` | Storage blocked | This browser will not keep the list — Browser storage is unavailable (private mode or blocked). Your list works while this tab is open and is not kept after you close it. | Back to the list |
| `G04-S02.noprices` | Prices unavailable | No price snapshot could be read — Symbols and notes still show. Every price cell reads “Unavailable” and every change reads “Not calculated”. Nothing is shown as 0.00. | Back to the list |
| `G04-S02.loading` | Prices loading | Reading prices for six symbols — Your symbols and notes are listed straight away from this browser. Each price cell reads “Loading” until the snapshot is read; none shows 0.00 and none shows an earlier price. If the snapshot cannot be read the cells change to “Unavailable”. | Show the loaded list |
| `G04-S02.removed` | Removed | SCHD removed from your watchlist — Five symbols remain. Removing a symbol changes only this list: it does not sell anything and does not change PF-01. “Undo” puts SCHD back with its note until you leave this page. | Undo (back to six symbols) |

#### Fields

| Field | Detail |
|---|---|
| sym | Symbol to add · Enter a symbol of 1 to 5 letters with no spaces or digits, for example VEA. · VEA · ^[A-Za-z]{1,5}$ |
| note | Why you are watching it (optional, kept with the entry) · Keep the note to 80 characters or fewer, or leave it empty. · Candidate for an international sleeve · ^.{0,80}$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Last price USD | The frozen close for the symbol in the selected snapshot; blank is never zero | USD · 2 decimals · snapshot Nov 30, 2026 close · VXUS, IEF, SCHD rows are △ proposed fixtures |
| Price time | The date and session the price belongs to | date · “close” · from the price record |
| Change since previous month-end close | Last price − price at the previous month-end close, and that difference ÷ the earlier price. NVDA: 141.20 − 133.50 = +7.70; 7.70 ÷ 133.50 = +5.77%. BND: 73.10 − 73.30 = −0.20; −0.20 ÷ 73.30 = −0.27% | USD and % · 2 decimals, signed · needs two priced observations |
| In PF-01 | Shares held in the frozen fixture, or “Not held” | whole shares · PF_01.holdings |
| Status | Priced · Priced, no earlier close · Missing price · Marked stale · Unsupported | text · same vocabulary as the rebalance data conditions |
| Kept | Browser storage on this device; no account record | text · session/owner decision pending |
| Symbols saved and the status counts | Count of rows in the list: 6 = 3 priced (NVDA, BND, VXUS) + 1 missing price (IEF) + 1 marked stale (SCHD) + 1 unsupported (BTC) | count · integer · derived from the Status column |
| Symbol to add | 1 to 5 letters, upper-cased on save, checked against the supported instrument list. Not on the list → “Not recognised”; already saved → “Already saved”; neither adds a row | text · rule ^[A-Za-z]{1,5}$ then a list lookup |
| Note | Optional free text of up to 80 characters stored with the symbol in this browser | text · 0–80 characters |
| Loading · Unavailable · No price in this snapshot | Loading: the snapshot has not been read yet. Unavailable: the snapshot could not be read at all. No price in this snapshot: the snapshot was read and has no price for this symbol. None is shown as 0.00 | text · three distinct cell values |

#### Keyboard and focus

- Tab order: “Find a symbol or name”, “Clear filter”, table region (arrow keys scroll), per-row buttons (“Transactions for NVDA”, “Remove NVDA from watchlist”), Symbol to add, note, “Add symbol to watchlist”, then the two explainer-card buttons.
- Enter in either form field submits. Invalid entry (digits, spaces, more than 5 letters, note over 80 characters): the status line reads “Fix the highlighted fields. Nothing was saved.”, focus moves to the first invalid field, its message is tied to it with aria-describedby, and the typed text is kept.
- Not recognised (“VAE”) and Already saved (NVDA) are announced as alerts. Not recognised keeps focus in the symbol field; Already saved moves focus to the existing NVDA row.
- On success a polite status announces “VEA saved in this browser. Nothing was sent.” and focus moves to the new row’s symbol cell.
- Remove: after removal a polite status reads “SCHD removed. Undo available.”, focus moves to the Undo button; if Undo is not used focus continues to the next row, or to the add field when the list is empty.
- Search: the count is announced politely (“2 of 6 symbols”). Escape in the search field clears it and keeps focus there. When nothing matches, “Clear filter” is the next Tab stop.
- “Transactions” opens the journal with focus on its h1; Back returns focus to the same row button. There is no dialog or drawer on this screen.

#### Narrow widths (390 / 320)

- 390: each row becomes a labelled block (symbol and name first, then price, time, change, status); the add form is one column; buttons 44 px.
- 320: the status text wraps under the symbol; nothing is truncated to an ellipsis because the status carries the meaning; Remove and Transactions buttons sit side by side at 44 px height and wrap to two rows if the symbol name is long.
- 200% zoom: the table scrolls inside its labelled region with Symbol first; the add form becomes one column and stays directly under the table; the four explainer cards go one per row.

#### Reuse

- src/lib/m8/paper-rebalance.ts · DATA_CONDITIONS and holdingsFor() — The vocabulary “price unavailable”, “price loading”, “quote marked stale”, “unsupported asset” and the BTC reason text — Applies the same states to instruments that are not held
- /portfolio “Holdings and asset exposure” — Symbol · name pairing and frozen price date label — A list that is independent of holdings, with add and remove
- /marketplace (model discovery) — Nothing redrawn — An explicit boundary: model bookmarks stay there

#### Notes

○ PROPOSED screen. △ PROPOSED FIXTURE: VXUS, IEF and SCHD rows and their prices; the NVDA and BND 31 Oct closes come from the proposed month-end price history on the performance screen. ■ SOURCE eace4cf7: BTC unsupported reason and the stale / missing vocabulary. Original 33 Investor/watchlist (symbol list, quote and change, Add Symbol). Original 14 Investor/insights (Set Alert) is held. Persistence boundary designed here: this browser only (states .saved, .returned, .storage); per-person or per-project storage is a meta.decisions item, and a stored list would be an implementation child linked to #107 (model bookmarks: #106). Browser storage behaviour is designed, not yet tested. PROTOTYPE LIMITS (not product behaviour): a row carries one action, so “Remove” and “Undo” are state tabs (.removed) rather than row buttons; the form applies only the 1–5 letter rule, so the supported-instrument lookup and the duplicate check are shown as states .unknown and .duplicate, not as live outcomes. The form stays visible in every state, including .empty.

### G04-S03 · Transactions

- **Route:** `/portfolio/transactions (proposed)`
- **Kind:** New screen
- **Issues:** #107 #96
- **Lede:** Every dated entry that changed PF-01: paper funding entries, buys, sells and income, each with an ID, a date and its effect on cash. The running cash balance ends at the cash figure shown on the portfolio.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S03.fixture` | Dated journal | Nine dated entries reconcile to PF-01 — Funding 102,000.00, buys 89,263.50, income 13.50 and fees 0.00 give closing cash 12,750.00, and the journal positions equal the six PF-01 holdings. A buy exchanges cash for shares; it is not profit. | Open performance → `G04-S05` |
| `G04-S03.nohistory` | No dated history | No dated transactions are available — Net deposits USD 102,000.00 and reported income USD 13.50 are known only as totals: they are not a dated cash-flow history, and realised P&L is not supplied. They are listed as two undated totals. Missing dates do not mean the account had no activity. | Show the dated journal |
| `G04-S03.empty` | Empty ledger | No transactions yet — This paper account has no entries. Cash 0.00 and no holdings are real zeros, not missing data. | Show the dated journal |
| `G04-S03.mismatch` | Does not reconcile | Journal cash and portfolio cash differ — The 15 Oct 2026 income entry is missing, so running cash ends at 12,736.50, 13.50 below the portfolio’s 12,750.00. The gap is listed as “Unexplained difference −13.50” and performance is withheld until it is explained. No balancing entry is added. | See the reconciled journal |
| `G04-S03.filtered` | No match | No transaction matches “TSLA” — No entries match “TSLA”. PF-01 has never held that symbol. The totals above are for all 9 entries, not for this search. | Clear filter |
| `G04-S03.denied` | Permission denied | You cannot read this account’s transactions — Your role in this project cannot read PF-01 transactions. No entries, totals or counts are shown. | Back to the portfolio → `G04-S01` |
| `G04-S03.offline` | Disconnected | The ledger service did not answer — The last read journal is kept on screen with its read time and the label “Not refreshed”. Export stays available for what is on screen and is labelled with the same read time. | Retry |
| `G04-S03.loading` | Loading | Reading the journal for PF-01 — Entries and totals are being read for PF-01, 1 Jul – 30 Nov 2026; no total is shown as 0.00 meanwhile. If the ledger does not answer within the wait, this changes to “The ledger service did not answer”. | Show the loaded journal |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Transaction ID | TXN- plus a four-digit sequence within the paper account; never reused | text · proposed ledger contract |
| Date | Trade date of the entry in the account’s calendar; entries on one date keep their recorded order | date · d Mon yyyy |
| Type | Paper funding entry · Buy · Sell · Income · Fee · Paper withdrawal entry. Funding and withdrawal entries are ledger lines in a paper account; no bank transfer exists | text |
| Cash effect | Funding and income: + amount. Buy: −(quantity × unit price) − fee. Sell: +(quantity × unit price) − fee | USD · 2 decimals, signed with a true minus |
| Running cash | Previous running cash + cash effect; first entry starts from 0.00; last value must equal PF-01 cash 12,750.00 | USD · 2 decimals |
| Fee USD | Fee charged on the entry. 0.00 means a recorded zero; a missing fee is shown as “Not recorded” and blocks reconciliation | USD · 2 decimals |
| Net deposits | Σ funding entries − Σ withdrawal entries = 60,000.00 + 42,000.00 = 102,000.00 | USD · equals PF_01.netDeposits |
| Holdings at cost | Σ buy quantity × unit price for shares still held = 89,263.50 | USD · equals Σ qty × PF_01 cost |
| Realised profit or loss | For a sale: quantity sold × (sale price − average cost) − fees. No sale exists, so it reads “None”, not 0.00 profit | USD · shown only when a sale is recorded |
| Quantity and unit price | Whole shares bought or sold, and the price per share on the trade date. Both are “—” for funding and income entries, which have no shares | shares · integer; USD · 2 decimals · quantity equals PF_01 qty, unit price equals PF_01 cost |
| Buys | Σ quantity × unit price over the six buys = 24,309.00 + 11,904.00 + 16,100.00 + 14,840.00 + 11,238.50 + 10,872.00 = 89,263.50 | USD · 2 decimals · 1 Jul and 1 Sep 2026 |
| Income | Cash distributions received, here one BND entry of 13.50 on 15 Oct 2026. It adds to cash and stays inside the time-weighted return | USD · 2 decimals · equals PF_01.income |
| Journal position | Σ bought − Σ sold per symbol; must equal the PF-01 share count (Match: Yes / No) | shares · integer |
| Unexplained difference | Journal closing cash − portfolio cash, shown only when not 0.00 (example: 12,736.50 − 12,750.00 = −13.50). Blocks performance until explained | USD · 2 decimals, signed |
| No dated history · Empty ledger · Loading | No dated history: totals exist without dates. Empty ledger: the account has recorded nothing (real zeros). Loading: not read yet. Permission denied shows none of these | text · four distinct conditions |

#### Keyboard and focus

- Tab order: “Find by ID, symbol or type”, “Clear filter”, journal region (focusable, labelled “PF-01 transaction journal, oldest first, with running cash”), reconciliation ledger, position check, then the three action buttons.
- Arriving from a holding row or a watchlist row: focus lands on the h1, the context bar names the symbol, and a polite status reads the count for that symbol (“2 of 9 transactions” for BND). Back returns focus to the row button that was used.
- Arrow keys scroll the focused region; the ID column is the row header so each cell is announced with its transaction ID. Negative cash effects are read “minus 24,309.00”.
- Search updates a polite count (“3 of 9 transactions”). Escape in the search field clears it. With no match, “Clear filter” takes the next Tab stop and returns focus to the search field when pressed.
- In “Does not reconcile” the difference line is announced once as an alert and is the first focusable item after the heading. In “Disconnected”, Retry keeps focus on itself and announces “Reading the journal” then the result.
- No dialog or drawer exists on this screen.

#### Narrow widths (390 / 320)

- 390: the journal scrolls sideways inside its region with ID and Date kept as the first two columns; reconciliation lines stack as label over amount.
- 320: each entry may be opened as a block (ID, date, type, then the numbers as label–value pairs).
- 200% zoom: the six summary tiles go two per row; the journal, the reconciliation and the position check each keep their own labelled scroll region; Running cash stays the last column so the closing 12,750.00 is reached by scrolling one region only.

#### Reuse

- /portfolio “Holdings and asset exposure” footnote — The sentence that net deposits and income “are not a dated cash-flow history” becomes the “No dated history” state verbatim — A dated journal with IDs, running cash and reconciliation
- src/lib/m8/fixtures.ts · PF_01 (cash, netDeposits, income, qty, cost) — All five fixture figures, unchanged — Dates and an order of entries that reproduce them exactly
- Shared canvas pattern ScrollableLedger (prior Workspace and Review boards) — Labelled, focusable scroll region with a caption — Running-balance column and a reconciliation ledger beneath

#### Notes

○ PROPOSED screen. △ PROPOSED FIXTURE: dates, IDs and entry order; the amounts are constrained by PF_01 (102,000.00 + 13.50 − 89,263.50 = 12,750.00). ■ SOURCE eace4cf7: the “not a dated cash-flow history” sentence. Original 32 Investor/transactions (the original does contain dated buy, sale and deposit rows; its amounts are not reused). State .nohistory is what /portfolio shows at eace4cf7; .fixture and the other states are ○ proposed. A stored dated ledger is an implementation child linked to #107. PROTOTYPE LIMITS: the reconciliation and position-check ledgers are screen-level and stay visible in .nohistory, .empty, .denied and .loading, where the product hides them (each state’s own text, tiles and table are correct).

### G04-S04 · Order history

- **Route:** `/portfolio/orders (proposed)`
- **Kind:** Reuse + new state
- **Issues:** #107
- **Lede:** Every simulated order from this session, with what was requested and what was filled shown separately. A fill exchanges cash for shares; it is not a profit. No order here was sent to a broker.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S04.history` | History | Five rebalance orders and one BND example — The five rebalance orders all filled at their frozen prices and are on receipt SIM-PF01-4C8A0845. The BND example is one order shown in three outcomes; each starts from the same frozen snapshot and none is applied on top of the rebalance. | Open the receipt → `G04-S11` |
| `G04-S04.empty` | No orders | No simulated orders in this session — No simulated orders yet. Preview a rebalance to create some. | Preview drift → `G04-S09` |
| `G04-S04.pending` | Pending | 136 BND requested · 0 filled · 136 open — Pending · simulated lifecycle example. No fee is charged because fees apply to filled notional only. Cash is unchanged at 12,750.0000; nothing is reserved. | Show partial fill, then cancel |
| `G04-S04.partial` | Partial, then cancelled | 90 of 136 BND filled; 46 cancelled — Only unfilled shares were cancelled. Earlier sample fills and their fees remain; cancelling does not close the position. Filled notional 6,579.0000, fee 6.5790, example cash 6,164.4210. | Back to history |
| `G04-S04.rejected` | Rejected | Order rejected · no fill, no fee — Illustrative rejection: no fill, no fee, no cash movement. This is not an actual service denial or current permission check. Filled reads 0 because nothing filled; fill price reads “—” because there is none. | Back to history |
| `G04-S04.insufficient` | Insufficient cash | 200 BND costs more than the paper cash — Insufficient paper cash: 14,634.6200 USD including 10 bps fees is more than 12,750.0000 USD. No example order or fill was created. No row is added to the history, because no order existed. | Back to history |
| `G04-S04.expired` | Session ended | This history was not kept — Simulated orders are kept for this browser session only. After a reload the list is empty and says why: “Simulated orders from an earlier session were not kept.” | Preview drift → `G04-S09` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Requested | Whole shares the order asked for | shares · integer |
| Filled | Whole shares that filled in the simulation. Partial example: floor(136 × 2 ÷ 3) = 90 | shares · integer · paperOrderExample() |
| Open | Requested − filled − cancelled − rejected, while the order is pending or partly filled | shares · integer |
| Cancelled / rejected | Unfilled shares withdrawn by the user / refused before any fill. 136 − 90 = 46 cancelled | shares · integer |
| Fill price | The frozen fixture price of the symbol at Nov 30, 2026 close. No market impact, spread or market hours are modelled | USD · 2 decimals |
| Filled notional | Filled × fill price. BND partial: 90 × 73.10 = 6,579.0000 | USD · 4 decimals |
| Fee | Filled notional × fee bps ÷ 10,000. 6,579.00 × 10 ÷ 10,000 = 6.5790. Rebalance: 14,105.50 × 10 ÷ 10,000 = 14.1055 | USD · 4 decimals · fee assumption 0–100 bps |
| Ending cash | Starting cash + sells − buys − fees. Rebalance: 5,433.9945. BND partial example: 12,750 − 6,579 − 6.5790 = 6,164.4210 | USD · 4 decimals |
| Reconciliation | Ending cash + ending holdings at frozen prices + fees = starting value 108,204.0000 | USD · exact, integer arithmetic in the lifecycle module |
| Receipt ID | SIM- plus the proposal ID, a stable hash of the snapshot, fee, reserve, price date and orders | text · proposalId() in paper-rebalance.ts |
| Realised investment profit or loss | Not calculated for a fill. Shown only for a recorded sale against average cost (see Transactions) | text |
| Order ID | Rebalance orders: the receipt ID plus the order’s position in the receipt, sells first (-1 to -5). Lifecycle examples: EX-PF01-BND-136- plus the outcome | text · copyable · suffix is a proposed addition |
| Simulation | Which simulated run produced the order: “Rebalance PF01-4C8A0845” or “Separate lifecycle example”. The two never share cash or positions | text |
| Side | Buy or Sell, in whole shares; the paper simulator has no short selling | text |
| Outcome | Pending (nothing filled yet) · Simulated fill (all filled) · Partly filled, remainder cancelled · Rejected (illustrative, nothing filled). “Insufficient cash” creates no order and so has no row | text · PaperLifecycle states |
| Orders in this session | Rebalance orders (5) and lifecycle examples (1, the BND order, listed once per outcome: pending, partly filled then cancelled, rejected). The list therefore has 8 rows for 6 distinct orders in 2 simulations | count · integer |
| Insufficient cash check | Size × price × (1 + fee bps ÷ 10,000) against paper cash. 200 × 73.10 × 1.0010 = 14,634.6200 > 12,750.0000 | USD · 4 decimals |

#### Keyboard and focus

- Tab order: “Find by order ID, symbol or outcome”, “Clear filter”, orders region, per-row “Receipt for SIM-PF01-4C8A0845-4” buttons, totals ledger, lifecycle ledger, action buttons. Enter or Space activates; arrow keys scroll a focused region.
- Order ID is the row header; Requested and Filled are read with their column names on every row.
- Opening a receipt moves focus to the receipt heading (existing behaviour); Back returns to the same row button.
- Outcome is text plus an icon shape, never colour alone.
- Lifecycle example: each change of outcome is announced politely with all three numbers (“136 requested, 90 filled, 46 cancelled”). Rejected and Insufficient cash are announced as alerts; for Insufficient cash focus returns to the size field with the typed value kept.
- Search count is announced politely (“3 of 8 orders”); Escape clears the search. No dialog or drawer exists on this screen.

#### Narrow widths (390 / 320)

- 390: the table scrolls sideways inside its region; Order ID wraps onto two lines; Requested and Filled stay adjacent.
- 320: rows may be opened as blocks: ID, symbol and side, then Requested / Filled / Open / Cancelled as four labelled numbers.
- 200% zoom: the four tiles go two per row; the two ledgers stack under the orders table, each with its own scroll region; the Receipt button stays inside the table region at 44 px and is never clipped.

#### Reuse

- /portfolio “Simulated order receipt SIM-PF01-4C8A0845” (OrdersTable: Holding, Side, Shares, Price, Notional, Fee, Outcome) — The five orders, sells first, with outcome “simulated fill” — A history that lists them beside other simulations and separates Requested from Filled
- /portfolio “Explore a separate paper order lifecycle” (PaperLifecycle) — States pending, partial, filled, rejected, cancelled; example IDs EX-PF01-BND-…; the insufficient-cash and rejection copy — The same examples as rows, explicitly marked as separate from the rebalance
- src/lib/m8/paper-order-lifecycle.ts — Integer arithmetic to four decimals and the reconciliation identity — Nothing changed

#### Notes

■ SOURCE eace4cf7: receipt orders, lifecycle states, IDs and quoted copy. ◆ MERGED #107 (PR #460): receipt SIM-PF01-4C8A0845 with five orders was read back on the hosted preview at 1440, 1024 and 390. The partial-cancel figures (90 filled, fee 6.5790, cash 6,164.4210) are computed from paperOrderExample() in source and were not re-read on the hosted preview. The states .pending, .partial, .rejected and .insufficient use the existing lifecycle copy. ○ PROPOSED: one history list, per-order suffixes -1 to -5, Requested vs Filled columns, four-decimal notional and fee on rebalance rows (the existing receipt shows two decimals), and retention — a retained cross-session ledger is an implementation child linked to #107. Original 19 Investor/order-history, Original 16 Investor/live-trading (explicitly simulated).

### G04-S05 · Performance against the benchmark

- **Route:** `/portfolio/performance (proposed)`
- **Kind:** Reuse + new state
- **Issues:** #107 #103 #108
- **Lede:** How PF-01 changed month by month compared with a stated benchmark, after removing the effect of the two paper funding entries. With only one valuation, every figure reads “Insufficient history”.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S05.history` | Dated history | Five month-end valuations and two dated funding entries — Monthly returns link to +7.01% for PF-01 and +6.34% for BM-01. The September funding entry of 42,000.00 is removed from the return: September’s −1.40% is the loss on 103,286.00, not the jump in value from 61,286.00 to 101,844.50. | See what drove the return → `G04-S06` |
| `G04-S05.insufficient` | Insufficient history | No historical performance series — One frozen valuation is available. Return period, TWR/MWR, benchmark comparison and drawdown are unavailable without dated flows and valuation history. Fills and deposits are not investment profit. | Show dated history |
| `G04-S05.gap` | Month missing a price | NVDA has no 31 Oct 2026 close — NVDA has no 31 Oct 2026 close, so the October month-end value cannot be completed. October and November returns read “Not calculated — NVDA price missing on 31 Oct 2026”, the linked return is withheld, and July to September stay visible. | Back to dated history |
| `G04-S05.nobenchmark` | Benchmark unavailable | Benchmark BM-01 has no value for this period — PF-01 returns still show. Benchmark, Difference and the benchmark series read “Unavailable — benchmark not supplied”. | Back to dated history |
| `G04-S05.unreconciled` | Journal does not reconcile | Performance withheld until the journal reconciles — The journal is missing the 15 Oct 2026 income entry, so its closing cash is 13.50 below the portfolio’s. Returns from October 2026 onward are withheld until the difference is explained. | Open transactions → `G04-S03` |
| `G04-S05.denied` | Permission denied | You cannot read this account’s performance — Your role in this project cannot read PF-01 performance. No figure, chart or period is shown. | Back to the portfolio → `G04-S01` |
| `G04-S05.offline` | Disconnected | Price history did not load — The last loaded series stays on screen with its read time and “Not refreshed”. Periods that need a new read are unavailable until prices load. | Retry |
| `G04-S05.loading` | Loading | Reading month-end prices for 1 Jul – 30 Nov 2026 — Nothing reads 0.00% while the series is being read. If it cannot be read, this changes to “Price history did not load”. | Show dated history |

#### Chart → table

Monthly return, PF-01 and benchmark BM-01 (%, Month, 2026). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Month-end value | Σ shares held × month-end close + cash at month end. 30 Sep: 89,108.00 + 12,736.50 = 101,844.50 | USD · 2 decimals · one valuation per month end |
| Monthly return (time-weighted) | End value ÷ (previous month-end value + funding entries dated the first day of the month) − 1. Sep: 101,844.50 ÷ (61,286.00 + 42,000.00) − 1 = −1.40%. Flows are applied at the start of their day | % · 2 decimals · income stays inside the return |
| Gain | End value − (previous value + funding entries). The five gains 665.00 + 621.00 − 1,441.50 + 4,058.00 + 2,301.50 = 6,204.00 = 108,204.00 − 102,000.00 | USD · 2 decimals |
| Time-weighted return for the period | (1 + r Jul) × (1 + r Aug) × … × (1 + r Nov) − 1 = 1.0111 × 1.0102 × 0.9860 × 1.0398 × 1.0217 − 1 = +7.01% (computed from unrounded monthly returns) | % · 2 decimals · not annualised |
| Benchmark BM-01 | Each month: 0.80 × VTI price return + 0.20 × BND price return, rebalanced to 80/20 at each month end, starting from the 1 Jul prices. Nov: 0.80 × 2.59% + 0.20 × (−0.27%) = +2.02%. Income is excluded | % · 2 decimals · △ proposed benchmark, owner decision pending |
| Excess (pp) | PF-01 monthly return − benchmark monthly return, computed before rounding (Sep: −1.3956 − (−2.5122) = +1.12) | percentage points · 2 decimals, signed |
| Difference for the period | PF-01 linked return − benchmark linked return = 7.01 − 6.34 = +0.67 pp. Geometric equivalent (1.0701 ÷ 1.0634 − 1) = +0.63% is given in the export | pp · 2 decimals |
| Index | 100 at 30 Jun 2026, multiplied by (1 + monthly return) each month | index points · 2 decimals |
| Money-weighted return | The single monthly rate r that solves 60,000 × (1 + r)^5 + 42,000 × (1 + r)^3 = 108,204.00, r = 1.42% a month, compounded over five months = +7.31% | % · 2 decimals · secondary figure |
| Gain on net deposits | 6,204.00 ÷ 102,000.00 = 6.08%. Shown only in the export and labelled “not a time-weighted return” | % · 2 decimals |
| Insufficient history | Fewer month-end valuations than the figure needs (1 for a monthly return, 12 for one-year and annualised figures) | text · never rendered as 0 or NaN |
| As-of time and currency | Every figure is in USD at the stated month-end close; no currency conversion exists in PF-01 | text |
| Value before flow · Funding entry at start | Value before flow = the previous month-end value (0.00 before the first entry). Funding entry at start = paper funding entries dated the first day of the month: 60,000.00 on 1 Jul and 42,000.00 on 1 Sep 2026, 102,000.00 in total | USD · 2 decimals · from the journal (TXN-0001, TXN-0005) |
| Fees in the period | Σ fee on journal entries dated in the period = 0.00, a recorded zero. Returns are after recorded fees | USD · 2 decimals · journal |
| Loading · Insufficient history · Not calculated · Unavailable | Loading: not read yet. Insufficient history: too few valuations for the figure. Not calculated: an input for that month is missing (a price, or the month has not ended). Unavailable: the source (benchmark, one-year window) does not exist. None is shown as 0.00% | text · four distinct values |

#### Keyboard and focus

- Tab order: period buttons (a radio group; arrow keys move, unavailable periods are focusable and announce their reason), chart “Exact values table” toggle, month table region, prices table, period table, actions.
- The chart is not the only carrier: the exact-values toggle is the first control after the chart title and is announced with its expanded state.
- Changing period announces the new headline (“Since 1 Jul 2026: plus 7.01 percent, benchmark plus 6.34 percent”) politely.
- Missing cells are read as “Not calculated”, not skipped; December is read “No month-end valuation yet”.
- “See what drove the return” moves focus to the attribution h1 with November 2026 bound in the context bar; Back returns focus to that button. Retry (Disconnected) keeps focus and announces “Reading month-end prices”, then the result. “Permission denied” and “Performance withheld” are announced as alerts.
- Chart / Exact values table are two toggle buttons (aria-pressed); switching keeps focus on the pressed button and the table region that appears is the next Tab stop. No dialog or drawer exists on this screen.

#### Narrow widths (390 / 320)

- 390: the six tiles stack one per row with the time-weighted return and the benchmark first, so the result is in the first viewport; the chart keeps both series with a text legend above it; the month table scrolls sideways inside its region with Month fixed first.
- 320: the chart is replaced by the exact-values table by default; a button shows the chart.
- 200% zoom: period buttons wrap to two lines; nothing overlaps the chart; the month table, the price table and the two explanation tables each keep their own scroll region with the first column fixed.

#### Reuse

- /portfolio “No historical performance series” card — Its full sentence is the default “Insufficient history” state — Month table, benchmark, chart and period availability once dated observations exist
- /evaluation (model-level results, #103) — Not reused for account performance: evaluation belongs to a model and run — A stated boundary so model metrics are never shown as account returns
- Shared canvas patterns RunwayResultCard and chart-with-exact-table (named in the design brief) — Outcome first, then chart, then table — Two-series comparison with a missing month
- /reports builder (#108) — Source and period controls — Performance export carries period, benchmark and “paper fixture” scope

#### Notes

■ SOURCE eace4cf7: the “No historical performance series” copy and the single valuation. ○ PROPOSED: screen, periods, definitions. △ PROPOSED FIXTURE: month-end prices for Jul–Oct, the benchmark BM-01 and every return computed from them; the 30 Nov column is the real PF-01 fixture. Original 20 Investor/performance, Original 25 Investor/returns, Original 06 Investor/analytics. No original figure is reused. State .insufficient is the existing “No historical performance series” copy; .history and the rest are ○ proposed. A price and benchmark history service is an implementation child linked to #107 (report export: #108; model-level evaluation stays with #103). PROTOTYPE LIMITS: the period selector (radio group) is described in kbd but not interactive; the four explanation and month tables are screen-level and stay visible in .insufficient, .denied and .loading, where the product shows “Insufficient history” or nothing (tiles and chart are state-scoped).

### G04-S06 · What drove the return

- **Route:** `/portfolio/performance/attribution (proposed)`
- **Kind:** New screen
- **Issues:** #107 #103
- **Lede:** For one month, see how much each holding added to or took from the portfolio’s return, and where the difference from the benchmark came from. The parts add up to the totals on the performance screen.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S06.month` | One month | November 2026 adds up exactly — The six holding gains sum to USD 2,301.50, which is the month’s gain on the performance screen. Contributions sum to +2.17 pp and active contributions to +0.15 pp. Displayed values are rounded one by one; the totals are computed before rounding, so a column of rounded cells can differ from its total by 0.01. | Open risk → `G04-S07` |
| `G04-S06.insufficient` | Insufficient history | Attribution needs two dated valuations — With one valuation there is no start and end to compare. Holdings and their current weights are listed; returns and contributions need a start and an end valuation. | See November 2026 |
| `G04-S06.traded` | Month with trades | September 2026 includes purchases on 1 Sep — AAPL, NVDA and GOOGL were bought and 42,000.00 was added on 1 Sep, so start weights are taken after those purchases: start value 103,286.00. Start prices are the 31 Aug close, or the purchase price for holdings bought that day. Any remainder appears as “Timing and trading effect”; for September it is 0.00 because every trade is dated the first day. | Back to November 2026 |
| `G04-S06.missing` | Price missing | NVDA has no 31 Oct 2026 close — NVDA’s return and gain read “Not calculated”. Because the 31 Oct portfolio value is incomplete, start weights and contributions cannot be calculated for any holding. Gains in USD still show for the other five; their total is marked “5 of 6 holdings” and is not the portfolio return. | Back to November 2026 |
| `G04-S06.nobenchmark` | No benchmark | Benchmark weights unavailable — Contribution columns still show. Benchmark weight, Active weight and Active contribution read “Unavailable — benchmark not supplied”. | Back to November 2026 |
| `G04-S06.denied` | Permission denied | You cannot read this account’s return breakdown — No holding, weight, gain or contribution is shown, and no count of holdings either. | Back to the portfolio → `G04-S01` |
| `G04-S06.offline` | Disconnected | Price history did not load — The November 2026 breakdown that was last read stays on screen with its read time and the label “Not refreshed”. Choosing another month is switched off until prices can be read, and says so. | Retry |

#### Chart → table

Contribution to November 2026 gain, by holding (USD, Holding · Nov 2026). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Start weight | Holding value at the start of the month ÷ portfolio value at the start. November: value at the 31 Oct close ÷ 105,902.50. NVDA: 95 × 133.50 = 12,682.50 ÷ 105,902.50 = 11.98% | % · 2 decimals · start-of-period weight |
| Holding return | End price ÷ start price − 1. NVDA: 141.20 ÷ 133.50 − 1 = +5.77%. Price return; income would be added on its pay date | % · 2 decimals |
| Gain USD | Shares × (end price − start price). NVDA: 95 × 7.70 = 731.50 | USD · 2 decimals · exact |
| Contribution (pp) | Start weight × holding return = gain ÷ start portfolio value. NVDA: 731.50 ÷ 105,902.50 = +0.69 pp | pp · 2 decimals, signed |
| Contribution identity | Σ contributions (holdings and cash) = portfolio return when there are no flows or trades in the period: Σ gains ÷ start value = 2,301.50 ÷ 105,902.50 = 2.1732%, shown as 2.17. The rounded cells 0.63 + 0.32 + 0.44 + 0.69 − 0.03 + 0.13 + 0.00 add to 2.18; the Total row uses the unrounded sum | identity · checked in the fixture |
| Benchmark weight | BM-01 weight at the start of the month: VTI 80%, BND 20%, everything else 0% | % · △ proposed benchmark |
| Active weight (pp) | Portfolio weight − benchmark weight. VTI: 24.25 − 80 = −55.75. The column sums to 0.00 | pp · 2 decimals |
| Active contribution (pp) | Active weight × holding return. VTI: −55.75% × 2.59% = −1.45 pp | pp · 2 decimals |
| Active identity | Σ active contributions = portfolio return − benchmark return: −1.45 + 0.32 + 0.44 + 0.69 + 0.02 + 0.13 + 0.00 = +0.15 (unrounded 0.1535 = 2.1732 − 2.0197) | identity · holds because BM-01 holds only VTI and BND |
| Sleeve return | Sleeve gain ÷ sleeve value at 31 Oct. STR-04: 1,667.50 ÷ 55,738.50 = +2.99%. This is the return of the holdings in the sleeve, not the performance of any model | % · 2 decimals |
| Timing and trading effect | Portfolio return − Σ contributions, shown as its own line whenever it is not zero | pp · 2 decimals |
| Largest contributor · Largest detractor | The holding with the highest / lowest contribution in the month: NVDA +0.69 pp (USD +731.50) and BND −0.03 pp (USD −32.00). “Detractor” is shown only when a contribution is below zero | pp and USD · 2 decimals |
| Sleeve value and contribution | Sleeve value 31 Oct = Σ shares × 31 Oct close: STR-04 16,868.00 + 15,736.00 + 12,682.50 + 10,452.00 = 55,738.50; core 25,686.00 + 11,728.00 = 37,414.00; cash 12,750.00; total 105,902.50. Contribution = sleeve gain ÷ 105,902.50: 1.57 + 0.60 + 0.00 = 2.17 | USD and pp · 2 decimals |
| Cash line | Cash weight 12,750.00 ÷ 105,902.50 = 12.04%; return 0.00% is a recorded zero (no interest in the fixture), not a missing value | % · 2 decimals |

#### Keyboard and focus

- Tab order: month selector, view switch (By holding / By sleeve, a radio group: arrow keys move and select), chart toggle buttons “Chart” and “Exact values table” (aria-pressed), table region, sleeve ledger, action buttons.
- Arriving from Performance: focus lands on the h1 and the context bar reads “November 2026 (31 Oct close to 30 Nov close)”. Changing the month announces politely “September 2026: return minus 1.40 percent, timing and trading effect 0.00”. Back returns focus to “See what drove the return”.
- Column headers are sort buttons announcing “sorted descending by contribution”.
- The Total row is announced as a footer row. A cell reading “Not calculated” is read in full; negative values are read “minus 32.00”.
- Sorting keeps focus on the header button. No dialog or drawer exists on this screen; Escape does nothing here.

#### Narrow widths (390 / 320)

- 390: the table scrolls sideways with Holding fixed; the three active columns are grouped behind a “Compare with benchmark” disclosure that is open by default.
- 320: each holding is a block: gain and contribution first, then weights.
- 200% zoom: the six tiles go two per row; the chart labels move under the bars; the exact-values table remains one tap away; the holdings table and the sleeve ledger each scroll inside their own region with the first column fixed.

#### Reuse

- /portfolio “Strategy allocation · advisory sample” (STR-04 references MSFT, AAPL, NVDA and GOOGL) — The sleeve membership — A sleeve-level contribution line, explicitly not model performance
- Performance screen month table (this board) — November start value 105,902.50, gain 2,301.50 and both returns — The breakdown of those totals by holding
- Chart-with-exact-table pattern — Bars plus exact values toggle — Signed bars around zero with cash shown as a true zero

#### Notes

○ PROPOSED screen. △ PROPOSED FIXTURE: 31 Oct prices and BM-01 weights; 30 Nov prices and share counts are the real PF-01 fixture. Original 25 Investor/returns (ranked contributors), Original 02 Investor/AI-models copy (per-model P&L is not reproduced: attributable return is defined on the allocations screen). State .insufficient reflects the single valuation at eace4cf7. Depends on the same price and benchmark history as G04-S05 (implementation child linked to #107). State .traded carries the September 2026 breakdown (start value 103,286.00 after the 1 Sep purchases; gains sum to −1,441.50; active contributions to +1.12 pp). PROTOTYPE LIMITS: the By holding / By sleeve switch, the month selector and sortable headers are described in kbd but not interactive; the sleeve ledger is screen-level and always shows November.

### G04-S07 · Portfolio risk

- **Route:** `/portfolio/risk (proposed)`
- **Kind:** New screen
- **Issues:** #107 #103 #108
- **Lede:** How concentrated PF-01 is, how far it has fallen from a previous high, how much its monthly return has varied, and which holdings account for that variation. Each figure states how many observations it rests on; figures that need more history are withheld.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S07.history` | Five months | Concentration is exact; history-based figures are indicative — Weights and concentration come from the one frozen demo valuation and are exact. Drawdown, volatility, beta and the variance shares rest on five or three monthly observations of demo price history and say so beside each number. | Open model allocations → `G04-S08` |
| `G04-S07.insufficient` | Insufficient history | Only concentration can be shown — Only one valuation exists. Concentration and exposure show. Drawdown, volatility, beta and variance shares each read “Insufficient history — needs dated valuations”. | Show dated history |
| `G04-S07.short` | Fewer than 3 months | Two observations are not enough for variation — With two monthly returns (July and August 2026), volatility, beta and variance shares read “Withheld — needs at least 3 monthly observations”. Drawdown still shows because it needs only two valuations. | Back to five months |
| `G04-S07.missing` | Price missing | NVDA has no price, so weights cannot be completed — NVDA has no price at the Nov 30, 2026 close. All weights read “Not calculated” and concentration is withheld. Nothing is calculated from the other five holdings as if they were the whole portfolio. | See the missing price on the overview → `G04-S01` |
| `G04-S07.flat` | No variation | Cash-only account: variation is a real zero — This example account holds only cash: the weight is 100% cash and monthly volatility is 0.00%. Share of variance reads “Not defined — total variation is zero”, never NaN. | Back to five months |
| `G04-S07.denied` | Permission denied | You cannot read this account’s risk — Your role in this project cannot read PF-01 risk. No figures are shown. | Back to the portfolio → `G04-S01` |
| `G04-S07.offline` | Disconnected | Price history did not load — Weights, asset-class exposure and concentration still show because they come from the one frozen valuation. Drawdown, volatility, beta and the variance shares read “Unavailable — price history not read”; they are not shown as 0.00% and the earlier figures are not kept on screen as if current. | Retry |

#### Chart → table

Share of return variation by holding, at current weights (% of variance, Holding · Sep–Nov 2026, 3 monthly observations). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Maximum drawdown | The largest fall of the return index from an earlier high: min over months of (index ÷ highest earlier index − 1). 100.72 ÷ 102.14 − 1 = −1.40% (31 Aug to 30 Sep). Month-end values only; falls inside a month are not seen | % · 2 decimals · performance index, this board |
| Monthly volatility | Sample standard deviation (divide by n − 1) of the monthly time-weighted returns 1.11, 1.02, −1.40, 3.98, 2.17: mean 1.38, result 1.96 | % · 2 decimals · n = 5 stated |
| Annualised volatility | Monthly volatility × √12; would be 6.78% but is withheld below 12 monthly observations | % · withheld |
| Variation of monthly difference | Sample standard deviation of (PF-01 − BM-01) monthly returns −0.14, −0.44, +1.12, −0.09, +0.15 = 0.60 | pp · 2 decimals · n = 5 |
| Beta | Covariance of PF-01 and BM-01 monthly returns ÷ variance of BM-01 monthly returns = 0.81 | ratio · 2 decimals · n = 5 |
| Portfolio return at current weights | For each month, Σ current weight × holding return (cash 0%). Sep −1.35%, Oct +4.16%, Nov +2.20%; their sample standard deviation is 2.79% (the Total row). This is a what-if at today’s weights, not the achieved return, so it differs from the achieved monthly volatility 1.96% over five months | % · 2 decimals · n = 3 |
| Own volatility | Sample standard deviation of the holding’s three monthly price returns | % · 2 decimals · n = 3 |
| Share of variance | Weight × covariance(holding return, portfolio return at current weights) ÷ variance of that portfolio return. The seven shares sum to 100% (36.83 + 21.89 + 20.03 + 18.93 − 0.24 + 2.55 + 0.00; rounding leaves 99.99) | % · 2 decimals · n = 3 · identity checked |
| Concentration index | Σ weight² over the six holdings and cash = 0.1575; effective number of positions = 1 ÷ 0.1575 = 6.35 | ratio · 4 decimals |
| Asset class | US equity, US equity fund, Bond fund, Cash — read from the instrument names in the fixture | text · △ proposed classification; sector and geography need a source |
| Largest holding · Three largest holdings | Highest weight, and the sum of the three highest weights: 24.35 + 15.90 + 14.97 = 55.22% (59,754.00 ÷ 108,204.00) | % · 2 decimals · Nov 30, 2026 close |
| Asset-class exposure | Σ value in the class ÷ 108,204.00. US equity 83,758.00 = 77.41%; bond fund 11,696.00 = 10.81%; cash 12,750.00 = 11.78%; total 100.00% | % · 2 decimals |
| Benchmark drawdown and volatility | The same two formulas applied to BM-01 monthly returns 1.25, 1.46, −2.51, 4.08, 2.02: maximum drawdown −2.51% (31 Aug to 30 Sep), sample standard deviation 2.39% | % · 2 decimals · n = 5 |
| Shown · Withheld · Not available · Insufficient history | Shown: enough observations. Withheld: computable but below the stated minimum (annualised volatility under 12 months). Not available: no agreed method or source (value-at-risk, alpha, sector and geography). Insufficient history: fewer than two valuations. None is shown as 0.00 | text · Status column |

#### Keyboard and focus

- Tab order: period selector, chart toggle buttons “Chart” and “Exact values table” (aria-pressed), holdings table region, “Risk figures and what each rests on”, “Concentration and exposure”, then the three action buttons. Arrow keys scroll a focused region.
- Each withheld or unavailable figure is a text cell with its reason; it is not a disabled control and is read in full (“Annualised volatility: withheld, 5 of 12 monthly observations”).
- Negative shares are announced as “minus 0.24 percent”. Every history-based figure is read with its observation count.
- Arriving from “Open risk”: focus lands on the h1; Back returns focus to the button used. “Open watchlist” from the Price missing state moves focus to the watchlist h1. Permission denied and Disconnected are announced as alerts; Retry keeps focus on itself.
- No dialog or drawer exists on this screen.

#### Narrow widths (390 / 320)

- 390: tiles stack two per row; the holdings table scrolls sideways with Holding fixed; the three monthly returns wrap onto three lines inside their cell.
- 320: the figures ledger becomes label–value blocks with status directly under each value.
- 200% zoom: the chart’s exact-values table is the default view; tiles go two per row; the three tables keep separate scroll regions and the Status column of the figures ledger wraps under the value instead of being cut off.

#### Reuse

- /portfolio “Holdings and asset exposure” — Weights and the frozen valuation — Concentration, asset-class totals and history-based figures with observation counts
- /evaluation (#103) — Not reused: its metrics describe a model run, not this account — A boundary line “Model evaluation is on the Evaluation page” with a link, no borrowed numbers
- /reports source and period controls (#108) — Period and source pickers for a risk export — Nothing populated until the risk-report library is decided

#### Notes

■ SOURCE eace4cf7: weights and valuation. ○ PROPOSED: screen and definitions. △ PROPOSED FIXTURE: every history-based figure (computed from the proposed month-end prices). Original 26 Investor/risk-analysis, Original 06 Investor/analytics, Original 27 Investor/risk. VaR, alpha, sectors and geography are not shown with numbers until decided. State .insufficient matches the existing page, which says drawdown is “unavailable without dated flows and valuation history”. Depends on the price history of G04-S05 (implementation child linked to #107); the risk-report library is decided under #108.

### G04-S08 · Model and strategy allocations

- **Route:** `/portfolio/allocations (proposed)`
- **Kind:** Reuse + new state
- **Issues:** #107 #106 #103
- **Lede:** See which part of the portfolio each strategy covers and which model version, if any, advises it. Assigning a model to a sleeve changes whose suggestions you see; it does not move money, grant a licence or place an order.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S08.unassigned` | No model assigned | Strategy allocation · advisory sample — STR-04 momentum sleeve references MSFT, AAPL, NVDA and GOOGL targets. Its advisory coverage is 50% of portfolio target weights; 50% remains in VTI, BND and cash targets. Runtime: research example. Review: not recorded. No generated recommendation, calibrated confidence or investment outcome is claimed. | See a saved draft |
| `G04-S08.licence` | Licence not valid | Licence LIC-0005 could not be confirmed — Current entitlement, commercial terms and version rights have not been checked, so activation is refused. The draft is kept. Portfolio holdings, targets and the paper rebalance are unaffected because a licence never allocates capital. | See held decision: subscriptions → `G04-S14` |
| `G04-S08.draft` | Draft | Assignment ASG-0001 is a draft in this browser — The draft lists sleeve, model version, role, effective date and reason. It has no effect: targets stay as they are. Activation needs a stored record, a checked licence and evaluation evidence for this exact version. | Ask for activation |
| `G04-S08.pending` | Activation pending | ASG-0001 is waiting to be stored and checked — You asked to activate the draft for STR-04 with MDL-0019 v2.1 from 1 Dec 2026. It is not active yet: the record has not been read back and the licence has not been confirmed. Targets stay the current targets, and no suggestion from the model is shown. If no stored record comes back, this returns to Draft with the reason. | Show the stored, active record |
| `G04-S08.active` | Active | ASG-0001 active from 1 Dec 2026 — Stored record ASG-0001 was read back after activation: activated by Ana Ribeiro (workspace owner) on 1 Dec 2026, model version MDL-0019 v2.1, licence entitlement confirmed. Attributable return reads “Unavailable — no valuation after the effective date”. Suggestions from the model appear in the drift preview as a labelled alternative to the current targets and still pass through review. | Show a paused assignment |
| `G04-S08.paused` | Paused | ASG-0001 paused · current targets apply — Pausing stops new suggestions from this model for STR-04. It does not cancel outstanding simulated orders and does not sell or close any position. The audit line records actor, time, reason and the unchanged holdings. Resume restores the same version; nothing in between is attributed to the model. | Resume (back to active) |
| `G04-S08.ended` | Ended | ASG-0001 ended — “Effective to” is set. The record stays readable with its dates; attributable figures are frozen to the window between the two dates. | Back to no model assigned |
| `G04-S08.overlap` | Conflict | STR-04 already has an active assignment — One sleeve has at most one active model version. A second activation is refused and names the active record; nothing is replaced silently. | Back to the active assignment |
| `G04-S08.denied` | Permission denied | You can view allocations but not change them — Sleeves, weights, drift and the assignment record stay readable. Your role in this project cannot assign, pause or end a model assignment, so the form is not shown. Ask the workspace owner if you need this changed. | Preview drift → `G04-S09` |
| `G04-S08.offline` | Not saved to the service | The assignment service did not answer — Nothing was stored and nothing is active. Your draft for STR-04 (MDL-0019 v2.1, from 1 Dec 2026, with your reason) is still kept in this browser. Sleeve weights and drift still show because they come from the frozen valuation. | Back to the draft |

#### Fields

| Field | Detail |
|---|---|
| model | Model version to assign to STR-04 · Choose one exact model version, or “No model” to keep the current targets. · MDL-0019 v2.1 · Momentum ranking (demo data) · ^(MDL-[0-9]{4} v[0-9]+\.[0-9]+ · .+\|No model — keep current targets)$ |
| from | Effective from (date) · Enter a date after the last valuation (30 Nov 2026), written like 1 Dec 2026: day, three-letter month, four-digit year. · 1 Dec 2026 · ^(([1-9]\|[12][0-9]\|3[01]) Dec 2026\|([1-9]\|[12][0-9]\|3[01]) (Jan\|Feb\|Mar\|Apr\|May\|Jun\|Jul\|Aug\|Sep\|Oct\|Nov\|Dec) 20(2[7-9]\|[3-9][0-9]))$ |
| reason | Reason (kept with the record) · Give a reason of 5 to 120 characters, so the record says why the model was assigned. · Trial of momentum ranking on the equity sleeve · ^.{5,120}$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Sleeve | A named group of holdings with one combined target. STR-04: MSFT 15% + AAPL 15% + NVDA 10% + GOOGL 10% = 50% | text · STR-04 from portfolio-workspace.tsx; “Core holdings” is a proposed label for VTI + BND |
| Sleeve value | Σ value of its holdings. STR-04: 17,204.00 + 16,198.00 + 13,414.00 + 10,590.00 = 57,406.00. Core: 26,352.00 + 11,696.00 = 38,048.00 | USD · 2 decimals |
| Weight now | Sleeve value ÷ 108,204.00. 53.05% + 35.16% + 11.78% = 100% before rounding (99.99 as displayed) | % · 2 decimals |
| Drift (pp) | Weight now − target. STR-04: 53.05 − 50 = +3.05; core: 35.16 − 45 = −9.84; cash: +6.78 | pp · 2 decimals |
| Advisory coverage | Σ target weights of the holdings a strategy references = 50%. It is coverage of targets, not capital paid to a model or an execution mandate | % · existing definition |
| Assignment | Sleeve + exact model version + role + effective from / to + actor + reason | record · proposed contract |
| Attributable return | Sleeve time-weighted return over valuations dated on or after “effective from” and before “effective to”, excluding paused intervals. Needs at least two such valuations; otherwise “Unavailable” | % · per model version and window |
| Attributable trades / cost | Count and fees of simulated orders whose proposal used this assignment’s suggestions | count and USD · 4 decimals |
| Paused | No new suggestions from the model; existing orders and positions unchanged; interval excluded from attribution | status · with audit line |
| Licence | A right to use a model version, recorded in the marketplace. Separate from capital, dataset access and orders | text · LIC-0005 is a historical sample reference |
| Target weight (sleeve) | Σ fixture targets of the sleeve’s holdings. STR-04: 15 + 15 + 10 + 10 = 50%. Core holdings: VTI 25 + BND 20 = 45%. Cash: 1 − 0.50 − 0.45 = 5%. Total 100% | % · whole number |
| Assignment status | No model assigned · Draft (this browser only) · Activation pending (asked, not yet read back) · Active (stored record read back, licence confirmed) · Paused · Ended · Refused (licence not confirmed, or the sleeve already has an active assignment). Only Active changes whose suggestions are shown | status · one value at a time |
| Effective from | First date the assignment applies. Must be after the last valuation, 30 Nov 2026; written d Mon yyyy | date · validated on save |
| Sleeve return before any assignment | Sleeve gain ÷ sleeve value at 31 Oct 2026 for November 2026: STR-04 1,667.50 ÷ 55,738.50 = +2.99%; core 634.00 ÷ 37,414.00 = +1.69%. Holdings only; no model is credited | % · 2 decimals · same figures as “What drove the return” |
| Bots | Count of executing bots in PF-01: 0, a real zero | count |

#### Keyboard and focus

- Tab order: sleeves table region, the two “Preview drift” row buttons (named “Preview drift for STR-04 momentum sleeve” and “… for core holdings”), the record ledger, the sleeve-return ledger, then the form: model select (arrow keys change the option), effective from, reason, “Save assignment draft”, then the action buttons.
- Invalid form (a date such as “2026-12-01”, or a reason under 5 characters): the status line reads “Fix the highlighted fields. Nothing was saved.”, focus moves to the first invalid field, each message is tied to its field, typed values are kept.
- Saving announces “Draft kept in this browser” politely and switches to the Draft state; focus moves to the state heading.
- Pause and Resume open a confirmation dialog: focus is trapped, Escape cancels, focus returns to the button that opened it; the dialog repeats that orders and positions are not changed. End assignment uses the same dialog pattern.
- “Ask for activation” announces “Activation pending” politely and keeps focus on the state heading; the readback result is announced as a status (“ASG-0001 active from 1 Dec 2026”) or as an alert (“Licence LIC-0005 could not be confirmed”, “STR-04 already has an active assignment”, “The assignment service did not answer”). In each refusal focus moves to the alert heading and the draft is still in the form.

#### Narrow widths (390 / 320)

- 390: the sleeves table scrolls sideways with Sleeve fixed; the assignment record is a label–value list; form fields full width, 44 px.
- 320: “Advised by” and “Status” wrap under the sleeve name.
- 200% zoom: the six tiles go two per row; the form precedes the ledgers so it is not pushed below long tables; its three fields become one column and the select shows the full model version without truncation.

#### Reuse

- /portfolio “Strategy allocation · advisory sample” — STR-04, its four holdings, 50% advisory coverage and its disclaimers — A sleeve table with value, weight and drift, and an assignment record
- /portfolio “Model license · separate from capital” — “A license never allocates portfolio capital, gives dataset access or places an order.” and the link “Inspect model and license disclosures” — Licence shown as a prerequisite check on activation only
- /portfolio “Current weights → proposed targets” (PortfolioAllocationTransition) — Before/after weights and “Estimated one-way turnover” for the retained allocation cases — Not merged with PF-01: it stays a separate retained case and is linked, not recomputed
- /evaluation (#103) — Evidence for a model version (BT-0031 opens there) — A link from the assignment to its evidence
- Shared canvas pattern LocalDraftCard (named in the design brief) — Draft kept in this browser with what it does not do — Assignment draft

#### Notes

■ SOURCE eace4cf7: STR-04 copy, licence copy, LIC-0005 / BT-0031 references, bots copy. ○ PROPOSED: sleeve table, assignment record, pause. △ PROPOSED FIXTURE: ASG-0001, MDL-0019 v2.1, the active / paused / ended states. Original 03 Investor/ai-models, Original 04 Investor/ai-portfolio, Original 29 Investor/strategies, Original 02 Investor/AI-models copy. No accuracy, AI confidence or P&L figure from an original is reused. States .unassigned and .licence use the existing page copy; .pending, .active, .paused, .ended and .offline have not been observed in any service — the activation readback, actor and licence confirmation are △ proposed fixture and depend on the subscriptions decision (G04-S14). The pause wording follows the existing sentence that pausing “would not automatically cancel outstanding orders or liquidate positions”. Who may assign is a meta.decisions item. A stored assignment record is an implementation child linked to #107; entitlement check #106; evaluation evidence #103. PROTOTYPE LIMITS: pause, resume and end are reached as state tabs; their confirmation dialog (kbd item 4) cannot be drawn by the engine. The ASG-0001 record ledger is screen-level, so it also shows in .unassigned and .ended, where the product would show no record or the closed record. “Effective from” now refuses any date up to 30 Nov 2026; a day that does not exist in its month (31 Feb) still passes the pattern and needs a calendar check in the product.

### G04-S09 · Drift preview

- **Route:** `/portfolio#pf-rebalance`
- **Kind:** Reuse + new state
- **Issues:** #107
- **Lede:** See how far each holding is from its target, and what a whole-share paper rebalance would leave behind. You can preview every change, or only the holdings that are further from target than a threshold you choose.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S09.full` | Full proposal | Proposal PF01-4C8A0845 · before and after — Five whole-share orders bring total drift from 20.16 to 0.36 points. What remains is rounding: for example VTI needs +2.387 shares and gets +2. Cash + holdings + fees = 5,433.9945 + 102,755.9000 + 14.1055 = 108,204.0000. | Review simulated orders → `G04-S11` |
| `G04-S09.missing` | Price missing | NVDA: no price in this snapshot — NVDA: no price in this snapshot. Its value, target and order cannot be calculated, so no proposal is made. The NVDA row reads “No price in this snapshot”, and drift reads “Not calculated” for every row because the total is unknown. | Back to the full proposal |
| `G04-S09.threshold` | Threshold 1.00 pp | Only NVDA and BND trade — Holdings whose drift now is under 1.00 point are left alone, so two orders replace five: fees fall from 14.1055 to 12.4832 and residual drift rises from 0.36 to 1.90 points. The preview names each untouched holding and the drift it keeps. This is a one-off preview setting, not a stored rule. | Adjust by hand → `G04-S10` |
| `G04-S09.invalidfee` | Invalid fee | 101 basis points is above the 100 basis-point maximum — Fee assumption: 101 basis points is above the 100 basis-point maximum. Use 0 to 100. Your entry “101” is still in the field. The earlier preview has been removed, so an out-of-date proposal cannot be reviewed or kept. | Back to the full proposal |
| `G04-S09.shortfall` | Not enough cash | The proposal would leave less cash than you asked to keep — With 6,000.00 to keep, the full proposal would end at 5,433.9945, 566.0055 short, so it is blocked and shows buys 10,703.70, sells 3,401.80 and fees 14.1055. No order is trimmed silently to make it fit. | Adjust by hand → `G04-S10` |
| `G04-S09.loading` | Price loading | NVDA: the quote is loading — No zero price, order or whole-portfolio valuation is substituted. Previewing again gives the same explanation until the price arrives; no partial proposal is made. | Back to the full proposal |
| `G04-S09.stale` | Price stale | NVDA: the quote is marked stale — The last recorded NVDA price is shown with its date but is not used. Its order and the whole proposal are withheld, and drift reads “Not calculated” for every row. | Back to the full proposal |
| `G04-S09.nodrift` | Nothing to do | Every holding is within one share of target — No orders: each holding is already within one share of its target. Zero orders is a result, not an error; the remaining drift is listed per holding. | Back to the full proposal |
| `G04-S09.kept` | Kept draft | Unsubmitted proposal kept in this browser — The kept copy records the proposal ID, fee, cash to keep, snapshot, orders, ending cash and fees, and lasts for this browser session only. It is not an order and nobody else can see it. | Review simulated orders → `G04-S11` |

#### Fields

| Field | Detail |
|---|---|
| fee | Illustrative transaction-fee assumption (basis points) · Enter a fee assumption from 0 to 100 basis points, with up to two decimals. · 10 · ^(100(\.0{1,2})?\|[0-9]{1,2}(\.[0-9]{1,2})?)$ |
| reserve | Cash to keep after the rebalance (USD) · Enter the cash to keep after the rebalance in USD, 0 or more (for example 0 or 5000). · 0 · ^[0-9]{1,9}(\.[0-9]{1,2})?$ |
| band | Only trade holdings further from target than (percentage points) · Enter 0 to trade every holding, or a threshold from 0.01 to 20.00. · 0 · ^(20(\.0{1,2})?\|1?[0-9](\.[0-9]{1,2})?)$ |

#### Chart → table

Drift from target, before and after the proposal (percentage points, Nov 30, 2026 close). The chart always has an "Exact values" table toggle carrying the same series.

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Drift (pp) | Weight − target, in percentage points. Before: value ÷ 108,204.00. After: value after ÷ (108,204.00 − fees) | pp · 2 decimals, signed |
| Total drift | Σ \|drift\| over the six holdings and cash. Before: 0.65 + 0.90 + 0.03 + 2.40 + 9.19 + 0.21 + 6.78 = 20.16. After the full proposal: 0.36 (from unrounded values) | pp · 2 decimals · totalAbsDrift |
| Exact change to target | (target × starting total − current value) ÷ price. BND: (0.20 × 108,204.00 − 11,696.00) ÷ 73.10 = +136.044 shares | shares · 3 decimals |
| Whole-share change | Exact change rounded toward zero (+2.387 → +2; −18.368 → −18; +0.141 → 0) | shares · integer · Math.trunc |
| Weight after | Shares after × price ÷ (ending cash + ending holdings) = ÷ 108,189.8945. BND: 21,637.60 ÷ 108,189.8945 = 20.00% | % · 2 decimals |
| Traded | Buys + sells at frozen prices = 10,703.70 + 3,401.80 = 14,105.50 | USD · 2 decimals |
| Turnover | Traded ÷ starting total = 14,105.50 ÷ 108,204.00 = 13.04%. This is buy-plus-sell turnover of the proposal; it is not the “Estimated one-way turnover” of the retained allocation cases (half the sum of absolute weight changes) | % · 2 decimals |
| Fee | \|notional\| × fee bps ÷ 10,000 per order; total 14,105.50 × 10 ÷ 10,000 = 14.1055, which is 1.30 bps of the portfolio | USD · 4 decimals · bps 0–100, two decimals |
| Cash after | 12,750.00 − 10,703.70 + 3,401.80 − 14.1055 = 5,433.9945; must be at least the cash to keep | USD · 4 decimals |
| Threshold (band) | A holding trades only if \|drift now\| ≥ the threshold. At 1.00: NVDA (2.40) and BND (9.19) trade; cash after = 12,750.00 − 9,941.60 + 2,541.60 − 12.4832 = 5,337.5168 | pp · 2 decimals · △ proposed, one-off |
| Reconciliation | Cash after + holdings after + fees = starting total, for every preview (108,204.0000) | USD · 4 decimals · exact |
| Orders proposed | Count of holdings whose whole-share change is not 0: full proposal 5 (sells MSFT, NVDA; buys VTI, BND, GOOGL), threshold preview 2, no trade 0. Zero orders is a result, not an error | count · integer |
| Cash line in the holdings table | “Shares before / after” show cash in USD (12,750.00 → 5,433.9945); “Whole-share change” shows the cash change −7,316.0055 = −10,703.70 + 3,401.80 − 14.1055 | USD · 4 decimals after the trade |
| Largest residual | The position with the highest \|residual drift\| after the preview: MSFT +0.11 (full), MSFT +0.90 (threshold), BND −9.19 (no trade) | pp · 2 decimals, signed |
| Cash to keep | The minimum cash after the rebalance; a preview whose cash after is lower is blocked, not trimmed. Default 0.00 | USD · 0 or more, up to 2 decimals |

#### Keyboard and focus

- Tab order: fee, cash to keep, threshold, snapshot selector, “Preview whole-share rebalance”, then the preview heading.
- Enter in any input submits. On success focus moves to the preview heading “Proposal PF01-4C8A0845 · before and after” (existing). On a field error focus moves to the invalid input and the message is tied to it; on a holding blocker focus moves to the blocked heading.
- Changing an input after a preview announces “Preview discarded — inputs changed” once.
- Tables are labelled focusable regions; the chart’s “Chart” and “Exact values table” toggle buttons (aria-pressed) are reachable before the table.
- Blockers (price missing, loading or stale, not enough cash) are announced as alerts naming the holding or field; “Review simulated orders” is absent, not disabled, while a blocker is shown. “Adjust by hand” moves focus to the Manual override h1 with the proposal ID kept in the context bar; Back returns focus to that button. No dialog or drawer exists on this screen.

#### Narrow widths (390 / 320)

- 390: inputs stack; the holdings table scrolls sideways with Holding fixed and the pair Whole-share change / Residual drift kept visible first; the comparison ledger becomes three stacked cards.
- 320: the table keeps its sticky Holding column inside the labelled scroll region (the existing layout, read back at 390 for #107); a block per holding is proposed for 320 and has not been validated.
- 200% zoom: the chart defaults to its exact-values table; sticky “Review rebalance” stays reachable.

#### Reuse

- /portfolio “PF-01 · paper rebalance proposal” (PortfolioRebalance) — Inputs “Illustrative transaction-fee assumption (basis points)” and “Cash to keep after the rebalance (USD)”, button “Preview whole-share rebalance”, “Before and after summary”, the eleven-column holdings table, “Whole-share rounding, holding by holding” — A drift chart with exact table, a no-trade / full / threshold comparison, and an optional threshold input
- proposeRebalance() in src/lib/m8/paper-rebalance.ts — All arithmetic, validation messages and blockers, unchanged — Threshold filter applied before rounding; same reconciliation identity
- “Keep unsubmitted rebalance proposal” and “Live orders · unavailable” — Both controls and their help text — Nothing changed; live stays disabled

#### Notes

■ SOURCE eace4cf7: inputs, labels, table columns, blockers and proposal arithmetic. ◆ MERGED #107: identity 5,433.9945 + 102,755.9000 + 14.1055 = 108,204.0000 read back on the hosted preview. ○ PROPOSED: drift chart, three-way comparison, threshold input. △ PROPOSED FIXTURE: the 1.00 pp threshold preview. Original 22 Investor/rebalance (drift threshold, projected trade list, cost). Auto cadence and tax options are decisions, not controls. States .full, .invalidfee, .shortfall, .missing, .loading, .stale and .kept follow existing behaviour and copy; .threshold and .nodrift are ○ proposed. The threshold filter is a change to the accepted #107 component (implementation child linked to #107).

### G04-S10 · Manual override

- **Route:** `/portfolio#pf-rebalance · manual override (proposed step)`
- **Kind:** Reuse + new state
- **Issues:** #107
- **Lede:** Change the proposal by hand before you review it: keep a holding unchanged, or set its whole-share change yourself. The preview recalculates cash, fees and the drift you are choosing to leave, and records your reason.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S10.applied` | Override applied | NVDA kept at 95 shares · proposal recalculated — The NVDA row is marked “Manual override” in text, not by colour alone. Because 2,541.60 of sale proceeds no longer arrive, cash after falls to 2,894.9361 and fees to 11.5639. The summary states the drift you are leaving: NVDA +2.40 points, cash −2.32 points. The recalculated proposal gets a new ID, so the earlier receipt ID can never be attached to it. | Review simulated orders → `G04-S11` |
| `G04-S10.reserve` | Breaks cash to keep | With 6,000.00 to keep, this override is refused — Cash after would be 2,894.9361, below the 6,000.00 you asked to keep. The recalculation is refused and your entries are still in the form. The earlier proposal is no longer shown, so it cannot be mistaken for the current one. Nothing is trimmed automatically. | Back to no override |
| `G04-S10.none` | No override | The proposal is as calculated — Every row’s “Your change” equals “Proposed change” and Source reads “Proposal”. Choose a holding and the whole-share change you want instead. | See an applied override |
| `G04-S10.oversell` | More than held | You cannot sell 120 NVDA: 95 are held — The paper simulator has no short positions. The entry is kept, the field is marked invalid and the message gives the limit. | Back to no override |
| `G04-S10.invalid` | Invalid entry | Enter a whole number of shares — “1.5”, a blank field or text is refused: whole shares only. A missing reason is a separate error. The error summary lists both and links to each field. | Back to no override |
| `G04-S10.stale` | Inputs changed | The fee or snapshot changed after you set the override — Changing fee, cash to keep, threshold or snapshot discards the preview. Your override and reason are kept as inputs and re-applied to the next preview. The old numbers are not shown. | Back to drift preview → `G04-S09` |
| `G04-S10.unpriced` | Price missing | NVDA has no price, so the override cannot be valued — NVDA has no price in this snapshot, so no change to it can be valued. Your entries are kept and the recalculation is withheld. | Back to drift preview → `G04-S09` |

#### Fields

| Field | Detail |
|---|---|
| sym | Holding to override · Choose one holding. · NVDA · ^.+$ |
| chg | Your whole-share change (negative sells, 0 keeps the holding unchanged) · Enter a whole number of shares with no decimals, for example −18, 0 or 5. You cannot sell more shares than are held (NVDA: 95). · 0 · ^[−-]?[0-9]{1,4}$ |
| why | Reason for the override (kept with the proposal) · Give a reason of 5 to 120 characters; it is shown on the review and the receipt. · Keep NVDA until the next review of the momentum sleeve · ^.{5,120}$ |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Your change | The whole-share change that replaces the proposed one for that holding; 0 keeps the holding unchanged | shares · integer · −held ≤ change |
| Fees with override | Σ \|your change × price\| × 10 ÷ 10,000 = (585.60 + 860.20 + 9,941.60 + 176.50) × 0.0010 = 11.5639 | USD · 4 decimals |
| Cash after | 12,750.00 − 10,703.70 + 860.20 − 11.5639 = 2,894.9361 | USD · 4 decimals |
| Weight after | Value after ÷ (cash after + holdings after) = ÷ 108,192.4361. NVDA: 13,414.00 ÷ 108,192.4361 = 12.40%. Rounded cells sum to 100.01; the unrounded sum is 100% | % · 2 decimals |
| Residual drift | Weight after − target. NVDA: 12.40 − 10 = +2.40. Cash: 2.68 − 5 = −2.32 | pp · 2 decimals |
| Total residual drift | Σ \|residual drift\| = 0.10 + 0.11 + 0.03 + 2.40 + 0.00 + 0.05 + 2.32 = 5.01 | pp · 2 decimals |
| Turnover | Traded ÷ starting total = 11,563.90 ÷ 108,204.00 = 10.69% | % · 2 decimals |
| Source | Proposal (calculated) · Manual override (entered by you, with reason) · Result (cash) | text |
| Reason | Free text, 5–120 characters, stored with the proposal and shown on the review and receipt | text |
| Proposal ID | Recomputed from the orders, so an overridden proposal never shares an ID with the calculated one | text · proposalId() |
| Drift you are leaving | The residual drift caused by the override, named per position: NVDA +2.40 pp and cash −2.32 pp, within a total of 5.01 pp | pp · 2 decimals, signed |
| Change column | With override − proposal, per measure. Sells 860.20 − 3,401.80 = −2,541.60; fees 11.5639 − 14.1055 = −2.5416; cash after 2,894.9361 − 5,433.9945 = −2,539.0584 (= −2,541.60 + 2.5416); holdings +2,541.60 | USD · signed · pp for turnover and drift |
| Cash to keep check | Cash after must be at least the cash to keep. 2,894.9361 < 6,000.00 → refused; 2,894.9361 ≥ 0.00 → allowed | USD · 4 decimals |

#### Keyboard and focus

- Tab order: holding select, change field, reason, “Recalculate with my change”, table region, comparison ledger, actions.
- Enter submits. Invalid: the error summary takes focus and links to each field; values are kept.
- After a successful recalculation focus moves to the state heading and a polite status reads “NVDA kept at 95 shares. Cash after 2,894.94. Total drift 5.01 points.”
- “Remove override” restores the proposed change, announces “Override removed. NVDA: sell 18 as proposed.” and returns focus to the holding select.
- Refusals (breaks cash to keep, more than held) are announced as alerts with the limit in the message; focus moves to the change field and its message is tied to it with aria-describedby. Either minus sign (− or -) is accepted when typed.
- “Review simulated orders” moves focus to the review h1 and the override reason is the first item read after the heading; Back returns focus to that button. No dialog or drawer exists on this screen.

#### Narrow widths (390 / 320)

- 390: form one column; the table scrolls sideways with Holding fixed and Proposed change / Your change adjacent; the comparison ledger stacks as label with two values.
- 320: overridden rows show a text tag “Manual override” on its own line.
- 200% zoom: the form stays above the table in one column; the status message sits beside the submit button, not in a toast that could be missed; the comparison ledger keeps its own scroll region with Measure fixed.

#### Reuse

- /portfolio “Whole-share rounding, holding by holding” — The per-holding drill-down of exact and whole-share change — An editable “Your change” beside it
- proposeRebalance() cash-shortfall blocker — The refusal when ending cash is below the cash to keep, with buys, sells and fees shown — Applied to the overridden orders
- paperOrderExample() size rule — “whole … shares. Blank, zero, negative and fractional sizes cannot create this paper example” (adapted: zero and negative are valid changes here) — Per-holding validation and the more-than-held check
- Shared canvas pattern CommitPointSummary (named in the design brief) — What will happen, what will not, before the commit point — “Drift you are leaving” summary ahead of review

#### Notes

○ PROPOSED step inside the existing rebalance flow. △ PROPOSED FIXTURE: the “keep NVDA” override and its recalculated figures (same arithmetic as proposeRebalance). ■ SOURCE eace4cf7: rounding drill-down, cash-shortfall refusal, whole-share rule, and the rule that changing an input discards the preview. The override step is a change to the accepted #107 component (implementation child linked to #107). Original 04 Investor/ai-portfolio (manual override), Original 22 Investor/rebalance. PROTOTYPE LIMITS: the “cannot sell more than held” rule depends on the chosen holding, which a single-field pattern cannot express, so −120 passes the form and the refusal is shown as state .oversell. The comparison ledger is screen-level and stays visible in .reserve, .stale and .unpriced.

### G04-S11 · Review and simulated order receipt

- **Route:** `/portfolio#pf-rebalance · review and receipt`
- **Kind:** Reuse
- **Issues:** #107
- **Lede:** Check the orders, fee and resulting cash, then run the simulation. The receipt is clearly a simulation: every order “fills” at its frozen price and nothing leaves GeFi.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S11.review` | Review | Review simulated orders · PF01-4C8A0845 — Five orders at the Nov 30, 2026 close with a 10 bps fee assumption leave cash at 5,433.9945. Nothing is simulated until you submit, and nothing is ever sent to a broker. | Submit simulated orders |
| `G04-S11.blocked` | Blocked | No orders to review — There is nothing to review while the proposal is blocked by a missing, loading or stale price, an unsupported asset or a cash shortfall. The drift preview names the holding or field to fix. | See the blocker in the drift preview → `G04-S09` |
| `G04-S11.receipt` | Simulated receipt | Simulated order receipt SIM-PF01-4C8A0845 — The receipt lists the five simulated fills, total fees USD 14.11 and ending cash USD 5,433.99. Exact figures: fees 14.1055 and ending cash 5,433.9945 on proposal PF01-4C8A0845. It is labelled “Simulated order receipt”; it is not a broker confirmation and shows no realised profit. | Open order history → `G04-S04` |
| `G04-S11.changed` | Inputs changed | The proposal changed — review again — Changing the fee or snapshot invalidates the old preview. The review step closes, the earlier ID is not reused, and no receipt is produced for numbers you did not review. | Back to drift preview → `G04-S09` |
| `G04-S11.overridereview` | Review with override | Review simulated orders · with your NVDA override — NVDA is kept at 95 shares. Reason: “Keep NVDA until the next review of the momentum sleeve”. Four orders remain; fees are 11.5639 and cash after is 2,894.9361. The recalculated proposal has its own ID, so receipt SIM-PF01-4C8A0845 does not apply to it. | Back to manual override → `G04-S10` |
| `G04-S11.expired` | Session ended | The receipt was not kept — A reload ends the session copy. The same inputs reproduce the same receipt ID because the ID is a hash of the proposal’s content. | Back to drift preview → `G04-S09` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Receipt ID | “SIM-” + proposal ID. PF01-4C8A0845 is the FNV-1a hash of snapshot, fee 10, reserve 0, price date and the five orders | text · simulateOrders() |
| Notional | Shares × frozen price | USD · 2 decimals |
| Fee | Notional × 10 ÷ 10,000; total 14.1055 = 0.8602 + 2.5416 + 0.5856 + 9.9416 + 0.1765 | USD · 4 decimals |
| Shares total | 2 + 18 + 2 + 136 + 1 = 159 shares traded (a count, not a net position) | shares · integer |
| Outcome | “Simulated fill” for every order in the rebalance simulation; partial, rejected and cancelled exist only in the separate lifecycle example | text |
| Cash after | 12,750.00 + 3,401.80 − 10,703.70 − 14.1055 = 5,433.9945 | USD · 4 decimals |
| Realised profit or loss | Not shown: a fill exchanges cash and holdings | text |
| Holdings after | 95,454.00 + 10,703.70 − 3,401.80 = 102,755.90 at frozen prices | USD · 2 decimals |
| Two-decimal display | The receipt rounds fees 14.1055 → 14.11 and cash 5,433.9945 → 5,433.99 for display; order history and the proposal keep four decimals. 5,433.99 + 102,755.90 + 14.11 = 108,204.00 | USD · display rule |
| Sent to a broker | Always “Nothing”: no order leaves GeFi in the paper journey | text |

#### Keyboard and focus

- Review: focus lands on the review heading; Tab reaches the orders region, then “Submit simulated orders”, then “Back to proposal”.
- Submit: focus moves to the receipt heading (existing, verified at 1440, 1024 and 390 in the #107 readback); the heading is announced with the receipt ID.
- “Back to proposal” returns focus to the preview heading. “Start another proposal” returns focus to the fee field.
- The disabled live button is described by its help text and is skipped by Tab.
- After Submit a polite status reads “Simulation complete. Receipt SIM-PF01-4C8A0845. Five simulated fills. Nothing was sent to a broker.” In “Inputs changed” and “Blocked” the reason is announced as an alert and focus moves to “Back to drift preview”.
- No confirmation dialog is used: the review step is the confirmation, so there is nothing for Escape to close.

#### Narrow widths (390 / 320)

- 390: the orders table scrolls sideways with Holding fixed; the two buttons stack, primary first, 44 px high.
- 320: the receipt totals are a label–value list; the receipt ID wraps and is selectable.
- 200% zoom: the six tiles go two per row with Receipt and Sent to a broker first; the three cards go one per row; nothing is placed in a fixed footer that would cover the table.

#### Reuse

- /portfolio “Review simulated orders · {id}” — Heading, OrdersTable, “Submit simulated orders”, “Back to proposal” — Repeats a manual-override reason when one exists
- /portfolio “Simulated order receipt {receiptId}” — Receipt heading with focus, orders, total fees and ending cash (two decimals), “Start another proposal”; the reconciliation line is on the proposal preview — A link to order history, a Total row and four-decimal fees
- “Live orders · unavailable” (disabled button with help text) — Unchanged — Link to the held-decision screen for the reason

#### Notes

■ SOURCE eace4cf7: headings, buttons, columns and order figures. The existing receipt shows notional, fee, total fees (14.11) and ending cash (5,433.99) to two decimals; the exact reconciliation line is on the proposal preview. ◆ MERGED #107 (PR #460): receipt focus, and the reconciliation identity on the preview, were read back on the hosted preview (public and local sample only). ○ PROPOSED: link to order history, repetition of an override reason, the Total row and four-decimal fees on the receipt, and states .changed, .blocked, .expired as worded here. Original 22 Investor/rebalance (execution entry), Original 16 Investor/live-trading (explicitly simulated). State order: review (1440 frame), blocked (390 frame), then the simulated receipt, which carries its own receipt tiles, rows and cards; .overridereview (△ proposed fixture) is the review of the “keep NVDA” proposal from G04-S10, whose recalculated ID is not given because it is a hash computed by proposalId().

### G04-S12 · Bots and automatic rebalancing

- **Route:** `/portfolio/bots (proposed, held)`
- **Kind:** Gated decision concept
- **Issues:** #107 #110
- **Lede:** PF-01 has no bots and nothing runs on a schedule. Whether paper bots, recurring rebalances, per-model caps or stop-loss rules belong in the product has not been decided, so there is nothing to switch on here.
- **Gated decision:** Paper bots and recurring rules — A bot or a recurring rule would act without a person reviewing each proposal. Before that exists the product needs a decision on whether it belongs at all, an owner for each stored preference, validation, a simulated effective-time preview, and an attributable, dated simulation before any performance is displayed.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S12.held` | Held | Waiting for an owner decision — Creating a bot is not available until the product owner decides whether paper bots belong in GeFi. | Preview drift → `G04-S09` |
| `G04-S12.none` | No bots | Bots · none executing — 0 executing bots in PF-01. No measured ROI is available; there is no bot performance population to divide by. The average reads “Unavailable — no completed simulations”. | Back to the portfolio → `G04-S01` |
| `G04-S12.pausenote` | What pause would mean | Pausing is not closing — Pausing future automation would not automatically cancel outstanding orders or liquidate positions. There is no connected bot or pause action here. | Open model allocations → `G04-S08` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Executing bots | Count of bots currently running against the account: 0 | count · PF-01 |
| Average bot return | Mean of completed-simulation returns over the bots that have at least one completed, dated simulation. With none: “Unavailable — no completed simulations” | % · withheld · never NaN |
| Completed simulation | A simulated run with a start date, an end date, dated valuations and a ledger of its simulated orders | record · proposed |
| Recurring rule | A stored threshold or cadence that would generate proposals; not designed | text · held |
| Not offered | The control does not exist in the product (automatic rebalancing, stop-loss, maximum allocation per model). Different from 0 (a real count) and from “Unavailable” (a figure with nothing to compute it from) | text |

#### Keyboard and focus

- The held action is a disabled button with a visible reason linked by description; it is not in the tab order, and the reason text is.
- Tab order: decision panel, options list (plain text), requirements ledger, actions.
- No dialog, toggle or switch exists on this screen.
- Arriving here moves focus to the h1 and the held state title is read after it. “Preview drift” moves focus to the Drift preview h1; Back returns focus to the button used.

#### Narrow widths (390 / 320)

- 390: the decision panel is one column: decision, owner, needs, until, options, disabled action.
- 320: the requirements ledger becomes blocks, one per historical control.
- 200% zoom: the five tiles go two per row; the disabled “Create a bot” action and its reason stay together on one screen; the ledger scrolls inside its own region.

#### Reuse

- /portfolio “Bots · none executing” — Both sentences, unchanged — A held-decision panel naming owner, prerequisites and options
- /portfolio drift preview (this board) — One-off threshold preview — The explicit statement that it is not a stored rule
- /funding (#110, G09) — Instrument chooser and development brief — Pointer only: funding a bot is not part of the portfolio

#### Notes

■ SOURCE eace4cf7: “Bots · none executing” copy. ○ PROPOSED: held-decision framing. Original 31 Investor/trading-bots (its empty summary showed “NaN%”; never reproduced), Original 28 Investor/settings, Original 07 Investor/bot-funding (held under G09). No bot figure from an original is used. States .none and .pausenote use the existing page copy; any future pause control must keep that sentence beside it. The disabled action cannot be activated at any width or by keyboard. Bot funding is held under G09 (#110).

### G04-S13 · Live orders, brokerage and cash movement

- **Route:** `/portfolio/live (proposed, held)`
- **Kind:** Gated decision concept
- **Issues:** #107 #94
- **Lede:** The paper portfolio never sends an order and never moves money. Connecting a brokerage account, placing a real order, or depositing and withdrawing cash are outside this journey until the owners decide otherwise.
- **Gated decision:** External execution, brokerage and cash movement — Routing an order outside GeFi, or moving cash in or out, creates real financial obligations. It needs a brokerage agreement, a regulatory position, an authorization service that proves who may trade which account, live quotes with a freshness rule, and receipts that come from the broker rather than from this page.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S13.held` | Held | Waiting for an owner decision — Sending a live order is not available. Research and paper simulation work; live orders stay disabled until the owners decide. | Preview drift → `G04-S09` |
| `G04-S13.unavailable` | Live unavailable | Live orders · unavailable — PF-01 is a frozen paper portfolio, not a connected brokerage account. Live execution is unavailable; no control on this page sends an order or moves money. The “Live orders · unavailable” control stays disabled. | Review and simulate → `G04-S11` |
| `G04-S13.noaccount` | No account | No brokerage account exists to connect — Account creation is not connected; ask the project owner for the supported account interface. No sign-up, funding or verification step is offered. | Back to the portfolio → `G04-S01` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Mode | Research (read and analyse) · Paper (simulate) · Live (unavailable) | text · #107 acceptance |
| Buying power | Cash a broker confirms is available to trade. Not available; ledger cash 12,750.00 is not buying power | USD · not checked |
| Paper funding entry | A ledger line that adds paper cash to the account; no bank or payment system is involved | USD · see Transactions |
| Broker confirmation | A venue-issued record of an order’s outcome; none exists in this product | record · held |
| Live orders · Brokerage account | “Unavailable” and “None connected”: the function and the connection do not exist. Neither is a count of zero orders or accounts | text |

#### Keyboard and focus

- The held action is disabled, removed from the tab order and described by adjacent text that is in the reading order.
- Tab order: decision panel, options (text), comparison ledger, actions.
- No form field exists on this screen, so nothing can be entered that looks like an account or bank detail.
- Arriving here (from “Why live orders are unavailable” or the receipt) moves focus to the h1; “Review and simulate” moves focus to the review h1; Back returns focus to the button used. There is no dialog, so Escape has nothing to close.

#### Narrow widths (390 / 320)

- 390: decision panel in one column; the comparison ledger scrolls sideways with Topic fixed.
- 320: the comparison becomes blocks: topic, then Paper, then Live.
- 200% zoom: the five tiles go two per row; the disabled “Send live orders” action stays next to its reason; the Paper / Live comparison scrolls inside its region with Topic fixed.

#### Reuse

- /portfolio “Live orders · unavailable” (disabled, aria-describedby help) — The control and its reason — A decision panel that says who decides and what is needed
- /portfolio scope statement in “Holdings, strategies, licenses and bots” — “Paper / research examples.” paragraph — Repeated in the context bar of every screen on this board
- /workspace/access — Identity and project access check — Named as the place to check access; no account linking is implied

#### Notes

■ SOURCE eace4cf7: disabled live control and scope copy. ○ PROPOSED: held-decision framing. Original 16 Investor/live-trading (labelled simulated in the original; its order ticket fields are scope decisions). NOT exercised in the audit: tenant write paths, payouts, brokerages. No broker, payment or realised-profit capability is inferred. States .unavailable and .noaccount use the existing page copy and the existing disabled “Live orders · unavailable” button.

### G04-S14 · Subscriptions and model licence billing

- **Route:** `/portfolio/allocations · licence and subscription (proposed, held)`
- **Kind:** Gated decision concept
- **Issues:** #107 #106
- **Lede:** A model licence is separate from the portfolio: it never allocates capital or places an order. Paying for, renewing, pausing or cancelling a model subscription is not available, and what a lapsed licence does to a sleeve assignment is undecided.
- **Gated decision:** Subscriptions, renewals and licence billing — Real entitlements, renewal, trial expiry, suspension and billing history need a service contract and an explicit rule for what happens to access and to any sleeve assignment that depends on the licence.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S14.held` | Held | Waiting for an owner decision — Subscribing is not available. No price, trial length, subscriber count or rating is shown, because none is sourced. | Open the assignment draft → `G04-S08` |
| `G04-S14.unchecked` | Not checked | Model license · separate from capital — Historical sample reference LIC-0005 / BT-0031 · demo research. Current entitlement, commercial terms and version rights have not been checked. No purchase or billing receipt is implied. | See why activation is refused → `G04-S08` |
| `G04-S14.nospend` | Spend unavailable | Spend is unavailable, not zero — With no billing service, monthly and annual spend read “Not available”. Showing 0.00 would claim that nothing is owed. | Back to the portfolio → `G04-S01` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Licence reference | An identifier of licence terms for a model: LIC-0005, with evaluation reference BT-0031 | text · historical sample reference in portfolio-workspace.tsx |
| Entitlement | Whether this workspace currently holds the right to use an exact model version: “Not checked” | status · needs the marketplace entitlement service |
| Subscription status | Active · Trial · Paused · Expired, each with dates; none is available | status · held |
| Spend | Amounts billed for licences in a period; “Not available” until a billing service exists | USD · held |
| Effect on PF-01 | “None”: no licence status changes holdings, targets, cash or simulated orders | text |

#### Keyboard and focus

- The held action is disabled and outside the tab order; its reason is ordinary text.
- Tab order: decision panel, options, status ledger, actions.
- The marketplace link is a normal link announced with its destination.
- Arriving from the “Licence not valid” state moves focus to the h1; “Open model allocations” returns to the allocations h1 with the draft still in the form. There is no dialog on this screen.

#### Narrow widths (390 / 320)

- 390: decision panel one column; the status ledger scrolls sideways with Licence status fixed.
- 320: ledger rows become blocks.
- 200% zoom: the five tiles go two per row; the decision panel stays one column with the disabled “Subscribe to this model” action directly under its reason; the status ledger scrolls inside its region.

#### Reuse

- /portfolio “Model license · separate from capital” — Both paragraphs and the link to /marketplace — A decision panel and the open question about assignments
- /marketplace licence disclosures (#106) — Licence scope and simulated terms — Nothing redrawn; the portfolio links there
- Allocations screen “Licence not valid” state (this board) — Refusal of activation with the draft kept — The decision that determines that rule

#### Notes

■ SOURCE eace4cf7: licence copy and references. ○ PROPOSED: held-decision framing and the status-to-assignment question. Original 30 Investor/subs (spend, next billing, pause/resume — figures not reused; designed under G07), Original 23 Investor/recommended (subscription action held). State .unchecked uses the existing page copy. Subscription management is designed with the marketplace in G07 (#106).

### G04-S15 · Insights

- **Route:** `/portfolio/insights (proposed)`
- **Kind:** New screen
- **Issues:** #107 #103 #108
- **Lede:** Plain observations worked out from PF-01’s own valuations and history. Each one names the valuation it comes from, the period it covers and how it is calculated. These are facts about the paper portfolio, not forecasts or advice.

#### States

| State ID | Label | Message | Primary action |
|---|---|---|---|
| `G04-S15.list` | November 2026 | Six observations and one withheld figure — Each observation comes from the Nov 30, 2026 close or from the month-end history before it, and says which. The same values appear on drift preview, model allocations, risk, attribution and performance. | Preview drift → `G04-S09` |
| `G04-S15.unavailable` | Price history not loaded | Price history did not load — Observations that need month-end history (NVDA in November, the benchmark difference, one-year volatility) read “Unavailable — price history not loaded”. The four observations from the Nov 30, 2026 close still show because they need only that valuation. Nothing is shown as 0.00. | Retry |
| `G04-S15.stale` | Stale | The latest valuation is older than this period — You chose December 2026 to date (1 – 10 Dec). The newest valuation is the Nov 30, 2026 close, which is before this period starts. Observations are not recalculated or carried forward as current: each reads “Stale — based on Nov 30, 2026 close, before this period”. | Show November 2026 |
| `G04-S15.none` | No observation | No observation for this period — Every rule was checked against the source valuation and none was met: no weight is 1.00 pp or more from its target, and there is no completed month to compare. No observation is a result, not a failed read. | Show November 2026 |
| `G04-S15.insufficient` | Insufficient history | Only valuation-based observations are possible — With one valuation, only the four observations from the Nov 30, 2026 close can appear. Contribution, benchmark difference and volatility read “Insufficient history — needs dated valuations”. | Show November 2026 |
| `G04-S15.denied` | Permission denied | You cannot read this account’s insights — No observation, value or count is shown. | Back to the portfolio → `G04-S01` |

#### Definitions

| Term | Definition | Unit / example |
|---|---|---|
| Insight (observation) | A statement computed by a fixed rule from PF-01 valuations and history. No confidence percentage, impact rating or market prediction is attached | text · rules listed on this screen |
| Source valuation | The valuation the observation is computed from, named with date and close: Nov 30, 2026 close = 108,204.00 USD (cash 12,750.00 + holdings 95,454.00) | USD · 2 decimals · frozen PF-01 fixture |
| Period | The window the observation covers: a single valuation, a month (31 Oct close to 30 Nov close) or 1 Jul – 30 Nov 2026 | date range |
| Drift (pp) | Weight − target. Cash 11.78 − 5.00 = +6.78; BND 10.81 − 20.00 = −9.19 (11,696.00 ÷ 108,204.00 = 10.81%) | pp · 2 decimals · same as drift preview |
| Sleeve difference | Sleeve value ÷ valuation − sleeve target: 57,406.00 ÷ 108,204.00 = 53.05%; 53.05 − 50.00 = +3.05 | pp · 2 decimals · same as model allocations |
| Three largest holdings | 24.35 + 15.90 + 14.97 = 55.22% (59,754.00 ÷ 108,204.00) | % · 2 decimals · same as risk |
| Largest contributor | NVDA: 731.50 ÷ 105,902.50 = +0.69 pp of the +2.17% November return | pp and USD · 2 decimals · same as attribution |
| Benchmark difference | PF-01 linked return − BM-01 linked return = 7.01 − 6.34 = +0.67 pp, 1 Jul – 30 Nov 2026 | pp · 2 decimals · same as performance |
| Observations for the period | Count of rows with status Shown: 6. Withheld rows are counted separately (1) | count |
| Stale | The newest valuation ends before the selected period starts. The value is shown only with the word “Stale” and its valuation date; it is never used as current | status |
| Shown · Withheld · Unavailable · Not calculated · Stale | Shown: computed for the period. Withheld: below minimum history. Unavailable: price history not loaded. Not calculated: an input for the period does not exist yet. Stale: valuation older than the period. None is shown as 0 | text · Status column |
| Alerts | Not available — no event source. No alert is stored, scheduled or delivered | status · decision G04 D10 |

#### Keyboard and focus

- Tab order: period selector (radio group: November 2026, 1 Jul – 30 Nov 2026, December 2026 to date; arrow keys move and select), search field, insights table region (each row’s “Learn more” button in row order), the three cards (“Set alert” is text, not a focusable control), rules table, actions.
- “Learn more” moves focus to the h1 of the screen holding the definition, with the period bound in the context bar; Back returns focus to the same “Learn more” button.
- Changing the period announces politely “December 2026 to date: 4 observations, all stale”. Search announces “3 of 7 observations”.
- “Price history did not load” and “Permission denied” are announced as alerts; Retry keeps focus on itself and announces the result. “No observation for this period” is announced as status, not as an error.
- No dialog or drawer exists on this screen; Escape clears the search field only.

#### Narrow widths (390 / 320)

- 390: the five tiles stack one per row with the observation count and source valuation first; each insight becomes a block: observation, value, then source and period, then the 44 px “Learn more” button.
- 320: the Definition and Status lines wrap under the value; no text below 12 px; the rules table becomes label–value blocks.
- 200% zoom: tiles go one per row; the insights table and the rules table keep separate scroll regions with the Observation column fixed; the disabled “Set alert” reason stays on screen as text.

#### Reuse

- Risk, attribution, performance, drift preview and model allocations screens (this board) — Every value and definition; nothing is recomputed differently — A single list of derived observations, each with its source valuation, period and a “Learn more” link to the screen holding its definition
- /portfolio frozen valuation (eace4cf7, Nov 30, 2026 close, 108,204.00) — The source valuation — Its date carried on every observation
- Watchlist “Set alert” card (G04-S02) — The same held wording — A disabled “Set alert” here too, with “Not available — no event source”

#### Notes

○ PROPOSED screen. △ PROPOSED FIXTURE: every history-based observation (from the proposed month-end prices of G04-S05); the four valuation-based observations use the real PF-01 Nov 30, 2026 close at eace4cf7. Original 14 Investor/insights: carries forward a list of insights with “Learn More”; the original’s confidence percentages, impact ratings, sector and crypto outlooks are not reproduced (no evidence, no dated market source). “Set alert” stays disabled per meta.decisions D10 (market-insight alerts need an event source and delivery readback). An insights service is an implementation child linked to #107; any market or report-based insight belongs to #108.

## Dependencies

- The accepted /portfolio design (#107, closed; merged through PR #460): frozen PF-01 holdings, whole-share paper rebalance, simulated order receipt SIM-PF01-4C8A0845 and the BND order-lifecycle example. Every screen on this board starts from those components and keeps their arithmetic unchanged.
- A dated paper ledger contract: transaction ID, trade date, type, symbol, quantity, unit price, fee, cash effect and running cash, owned by one paper account. Until it exists the journal (G04-S03) is a proposed fixture; the page at eace4cf7 states that net deposits 102,000.00 and income 13.50 “are not a dated cash-flow history”.
- A retained simulation ledger for orders (requested, filled, open, cancelled, rejected, fill price, fee, receipt ID) that survives reload. Today a proposal and its receipt live only in the browser session.
- A month-end price history with an as-of time per symbol and an explicit “no price” marker, plus a named benchmark series. Until supplied, performance, attribution and risk (G04-S05 to S07) show “Insufficient history” exactly as the current page does.
- An instrument reference for the watchlist (symbol, name, supported or not, last price, price time, stale marker). No quote service is connected; no maximum-age policy exists in source.
- A sleeve-assignment record (sleeve, model version, role, effective from / to, pause and resume with actor and time) and a licence entitlement check from the marketplace service (#106). Evaluation evidence for a model version comes from /evaluation (#103).
- Implementation children: #107 is closed as the accepted design (PR #460 merged). Each service-backed addition on this board — stored watchlist, dated ledger, retained order history, price and benchmark history, sleeve-assignment record — links to #107 plus one observable residual. Evaluation evidence for a model version is owned by #103, licence entitlement and model bookmarks by #106, report export by #108, bot funding by #110, access and identity recovery by #95, focus and zoom behaviour by #96.
- Portfolio pages do not depend on any data-sharing method. Nothing on this board requires, advertises or routes through FZKML or federation.

## Unresolved decisions

- Bots: decide whether paper bot creation and management belongs in the product at all (owner: GeFi product owner). Blocks G04-S12. Until decided the page keeps “Bots · none executing” and shows “Unavailable — no completed simulations” instead of an average ROI.
- External execution, brokerage and cash movement: decide whether any order ever leaves GeFi (owner: GeFi commercial owner with legal/compliance). Needs a brokerage agreement, a regulatory position and an authorization service first. Blocks G04-S13. Until decided “Live orders · unavailable” stays disabled and deposits are paper ledger entries only.
- Subscriptions and model licence billing: decide entitlement, renewal, trial expiry, suspension and their effect on a sleeve assignment (owner: GeFi commercial owner; designed in G07). Blocks G04-S14 and the “licence checked” state of G04-S08.
- Return method: confirm time-weighted return with flows applied at the start of the day as the headline, money-weighted return as a secondary figure, and the minimum history for each figure (proposed: 1 completed month for a monthly return, 12 monthly observations before annualising volatility). Owner: finance methodology owner (#103).
- Benchmark: confirm the benchmark and who may change it. Proposed fixture BM-01 is 80% VTI / 20% BND, price return, rebalanced monthly. Decide whether benchmark income is included and whether a user-selected benchmark is allowed.
- Risk figures not designed with numbers: value-at-risk, alpha, sector and geographic exposure. Decide method, horizon, confidence level, risk-free rate source and classification source before any value is shown (owner: finance methodology owner). The risk-report library, its severity scale and freshness rule (original 27) are decided with G08 reports (#108).
- Drift threshold and recurring rebalance: decide whether a threshold band, a cadence (automatic rebalancing), a maximum allocation per model and a stop-loss threshold are stored preferences, who owns them and how a simulated effective-time preview works (original 22 and 28). This board designs only a one-off threshold preview; recurring triggers are held with bots in G04-S12.
- Tax treatment in a rebalance (original 22): decide whether it is in scope. Until decided the proposal states that taxes are not modelled and never shows a tax figure.
- Watchlist ownership: decide whether a saved instrument list is per person or per project, where it is stored, and whether it is shared with /marketplace. A saved symbol, a stale quote and a model catalogue bookmark are three separate requirements; this board keeps model bookmarks in /marketplace. The persistence boundary designed here is this browser only (G04-S02.returned and G04-S02.storage); a stored list waits for this decision.
- Market-insight alerts (original 14): commission “Set alert” only with a named event source and a delivery readback. Until decided, no alert control is offered anywhere on this board: “Set alert” is shown disabled with “Not available — no event source” on the watchlist (G04-S02) and on insights (G04-S15).
- Strategy manager (original 29): decide whether saved strategy templates and versioned strategy settings exist and what pause/resume covers. This board designs pause for one sleeve assignment only.
- Order ticket scope (original 16): more symbols, order types, time in force and quoted-market states are scope decisions. The paper example stays one symbol (BND), whole shares, frozen price.
- Who may assign, pause, resume or end a sleeve assignment (proposed: the project owner). Owner: GeFi product owner. Until decided, G04-S08.denied names no role and the form is shown only in the demo fixture.
- Date format: the snapshot label “Nov 30, 2026 close” is quoted verbatim from PRICE_DATE_LABEL in src/lib/m8/paper-rebalance.ts, while every other date on this board is written d Mon yyyy. Owner: GeFi product owner with the #107 implementer. Decide whether the source label changes to “30 Nov 2026 close”; until then both formats appear on the performance, risk, drift and insights screens.
- Attributable model figures (original 02): confirm that return, cost and trades are attributed to a model only from the assignment’s effective date, per model version and window, before any investor card combines them.

## Acceptance evidence

- Audit acceptance test for G04: tracked symbols survive the agreed persistence boundary (G04-S02.returned: after a reload in the same browser the six saved symbols and their notes are listed again; G04-S02.storage says when the list will not be kept). Date, currency, benchmark, fees and return method are visible (G04-S05 table “How these figures are calculated”: 1 Jul – 30 Nov 2026, USD, BM-01, fees 0.00 recorded, time-weighted). Missing quotes and empty history have useful states (G04-S02 IEF row and G04-S02.noprices; G04-S03.nohistory and G04-S03.empty; G04-S05.insufficient).
- PF-01 at Nov 30, 2026 close: cash 12,750.00 + holdings 95,454.00 = 108,204.00 USD; the seven displayed weights (24.35, 15.90, 14.97, 12.40, 10.81, 9.79, cash 11.78) sum to 100.00%.
- Journal fixture: deposits 60,000.00 + 42,000.00 = 102,000.00; six buys total 89,263.50; income 13.50; fees 0.00; running cash ends at 12,750.00 and equals the PF-01 cash figure.
- Rebalance at 10 bps: buys 10,703.70, sells 3,401.80, fees 14.1055, end cash 5,433.9945, holdings 102,755.90; 5,433.9945 + 102,755.9000 + 14.1055 = 108,204.0000. The existing receipt displays fees 14.11 and ending cash 5,433.99. Receipt ID SIM-PF01-4C8A0845.
- Order history shows requested and filled separately: BND example requested 136, filled 90, cancelled 46, fee 6.5790, example cash 6,164.4210; a rejected order shows filled 0 and fee 0.0000.
- Performance fixture: monthly returns 1.11, 1.02, −1.40, 3.98, 2.17%; linked time-weighted return 7.01%; benchmark BM-01 6.34%; excess 0.67 percentage points; monthly gains sum to 6,204.00 = 108,204.00 − 102,000.00.
- With one valuation only (today’s source) every return, benchmark, drawdown and volatility field reads “Insufficient history”, never 0.00% and never NaN.
- A symbol with no price shows “No price in this snapshot”, its value and weight read “Not calculated”, and whole-portfolio totals read “Unavailable”. No partial total is shown as complete.
- November attribution: holding gains 666.00 − 32.00 + 336.00 + 462.00 + 731.50 + 138.00 = 2,301.50 USD = 2.17% of the 31 Oct value 105,902.50; active contributions sum to 0.15 percentage points = portfolio 2.17% − benchmark 2.02%.
- Risk contributions at current weights (Sep–Nov 2026, 3 observations) sum to 100%; maximum drawdown −1.40% (31 Aug to 30 Sep 2026); annualised volatility reads “Withheld — 5 of 12 monthly observations”.
- Drift preview: before-trade drift total 20.16 pp; after the full proposal 0.36 pp; with a 1.00 pp threshold only NVDA and BND trade, fees 12.4832, end cash 5,337.5168, residual 1.90 pp.
- Manual override “keep NVDA”: fees 11.5639, end cash 2,894.9361, NVDA residual drift +2.40 pp; with 6,000.00 cash to keep the override is refused and the earlier proposal is not retained.
- At 390 px, and in any export of the holdings, the selected snapshot (Nov 30, 2026 close), share counts and cash 12,750.00 give the same total 108,204.00 as at 1440 px.
- A holding link opened for a different project or paper account shows G04-S01.switched: it names the account now open (PF-01) and shows no balances from either account until the user chooses.
- Bots, external execution and subscriptions each render as a held decision with a disabled action; no working control exists for them at any width.
- Insights (G04-S15) for November 2026 list six observations, each naming its source valuation (Nov 30, 2026 close or the month-end history), period and definition, with “Learn more” opening the screen holding that definition; values equal those on drift, allocations, risk, attribution and performance (cash +6.78 pp, BND −9.19 pp, STR-04 +3.05 pp, three largest 55.22%, NVDA +0.69 pp, benchmark +0.67 pp). No confidence percentage or forecast appears; “Set alert” is disabled with “Not available — no event source”; states none, stale (December 2026 to date) and unavailable (price history not loaded) each show their own wording and never 0.
- Each screen is operable by keyboard alone at 1440, 390 and 320 px; every chart has an exact-values table. Screen-reader output and signed-in tenant paths still need validation and are not claimed.
