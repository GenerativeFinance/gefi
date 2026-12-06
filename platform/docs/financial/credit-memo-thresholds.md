# Credit memo supplied-threshold projection1.1

The document review exposed a producer gap: the accepted1.0 source payload carried
leverage4 and headroom−0.5 but omitted the supplied3.5 threshold. The number was
available only outside the stored fact payload. A reviewer could not directly
cite that term from the retained source packet.

`gefi_quant.credit_memo_thresholds.credit_memo_thresholds` supplies the additive
`credit-memo-facts-1.1.0` projection. It calls the unchanged1.0 implementation,
preserves original fact order/values, ratios and headroom, then appends exact
threshold facts. They use basis `requirement`, unit `ratio`, a supplied-threshold
qualifier, comparison direction and the tested historical/forecast/scenario basis.
They are material (`critical`) so the existing assembler retains them even when a
proposal selects only favorable revenue. Critical here means retain the term; it
does not say the term is an adverse outcome. No `adverse` flag is added to a term.

Validated thresholds have at most12 fractional decimal places. The threshold is
not rounded to `ratioPlaces`;3.500000000001 remains exact even when ratios display
zero decimal places. An undetermined ratio keeps its supplied threshold without
inventing a ratio or claiming a breach. Definitions including numerator,
denominator, basis and comparison are preserved in the result and the existing
manifest parameters. They remain caller-declared, not registry-verified legal
terms. Legal covenant interpretation remains professional review.

Long covenant names retain the existing128-character fact/metric identity limit.
The shared GroundingPayload bound remains256 facts. If the appended terms exceed
it,1.1 fails `GROUNDING_LIMIT`; it never truncates a finding or expands the shared
schema. `proof_required` remains blocked and emits no facts. No new canonical
encoding, experiment ledger, API migration, grant or financial approval is added.

The document adapter's #189 path now uses1.1. The configured durable artifact
reader and authenticated document route return a source-bound3.5 requirement
beside historical4 and−0.5; the source definitions and receipt/run/artifact digest
resolve it. The existing reader validates that packet and labels its requirement
as a threshold. A rehashed packet cannot suppress or substitute the term.

## Executed evidence

Implementation `53d7b50f`, based on reader
`9a9ec8c4175a99044f602499fdfeaf44d54d8541`, passed15 Python memo tests (including
all8 frozen original reference cases),21 composed PostgreSQL document cases,
API/focused integration TypeScript checks.97 web cases, including actual1.1
packet decoding plus omission/substitution negatives, passed with zero skips.
Python3.11.14, Node24.22.3, pnpm10.33.3, PostgreSQL18.6 were used.
Exact producer source inventory, source bytes, source/receipt/plan/results,
original file hashes, actual review events and check output are retained under
[`189-thresholds`](../../evaluation/results/document-workflows/189-thresholds).
The earlier browser acceptance belongs to #580's original1.0 packet; this slice
adds real service/reader compatibility evidence, not a new browser interaction.

The final adapter pins the actual `credit_memo_thresholds.py` engine file and
retains the unchanged1.0 implementation in its complete source inventory. The
earlier pre-identity-fix packet is retained separately.

The initial composed run was20pass/1failure because a mutation case expected
source-reader rejection. PostgreSQL's accepted-evidence append-only trigger
rejected the attempted change sooner. That failure is retained. The corrected
case asserts the real DB rejection, no planner execution, unchanged original
artifact, and successful subsequent route retrieval of3.5. No trigger is disabled
and no post-trigger tampering or native proof-verification rejection is claimed.

Reproduce using the required document gate in
[`document-workflow-evidence.md`](../generative/document-workflow-evidence.md).
For Python, run `python -m unittest discover -s tests -p 'test_credit_memo*.py' -v`
from `services/quant-engine`. The explicit service config requires PostgreSQL and
the Python executable; dependency absence cannot satisfy the gate.

## Separate closure decision

Keep **#189 open**. The1.1 component is not a rerun or replacement of registered
GF-M77. Original `credit_memo_facts.py`, inputs, observed archive, protocol and
#407 experiment receipt remain unchanged. Production authorization/activation,
configured/evaluated language and permitted document/reviewer-quality studies
remain required. Model evaluation stays not_run, professional judgment remains
required and complete-workload proof unsupported. The only review records are
those actually executed by synthetic independent actors.

S01 can consume the unchanged GroundingPayload schema and manifest parameter
projection; no API change is required. S02 can execute the existing required
Python/PostgreSQL gate with21 collected cases and retain its artifact identities.
S03 can consume the threshold qualifier through the existing fact label/reader;
actual browser reacceptance after production activation remains independent.
