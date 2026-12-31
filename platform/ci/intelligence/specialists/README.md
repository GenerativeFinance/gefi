# INT-10 offline specialist reference

All five roles use the same typed dispatcher, a closed table of deterministic
functions, and an operator-supplied knowledge snapshot. This Python reference
runs locally with the standard library. Its scope is synthetic research and
read-only receipts. The product API still owns identity, authorization,
model execution, and institutional decisions.

| Role | Allowed tools and evidence | Escalation |
| --- | --- | --- |
| Corporate finance (#1651) | Periodic DCF with a domain methodology, and a working-capital bridge with an exact model/version reference | Corporate model owner |
| Quant, derivatives and econometrics (#1652) | European calibration bounds with an exact model/version reference, and domain point-in-time selection with publication and availability clocks | Quant method review |
| Portfolio and risk (#1653) | Long-only box feasibility with an exact model/version reference, and equal-probability loss VaR/ES with a domain convention | Portfolio risk review |
| Financial data and reporting (#1654) | Domain ledger balance and exact model/version report-lineage readback | Financial controller or report evidence owner |
| Federation, security and platform (#1655) | Separately granted subroles for privacy-accounting readback, verification-status readback, infrastructure binding review, and secure-review receipt readback | Privacy, verification, platform or security owner |

### Policy versions

A policy is one closed tool table with a digest that every receipt records. Version 1 is the 12 tools above. Version 2,
the current one, keeps them and adds the 14 methods in `../specialist_methods/`:

| Role | Added with a domain method reference | Added with an exact model/version reference |
| --- | --- | --- |
| Corporate finance | `capital-cost`, `enterprise-value` | `cash-conversion` |
| Quant, derivatives and econometrics | `vintage-panel`, `split-leakage` | `option-price`, `calibrate-volatility` |
| Portfolio and risk | `scenario-tail` | `minimum-variance`, `stress-loss` |
| Financial data and reporting | `schema-check`, `vintage-match`, `journal-check` | `report-provenance` |

A published version never changes, because retained studies pin its digest. To add or change a tool, add a version. The
caller selects the policy; a request cannot. To roll back, make the earlier version current again.

`dispatch.Grant` comes from a trusted local caller and contains a pinned
repository revision, allowed role and subrole pairs, and permitted model
identities and versions. Request data has no authority to change that grant.
`Library` accepts an operator-supplied snapshot of admitted synthetic
references. Domain references specify the exact role, subrole, method and
source revision. Model references also specify the exact model identity and
version. Retrieval returns a single record only after confirming the scope
and the canonical payload's SHA-256. Missing, stale, ambiguous and mismatched
knowledge produces an abstention. The caller remains responsible for
authenticating grants and refreshing source rights and revocations.

The dispatcher accepts only registered tool functions and typed arguments.
Tool payloads and evidence remain data. Available capabilities exclude shell,
network, export, publication, trading, deployment, production access,
credential handling, native verification, and external tool calls. Retained
verification outcomes apply to the named subject and exact artifact. Privacy
readback preserves conditional accounting separately from deployment
qualification. Configuration review checks only a supplied binding list
against a reviewed synthetic list. A readback refuses a retained record
that has a missing or unknown field (`reference_fields_unsupported`), so a
record marked revoked, withdrawn or invalid never reads back as passed.
Every other tool uses its reference only to admit the method. That reference
must be exactly `{"synthetic_method": "<tool>"}`; any other content is refused
(`reference_method_mismatch`), so a withdrawn or different method never runs.

Financial outputs preserve exact rational values in the supplied minor unit.
DCF uses periodic backward recursion with `flows_minor[0]` at time zero.
The working-capital bridge uses receivables plus inventory less payables and
reports the opposite cash effect. European call and put bounds use a common
forward/discount convention and return an unavailable volatility. Vintage
selection assumes one series and chooses the newest published and delivered
revision within the cutoff. Portfolio feasibility checks only whether
long-only weight boxes can sum to one. Tail risk uses the lower quantile and
integrates the worst probability mass, taking fractional mass at a tied VaR.
Ledger controls cover a single currency. Report readback preserves the
separate human review state.

The canonical model catalogue identifies relevant use cases such as GF-M49
working capital, GF-M01 macro vintages, GF-M02 portfolio optimisation and
GF-M78 reports. The reference functions do not activate those catalogue
models. INT-08 numerical-oracle work and INT-09 runtime qualification remain
separately attributed. This synthetic slice uses closed formulas checked by
hand or independent fixture expectations.

A refusal records the relevant escalation owner. A successful receipt
identifies the request digest, policy, source revision, operation, and
exact evidence selected. SHA-256 identities provide reproducibility, while
independent review and trusted admission supply authority.

## Requests from the GeFi application

`application.py` is the contract through which the application asks for a specialist for one exact model version. The
request names the project, the model version, the tool, the datasets with their digests and use, and the evidence the
caller needs. The answer repeats them, with the qualification it relied on and the tool's receipt.

| Part | Comes from |
| --- | --- |
| Request | The application. It has no authority and can only ask for more evidence |
| `Entitlement`: project, model versions, roles, datasets and uses | The application's own session, never the request |
| Qualification records and revocations | The operator. A revocation list that cannot be read refuses |

A qualification covers one model version, tool, tool table and source commit. It always needs `independent_reference` and
`independent_review`, and no setting removes them. **No independent review is recorded today, so every real request is
refused.** A refusal lists each failed check.

The answer marks the arguments as `not_verified`: this module cannot see where the numbers came from, so the caller that
loads the data must bind it to the dataset digests. Training is not a permitted use. The records are digested, not signed,
so the caller must read them from a store that the request cannot reach.

`packages/schemas/src/domain/specialist-request.ts` is the same request shape for the application. Both sides run the cases
in `fixtures/application-v1.json`. The application must send the parsed request, not the text it received, because
`JSON.parse` reads `1.0` as 1 and Python does not. No API route uses the contract yet.

Run from the repository root.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m unittest discover -s platform/ci/tests -p 'test_intelligence_specialists*.py' -v
```

This standalone package has no service registration. Reverting its change
removes the offline reference and tests.

## Where the arguments come from

`application.py` does not check where the numbers in `arguments` came from. `field_mapping.py` does, for one pilot: the
explanation of a stored GF-M38 run (`runway-1.0.0`). A caller names a field and states its value, scale, unit, currency,
basis and period. The value is read from the admitted run, and any difference refuses, so an equal amount from another
month, currency or forecast does not pass.

| Input | Comes from |
| --- | --- |
| Request: run identifier, field names, stated values | The caller. An extra key, such as an origin or a qualification, refuses |
| Session: organization, project, model versions, accepted evidence states, age limit, withdrawals | The application's own session |
| Admitted run: engine digest, data revision, purposes, state, inputs, results | The store that admitted it, sealed with a digest |

- **Basis.** `supplied` was typed in or imported, `calculated` follows from supplied values only, `projected` is a forecast.
- **Amounts** are text in minor units. Runway is the exact ratio that the engine reports, such as `1200000/100000`.
- **Evidence state** is `unverified`, `simulated` or `human_reviewed`. The mapping repeats it and never raises it.
- **Two checks.** `run` checks when the fields are selected and again just before the tool. A refusal never calls the tool.
- **One reason.** A refusal gives the first failed check. A run of another project reads the same as a run that does not exist.

`packages/schemas/src/domain/specialist-field-mapping.ts` is a separate implementation for the application. Both are held to
`fixtures/field-mapping-v1.json`, where the GF-M38 engine calculated the run. After changing the run, rebuild the expected
mapping with `python3 ci/tests/test_intelligence_specialists_field_mapping.py --write`.

Limits: the caller must build the session and read the records from a store that a request cannot reach. A profitable company
has no finite runway, so its explanation is refused (`value_absent:static_runway`; see the next section). No route, tool or language model uses
this, and a mapping says nothing about whether the supplied amounts are true.

## A run without current net burn

The engine stores no months when monthly payments are not above monthly receipts. That is a known answer, not a missing one.
`runway_outcome.py` reads a stored GF-M38 run and returns one of three states:

| State | Meaning |
| --- | --- |
| `finite` | Months as an exact fraction: opening cash / net burn. No opening cash gives `0/…`, which is still finite |
| `no_current_net_burn` | Payments are not above receipts today, so no number of months exists |
| `unavailable` | One stable reason, such as `missing:currentNetBurnMinor` or `status_contradicts_net_burn` |

- A missing, malformed or contradicting field is always `unavailable`, never "no burn".
- `zero_cash` is reported beside the state and only within `horizon`. A run without current net burn can still reach zero
  cash through a dated payment or falling receipts, so the state promises nothing about later dates.
- The specialist mapping is unchanged and still refuses such a run before any tool is called. Accepting it needs a reviewed
  version on both sides.
- The caller checks access first. The reader checks the seal, the version and the inputs, not the caller's rights.

`packages/schemas/src/domain/runway-outcome.ts` is a separate implementation; the website uses it for the sentences beside the
result. Both are held to `fixtures/runway-outcome-v1.json`, where the engine calculated the runs and the expected answers are
typed in. After changing an input there, run `python3 ci/tests/test_intelligence_specialists_runway_outcome.py --write`.

## Rehearsed explanations

`fixtures/runway-rehearsal-v1.json` holds one handwritten explanation of a stored GF-M38 run and the changes that must be
refused (#2266). The application checks it in `apps/api/src/generative/runway-rehearsal.ts`, as `docs/runway-rehearsal.md`
explains. There is no Python copy, because the check needs the stored run.
