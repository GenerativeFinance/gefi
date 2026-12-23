# Synthetic eligibility and public grant discovery

The offline reference searches the current issuer projections by geography, instrument and source. Its order is the known issuer deadline, issuer identifier and original notice identifier. Missing or uncertain deadlines sort after known deadlines. There is no sponsor preference. A tender stays out of grant discovery and a forecast retains its issuer state.

An assessment binds a notice ID and revision to a fictional project profile revision. It evaluates the explicit geography, applicant type, currency and matching fields and records the notice and profile field names beside each condition. These are literal terms of the fixture projection. Deploying regional group mappings such as EEA membership needs an admitted, versioned source. Matching funds use exact minor-unit integers and integer basis points. Missing facts, unresolved conversion and inconsistent matching amounts stay unknown. A replacement notice, failed refresh or elapsed deadline withholds the earlier assessment. Meeting the evaluated conditions establishes neither an award nor application authority.

```sh
PYTHONPATH=platform/evaluation python3 -m unittest discover -s platform/evaluation/tests -p 'test_grant*reference.py' -v
```

Seven eligibility/discovery tests and nine notice tests pass. Reviewer roles are programme owner and project grants reviewer. The programme-specific requirements, private shortlist persistence, current project grants, exchange-rate policy and funding-gap integration still need their owner records.
