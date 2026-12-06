# Hosted financial artifact readback — 6 December 2026

S02 handoff to S01, S05 and S06; Refs #73, #86, #93, #427 and #503.
These are retrieved public synthetic CI records. This readback performs no project
adoption, activation, release, payment or financial-use approval.

## Retained run and bytes

- [Financial run 47639454081](https://github.com/GenerativeFinance/gefi/actions/runs/47639454081), source `5ff479024c663ce0b30f6a3cf3c5f1f4259e8388`.
- [Job 146050233334](https://github.com/GenerativeFinance/gefi/actions/runs/47639454081/job/146050233334) passed production, download and downloaded-byte verification.
- Artifact `financial-conformance-summary`, ID `15984097445`: 1,829,651 archive bytes, SHA-256 `886a035e27fd3d36d70d51b6d8bddd056c0d1d5b6d6d7470c1e6b4d0e79e20ec`; hosted retention ends 13 December 2026.
- Safe extraction yielded 168 files. All 84 entries in `uploaded-sha256.txt` matched downloaded bytes and the same-run job log. The archive digest covers the entire archive; not every file has a separate checksum-list entry.
- The unchanged bundle verifier accepted all 41 bundles. All 41 observed JSON records matched `verified-bundles.jsonl`, comparing `file` by basename because the download directory differs. GF-M38's verification record also matched the producer job log.

The authenticated local GitHub CLI downloaded these bytes successfully. An older
cloud proxy's HTTP 403 does not describe this authorized route.

## Reproduce retrieval and verification

Use an isolated checkout of the source above, install its frozen dependencies,
and run the following from its `platform/` directory. `readback/` is an output
directory, not an evidence input. These commands need authenticated read access
to GitHub Actions artifacts; after expiry use the retained archive and checksum.

```sh
mkdir -p readback
gh api repos/GenerativeFinance/gefi/actions/artifacts/15984097445/zip > readback/financial.zip
python3 - <<'PY'
from pathlib import Path
import hashlib, stat, zipfile
p = Path('readback/financial.zip')
assert p.stat().st_size == 1829651
assert hashlib.sha256(p.read_bytes()).hexdigest() == '886a035e27fd3d36d70d51b6d8bddd056c0d1d5b6d6d7470c1e6b4d0e79e20ec'
with zipfile.ZipFile(p) as archive:
    assert sum(i.file_size for i in archive.infolist()) < 128 * 1024 * 1024
    for i in archive.infolist():
        path = Path(i.filename)
        assert not path.is_absolute() and '..' not in path.parts
        assert not stat.S_ISLNK(i.external_attr >> 16)
    archive.extractall('readback/financial')
root = Path('readback/financial')
lines = (root / 'uploaded-sha256.txt').read_text().splitlines()
assert len(lines) == 84
for line in lines:
    expected, name = line.split('  ', 1)
    file = (root / name).resolve()
    assert file.is_relative_to(root.resolve())
    assert hashlib.sha256(file.read_bytes()).hexdigest() == expected
print('84 file checksums verified')
PY
pnpm --filter @gefi/api exec tsx ../../ci/gfm-admission-bundle.mts \
  "$PWD"/readback/financial/gfm-admissions/*.json > readback/observed-bundles.jsonl
gh api --allow-escape-sequences repos/GenerativeFinance/gefi/actions/jobs/146050233334/logs > readback/job.log
python3 - <<'PY'
from pathlib import Path
import json
root = Path('readback')
def records(path):
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    for row in rows:
        row['file'] = Path(row['file']).name
    return sorted(rows, key=lambda row: row['experimentId'])
assert records(root / 'observed-bundles.jsonl') == records(root / 'financial/verified-bundles.jsonl')
assert len(records(root / 'observed-bundles.jsonl')) == 41
log = (root / 'job.log').read_text()
assert all(line in log for line in (root / 'financial/uploaded-sha256.txt').read_text().splitlines())
print('41 verified bundle records and 84 logged checksums matched')
PY
```

The log is saved as inert data; `--allow-escape-sequences` permits downloading
GitHub's ANSI-containing log, not executing it. Retain the ZIP, checksum list,
verification JSONL and job log together. A rerun produces a distinct record;
never relabel this run as a later checkout or overwrite a historical attempt.

## GF-M38 adoption input and actual API

The downloaded GF-M38 bundle has registry version `runway-1_0_0`, manifest
`778d7bcfab4ccdf35fe034306e42ade9bf7c9b6c4c58c988cb1076567f65019b`,
and report length 7,360 bytes with SHA-256
`5301bb62ace86635209d24a31404604d7c45ecf0ea481a9bce46fa1dfbf0c7d9`.
Its producer is 4,597 bytes with SHA-256
`0cdc98aabe7602421f2b05be8fb78b4e2a7a7fdf791ce66376289086ebc3a075`.
An actual call to `adoptionInput(bundle, producerBytes)` accepted those bytes;
appending a newline to the producer was refused with `gfm_bundle_producer_bytes`.
This verifies input preparation only. No adoption HTTP request was executed by
this readback.

The supported write is `POST /v1/projects/{projectId}/model-evidence/admission-bundles`.
Send the exact bundle JSON bytes, not the ZIP, report alone or helper return object.
The optional `X-Content-SHA256` is the SHA-256 of those bundle bytes. Authenticate
normally with project `runs:write` and `evidence:write` grants. S01's PostgreSQL
API must have trusted `GEFI_SOURCE_ROOT` pointing to its served `platform/`
checkout; an unset adoption runtime returns 503. The server checks its producer
bytes, verifies the bundle and re-records the evidence in the authorized project.

Identical authorized adoption is idempotent (200); new adoption is 201; changed
adoption identities conflict (409); invalid bundles are 422. A caller who is not
an organization owner/admin receives 403; missing project grants or an unknown
project receive 404. S01 owns this implementation in `apps/api/src/admission-bundle-adoption.ts`
and `project-model-routes.ts`. Adopting does not activate a model. Registry
admission and owner/admin activation must bind the same version, engine and
environment before model use. Preserve unavailable, revoked and superseded
states. See [model capabilities](model-capabilities.md).

## Evaluation and durable parity handoff

The [bound holdout example](../../evaluation/examples/bound_holdout.py) executes
the existing harness with frozen attempt `frozen-v1`, complete test population
`test-a,test-b`, and labels from the admitted synthetic snapshot. Run from
`platform/`: `PYTHONPATH=evaluation python3 evaluation/examples/bound_holdout.py`.
Observed model MSE is 0.125 versus baseline 6.5 USD² for two observations. The
retuned child records `v1/frozen-v1` in its overlapping ancestry. This is a small
reference example using an in-memory ledger, not a fresh empirical model study
or concurrent durable admission. Existing registered outcomes remain untouched.

For a fitted empirical evaluation on a declared synthetic population, S06 can
inspect [the registered credit study](../../evaluation/GFM06-CREDIT-CALIBRATION.md),
its frozen protocol and `results/gfm06-credit-calibration/final-attempt-1.json`.
It fits the actual scorecard on training lenders/dates and compares held-out
predictions to the training default rate. The retained attempt is **inconclusive**,
not a passing model. Its report SHA-256 is
`ceab0b7fb1afd20da939054944e6eb0287ba44d39cf5bd957106c82a138dad59`.
The existing regression selection passed 13/13 in this continuation:
`PYTHONPATH=evaluation:services/quant-engine python3 -m unittest discover -s evaluation/tests -p test_credit_calibration_experiment.py`.
This command checks the existing study; it does not register a new attempt.

S01's required atomic operation locks a pre-existing protocol-family row keyed
by `(tenant, project, protocol)` with `SELECT ... FOR UPDATE` in one transaction.
Version registration and holdout consumption must both use that lock. Verify
authenticated current snapshot access, immutable version/parent, frozen attempt
roster and snapshot/split digests; gather all overlapping ancestor uses (including
through a disjoint immediate parent); insert consumption unique on
`(tenant, project, protocol, version, attempt)`; enforce one use for a version
without a frozen roster under the same lock. Commit before issuing a holdout
read handle. A worker failure retains its slot. Idempotent retry recovers only
the identical authorized record; it cannot grant another read. At scoring,
verify complete split population and admitted labels again.

Durable parity cases for S01: same identifiers in two tenants retain different
artifact bytes; foreign backing artifacts are refused; concurrent duplicate
admission returns the original record; revoking A leaves B usable; denied
read/replay causes zero producer calls, new attempts, receipts and outputs;
dump/restore preserves both tenants and the revocation. #479 includes #483's
source-rights/revocation behavior. The four corresponding schema test files
passed 63/63 on `b0ba8a9f`. #524 supplies the merged PostgreSQL counterpart;
its older execution is not a fresh database execution on this readback's SHA.
