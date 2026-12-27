# Synthetic eligibility and public grant discovery

The offline reference searches the current issuer projections by geography, instrument and source. Its order is the known issuer deadline, issuer identifier and original notice identifier. Missing or uncertain deadlines sort after known deadlines. There is no sponsor preference. A tender stays out of grant discovery and a forecast retains its issuer state.

An assessment binds a notice ID and revision to a fictional project profile revision. It evaluates the explicit geography, applicant type, currency and matching fields and records the notice and profile field names beside each condition. These are literal terms of the fixture projection. Deploying regional group mappings such as EEA membership needs an admitted, versioned source. Matching funds use exact minor-unit integers and integer basis points. Missing facts, unresolved conversion and inconsistent matching amounts stay unknown. A replacement notice, failed refresh or elapsed deadline withholds the earlier assessment. Meeting the evaluated conditions establishes neither an award nor application authority.

```sh
PYTHONPATH=platform/evaluation python3 -m unittest discover -s platform/evaluation/tests -p 'test_grant*reference.py' -v
```

Seven eligibility/discovery tests and nine notice tests pass. Reviewer roles are programme owner and project grants reviewer. The programme-specific requirements, reviewed regional mappings and exchange-rate policy still need their owner records.

## A project's own shortlist

`/funding/applications` keeps a private shortlist for one project (#1569). A person with `runs:read`, `evidence:read` and `evidence:write` states what the project is, types in the calls they read, and records one decision per call: a person responsible, a note, an open question and a due day. People with the two read permissions see it. Everyone else gets "not found".

- The rules are in `packages/schemas/src/domain/grant-shortlist.ts`. They give the same answers as the Python reference for place, legal form, currency and own contribution, on 400 generated cases. They add sector, role and first day of the project.
- What a call means for the project is worked out on every read from the current versions. A decision stores the versions it was made from. When the notice or the facts change, the page says which conditions changed, and the decision has to be looked at again.
- A call is compared only while it is open and someone read its notice in the last 7 days. The 7 days are a default that an owner has not approved.
- "Prepare an application" is refused for a call that is not open or whose condition is not met. A condition that is not known needs a written question.
- Next to a stored funding gap, the page says what the smallest and the largest award would leave open. Money that arrives on or after the day of the shortfall, or on an unstated day, leaves the whole gap. The gap is calculated again for each comparison and its amounts are never stored in the shortlist, so they disappear once their data may not be used.
- The order is deadline, funder, name. There is no score and no chance of an award.
- `domain_grant_records` (migration 0081) is append-only, isolated by institution, and checks the writer, the person responsible and the versions named. Only a fictional or synthetic funder is accepted until #1566 is decided.

Nothing reads a funder's website or keeps the notice itself. A person types the terms in, and the SHA-256 of their document is stored.
