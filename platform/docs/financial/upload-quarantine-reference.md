# Upload quarantine and connector reference

Offline reference for [#1536](https://github.com/GenerativeFinance/gefi/issues/1536) and [#1539](https://github.com/GenerativeFinance/gefi/issues/1539). Every file, batch and party is fictional. No upload, storage, worker or institution connection uses it.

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

## Connector

- One read-only receivables feed. Batches apply in order, and a refused batch changes nothing.
- A gap stays recorded after it is filled. A correction is the next revision of the same record, and a deletion is explicit.
- The snapshot is usable only when it is complete and equals the institution's file, row by row.
- A notification carries a signed reference with an expiry, never data. Retry is bounded, and exhaustion is reported.

## Not done

- No isolated worker. The limits on size, rows, cells and expansion are in the parser. CPU and memory limits must come from the job that runs it.
- One lock stands in for database constraints. Nothing survives a restart.
- Workbooks need one visible sheet with dates stored as text. Native Excel dates are refused.
- No buyer has chosen a connector, so the fields are an assumption. No OpenAPI contract or client is generated.

## Reproduce

From `platform/evaluation/tests`:

```sh
PYTHONPATH=.. python3 -m unittest test_upload_quarantine_reference test_erp_connector_reference
```
