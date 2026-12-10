# GF-M43 retained run metadata

Refs #155. Continuation of existing #900, original head
`aa3490e070fa363b7f9372b442e565365c4fc62f`, refreshed against main
`209dbde2054a62e0e4e741f6fc237f3af53fa164`. Final metadata source tested:
`dfc8466fc01f13de989e54485f10406fc22db21f`.

## Result and operating mode

`apps/api/src/model-results/infrastructure-run-metadata.ts` reads an existing
shared result/manifest/attempt/receipt and the existing `valuation_result`
artifact envelope through server-composed, current-authorizing read ports. It
performs no tariff, maintenance, cash, coverage or return calculation. The
supported metadata profile is the existing **indexed** input under
`infrastructure-indexed-tariffs-1.0.0`; it does not treat the historical
`infrastructure-1.0.0` as interchangeable.

The worked fixture uses the exact #717 retained input and complete observed
output, with existing permission-checking **reference in-memory repositories**.
This is not an authenticated HTTP run, deployed identity, durable PostgreSQL
admission or model activation. Environment/policy digests consisting of `b`/`c`
are explicit fixture placeholders. `datasets: []` contains no authorized
source snapshots. Those limitations are retained in every fixture result.

The actual existing execution-eligibility function returns **blocked /
`valuation_version_unsupported`** for a well-shaped fixture descriptor of this
version. That descriptor is not registered or activated; its serialization
fixture result is not activation evidence. Current main has no approved GF-M43
declaration or dispatch entry. The existing #900 UI's declared unavailable
execution remains accurate. No new authorized service run is claimed.

| Requested metadata | Bound facts in the fixture | Accepted-source state |
| --- | --- | --- |
| Concession | Completion 2027-01-01; concession end 2028-12-31 exclusive; termination null. Exact input/configuration and source paths retained. | `supplied_configuration_only`; approved concession-document revision unavailable. |
| Index publication | `synthetic-index`, lag 1; offsets −1/0/1 have values 100/160/240 and source labels `synthetic-older`/`synthetic-base`/`synthetic-later`, supplied availability dates 2025-12-31/2026-12-31/2027-12-31. | Caller labels/dates only; authoritative snapshot/vintage and approved policy revision unavailable. |
| Asset life | No explicit engineering asset-life field in the accepted version. | `unavailable_not_in_accepted_version`; years and revision null. Concession end/model horizon do not establish asset life. |

The publication policy and each publication have input source paths. The
reported `indexAvailability` and tariff-period identities must exactly match
those bound inputs. This is metadata reconciliation, not independent
verification of a provider's publication time or a rerun of tariff escalation.
The original adapter's strict-before-period timing checks remain unchanged and
pass their existing tests.

Generic manifest dataset bindings are returned as recorded; they do not supply
an implicit approved concession/publication/asset-life role mapping. The reader
therefore withholds source approval even when a generic binding exists. Model
implementation `sourceRevision` is kept separate from the unavailable legal or
engineering document revision.

## Later revisions cannot relabel the prior result

The selection pins result ID, model version, manifest ID and configuration
digest. Readback checks shared lineage, source/environment/data-version
agreement, the exact #717 engine, artifact bytes and the producer's
`configurationSha256` against the entire original input using the accepted
shared `canonical`/digest functions. No second canonical encoding was added.
Current evidence access is checked again after artifact retrieval.

The original fixture binds:

- Manifest `a4f790293c211f2ccb14161f7fda073b28f2f2fdc2b6855b2d6a3f647ba1368d`.
- Configuration `b5b6bd1ae1a694beef3e79c9157d8db6c480189d2c2c60f42214bc591e7ff3bf`.
- Input `26058711b9c8e19bee33d4c98afe2d86dc64aab60f0f8ffa2a2a656e053bdb89`.
- Artifact `cbf0c46c05cd2eb2441b9f2cb1cbc2c8d91afd4f404984a23149c2b0c261ffcc`.

An unexecuted later-source candidate changes the supplied index label/value/date
and concession end. It receives a different manifest/configuration and explicit
`different_binding_prior_result_not_current`. Original metadata and receipt
remain unchanged, and reopening them produces the same readback. The candidate
establishes neither execution nor approved source rights.

A separate attack fixture keeps the **same source label** while correcting its
value to 161 and supplied availability to 2027-02-01. Even after regenerating
manifest, envelope, receipt and result metadata, the old observed output is
rejected as `infrastructure_metadata_input_output_identity`. Updating a
publication date inside consistently rehashed output bytes instead is rejected
as `infrastructure_metadata_publication_or_period_binding`. These checks do not
prove arbitrary financial output or authentic source truth; the source-service
and durable result authority remain prerequisites.

## Executed checks

Final focused source: 12/12 tests, zero skips; normal API suite **198 passed,
one existing optional service test skipped**, zero failures. API typecheck
passes. The unchanged #900 consumer and combined navigation pass the normal web
suite **457/457**, zero skips. This continuation changes no UI behavior; the
main-refresh conflict was resolved by preserving both the infrastructure and
recapitalization Evaluation links. No new browser run is claimed.

Other unchanged checks pass: 16 producer/tariff/project-finance tests, six
merged #809 financial-readback tests, seven existing lifecycle tests and five
registered project-group tests. These reproduce existing synthetic conformance;
they introduce no new financial score, population, holdout or outcome.

The 12 metadata methods cover original bindings, explicit unavailable source/
asset-life states, later-source comparison/reopening, same-label correction,
publication substitution, undeclared asset life, selected manifest/configuration
substitution, legacy-version substitution, foreign scope, another-attempt
receipt, changed bytes, loss of current evidence permission after retrieval,
and the actual runtime eligibility refusal. Several methods contain paired
negative cases; method counts are not a count of independently measured prices.

Retained initial failures: two test-fixture assumptions (shared authorization
hides unavailable data as `not_found`, and a version descriptor requires an
evidence ID), TypeScript narrowing of an absent attempt, and a sandbox full-API
run with denied loopback listeners/default unsupported Python. Fixture/code
corrections and the configured Python3.12/local-listener rerun are retained.
No test, authorization rule or producer contract was weakened.

[Evidence index](evidence/infrastructure-run-metadata-2026-12-08/index.json)
contains complete original/later/readiness fixtures, current and earlier logs,
17 artifact and 19 source identities. Original reference digests are unchanged:

- #717 indexed archive: `cf10202235c93805864ff3f29a521c3d7da5f440c13d98c7ca62b4b2d1bd7d8a`.
- Original infrastructure study: `5ab348bcee39f5b8accc0e3437dec550b1f190029214d633aef0a6c4c78fcfa0`.
- #900 public lifecycle asset: `50269b555d16147443076724ccbd20d1f993cddbce8aa69c964d54158b65b5f7`.

## Replay

From `platform/`, using Node24.22.3, pnpm10.33.3 and Python3.12.14:

```sh
pnpm --filter @gefi/api test src/model-results/infrastructure-run-metadata.test.ts
pnpm --filter @gefi/api typecheck
GEFI_TEST_PYTHON=/absolute/path/to/python3.12 pnpm --filter @gefi/api test
pnpm --filter @gefi/web test
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_infrastructure_result_readback.py -v
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_infrastructure_lifecycle_reference.py -v
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_gfm_s03_project.py -v
```

`TEST_INFRA_METADATA_EVIDENCE=<fresh-directory>` on the focused command writes
the three complete metadata fixtures without overwriting an existing attempt.
The focused test imports no financial producer; it reads pinned archived
inputs/output. Original producer tests remain under the existing quant entry.

## Precise owner gates and closure decision

#809 is merged (`bd0ca56e`, head `aa2585a8`) and its six tests are now used
directly from main. Coordination for this continuation is on
[#809](https://github.com/GenerativeFinance/gefi/pull/809#issuecomment-7533780875)
and #57. No foreign branch, producer, tariff policy, maintenance calculation,
shared schema, migration, ledger or CI wiring was changed.

The smallest remaining source handoff is an **owner-reviewed, versioned mapping**
from this model's concession/publication/asset-life fields to the existing
authorized snapshot/schema/policy identities, with applicability and correction
lineage. A source ID string or arbitrary dataset attachment is insufficient.
The owner may use the existing manifest-parameters/policy mechanisms under a
reviewed declaration; this module defines no competing source registry or
admission format. Explicit asset-life facts require owner-approved metadata or
a model/declaration version; they cannot be inferred from the analysis horizon.

Runtime adoption, activation, current source rights and durable per-attempt
receipts remain S01 operations. Complete approved concession/termination,
grace/default/distribution/accounting terms and permitted empirical data remain
separate original #155 gates. No approved execution/source-context candidate
has been supplied in response to coordination.

The original collected numerical criterion remains satisfied. This slice adds
inspectable version/provenance/missingness controls and a truthful unavailable
execution state; it does not satisfy the complete declaration, authorized-run,
service attempt/retry or private UI/review/export acceptance criteria. Keep
#155 open and use Refs #155.
