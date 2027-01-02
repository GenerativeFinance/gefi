# Evidence exports

An export is one approved result in one archive that a recipient can check without GeFi (#1267). It covers cash runs, valuation
runs and admitted GF-M experiments.

`GET /v1/projects/:projectId/evidence-exports/:kind/:id?scope=<use>`

`kind` and `id` name the result as in [evidence reviews](evidence-reviews.md). `scope` is the use the export is for. A review for
that use must have approved this exact evidence.

| Answer | When |
| --- | --- |
| 200, `application/x-tar` | The use is approved |
| 403 `evidence_export_review_missing`, `…_pending`, `…_rejected` or `…_stale` | The use is in that review state |
| 404 `not_found` | The caller may not read the evidence, or the result is not in the project |
| 400 `invalid_evidence_export_request` | The kind or the use is not one of the listed values |

`X-Contents-SHA256` is the digest of the archive's contents list. The same value is in the `evidence.review.exported` audit
event. Give it to the recipient separately: it lets them detect an archive that was rebuilt around other contents.

## What the archive holds

| Member | Content |
| --- | --- |
| `contents.json` | Each member's path, role, size and SHA-256 |
| `bundle.json` | The evidence bundle |
| `records/…` | The records the bundle references, as the canonical JSON its digests were computed from |
| `artifacts/output.…` | The output, byte for byte |
| `records/summary.json` | What the summary prints that no other record holds: the approved use, the state of every use, and the model evidence label |
| `summary.md` | Recorded fields in a fixed template. Every figure names its run, field, model evidence label and input origin |

Two exports of the same bundle with the same review and rights state are byte-identical. A new replay or decision changes the
bundle, and so the archive. A changed row in the model evidence register changes the label.

The output's bytes leave only if every dataset the run used permits `derived_artifact` today. Otherwise the archive holds the
output's digest with the snapshot and the reason, and the summary shows no figures.

## Check and reproduce

From `platform/`, after `pnpm install`, with no network:

```sh
pnpm evidence:verify export.tar --contents-sha256 "$X_CONTENTS_SHA256"
pnpm evidence:reproduce export.tar
```

`evidence:verify` checks the bytes ([details](evidence-export-verification.md)). `evidence:reproduce` rebuilds the bundle from the
records, runs the model again and compares the output. It needs the interpreter the original run used to answer `identical`. A file missing
from the checkout is refused by name.

A run made by the API image used that image's Python. To get `identical`, recalculate inside the same image:

```sh
docker run --rm --network none -v "$PWD:/checkout:ro" -v "$PWD/export.tar:/export.tar:ro" -w /checkout --entrypoint node <api-image> \
  apps/api/node_modules/tsx/dist/cli.mjs scripts/evidence-reproduce.mts /export.tar --python /usr/local/bin/python3.12
```

Someone with access to the project can name the run instead of a file:

```sh
GEFI_API_TOKEN=… pnpm evidence:reproduce <run-id> --api https://api.example --project <project-id> \
  --kind valuation_run --scope numerical_validation
```

It reads the export route above, so the same approval and permissions apply and the read is audited as an export. A refusal answers
`run_unavailable` with the status and code. The token is taken from the environment only, is never printed, and is sent only over
HTTPS or to this machine.

Someone who reproduces the venture round pack follows [this packet](reproductions/README.md).

Reading the archive also renders `summary.md` again from the records and refuses a difference (`export_summary_mismatch`). A use
shown as approved or rejected must have that decision among the archive's reviews (`export_review_state_mismatch`). Only
`--contents-sha256` protects the model evidence label, a pending or out-of-date state, and the id of the person who created the run.

## Limits

- An export says who approved what for which use. It is not a signature or a proof, and it grants no publication right.
- The records name people by their GeFi user id, without names or addresses.
- A run stored before manifest v2 (#1266), and an admitted experiment, record no input origin. Their summary says "Input origin not recorded".
