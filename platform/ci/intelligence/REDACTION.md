# Secret redaction and classification (#1617)

Parent: #1595 (GEFI-INT-03). Contract: `gefi.ci-intel.redaction.v1`. Status: **sidecar, not wired**. Nothing in
`run.py`, `aggregate.py`, `.github/workflows/*` or the `Platform / Required` check calls this code.

`redaction.py` redacts a record **before** it is written durably, embedded or given to a model. It is standard library
only and runs on Python 3.11 or later.

## Where this sits

```
collector (#1614) → bounded extraction + strict JSONL (#1616) → redact_record (this) → queue (#1619) → storage / index / model
```

Nothing downstream of `redact_record` may see an unredacted record. Upstream of it, records may still contain
secrets; the #1616 reader is written so that its errors never echo record content for that reason.

## Classification

Every field path in a record must have a rule. A path with no rule is refused (`unclassified_field`), so a new
upstream field fails closed until someone classifies it.

| Class | `persist` | `embed` | `model` | Notes |
|---|---|---|---|---|
| `attribution` | kept | kept | kept | Must match its format exactly (`repository`, `sha`, `digest`, `schema`, `timestamp`, `positive_int`); otherwise `attribution_invalid`. |
| `public` | scanned | scanned | scanned | Every string is scanned and matches are replaced. |
| `internal` | scanned | scanned | `[WITHHELD:internal]` | Logs and environment blocks, for example. |
| `secret` | `[REDACTED:field]` | `[REDACTED:field]` | `[REDACTED:field]` | Replaced whole, including objects and arrays. |

Paths: `a.b` for an object field, `a[]` for each array element, `a{}` for the values of a map with free keys (for
example environment variables). Map keys are scanned and redacted like values. A map whose values are `secret`, or
`internal` for the model sink, is replaced whole, keys included.

The policy is supplied by the caller and belongs to the owner of each record schema (#1609 PR #1665, #1611 PR #1673).
This PR ships no production policy; the tests use a synthetic one.

## Detectors

`private_key` (also an unterminated block), `github_token`, `aws_access_key_id`, `slack_token`, `slack_webhook`,
`stripe_key`, `google_api_key`, `npm_token`, `llm_api_key`, `jwt`, `authorization` (header value), `bearer`,
`url_userinfo`, `cookie` (`Cookie:` and `Set-Cookie:` values), `cli_credential` (`-u user:password`,
`--password value`, `--api-token value` …), `credential_assignment` (`*TOKEN*=`, `*SECRET*:`, `*PASSWORD*=`, `X-Auth*:` …; at least 8 characters, and a quoted value may contain spaces), `high_entropy` (32+ characters
mixing lower case, upper case and digits, Shannon entropy ≥ 4.2), and `known_secret`.

`known_secret` matches literals the caller registers (for example the values configured for a runner), together with
their URL-encoded and base64 forms. Literals must be at least 8 characters.

A match becomes `[REDACTED:<detector>]`. The marker names the detector only: no hash, prefix or length of the secret,
because any of those would let someone confirm a guess. `findings` lists `{path, detector, count}` and never a value.

## Fail-closed checks

| Reason | When |
|---|---|
| `unclassified_field` | a field, key or scalar has no rule. An undeclared key appears as `<undeclared-key>` under the nearest declared parent. |
| `attribution_invalid` | an attribution value does not match its format |
| `residual_secret` | after redaction, the serialized output (both `ensure_ascii` forms) still matches a detector or literal |
| `value_type_refused` | a value is not JSON (bytes, for example) |
| `policy_invalid`, `sink_invalid`, `literal_invalid` | bad configuration |

## Logs and file names

- `Redactor.redact_log(text)` removes private-key blocks across lines first, then redacts each line.
- `Redactor.redact_filename(name)` redacts each `/` component and replaces anything outside `[A-Za-z0-9._-]` with `_`,
  so a redacted name is still a safe file name (`REDACTED-github_token`). The name is never absolute, and `.` and `..`
  become `_`.

## Operations

- **Recovery:** redaction is a pure function. Re-run it on the quarantined input; nothing is stored here.
- **New detector or literal:** reprocess records still in quarantine. Records already persisted were redacted by the
  older rules. If a new detector finds secrets in them, purge and reprocess those records from quarantine; do not
  patch them in place.
- **Rollback:** delete `redaction.py`, this file and `tests/test_intelligence_redaction.py`. Nothing else imports them.

## Verification

From `platform/ci`:

```bash
python3 -m unittest tests.test_intelligence_redaction
```

Synthetic canaries are built at runtime from a fixed seed, so no token-shaped literal is stored in the repository.
They are seeded in nested JSON values, map keys, multi-line logs, file names, secret fields and nested secret
objects, with a URL-encoded and a base64 copy of a registered literal. The tests assert that neither a canary nor its
random core appears in the output of any sink, in the findings or in an error message. They also assert that
attribution fields come out byte-identical and that ordinary evidence (SHAs, digests, run URLs, `token_count=12`) is
left alone.

## Limitations

- Detection is pattern based. A secret with no recognisable shape and low entropy is caught only if its value is
  registered as a literal. This is why `secret` and `internal` classes exist: classify, do not rely on detection.
- The high-entropy rule can redact a legitimate long mixed-case identifier. That is a deliberate trade toward
  over-redaction.
- An unquoted password shorter than 8 characters (`PASSWORD=short7x`) is not detected, because shorter values match too
  much ordinary text. Register it as a literal or classify the field as `secret`.
- A private-key block collapses to one line in logs, so line numbers after it shift.
- No hosted CI run yet, and no independent review.
