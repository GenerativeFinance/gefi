# GF-M44 project-run boundary plan

Refs #156. Frozen before the new service-route checks. Base main
`209dbde2054a62e0e4e741f6fc237f3af53fa164` includes #548, #706 and #806.

This is synthetic contract conformance, not a new quantitative evaluation,
forecast score, holdout or admission. Preserve all original outcomes and receipts.

Population and input identities:
- Existing #806 `negative-price-250000.json`: accepted #548 `renewable-1.1.0`
  input, 25% supplied curtailment. Preserve its source, version and artifact hash.
- A separately identified copy with the required facility `dayCount` removed:
  financing input unavailable; never infer a convention or reuse an output.
- Existing #706 PPA/project archive and all eight #806 display assets remain exact.
- Historical GF-M44 evidence remains renewable-1.0.0; never promotes 1.1.0.

Expected checks, fixed before execution:
1. Pin the 1.1.0 declaration, producer closure, public manifest and selected asset.
   Missing finance convention fails the accepted input schema independently.
2. Configure the actual executable loader with a supported Python interpreter.
   Assert its returned supported entries; do not install a substitute producer.
3. Use a fresh disposable PostgreSQL database, existing migrations, canonical API
   `app.request`, real project ownership/grants and explicit synthetic identity.
   This is neither production sign-in nor a deployed HTTP/browser test.
4. Attempt exact-version registry adoption using public worked-case evidence.
   Refuse absent shared version-bound evidence. Preserve the error and stage.
5. POST the selected curtailment and missing-finance inputs through the ordinary
   `/v1/projects/:projectId/model-registry/:versionId/runs` route. If unavailable,
   preserve the exact status/body, full synthetic request and selected evidence
   identities, and verify no new attempt, result or output receipt is created.
   Do not claim financial input validation occurred when lookup rejects earlier.
6. Test missing authentication and revoked run permission. Assert their actual
   stages; current authorization must not be inferred from a public fixture.
7. Reopen via an independent repository and confirm original public evidence
   and database counts unchanged; no database restart/restore claim.
8. Run unchanged renewable/PPA/project and registered GF-M44 checks through
   normal entries, plus existing reader tests. No tariff/maintenance/energy or
   financing calculation, reader, schema, migration, activation or CI edits.

If an approved runtime/admission interface arrives, coordinate with its owner
before extending scope. Otherwise hand off the exact dispatch, evidence,
activation, source-rights and output-status gaps and keep #156 open. No fabricated
shared receipt for a pre-admission refusal and no private-result fixture fallback.
