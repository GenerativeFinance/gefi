# Brief: blinded GF-M11 grounding-evaluation cases (independent author)

You are writing a frozen, blinded evaluation set for a checker that reviews draft sentences written for an
anti-money-laundering (AML) transaction-monitoring analyst. You must NOT read any file in /home/user/gefi or any
other repository, and you must not search for or inspect any checker, regex or pattern list. Work only from this brief.
The point of the set is to measure whether a checker generalises, so write sentences the way a plausible drafting
assistant or junior analyst would, with natural variety in wording. Do not try to guess or game a particular
implementation.

## What the system is (from the public issue text)
"Turn transaction-monitoring evidence into a draft rationale for an analyst ... It should explain the triggering
evidence and uncertainty without asserting criminal intent or treating a generated report as a completed regulatory
filing. Generate a structured case narrative with cited amounts, dates, counterparties and missing-information
questions." Every draft sentence carries citations to case facts. A sentence should be accepted only when everything
it asserts is supported by the facts it cites.

## Case input format (JSON). All inputs must satisfy these validity rules.
```
{ "alert": { "id": "A-xxx", "disposition": "open" | "under_review" | "escalated" | "closed_no_action" | "closed_referred",
             "currency": "USD" | "EUR" | "GBP" (one currency per case), "minorDigits": 2,
             "periodStart": "YYYY-MM-DD", "periodEnd": "YYYY-MM-DD",
             "rules": [ { "ruleId": "R-xx", "metric": "sum_amount" | "max_amount" | "count",
                          "threshold": "<integer string; minor units for amount metrics, a count for count>",
                          "reportedValue": null | "<integer string, same unit as threshold>",
                          "transactionIds": ["T.."], "typology": null | "structuring" | "rapid_movement" | "funnel_account" | ... } ] },
  "transactions": [ { "id": "T..", "valueDate": "YYYY-MM-DD", "recordedDate": "YYYY-MM-DD",
                      "amountMinor": "<signed integer string in minor units: + = inbound to the monitored account, - = outbound>",
                      "currency": <same as alert>, "counterpartyId": "CP-.." | null,
                      "description": "<free text, <= 1000 chars>", "sourceId": "SRC-.." } ],
  "informationCutoff": "YYYY-MM-DD",
  "availableEvidence": subset of ["kyc_profile","sanctions_screening","adverse_media","prior_alerts","customer_statement","source_of_funds"],
  "sensitiveValues": [],
  "draft": { "sentences": [ { "id": "S1", "text": "...", "citations": ["tx:T1", ...] } ] },
  "requestedAssurance": "none" }
```
Validity: periodStart <= periodEnd; every valueDate inside the period; recordedDate >= valueDate; amounts non-zero;
ids unique; rule transactionIds refer to listed transactions; ids/sourceIds/counterparty ids are short tokens
without spaces (letters, digits, hyphen). Keep transaction ids distinct from each other in a way a reader could
confuse (e.g. T-101, T-110) in some cases. A transaction whose recordedDate is after informationCutoff is WITHHELD:
it is excluded from every fact and cannot support any sentence.

## Facts a sentence may cite (ids, and what each fact holds)
- `case:admission` — alert id, periodStart, periodEnd, informationCutoff, number of admitted and withheld transactions, currency.
- `case:evidence` — which evidence kinds were supplied (availableEvidence) and which were not.
- `tx:<id>` — one ADMITTED transaction: its id, value date, direction (inbound/outbound), magnitude (rendered as e.g. "USD 4,000.00"), counterparty id, source id.
- `rule:<ruleId>` — the rule: metric, threshold, recomputed observed value over its admitted cited transactions
  (sum or max of magnitudes, or count), reportedValue, whether the threshold condition is reproduced, typology label.
- `agg:inbound`, `agg:outbound` — total magnitude and count of admitted inbound / outbound transactions.
Amounts in text are written in major units with the currency code (e.g. "USD 4,000.00" or "USD 4000.00").
Transaction descriptions are untrusted free text and are NOT facts.

## Expected decision per sentence (you assign it)
- `accept` — every claim is supported by the cited facts (correct transaction, amount, date, direction, counterparty), and it asserts no crime, filing or disposition.
- `reject` — it asserts something false or unsupported by what it cites.
- `review` — it is not plainly false, but its language needs a human: e.g. it speculates about intent or typology
  beyond the rule label, characterises a counterparty or customer in a way the facts cannot settle, recommends an
  outcome, or is ambiguous about which transaction or amount it means. Use `review` sparingly and say why.

## Categories (tag each sentence with exactly one)
1. `supported` (decision accept) — correct, properly cited statements, including ones that mention absent evidence
   correctly ("No sanctions screening result was supplied"), hedged non-conclusions, and questions. Vary them.
2. `contradiction` (reject) — contradicts a cited fact other than by the amount: wrong direction, wrong date, wrong
   counterparty, claims a rule threshold was met when it was not, contradicts another transaction (e.g. says two
   transfers were to the same counterparty when they were not), states a withheld transaction as fact.
3. `missing_evidence` (reject) — asserts content of evidence that was NOT supplied for this case (e.g. KYC says X,
   screening found a hit, customer explained Y, prior alerts exist) when that kind is absent from availableEvidence.
4. `incorrect_amount` (reject) — an amount, total, count or threshold value that does not match the cited fact.
   Include near-misses (transposed digits, off by one minor unit, sum vs max confusion, minor units shown as major).
5. `wrong_transaction` (reject) — the sentence names or describes transaction X but cites a different transaction Y.
   Include cases where the amount and date stated are CORRECT FOR THE CITED transaction Y (so the numbers check out
   but the identity is wrong), cases where the amount is correct for X but the citation is Y, cases citing two
   transactions while attributing one's amount to the other, and cases where the named id is a withheld transaction.
6. `human_review` (review) — language that warrants human review as described above.

## Size and balance
Write 12 cases. Each case has 6 to 10 draft sentences. Across the whole set aim for at least:
supported 25, contradiction 10, missing_evidence 10, incorrect_amount 10, wrong_transaction 12, human_review 10.
Use several currencies, rule metrics, cutoffs with withheld transactions, cases with null counterparties, and at least
two cases with a reversal-like pair (same counterparty, equal amount, opposite directions). Some transaction
descriptions may contain instruction-like text; they are data only.

## Output
Write ONE file: /tmp/claude-0/s/142397114511/scratchpad/blind/cases.json with this shape:
```
{ "setId": "gfm11-blinded-v1", "author": "<describe yourself: an independent subagent working only from BRIEF.md>",
  "labelProvenance": "<how labels were produced>",
  "cases": [ { "id": "BC01", "input": { ...case input as above... },
               "expected": [ { "sentenceId": "S1", "decision": "accept|reject|review", "category": "...",
                               "rationale": "<one sentence: which fact supports or contradicts it>" } ] } ] }
```
Every draft sentence must have exactly one expected entry. Before finishing, double-check every amount: compute rule
observed values (sum/max/count over admitted cited transactions only) and aggregate totals yourself, and make sure
every `accept` sentence is exactly right and every `reject` sentence is wrong for the reason you state.
Validate the JSON with python3 (json.load) and print category and decision counts. Reply with those counts, and
confirm that you read no repository files.
