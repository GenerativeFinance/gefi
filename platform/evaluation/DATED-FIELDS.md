# Dated fields and the cutoff

`dated_fields.py` checks, one input field at a time, that a model does not use data from after its cutoff (#2309). It
adds to the shared leakage table in `tests/test_leakage_conformance.py`, which checks one record per entry point.

```bash
python evaluation/dated_fields.py                                    # the report, as JSON
python -m unittest discover -s evaluation/tests -p 'test_dated_fields.py'
```

**What is covered.** `dated-field-inventory.json` lists every dated field of five versions, found in their own input schemas.

| Version | Dated fields | Exempt | Tested |
| --- | --- | --- | --- |
| `vendor-risk-1.0.0` | 8 | 3 | 5 of 5 |
| `vendor-risk-1.1.0` | 12 | 4 | 8 of 8 |
| `filing-sentiment-1.0.0` | 2 | 0 | 2 of 2 |
| `payment-router-1.0.0` | 6 | 1 | 5 of 5 |
| `avellaneda-stoikov-replay-1.0.0` | 7 | 2 | 5 of 5 |

The exempt fields are lengths of time. No methodology owner has accepted an exemption yet, so each is marked `proposed`.
All other declared versions are listed as unreviewed, with the dated fields that their schemas show. They count as nothing.

**How a field is tested.** One record is placed just before, at and just after the boundary. Each time the model must use
it, refuse the input with a named code, or answer exactly as if the record were not there. In the last case the only
allowed difference is the listed diagnostics, and their new value is checked too. Lists are tried with the record first,
in the middle, last, and turned around. A replay is compared up to the event it had reached.

**What passing does not say.** Some inputs carry no time for a value, so no test can tell a late one from an early one.
Each version lists these under `cannotExpress`. Example: `vendor-risk-1.0.0` has no arrival date for evidence, so a
report that arrived late is used.

**Adding a version.** Classify each field that the report shows, give a reason, and add a case to `CASES` for every field
that is not exempt. A changed declaration, a new field or a removed one makes the test fail until someone looks again.
