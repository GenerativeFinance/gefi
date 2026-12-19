// Generated from platform/security/release-gates.json (#1281). Do not edit by hand:
// runtime-config.test.ts fails when this list drifts from the register. The API image does not contain the
// register, so the production refusal reads these committed ids and never fails for want of the file.
export const P0_GATE_ROWS: ReadonlyArray<{ id: string; result: string }> = [
  { id: "P0-oidc-mfa-session-csrf", result: "not_run" },
  { id: "P0-tenant-isolation", result: "not_run" },
  { id: "P0-durable-postgresql", result: "not_run" },
  { id: "P0-encryption-secrets", result: "not_run" },
  { id: "P0-data-classification-retention", result: "not_run" },
  { id: "P0-provider-agreements", result: "not_run" },
  { id: "P0-threat-model-incident-response", result: "not_run" },
  { id: "P0-scanning-sbom", result: "not_run" },
  { id: "P0-audit-integrity-operator-access", result: "not_run" },
  { id: "P0-backup-restore-dr", result: "not_run" },
  { id: "P0-external-identity-isolation-test", result: "not_run" },
];
