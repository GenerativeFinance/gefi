# Project model registry and exact cash capability

The project registry uses the same bearer token and scoped membership as
[cash runs](cash-api.md). Responses carry `Cache-Control: private, no-store`.

- `GET /v1/projects/:projectId/model-registry` returns the 92 catalogue definitions and versions visible to the current project. Use `?definitionId=...` to narrow the response.
- `GET /v1/projects/:projectId/model-registry/:versionId` returns the admitted version, its bound evidence identities and approved source provenance when present. Treat `exactCash.status: "available"` with profile `deterministic_calendar_cash` as availability for the exact cash component. Obtain the corresponding current scenario and run inputs from cash discovery.
- Add `?definitionId=...&capability=deterministic` to request a full catalogue capability. Catalogue availability and component readiness are separate response fields. Full-model activation requires its own approval and implementation evidence.

A bound version independently checks each referenced result's tenant, project,
manifest, model definition/version, engine, source and environment. The cash
component additionally requires a match to the configured pinned producer and
an admissible current scenario. Missing producer configuration, current
rights, or an applicable scenario yields a blocked capability. Treat a scoped
404 as unavailable for that caller.
