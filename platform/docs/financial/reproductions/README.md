# Reproducing the venture round pack

This is the packet for someone who reproduces GF-M31, GF-M32 and GF-M38 from their exports. Status: **no reproduction has been
done.** There are no records in this folder yet.

Two different exercises use it:

| | [#1270](https://github.com/GenerativeFinance/gefi/issues/1270) | [#1565](https://github.com/GenerativeFinance/gefi/issues/1565) |
| --- | --- | --- |
| Who | an AI session that made none of the runs or exports | a person who made none of them and did not ask for their review |
| Shows | that the exports and steps are complete enough to try | that an independent engineer gets the same result |
| "Second engineer" criterion | stays open | can be met |

If no eligible person is available, #1565 stays pending and names the missing role. An AI session cannot stand in.

## What you receive

- Three export archives and, separately, the contents digest of each.
- The public repository at the commit you are given, and this page.

You get no access to the project, the original runs, the producing sessions' notes or help from their authors. Write down every
step you needed that is not on this page. Each one is a defect, filed as its own issue.

## Before you start

You need Git, Node 22.12 or later, pnpm (the version in `platform/package.json`) and Python 3.12, which the hosted checks use.
Record all versions, the operating system and the processor type. `identical` also needs the interpreter the original run used.
For cash and valuation runs, `records/manifest.json` names it under `runtimeProfile`; pass it with `--python <path>`. With another
interpreter the command answers `environment_differs`. Record that as it is.

A valuation run stored before manifest v2 (#1266) and an admitted experiment have no `runtimeProfile`. Ask for the interpreter
version with the archives, and record that you had to.

## Steps

From a clean clone, in `platform/`:

```sh
pnpm install --frozen-lockfile
```

Then disconnect the network. For each export:

```sh
pnpm -s evidence:verify <export.tar> --contents-sha256 <digest you were given>
```

```sh
pnpm -s evidence:reproduce <export.tar>
```

`evidence:reproduce` answers `identical`, `different` with the first differing item, `not_reproducible` with the reason, or
`inconclusive`. Copy the whole answer into the record.

## Recalculate two figures yourself

Work from the inputs in `records/manifest.json`, without running GeFi's code. Do this before you open `summary.md`.

1. **Pricing (GF-M32):** the pre-money or post-money value, in minor units of the stated currency.
2. **First runway breach (GF-M38):** the first date on which cash falls below the threshold, with that day's balance.

Record your method, the inputs and dates you used, your value and the recorded one. If an export's case has no breach, say so.

## Two checks that must fail

| Control | What to do | Expected answer |
| --- | --- | --- |
| Changed input | On a copy of one archive, replace one digit of an input in `records/manifest.json` with another digit, so that no length changes. Then run `evidence:verify` | exit 1, `export_member_digest_mismatch`, item `records/manifest.json` |
| Missing dependency | Move `services/quant-engine/gefi_quant/runway.py` out of the checkout and run `evidence:reproduce` on the GF-M38 valuation export. Put it back afterwards | exit 2, `producer_unavailable`, detail `missing:services/quant-engine/gefi_quant/runway.py` |

A control that is not refused, or does not name the item, means the pack is not reproduced.

## The record

Write `<date>-venture-round-pack.json` here, following [`record.schema.json`](record.schema.json), and a short Markdown page
beside it. Keep every attempt, including failed ones. The record names a role, not a person.

`reproduced` is accepted only when all three models are `identical`, both recalculations match, both controls were refused by
name, no step was undocumented and no discrepancy is open. A correction needs a new export and a new exercise.

The result covers these exports on that machine. It says nothing about predictive value, real companies, readiness for
customers or certification.
