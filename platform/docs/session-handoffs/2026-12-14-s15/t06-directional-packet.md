# S15-T06 handoff

This task's part of the [S15 session handoff](../2026-12-14-s15.md), in its own file so that parallel branches do not
conflict. The text is unchanged from the original branch.

| Task | Issue / acceptance item | Delivery state | Files | Tested SHA | Checks / evidence | PR | Remaining blocker (decision owner) | Next action |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S15-T06 | #163 GF-M51, #165 GF-M53, #166 GF-M54: evidence packet for position lag, confirmation lag, duplicate events and purged label-feature separation; GF-M53 exact shared-reader readback (part of criteria 4 and 6, docs) | PR-ready (Refs only) | `evaluation/directional_evidence_packet.py`, `evaluation/packets/gfm51-53-54-directional.json`, `evaluation/tests/test_directional_evidence_packet.py`, `apps/api/src/model-results/breakout-retained-reader.test.mjs`, `evaluation/GFM51-53-54-EVIDENCE-PACKET.md`, three model `*-HANDOFF.md` notes | base `7ea8ec5531817c3022e870ff180d952d09533ff6`; tested head `b6a331e14384aa5de6deb7dedd3a449421f02731` | `--verify` exit 0; new python tests 10/10; API vitest new + trend readers 9/9, `src/model-results` 172/172; shared node suites registered-studies 16/16, experiment-coverage 12/12, model-declarations 4/4; python-evaluation-tests 1704/1704, python-quant-engine-tests 1717/1717 | https://github.com/GenerativeFinance/gefi/pull/1389 (branch `work/gefi-2026-12-14/s15-t06-directional-packet`) | Empirical studies `not_run`: owner and counsel (#85, DEC-04 #1257) and owner (DEC-05 #1258). Admission, registry, activation, API producer and UI: S09/S13/S12 (#82). Scheduled tier: S02. GF-M51 final per-market rows never retained. GF-M54 Python 3.11 reference stays failed; a successor version needs the owner and S08. Public page: S11 | Review and merge the PR. Owners decide DEC-04 and DEC-05. Optionally, S02 adds `--verify` to the financial lane |

Each issue keeps its own evidence outcome.

## S15-T06 restart

No issue is fully satisfied by S15-T06. #163, #165 and #166 stay open. Their remaining work needs an owner (data
rights and thresholds), the S09/S13/S12 integrations, S02's scheduled tier, and future empirical observation.

```sh
git -C /path/to/gefi fetch origin
git -C /path/to/gefi worktree add /tmp/s15-t06 origin/work/gefi-2026-12-14/s15-t06-directional-packet
cd /tmp/s15-t06/platform
python3 evaluation/directional_evidence_packet.py --verify
PYTHONPATH=evaluation:services/quant-engine python3 -m unittest tests.test_directional_evidence_packet
pnpm install --frozen-lockfile --filter @gefi/api... --filter @gefi/web...
(cd apps/api && npm test -- src/model-results/breakout-retained-reader.test.mjs)
```
