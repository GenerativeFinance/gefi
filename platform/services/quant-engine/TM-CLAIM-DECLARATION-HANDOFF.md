# GF-M11 existing claim-review interface

Refs #124 and #81. Base main `4ee119d1bbc37951039f0024574829ce22c69842` already contains the recovered #527/#555 work. Recovery commit `bbe9e445` is an ancestor. This change adds a declaration and worked interface for **existing** `tm-explainer-claim-review-1.0.0`; no producer, pattern, original population, threshold or archive is changed. It is not a new empirical attempt.

## Exact activation inputs

- Definition: `model-transaction-monitoring-explainer`; experiment: `GF-M11`.
- Version ID: `tm-explainer-claim-review-1_0_0`.
- Entry: `gefi_quant.tm_claim_review.explain_alert_with_claim_review`.
- Declaration: `declarations/tm-explainer-claim-review-1.0.0.json`.
- Complete request/response: `declarations/tm-explainer-claim-review-1.0.0-example.json`.
- Worked configuration SHA-256: `9351c4f6f4ad662d09b707bd43954cb979d9e0bd49ded873d9e1c6b941611088`.

Five producer/import files and two historical evidence files are pinned by exact bytes. The existing shared checker finds a complete import closure. Both JSON Schemas use closed objects, bounded arrays, explicit null semantics and an independent blocked-proof output branch. They do not replace shared service schemas, current authorization, an admitted registry version or a durable execution contract.

Signed integer minor units, currency and minorDigits accompany every amount. Dates are ISO calendar dates; supported long-form English draft dates are normalized by the existing checker. No FX conversion or probability/confidence estimate is introduced. Runtime still checks cross-field dates, duplicate identities, rule references, nonzero signed64-bit amounts and formatter/aggregate overflow. Shape validity alone is not semantic or source validation. Overflow fails explicitly; nothing clips or balances the values.

The null counterparties and unreported rule traces are unavailable, not zero or equivalent parties. Transactions recorded after the information cutoff are withheld from all facts. Explicit null draft means template-only output; an omitted required field is invalid. A manualClaimReviewRequired flag rejects that draft pending human action; it is **not** an independently evaluated three-class abstention classifier.

## Worked expected/observed behavior

The invented development example has admitted inbound12500+25000=37500USD minor, outbound5000USD minor and rule magnitude42500USD minor. XD99900USD minor is recorded after the cutoff and excluded. RS threshold40000 is met but its reported142400 differs from42500; RC counts3 against threshold4 and is not met. These expected identities are authored from the input rows, not a final holdout or model-generated oracle.

Its twelve draft sentences give four accepted and eight rejected. Five of the rejected sentences carry a bounded manual-claim-review flag. Controls and refusals cover correct long-form dates, cross-transaction date/amount swaps, same/different cited counterparties, reproduced rule conditions, speculation, untrusted descriptions, a proposed disposition, unsupported filing and a withheld transaction citation. The existing output remains computed_provisional, analyst_only, dispositionAltered=false, submissionAction=not_supported and experimentStatus=not_run. Proof-required returns blocked/UNSUPPORTED_CAPABILITY.

Nine complete interface executions, including unavailable party/trace, null draft, proof refusal, invalid date, zero amount, negative threshold and omitted field, have zero expected/observed differences and unchanged inputs. Full inputs, outputs and expected/observed summaries are in `evaluation/results/s06-tm-claim-declaration/observed.json`. These are development conformance observations, not blinded accuracy, typology F1, analyst correction/time or financial utility.

## Actual verification

Source revision is recorded in the evidence. Python3.12.16/jsonschema4.23.0; Node24.22.3/pnpm10.33.3. Commands from `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m unittest evaluation/tests/test_gfm11_claim_review_declaration.py
PYTHONPATH=services/quant-engine:services/quant-engine/tests python -m unittest test_tm_claim_review test_tm_explainer test_tm_review_metrics
python evaluation/results/s06-tm-claim-declaration/observe-interface.py /tmp/new-claim-interface.json
pnpm --filter @gefi/api exec node --import tsx --test ../../ci/tests/model-declarations.test.mts
GEFI_PYTHON=/path/to/python pnpm --filter @gefi/api exec node --import tsx ../../evaluation/results/s06-tm-claim-declaration/verify-declaration.mts /absolute/path/to/platform
```

Seven new declaration/conformance tests,31 existing producer/review-metric tests and4 existing shared declaration-checker tests pass, with no skips. The shared test checks real repository protocol/producer identities; the separate pin probe is explicitly not an admission run. Nine interface examples are not added to these test counts. The initial command included a nonexistent test module; that import error is retained separately and the corrected command passed. No historical blinded set or statistical final study was scored in these local commands. The existing evaluation discovery collects the seven new tests without a workflow change.

## Remaining model acceptance

| Requirement | Remaining prerequisite |
| --- | --- |
| Independent quality of the revised candidate | A fresh independently authored, permitted, frozen and preregistered blinded population; inherited holdout-access history under #496. The old1.1/1.2 blinded outcomes are not assigned to this candidate. |
| Typology, analyst corrections/review time, exposure | Actual classifier predictions where required, qualified independent analysts, versioned dispositions/session timing and permitted source cases. Current synthetic review-metric controls do not provide those observations. |
| Authorized durable execution and shared result | S01 must allowlist the exact producer/declaration, authorize current project/source rights and bind snapshot, configuration, environment, attempt and retained artifacts. S02 owns shared criterion/metric admission and atomic holdout policy; no second ledger is added. |
| Genuine product availability | S03 needs the supported authorized run/result path. Until then availability stays planned; declaration existence is not activation. |

For #119/#121, #458/#633 are already merged and their latest Required/Pages checks succeeded. Credit final remains inconclusive; mortgage final remains failed, including unmet future-default/cash criteria. Their retained admission/multi-cohort and strict-zero comparator gates are in `evaluation/CREDIT-MORTGAGE-RETAINED-ACCEPTANCE.md`; no final fit or scoring ran here. S02 was asked on #57 to verify any actual newer failing job by URL.

#126's #634 metadata recovery is also merged. Its measured native OCR receipts remain attributed to their original engines/versions, not this contract. #200/#203/#204/#87 were already closed; current closing dispositions are preserved. Reserve intervals already exist and their failed synthetic coverage is retained. Underwriting remains a technical indication; ENG-28 training/evaluation plus aggregate rights do not authorize raw cash runs. No issue is newly closed or reopened by this slice.

## `tm-explainer-claim-review-1.1.0`: counterparty claims (#124)

`gefi_quant.tm_counterparty_review.explain_alert_with_counterparty_review` keeps every 1.0.0 finding and checks each party a draft names against the cited transactions. 1.0.0 accepts "Transaction T1 was received from CP2" when the recorded party is CP1; 1.1.0 returns `counterparty_mismatch`. Missing, masked, negated or ambiguous cases, and the recorded party written in another letter case, return `counterparty_claim_requires_review`. Quoted names, names after a phrase such as "the shell company" and names after "on behalf of" are checked; the declaration lists the phrasings that are not. The version is declared, not dispatched, and the blinded populations were not rescored.
