# Paid-pilot proposal template

Status: **draft template, not reviewed by counsel** (Refs #1251, #1254 question 6).
Nothing in this file is an offer. No proposal based on it is sent before counsel has
reviewed a named revision of this file and the review is recorded in section 9. Sending and
contracting are owner actions. This template has no signature or acceptance block, and
neither it nor a filled copy authorises anyone (including an automated session) to send,
sign, accept or commit to a proposal on GeFi's behalf.

Placeholders are in `{{DOUBLE_BRACES}}`. A filled copy is kept only in the private store
#1255 part 2 names, never in this repository. No price, partner name or company figure is
written here.

---

## 1. Parties

- Provider: `{{CONTRACTING_ENTITY}}` (#1254 question 1; no entity is registered on
  14 December 2026, and the proposed default is to register before any payment).
- Partner: `{{PARTNER_LEGAL_NAME}}` (private store only; the repository uses the
  pseudonymous id `{{PARTNER_ID}}`).
- Governing law and jurisdiction: `{{GOVERNING_LAW_AND_JURISDICTION}}` (#1254 question 2;
  written by counsel, not decided).

## 2. Purpose

A fixed-scope pilot of one GeFi workflow, to measure whether it is useful enough to pay
for. The pilot is research and technology use only: no investment advice, execution or
order routing, custody, money movement or automated decisions about people (#1254
question 3; the proposed stance, not decided).

## 3. Scope

- Workflow: `{{WORKFLOW}}` (the one #1255 part 1 selects; proposed default: the venture
  round pack, GF-M32 VC method with GF-M38 runway to the round).
- Build: a named GeFi commit `{{COMMIT}}` on `{{ENVIRONMENT}}` (local build until a staging
  environment exists).
- Out of scope: other models, integrations, data feeds, custom development, availability
  commitments.
- Narrative outputs (GF-M77 to GF-M80) are not in scope (#1254 question 5).

## 4. Term and fee

- Term: `{{START_DATE}}` to `{{END_DATE}}`.
- Fee: `{{FIXED_FEE}}` `{{CURRENCY}}`, fixed, invoiced off-platform by the provider
  (#1255 part 2 proposed default; no on-platform payment exists). No trial, usage billing
  or creator reward is part of this pilot.

## 5. Data terms

- Inputs are fictional fixtures or numbers the partner invents during sessions, as in
  `workflow-test-protocol.md` section 4. The partner does not upload company figures, files
  or personal data.
- This stays so until GeFi's security gate (#1287) records "go" and a separate written
  amendment, reviewed by counsel, allows more.
- No partner data is sent to any third-party language model (#1257 row 5 proposed default).
- Results are kept in `{{RESULTS_STORE}}` and are deleted on `{{DELETION_TRIGGER}}`.
- Certification: GeFi is **not certified** under any security or privacy standard.

## 6. Success measures

The five measures of `workflow-test-protocol.md` section 6, each reported with its status
and reason when not taken:

| Measure | Target agreed for this pilot |
|---|---|
| Task time | `{{TARGET_TASK_TIME}}` |
| Result quality | `{{TARGET_QUALITY}}` |
| Review time | `{{TARGET_REVIEW_TIME}}` |
| Cost | `{{COST_COMPARISON_BASIS}}` |
| Renewal intent | `{{TARGET_RENEWAL}}` |

Targets are set with the partner before the first session and are not changed afterwards.

## 7. Responsibilities

- Provider: build, facilitation, measurement, deletion.
- Partner: an analyst and a different reviewer for each session; fictional inputs only.

## 8. Limitations

GeFi results are research outputs for qualified review. They are not advice. Features
marked unavailable, simulated or demo in the product are not in scope.

Liability, confidentiality and data-processing terms: `{{LEGAL_TERMS}}`, written by
counsel. This template states none of them.

## 9. Counsel review (required before any proposal is sent)

| Template revision (commit of this file) | Reviewed by (role, not name) | Review date | Outcome | Changes required |
|---|---|---|---|---|
| `{{TEMPLATE_REVISION}}` | `{{COUNSEL_ROLE}}` | `{{REVIEW_DATE}}` | `not_run` | — |

The proposal record (`partner-results.schema.json`, kind `proposal`) cannot leave the
`drafted` stage without `counsel_review_date`.

## 10. Revision log

| Revision | Change | Counsel review |
|---|---|---|
| first draft (#1348) | First draft (S01, 14 Dec 2026) | `not_run`: no counsel is named yet (#1254 question 6 open) |
| this commit | Jurisdiction and legal-terms placeholders; no-authority statement (S01, 15 Dec 2026) | `not_run`: no counsel is named yet (#1254 question 6 open) |
