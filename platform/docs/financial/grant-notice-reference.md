# Grant notice replay reference

The offline reconciler consumes two invented public-field projections, one for Grants.gov and one for EU Funding & Tenders. The projections describe the fields an adapter must supply after its source and reuse terms have been reviewed. They record the issuer, source ID, revision, effective timestamp, canonical link, classification, geography, applicant types, matching contribution, award range, and the original date and zone. Unknown award fields remain null. The fixture URLs contain invented notice IDs.

Each accepted refresh retains prior revisions. Duplicate pages are idempotent. Older notice versions can arrive after newer versions without replacing them. A conflicting revision or unorderable amendment refuses the refresh atomically. A withdrawal is an explicit revision. An outage, an incomplete refresh or a missing row leaves notice history intact and prevents automatic freshness acceptance. Completion and observation of the current revision are checked separately.

Date-only values remain date-only. Missing timezones, ambiguous and nonexistent daylight-saving times, and conflicts between an offset and the issuer's named timezone withhold a closing instant. A deadline with a validated instant expires at that instant. A freshness result describes the notice only. An application still needs the owner contracts for authority and review.

## Reproduce

```sh
PYTHONPATH=platform/evaluation python3 -m unittest discover -s platform/evaluation/tests -p test_grant_notice_reference.py -v
```

The nine synthetic tests cover both issuers, missing amounts, source clocks, amendment replay, outage, withdrawal and reopening, bounded input and disallowed URL fields. Reviewer roles are funding data owner and source-rights reviewer. The source decision in #1257, current publication rights, provider wire mappings, and the scheduled Worker and Queue integration remain open.
