# Pilot dossier

Work item [#2335](https://github.com/GenerativeFinance/gefi/issues/2335). `scripts/pilot_dossier.py` joins the evidence for the first venture pilot at one commit and lists what is missing. It works offline. It decides nothing: [#1287](https://github.com/GenerativeFinance/gefi/issues/1287) holds the gate review, and the owner and counsel hold the rest.

```bash
# From platform/. The output folder must be outside the repository.
python3 scripts/pilot_dossier.py --commit HEAD --as-of 2026-12-28T12:00:00Z --out /tmp/pilot-dossier
```

| File | For whom |
|---|---|
| `gaps.md`, `dossier.json` | Private: they name evidence, owners and reasons |
| `buyer-summary.md` | A partner, after the owner has read it. It holds only the sentences of the plan and counts |

## Where each part comes from

- **What is needed** is in [`pilot-dossier.json`](../commercial/pilot-dossier.json): the journey, the requirements, and which of them each action needs. The six actions are separate: internal rehearsal, proposal, signature, payment, customer data and production.
- **The eleven P0 results** come only from [`release-gates.json`](../../security/release-gates.json). No record can raise one. If the register says `passed`, the gate still shows `pending` until an independent person's record for this commit supports it.
- **Other evidence** comes from a file you pass with `--evidence`. Without it, everything is `not_run`.
- **Sentences for the buyer** each name a source file and a quote. When the quote is no longer in that file, the summary leaves the sentence out and `gaps.md` lists it.

## Evidence file

Keep it in the private store, not in this repository. A record looks like this (synthetic):

```json
{"schema": "gefi.pilot-evidence.v1",
 "candidate": {"commit": "<full commit id>", "artifacts": {"api": "sha256:<digest>"}, "environment": "fixture-staging",
               "region": "fixture-region-1", "organization_fixture": "fixture-org", "policy_revision": "policy-1"},
 "records": [{"id": "restore-1", "requirement": "hosted-restore", "kind": "hosted", "commit": "<full commit id>",
              "result": "passed", "recorded_at": "2026-12-27T00:00:00Z", "expires_at": "2027-01-27T00:00:00Z", "restricted": true,
              "source": "<where the evidence is>",
              "bindings": {"environment": "fixture-staging", "region": "fixture-region-1",
                           "artifacts": {"api": "sha256:<digest>"}, "policy_revision": "policy-1"}}],
 "pull_requests": [{"number": 1, "head": "<commit id>", "base": "<commit id>"}]}
```

`result` is `passed`, `failed`, `pending` or `cancelled`. Records of a person's review also need `reviewer` (`role`, `human`, `independent`). A scan needs `scan` with one conclusion per language. `rights` and `document` are optional; a document counts only with its digest and `verified: true`.

| Status | Meaning |
|---|---|
| `not_run` | No record |
| `pending` | A record without a final result, such as a cancelled language scan |
| `failed`, `expired` | As they say |
| `incompatible` | The record is about something else: another commit, image, region or policy revision, another kind of evidence, no independent person, withdrawn rights, or an unverified document |
| `verified` | A passing record of the right kind for exactly this candidate |

The newest record about the candidate decides. A withdrawal is final. A local run counts only as a rehearsal, and a green check only as a check on that commit.

## Limits

- The tool checks what a record says. It does not open the evidence, so a false record gives a false dossier. Whoever adds a record answers for it.
- `reviewer.human` is a statement in the record, not proof. The gate review checks the person.
- To see which pull requests a commit holds, pass the JSON of `scripts/pr_stack_report.py` for the same commit with `--stack`. Otherwise it says `unknown`.
- `--previous <dossier.json>` lists every claim, gate and sentence whose inputs changed.
