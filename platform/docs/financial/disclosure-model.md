# Disclosure fact projection1.1 contract

Refs #192. `services/quant-engine/declarations/disclosure-facts-1.1.0.json`
binds merged #420's actual `gefi_quant.disclosure_facts.disclosure_facts`, its
local import closure, component input/output JSON Schemas and both retained
reference studies. Registry-compatible version ID is `disclosure-facts-1_1_0`.
The producer and all frozen files remain unchanged. The declaration's exact
SHA256/byte length must be bound by a separately admitted execution adapter.
It does not activate a model or establish current jurisdiction/source access.

## Approved chain and figures

The [complete worked example](examples/disclosure-approved-chain.json) uses the
public synthetic `draft-between-approved-prior` case. Approved fy2025-v3
supersedes draftv2, which supersedes approvedv1. The selected comparative isv3;
the restatement base isv1. Drafts are retained as ignored identities and never
become approved facts. A draft above an approved head does not supersede it;
multiple approved heads, broken/cross-period links and cycles anywhere in the
supplied graph fail with a controlled error before a completed artifact exists.

The original v1 prior net income40000 minor units is400USD. Approved v3 is390USD,
so the restatement is−10USD. Current approved net income500USD changes by110USD;
relative change is the exact rational1100/39 percent, displayed28.205128 at six
decimal places. Prior filing stated income400 remains separately cited and
flagged `restated_since_filing`; it is not silently replaced by390. Prior text
is retained with its own SHA256 and untrusted-data status. Its instruction-like
text flag is heuristic; no flag is not evidence that text is harmless.

## Declared financial scope

Source money is signed64-bit canonical integer strings, with one currency and
explicit0–6 minor digits. Absolute differences use exact integer subtraction;
output currency facts are major-unit decimal strings. Relative change is percent,
not percentage points, with exact rational result and half-even display at
`places`0–12. Zero/negative prior values or negative current values leave relative
change unavailable with a reason even when the absolute change computes. A
missing metric emits a null critical change, not a zero estimate.

Current/prior date ranges are explicit and nonoverlapping. Every financial
version matches exactly one range; the prior filing period must equal the prior
range. No fiscal/calendar conversion or jurisdiction default is inferred.
Supplied `approved` status is caller-declared source metadata. It is separate
from enrolled reviewer action, accounting approval and filing applicability.

Normal computation requires all fields. The producer additionally enforces
semantic date equality/order, graph/ID uniqueness and payload resource bounds;
these schemas do not replace it or the accepted shared GroundingPayload/result
validators. A complete proof-required request blocks before financial validation,
returns `UNSUPPORTED_CAPABILITY` and emits no financial payload.

## Preserve both evidence scopes

The original five-case GF-M80 input/observation/protocol identities are pinned.
Its archive still names1.0.0. Compatibility replay explicitly maps **only** the
modelVersion string to1.1.0 and requires every other byte-level observation to
match; the archive and original experiment receipt are not rewritten. The
separate seven-case supersession regression pins1.1 behavior and errors. A
compatibility replay is not permission to attach a1.0 receipt to another registry
version: S01/S02's actual producer/version/engine/environment admission checks
still govern activation and result retention.

Neither numeric scope evaluates a language provider, professional reviewer,
applicable legal requirements or filing quality. `experimentStatus:not_run` on a
per-call result remains distinct from the registered experiment. Output keeps
`legalApplicability:professional_review_required`, `submission:not_performed`
and unsupported complete-workload proof.

Run from `platform`:

```sh
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests \
  python -m unittest discover -s evaluation/tests -p test_disclosure_declaration.py -v
```

The existing Python evaluation group collects this gate. It validates source/
study identities, both schemas, every retained outcome, full worked output,
independent figure/percentage recomputation, untrusted paragraph hashes, missing/
negative/zero-baseline cases, broken chains/periods, invalid units/assurance and
proof blocking. Shared canonical CI wiring is unchanged.

S01 owns declaration/activation, real scope grants and source admission; the
production `disclosures:<jurisdiction>:read` grant remains unprovisionable as
observed in #574/#580. The reader in #580 presents exact source chains/redlines/
gaps and retains failed/recovery evidence. Evaluated language and permitted
quality/legal review remain provider-owner prerequisites. #192 stays open.


Tested `2bfd9cc2839aa5a5e34b4aebbcb41df582bd2b82`:6 declaration tests and5 existing producer tests passed,
zero skips; all5 original and7 supersession reference outcomes are replayed
inside the declaration gate. Python3.11.14/jsonschema4.23.0 and exact declaration
identity/results are retained in
[`disclosure-declaration`](../../evaluation/results/disclosure-declaration).
