# GF-M53 immutable alert evidence readback

Refs #165. This is **synthetic mechanical validation**, not event-threshold
tuning, false-alarm scoring, a new holdout, a human decision authority or trade
authorization. The accepted #386 `breakout-1.0.0` and #409 sensitivity producer,
fixtures, archives and numerical handoff are unchanged. Open #889 at
`f36f23bcdcd7d4774267ecbcf916383214d28005` owns its separate registered replay;
none of that branch's study or results is executed or modified here.

Base main: `9031e056`. Independent dated references and the research lifecycle
policy were committed at `f45a1a30` **before** executing the new check. No fitted
parameter, statistical threshold, investment metric or market dataset is added.

## Evidence and research disposition

The existing dated hand case supplies two alerts. At the 9 February 2027 cutoff:

| Event | Prior-only level | Event close | Structural observation | Authored research disposition |
| --- | --- | --- | --- | --- |
| 4 February, up | 10.6 USD/unit | 10.8 | Confirmed on 6 February | Accepted for synthetic review |
| 7 February, down | 10.5 USD/unit | 10.4 | Failed on 9 February | Dismissed for synthetic review |

The first level is `max(10.5,10.6,10.4)`, excluding the event high of 11.
Confirmation observes subsequent closes 11 and 11.3 against that frozen 10.6.
For the down event, `min(10.5,10.7,10.9)=10.5`; the subsequent 10.3 holds below,
but 10.7 fails on 9 February. No subsequent return determines these dispositions.
Prices remain decimal strings; independent TS comparison uses integer units of
10^-12, never floating-point price equality.

`gfm53_alert_records.py` runs the unchanged producer and independently reconstructs
structural events, source windows, duplicate suppression and resolution clocks.
It returns immutable artifact **values**, with no storage/review service.
`breakout-alert-readback.ts` consumes the existing shared manifest, attempt,
result and byte-verified output receipt through server-composed read ports. It
independently reconstructs those same structural facts from manifest-bound input
using BigInt, validates all records, then returns the explicitly selected record.
An artifact-present transport pass alone cannot certify the event evidence.

Each record retains the full prior-bar window, triggering observation,
confirmation/failure observations, native state and actual `stateObservedAt`.
The artifact retains native output, its digest, configuration digest, source-bar
digest, instrument/currency/unit/source version, producer version, policy and
explicit session calendar. The shared receipt binds bytes to tenant/project,
run, manifest, attempt and model version. The result binds environment/source
revision and dataset identities according to the existing contract.

The occurrence key identifies instrument/date/direction only; it is **not** a
unique global event or permission. A record ID additionally binds evaluation
run/attempt/parent, input/output/source digests, context, policy, calendar and
the entire disposition evidence. A source correction preserves the occurrence
key but changes the evidence/manifest/run identity. A same-manifest retry uses
the existing shared parent attempt and a distinct record/receipt/result. A
lookup never silently substitutes the newest occurrence for a selected record.
Readback rechecks current result permission after delayed artifact retrieval.

## Expiry and missing sessions

The native kernel has no expiry/calendar contract and counts supplied bars.
**This research adapter's supplied policy**, not a new producer version, expires
review availability at event session + N declared sessions, inclusive at expiry.
The synthetic calendar explicitly includes every day from 1–16 February; it is
not an inferred exchange/holiday calendar and is not a suitable market policy.

Required coverage spans the first prior-window session through the lesser of
expiry/cutoff. Missing declared sessions are listed without fill or resampling.
Availability is `data_gap` if coverage is incomplete, otherwise `expired` after
expiry, otherwise `available` for confirmed or native `pending`/`failed`.
The expired boolean and native structural state remain separately inspectable.
Only complete, confirmed and unexpired records may have an **authored research**
`accepted` disposition; dismissal always retains its reason and evidence.

- Original six-session expiry: up alert expires 10 February, remains available
  at 9 February. Down alert expires 13 February but is structurally failed.
- Four-session policy: up alert expires 8 February, remains historically
  confirmed on 6 February and is dismissed as expired at the 9 February cutoff.
- Remove 5 February: native bar-count replay still runs, but the adapter reports
  the missing session and refuses acceptance. No fabricated confirmation fills
  the absent bar.
- At the 5 February as-of cutoff, the up alert is pending, `stateObservedAt` and
  its horizon outcome are null. Future bars in the original as-of request are
  part of the full configuration/source digest, **not** visible observations.
- Correct only 2 February's high to 10.7: frozen up level becomes 10.7; source,
  configuration, output, manifest/run and record identity change. The first
  retained record remains unchanged and readable.

## Execution and reproduction

Use the repository-locked Python dependencies and platform lockfile. From repo:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -m unittest discover \
  -s platform/evaluation/tests -p test_gfm53_alert_records.py
PYTHONPATH=platform/services/quant-engine python platform/evaluation/gfm53_alert_records.py \
  --verify platform/evaluation/results/gfm53-alert-records/output.json
```

From `platform/apps/api`:

```sh
TEST_BREAKOUT_PYTHON=/path/to/locked/python npm test -- src/model-results/breakout-alert-readback.test.ts
npm run typecheck
```

Optional `TEST_BREAKOUT_EVIDENCE_DIR=/new/local/directory` retains six shared
manifest/attempt/result/receipt/artifact/readback bundles. Files are written with
exclusive creation: existing receipts are never overwritten. Those identifiers
and repositories are synthetic in-memory fixtures, not historical admission.
The Python output includes actual execution timestamps, Python/OS, source SHA,
dirty state and checker digest. Stable `result` data reproduce independently of
execution metadata. Source/evidence checksums are retained beside the output.

Focused tests cover six evaluations and every alert's exact readback, real shared
retry history, corrected input and retained first result, expired/failed/pending/
gapped acceptance refusal, rehashed bytes with invented levels, premature times,
changed source windows, disposition substitution, missing provenance, wrong
version/configuration, record/result selection, delayed wrong-run response,
tampered bytes/receipts and project denial/revocation during readback. The native
six breakout tests and eight shared sensitivity methods are rerun unchanged;
only three of those eight sensitivity methods are breakout-specific.

## Acceptance and integration limits

This implements model-specific output identity and a reusable checked consumer;
it does not activate GF-M53, create an endpoint or modify shared UI/schema/CI.
The actual generic producer output retains `experimentStatus:not_run` and an
unavailable learned score. No generated alert is executable or financially
approved, including records labeled `accepted` in the synthetic review fixture.

S01/S02 must supply an admitted exact-version declaration, authorized durable
snapshot/run/artifact/result retrieval and attempt binding. The read ports must
be composed from the existing evidence/run/artifact services with current access
on **each** call. The engine digest pins the accepted breakout module; this is
not proof of runtime execution or the entire imported dependency environment.
Native return/volatility/precision metrics are retained unchanged, not validated
as predictive evidence by the structural consumer. Dataset arrays are empty for
these authored fixtures; no rights-bearing historical snapshot is fabricated.

Production review additionally needs an owner-reviewed session/availability/
correction/expiry policy, an authenticated decision authority and audit store,
permitted point-in-time market data, the separate registered empirical scoring
and uncertainty gates, and genuine shared product availability. These are exact
remaining gates for #165; leave the issue open and the study outcomes intact.
