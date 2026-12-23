# Mortgage origin cutoffs and the remaining admission composition

Refs [#121](https://github.com/GenerativeFinance/gefi/issues/121). This slice supplies a mortgage-specific synthetic metadata audit and a reproduction through the actual shared `admitResearchSplit`, `DatasetRepository` and `SnapshotBody` implementations. It does not fit hazards, project mortgages, score historical holdouts, change shared admission code or mint a durable study receipt.

Inspected [#752](https://github.com/GenerativeFinance/gefi/pull/752) at `8394f3804d134b981272e76c12f9f471bcb222b0` and [#759](https://github.com/GenerativeFinance/gefi/pull/759) at `42264f487ba8900722e025ce67f534c7f7d826c5`; both were open. Their cash/censoring evaluator and strict retained projection remain separate owner candidates. The first-unobserved censor convention here matches #752; its implementation is not copied or replaced. The existing shared strict/cohort primitives are available. The remaining gap is composing per-origin conditioning with separate cohorts, not missing comparators.

## Independent population and actual decisions

The [mortgage fixture](../../evaluation/fixtures/mortgage-origin-cutoffs-v1.json) contains **nine synthetic loans and ten origins**, with independent expected states/labels. It was frozen with the [v1 plan](../../evaluation/results/mortgage-origin-cutoffs/v1-protocol.json) at `8f4f5e16` before implementation/execution. The v1 plan's bytes are now kept beside its results; [v2](../../evaluation/protocols/mortgage-origin-cutoffs-v2.json) is the registered protocol (see *v2 registration* below). The [separate shared-contract fixture](../../evaluation/fixtures/mortgage-origin-admission-v1.json) was frozen at `9fb5c605` before its TypeScript probe executed. There is no fit, tuning, probability forecast or statistical holdout. Labels below are observed fixture indicators, not predictive probabilities or measured market performance.

| Origin | Membership | Actual state / reason |
| --- | --- | --- |
| `future-a` | Old origination, fitting servicer, future origin | Included: observed survival at horizon. Target report arrives after prediction but before evaluation as-of. |
| `later-b` | Later origination, fitting servicer | Included: observed default before horizon; never also prepayment. |
| `held-c` | Old origination, held-out servicer | Included: observed prepayment before horizon; never also default. |
| `joint-d` | Later origination and held-out servicer | Excluded: censor boundary is exactly the horizon, which is first unobserved. |
| `late-feature-e` | Later origination | Excluded: February feature is published March 5, after the March 1 origin. |
| `later-origin-e` | Same later-originated loan | Included: that same feature is available at the April 1 origin; observed survival. |
| `late-outcome-f` | Held-out servicer; also future origin | Excluded: May outcome is published July 5, beyond July 1 evaluation as-of. No event label/status disclosed. |
| `terminated-g` | Old origination, fitting servicer, future origin | Excluded: prepayment already ended exposure before the origin. |
| `censored-h` | Later origination | Excluded: first unobserved boundary precedes horizon. |
| `censor-after-i` | Later origination | Included: horizon is observed; censoring occurs afterwards. |

All **10/10** hand decisions matched: **5 included / 5 excluded**, with three survival, one default and one prepayment labels. All excluded labels remain null. Cohort counts are later-vintage 5, held-servicer 2, joint 1 and future-origin-only 2. The full dimension mask is retained: a held-servicer origin that is also in future time is not mislabelled as a new vintage, and it is not counted twice in the disjoint primary cohorts.

`mortgage_origin_cutoffs.audit_origins` validates loan/record identity and independent timing rules:

- A selected feature must belong to the same loan; its event and publication times must both be no later than **that origin**. Presence in a later cumulative snapshot does not make it historically available.
- Known history contains only servicing records available at the origin. A focused delayed-servicing control leaves the late March report out of an April 1 history while retaining earlier available history. This audit does not infer freshness, interpolate missing months or certify a complete servicing feed.
- Outcome knowledge is evaluated at `evaluationAsOf`, after prediction. A published terminal event resolves the competing outcome even before the horizon; unobserved/censored outcomes never become assumed survival or non-default.
- Default and prepayment are mutually exclusive first terminal events. A record after either terminal event or after a censor boundary is rejected in this fixed observation-window profile. Later cures, resumptions and amended servicing windows need separate reviewed semantics.
- Origin/horizon, missing/duplicate features, cross-loan substitution, invalid timestamps and falsely declared vintage membership are rejected or explicitly excluded. Expected fixture labels are removed before the audit runs.

## Exact shared admission observations

The [post-merge recorded attempt](../../evaluation/results/mortgage-origin-cutoffs/v1-attempt-2.json) retains every probe's full protocol/dataSplit, bound snapshot/body/digest, manifest dataset binding and asserted error/result. These are **synthetic in-memory controls**. Their explicitly fictional test clock is not an original study's start time or a newly authorized historical execution.

| Actual shared call | Observed result / rejection stage |
| --- | --- |
| Cohorts alone, conditioning records explicitly excluded | Admitted synthetic control: train 1, validation 1, test 3, excluded 6; no origin digest. This does not verify conditioning. |
| Full mortgage cohorts + context + origins | `research_split_invalid:mortgage-origin-contract-fixture:context`, in `admitResearchSplit` before partition/origin checking. |
| Diagnostic: remove context and restore origins | `research_split_invalid:mortgage-origin-contract-fixture:cohorts_with_origins`. History remains excluded in this diagnostic; it is not a valid proposed admission. |
| Ordinary held-entity origin profile | Admitted synthetic control: one origin/two history reads. Future target publication after origin and by snapshot as-of is permitted. |
| Feature report delayed past that origin | `research_history_unavailable:mortgage-origin-contract-fixture:held-c:c-ltv`, in the existing origin checker. |
| Outcome publication July 5 in a July 1 snapshot | `invalid event/availability/vintage boundary`, from **SnapshotBody before split admission**. |
| Proposed versioned profile discriminator | `research_split_invalid:mortgage-origin-contract-fixture`; the unchanged parser rejects the unknown field. |
| Current policy revoked before use | `research_rights_blocked`, before split/origin acceptance. |

`SnapshotBody` already enforces `eventTime <= availableAt <= snapshot.asOf`. Outcome availability therefore needs an appropriately selected and bound as-of snapshot, **not another timestamp field** or a rule requiring future targets to be known at prediction. The model-local audit's full negative-control fixture includes delayed records; such records cannot enter the July 1 shared snapshot. The ordinary origin check separately enforces `history.availableAt <= originAt`.

## Smallest versioned proposal for S02

The frozen contract fixture includes `proposal`, and the actual probe captures the full attempted split with the sole new field **`profile: "cohort-origins-v1"`**. It was a proposal when frozen; main has since implemented it (PR #932), and v2 observes the implemented gate (see *v2 registration*). Keep omitted-profile behavior unchanged. Reuse existing `holdout.cohorts`, `context`, `origins`, snapshot metadata and returned digests/counts; do not add a parallel result system or weaken current guards.

For the opt-in profile, the owner would:

1. Permit context plus origins under cohort splits; continue exact snapshot partition, current rights/policy, registration and declared prior-access checks.
2. Derive exactly one cohort per origin from its nonempty target set. Reject targets spanning cohorts or lacking membership. Preserve target/context coverage and duplicate checks.
3. Apply that cohort's declared rule: entity-held cohorts cannot use fitting servicers, while time cohorts may condition on their declared same-entity fitting history. Keep the sharing limitation visible. An entity-only cohort may fall in the fitting calendar; do not force every cohort into one entity-and-time population.
4. Reuse event/publication checks for every history read at its own origin, require targets after origin, and retain the existing snapshot as-of bound for evaluation outcomes. Preserve each cohort's applicable time boundary rather than imposing a new universal origin date.
5. Bind the mortgage owner's validated loan/servicer/origination metadata and fixture/audit identity through the approved input/manifest path. Generic record event time is not loan origination; a servicer entity map alone does not prove per-loan ownership or true records.

The exact failing inputs and controls are executable in `evaluation/tests/mortgage-origin-admission.test.mts`. S02 owns shared contract review, implementation and canonical promotion. **No shared file was edited here.** The new Node probe is an executable handoff; this PR does not claim it is already wired into canonical CI. The Python tests match its existing evaluation discovery.

## Executed checks, identities and replay

Clean committed source: **`2e272dcd87fd3200ea8b58a90a39d3b6649b0e8a`**. **37 focused methods passed, 0 skipped**: 12 new Python availability tests, 8 existing read-only retained-audit tests, 8 new actual-shared-gate Node tests and 9 existing shared research-admission tests. The canonical Python collector independently collected/passed all 12 new methods. No hazard fit, forecast or historical final scoring ran. Original source/protocol/archive pins all match.

After main advanced to `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`, it was merged into this isolated branch. The same **37** checks passed again at **`c5dbf0d53cb6b6ce8543bb93320c0c4d0a1bab5d`**, with zero skips and all source/fixture/test/recorder pins unchanged. [Attempt 2](../../evaluation/results/mortgage-origin-cutoffs/v1-attempt-2.json) retains that run; [attempt 1](../../evaluation/results/mortgage-origin-cutoffs/v1-attempt-1.json) remains unchanged. These are repeated checks, not 74 distinct tests.

### v2 registration

`ci/registered-studies.mts` now requires every protocol in `evaluation/protocols/` to declare an `experimentId` (or be named `gfmNN-...`). v1 declared none, so the financial lane refused it. v1 was not edited: its exact bytes (`ccdf5df4…`) moved to [`results/mortgage-origin-cutoffs/v1-protocol.json`](../../evaluation/results/mortgage-origin-cutoffs/v1-protocol.json), where both v1 attempts still verify against them. [v2](../../evaluation/protocols/mortgage-origin-cutoffs-v2.json) declares `experimentId: GF-M08-ORIGIN` and a `supersedes` record naming the v1 bytes and attempts. Criteria, population, information rules and limitations are identical to v1. The source pins changed: `platform/ci/gfm-research-admission.mts` moved from `287c2681…` to `98ff2a6a…` on main; the other five pins are unchanged. One shared expectation changed. v1 expected the opt-in `cohort-origins-v1` profile to be refused by the parser. Main has since implemented that profile (PR #932, commit `5bcc33f5`), so v2 expects the full contexts+cohorts+origins split to be admitted: 3 final origins, 3 cohorts, the held servicer not sharing fitting entities. Without the profile the same split is still refused. The frozen shared fixture still describes the profile as `owner_proposal_not_implemented`; it is kept unchanged as frozen. The tests check v1's archived digest and that each v1 attempt recorded it, and check v2's pins against the current tree.

Disclosure: the first v2 recorder run, at commit `50624e79` before the profile expectation was corrected, met all four criteria. Its shared-contract Node probe failed (exit 1) on the stale "profile refused" assertion. That run was written outside `results/` and is not retained as an attempt; the v2 protocol was corrected before any attempt was kept or the branch was pushed.

[v2 attempt 1](../../evaluation/results/mortgage-origin-cutoffs/attempt-1.json) was recorded at clean commit **`8c6739381d62cfdff1f681f3850ee15c108b8257`** and binds `protocolSha256` `d00332c8…` and `experimentId` `GF-M08-ORIGIN`. Status **passed**: all four criteria met (`matchedOrigins` 10, `included` 5, `falseKnownOutcomes` 0, `changedPinnedFiles` 0). **38 checks passed, 0 skipped**: 13 Python origin tests, 8 retained-audit tests, 8 shared-gate Node tests and 9 research-admission tests. These overlap the v1 checks; they are not new distinct coverage. Environment: Python 3.13.18, Node v22.23.5, tsx 4.23.15, Linux x86_64 cloud container. Wall time was 11.7 seconds; it is a single observation, not an enforced bound. No hazard fit, forecast or historical final scoring ran, and the original failed mortgage final is unchanged.

Actual environment: Python 3.12.14, Node v26.8.1, installed lock-pinned tsx 4.23.15/zod 4.6.7, macOS arm64. The canonical hosted environment has not been claimed tested by these local observations. Recorder wall time 8.112659 seconds; peak parent RSS 23,527,424 bytes. Child RSS/cost are unavailable; these are not enforced OS resource bounds. The post-merge rerun observed 20.160742 seconds and parent RSS 22,626,304 bytes; it is not a performance comparison.

| Artifact | SHA-256 |
| --- | --- |
| v1 plan (archived beside results) | `ccdf5df4f67ee78e79b983baa57fe4b0651ceb044dba7ea5ec52b83f30e8c083` |
| Mortgage fixture | `9ce1fb9ca25bed30fcf3e34ea7fe79b43674c08c00d4a16d7109a211b12a0a02` |
| Shared-contract fixture/proposal | `25641f732e0391379324cddfe5e3072adeb52b29d06f283dbab9efe3f5be4b1e` |
| Initial recorded attempt (v1) | `e33ddd131aefa2143c2b4d0f282c831cf9640a3e5f3aac3a19e87150f8a7b183` |
| v2 plan | `d00332c8ab10cdcc440dc207bbab2bac45b2de68c324740c64446fece8e17291` |
| v2 attempt 1 | `b0cc08c63551917c70974160b8fa1042f11c19120d930e099a326fc336a3d88e` |
| Post-merge recorded attempt (v1) | `a1ce40c8eb4b9dd000ec39935744a9e0e60946f5fbaf72d5e017ed3a429adffd` |
| Original failed mortgage final, unchanged | `fb5ff67d4a857bb5fa91b1330cb4cb08f8362fe470442af62ee477b7f15ccf24` |

From `platform`, use the installed repository dependencies and supported Python environment. On the recorded host `python` was `/private/tmp/gefi-s04-model-validation/bin/python`, and the loader was `/Users/guillaumelauzier/Documents/ChatGPT/GenerativeFinance/gefi/platform/node_modules/.pnpm/tsx@4.23.15/node_modules/tsx/dist/loader.mjs`:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_mortgage_origin_cutoffs.py -v
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_credit_mortgage_retained_acceptance.py -v
node --import "$GEFI_TSX_LOADER" --test --test-reporter=tap evaluation/tests/mortgage-origin-admission.test.mts
node --import "$GEFI_TSX_LOADER" --test --test-reporter=tap ci/tests/gfm-research-admission.test.mts
PYTHONPATH=evaluation python evaluation/record_mortgage_origin_cutoffs.py --tsx-loader "$GEFI_TSX_LOADER" --output /tmp/mortgage-origins-new.json
```

Set `GEFI_TSX_LOADER` to that environment's installed loader. The recorder requires clean committed source and a new output path, and refuses to overwrite attempts. Full actual commands/logs and contract payloads are inside the retained attempt. Replays need not reproduce timing/environment fields byte-for-byte.

## Remaining acceptance gates

The per-origin availability/censoring/competing-event criterion now has this bounded synthetic evidence and an executable shared-contract failure. It does not complete #121. The original **failed** final study remains failed, including its future-default and held-out/future cash criteria; no corrected cohort metadata promotes that outcome. Credit remains inconclusive. Historical unknown start times remain unknown and require an explicit archival adoption policy.

S02 must approve and implement the versioned composition, collect its gates canonically and adopt actual retained source/population/result bindings; #752/#759 still require owner review/merge. S01 owns current authenticated source rights, as-of snapshot/loan identities, version activation, durable attempt/holdout access and result/artifact receipt. The mortgage declaration already exists, but this audit/proposal has not become an authorized executable product contract. Shared UI availability/review/export and genuine permitted servicing panels remain separate gates. Empirical survival/calibration/cash validation requires a new approved registered study, without reusing final holdouts to tune. **#121 stays open.**
