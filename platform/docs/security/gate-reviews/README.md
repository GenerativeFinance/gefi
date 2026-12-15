# Security gate review records

The security gate review (#1287) records each decision here. Each decision is one Markdown file, and its first line is exactly one of:

```
decision: go
decision: no-go
```

The API permits `GEFI_MODE=production` only when `PRODUCTION_GATE_RECORD` in `platform/apps/api/src/runtime-config.ts` names a file in this directory whose first line is `decision: go` (#1271). That reference is committed as `null`, and this directory holds no record, so production refuses.

A record must be written by the people the gate review names. An AI session, or another account acting for one, must never write it.
