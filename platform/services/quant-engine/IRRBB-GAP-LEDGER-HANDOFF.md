# GF-M82 explicit repricing-gap ledger — partial #194

Base main: `bb5bae36eaf28d8d635098534d046baaa7d6ea24`.
Source commit: `b4582b2b58593ebd4a4737488da044e80019f460`.
Branch: `codex/s03/194-repricing-gap-ledger`.
Entry: `gefi_quant.irrbb_gap_ledger.irrbb_gap_ledger`.
Version: `irrbb-gap-ledger-1.0.0`; definition `model-irrbb-alm-modeler`.

## Observed discrepancy and preserved scope

The accepted `irrbb-1.0.0` rounds each bucket's assets, liabilities, gap and
cumulative gap independently. A one-minor-unit asset amortised equally over two
periods gives posted asset/gap rows0+0, but a final cumulative gap1. This exact
reproduction is retained in `evaluation/results/irrbb-gap-ledger-2026-12-07/`.
The old producer, declaration, six-case/12-execution registered experiment and
33-case NMD supplement remain unchanged. Their outcomes are not rewritten.

The new component reuses the accepted principal scheduler. Fixed bullet/linear
principal follows its schedule; floating notional reprices in period1; supplied
NMD profiles pay all residual principal in the terminal period. It does not
change the EVE, NII or shock calculations. Repricing principal is not a cash
receipt or a discounted-value/earnings measure.

## Explicit policy and monetary identities

The caller must supply a versioned posting policy, owner/source/jurisdiction and
inclusive effective dates covering reportingDate. These are unverified caller
claims: the result always says `caller_supplied_not_approved`. No default,
regulatory approval or missing policy is inferred.

Two separate, explicit methods are supported:

- `half_even_sides_then_net`: round each **portfolio-side bucket** quota half-even.
  Derive gap from posted assets minus posted liabilities and cumulative gap from
  the sum of posted gaps. Portfolio rounding differences versus opening notional
  stay visible; no bucket is adjusted to hide them.
- `largest_remainder_sides_then_net`: floor each nonnegative side quota; allocate
  the remaining **known whole minor units** to largest fractional remainders,
  with earliest-bucket ties and overflow last. Each side sums exactly to its known
  opening notional. This apportions a fully specified amount; it is not a plug for
  a missing accounting relationship.

Both retain exact rational assets/liabilities/gap/cumulative values and every
posted-minus-exact difference. Every posted row satisfies gap=assets-liabilities;
posted cumulative=sum posted gaps. Totals are sums of posted rows. Exact
principal residuals are0. No instrument-level postings are claimed: aggregation
within a side occurs before rounding. Splitting/reordering instruments preserves
bucket results, but changing bucket boundaries can change apportionment. The
bucket partition is part of configuration identity and must stay consistent
when comparing scenarios.

Literal one-minor anchor: exact side quotas[1/2,1/2,0]. Half-even gives[0,0,0],
posted cumulative0 and visible total rounding difference-1. Largest remainder
assigns[1,0,0], cumulative1 and total difference0. No later bucket is silently
modified. For500 one-minor linear assets over120 periods, with32 early buckets,
quotas are25/6 in each early bucket and1100/3 in overflow. The posted amounts
are5 in the first5,4 in the next27 and367 in overflow, summing500.

Each notional uses the existing positive signed64-bit input-money contract.
Aggregates are arbitrary-width integer **strings**; e.g. two9223372036854775807
inputs return18446744073709551614 exactly. Every rational is in minor units.
Period units are explicit (1/2/4/12 per year); there is no calendar/reset-lag or
FX inference. Empty supplied books give zero with `supplied_positions_only`
coverage, not a claim that an institution's entire book is empty.

## Source and policy context

BCBS application guidance SRP98.44 (published16July2024, in force1January2026)
explains grouping interest-sensitive positions by repricing time and taking the
asset/liability difference; behavioural positions require assumptions. It also
distinguishes gap analysis from full risk quantification. That is context, not
authority for either monetary allocation method here.
[Versioned BCBS SRP98](https://www.bis.org/committees/bcbs/basel-framework/standard/srp/98/inforce/2026-01-01/published/2024-07-16).

Jurisdiction-specific rules, supervisory shock calibration, outlier/disclosure
requirements and institution-approved behavioural or posting policies remain
outside this analytical component. No compliance or regulatory certification is
claimed. FZKML is excluded; no related capability or code is added or changed.

## Executable worker and existing TypeScript consumer

A bounded JSON worker reads stdin and emits deterministic JSON bytes, or creates
an exclusive new artifact with `--output`. Input cap2000000bytes, output
cap8000000bytes;0..500 instruments,1..120 periods and at most33 buckets. Duplicate
keys, nonfinite JSON, invalid monetary/policy/date inputs and excessive bytes
are refused with a structured stderr code and exit2. No successful stdout or
new artifact is emitted on refusal; existing output files are preserved.
These are input/operation/output limits, not an OS-isolation or wall-time SLA.

```sh
PYTHONPATH=platform/services/quant-engine \
  /private/tmp/s03-phaseb-python/bin/python -m gefi_quant.irrbb_gap_ledger \
  < input.json > result.json
# Or add --output /fresh/path/result.json; an existing artifact is refused.
```

Actual stdin worker execution produced6610bytes, SHA-256
`de1376933f0dcecf94a79399ef30f09ef07e0ffe599ee608c417d061511cf528`.
It is a local synthetic artifact, not an authenticated project-run receipt.
The TypeScript consumer runs the repository's existing `checkModelDeclarations`
with the real primary GF-M82 producer binding. It reports `separate_producer`,
complete closure,6 verified files; it does not borrow the old admitted result.
299 BigInt/configuration-digest/ledger assertions pass over5 worked interfaces.
No parallel registry/evaluation system or shared API/schema/CI change is added.

## Actual numerical validation

CPython3.11.16/macOS, Node26.8.1, tsx4.23.15 and Zod4.6.7:

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation:platform/evaluation/tests \
  /private/tmp/s03-phaseb-python/bin/python -m unittest \
  test_irrbb_gap_ledger test_irrbb test_irrbb_nmd_stress \
  test_irrbb_gap_ledger_declaration test_irrbb_declaration -v
/private/tmp/s03-phaseb-python/bin/python \
  platform/services/quant-engine/tests/record_irrbb_gap_ledger_reference.py --verify
S03_PYTHON=/private/tmp/s03-phaseb-python/bin/python node --import /path/to/tsx/dist/loader.mjs \
  platform/evaluation/results/irrbb-gap-ledger-2026-12-07/verify-consumer.mts
node --import /path/to/tsx/dist/loader.mjs --test platform/ci/tests/model-declarations.test.mts
```

37 Python methods passed:14 new producer/worker,6 new declaration/retention,
14 unchanged IRRBB producer and3 original declaration methods. Four existing
shared TypeScript checker methods passed. The first strip-only Node test attempt
refused existing TypeScript parameter-property syntax; using the repository's
tsx loader passed without a shared-source modification.

80 seeded authored numerical grids (seed194083) pass3592 exact comparisons.
The independent oracle imports no producer/scheduler for its formulas: it uses
closed bucket-interval quotas, then exhaustively enumerates floor/ceiling vectors
conserving each side and minimises squared quota error, with deterministic ties.
It does not use model-produced expected values. Half-even reference uses exact
Python Fraction rounding. All tolerances are0. Full expected/observed outputs,
formulas, input/source/artifact digests and logs are retained. Cases cover both
sides, fixed/floating/NMD, overflow, sparse/empty books, tie/grouping behavior,
negative/missing/boolean/contradictory inputs, policy/leap-date boundaries,
wide money, maximum dimensions, immutability and worker failure recovery.

The actual500-instrument/120-period calculation plus JSON serialisation took
0.10122824995778501seconds; whole-process peak RSS48971776bytes; output1559475bytes.
This is one macOS observation, not a performance guarantee or OS enforcement.

Original registered GF-M82 remains `passed` for6 cases/12 executions. The
separate33-case NMD evidence retains1164 exact numeric and315 structural
comparisons. This new gap-ledger supplement is unregistered and `not_run`; its
numerical conformance is not a new statistical/empirical GF-M82 pass.

Full quant discovery collected1418 methods:1413 passed and the same5 old
macOS archived-observation equality failures remained (fixed income, pairs,
reversal, fund-PME receipt and stat-arb), matching the clean-main baseline.
No archived outcome, old test or tolerance was altered; full output is retained.
The raw unittest subtest log preserves its native trailing space.

## Owner adoption and remaining acceptance

S01/S02 receive an exact versioned declaration, source closure, executable entry,
worked inputs and exact bytes. A real service still needs current project
activation, snapshot/source rights, tenant/read-time authorization, reviewed
posting policy, bounded job orchestration and retained shared per-attempt results.
Do not trust caller ownerId/jurisdiction/source IDs as authorisation. No grant,
registry activation or deployment is performed here. Existing EVE/NII and NMD
behavioural assumptions retain their own producer/version and acceptance scope.
Remaining institution-specific calibration, actual banking data and original
#194 product criteria keep the issue open. Refs #194 and #81.

## Hosted CI launch correction

Initial run47887556036 at7f26e8ff failed two new CLI subprocess tests: CI supplies parent imports through sys.path, while the child launched from platform/ without an importable package. Every child now explicitly uses the absolute quant-engine working directory. All14 focused methods passed from platform/ with PYTHONPATH removed. The exact CI quant group locally collected1326, passed1321, and retained the same5 archived macOS float failures; both new worker tests passed. Hosted merge-ref counts were1338; concurrent main changes explain the different collection size. Worker bytes, source pins, numerical outputs, reference expectations and historical evidence remain unchanged. Hosted success is a separate subsequent check.
