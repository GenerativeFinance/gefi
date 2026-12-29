# Upload quarantine and connector reference

Offline reference for [#1536](https://github.com/GenerativeFinance/gefi/issues/1536) and [#1539](https://github.com/GenerativeFinance/gefi/issues/1539). Every file, batch and party is fictional. The stored CSV upload below follows the same rules in the API. The connector is still offline only.

The code is `upload_quarantine_reference.py` and `erp_connector_reference.py` in `platform/evaluation/`.

## Upload

- A grant is bound to one tenant, project, person, purpose, size and digest, and lasts at most an hour. Parts can be sent again. Different bytes for the same part are refused.
- Completion checks the size, digest, format and current source permission. Two uploads of the same content in a project admit one.
- Formulas, macros, external links, hidden rows, columns and sheets, merged cells and XML document types are refused. Nothing is evaluated or silently dropped.
- Number and date formats are declared. They are never guessed. `1.250` in a two-decimal currency is refused, because it may mean 1.25 or 1250.
- Each amount keeps its sheet, cell, row and original text.
- The institution supplies the opening and closing totals and the row count. Any difference is an exception, and no difference is waived.
- An exception is resolved by a corrected file that names the earlier one, with an owner and reason. A second person then admits it. Only admitted files are selectable.

The [25 cases](../../evaluation/fixtures/upload-quarantine/cases.v1.json) state their totals or refusal before parsing.

## Stored upload

CSV files go through the API at `/v1/projects/:projectId/dataset-uploads`. The code is `dataset-uploads.ts` and `dataset-upload-routes.ts` in `platform/apps/api/src/`, the reader is `ledger-upload.ts` in `platform/packages/schemas/src/domain/`, and the tables are in migration `0069_dataset_uploads`.

| Step | Request | Who |
| --- | --- | --- |
| Grant for one file, dataset, purpose and at most 60 minutes | `POST …/dataset-uploads` | `datasets:write` and a current provider grant |
| Send or resend a part of at most 256 kB | `POST …/:uploadId/parts/:number` | the person named in the grant |
| Verify size, digest and rights, then queue | `POST …/:uploadId/completion` | the person named in the grant |
| Read and reconcile | `POST …/:uploadId/checks` | `datasets:write` |
| Admit or reject the exact digest | `POST …/:uploadId/reviews` | `results:review`, never the uploader |
| Delete the bytes and end the upload | `POST …/:uploadId/withdrawal` | `datasets:write` |
| End abandoned grants and delete their parts | `POST …/expirations` | `datasets:write` |
| List, and read normalized rows with source cells | `GET …`, `GET …/:uploadId/rows` | `datasets:read`; only admitted files without a write or review permission |

- Admission creates one dataset snapshot, `upload-<uploadId>`. Before that nothing is selectable. A correction of an admitted file is a new snapshot that names the earlier one.
- The source right, the policy and the uploader's own permission are checked again at completion, at the check and at admission. Reading rows checks the policy again.
- Withdrawing an admitted file blocks its snapshot with `source_file_withdrawn` wherever the current right is asked.
- The database repeats the order of steps, the independent reviewer, and the rule that bytes exist only with the record that names their digest.
- Two formats: `ledger-csv-v1` for ledgers, and `dated-csv-v1` for published figures with their corrections ([dated input view](dated-input-view.md)). A dated file is compared with the stated row count and the exact sum of each unit. Its times need an offset that is correct for the named zone.
- The reader reaches the predeclared outcome in the 15 CSV and 3 ERP text cases. It refuses cells that start as formulas, so none can reach a later export.

Limits of the stored upload:

- CSV only, at most 2 MB and 5,000 rows. The seven workbook cases stay in the Python reference.
- The reader is bounded but runs in the API process. It is not an isolated job ([#1521](https://github.com/GenerativeFinance/gefi/issues/1521)).
- Nothing calls the expiry request on a timer.
- Backups keep deleted bytes until they expire. The [exit package](../operations/customer-exit.md) contains uploaded bytes when the current terms permit the raw records.
- Synthetic data only until [#1287](https://github.com/GenerativeFinance/gefi/issues/1287) records the gate.

## Connector

- One read-only receivables feed. Batches apply in order, and a refused batch changes nothing.
- A gap stays recorded after it is filled. A correction is the next revision of the same record, and a deletion is explicit.
- The snapshot is usable only when it is complete and equals the institution's file, row by row.
- A notification carries a signed reference with an expiry, never data. Retry is bounded, and exhaustion is reported.

## Not done in the reference

- No isolated worker. The limits on size, rows, cells and expansion are in the parser. CPU and memory limits must come from the job that runs it.
- One lock stands in for database constraints. Nothing survives a restart.
- Workbooks need one visible sheet with dates stored as text. Native Excel dates are refused.
- No buyer has chosen a connector, so the fields are an assumption. No OpenAPI contract or client is generated.

## Reproduce

From `platform/evaluation/tests`:

```sh
PYTHONPATH=.. python3 -m unittest test_upload_quarantine_reference test_erp_connector_reference
```

The stored upload needs a local PostgreSQL 16 and an unprivileged user. From `platform`:

```sh
scripts/test-dataset-uploads.sh
```
