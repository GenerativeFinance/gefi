// Isolated synthetic fixture for #100's expired-credential state.
// Nothing here names a real or roster connector, holds a credential, reads a
// cache, changes DATASETS or the federation roster, or persists anything.

export type CredentialState = "expired" | "restored";

export type FixtureVersion = Readonly<{
  key: string;
  label: string;
  connectorId: string;
  reachable: boolean;
  supersededBy?: string;
}>;

export const FIXTURE_VERSIONS: readonly FixtureVersion[] = Object.freeze([
  Object.freeze({ key: "SYN-LEDGER@2", label: "SYN-LEDGER v2 · current", connectorId: "SYN-CN-A", reachable: true }),
  Object.freeze({
    key: "SYN-LEDGER@1",
    label: "SYN-LEDGER v1 · superseded",
    connectorId: "SYN-CN-A",
    reachable: true,
    supersededBy: "SYN-LEDGER@2",
  }),
  Object.freeze({ key: "SYN-ARCHIVE@1", label: "SYN-ARCHIVE v1 · connector offline", connectorId: "SYN-CN-B", reachable: false }),
]);
export const DEFAULT_FIXTURE_KEY = "SYN-LEDGER@2";

export type Recovery =
  | Readonly<{ kind: "reauthorise"; label: string }>
  | Readonly<{ kind: "expire_again"; label: string }>
  | Readonly<{ kind: "open_current"; label: string; target: string }>
  | Readonly<{ kind: "wait_for_custodian"; label: string }>
  | Readonly<{ kind: "none"; label: string }>;

export type ConnectorOutcome = Readonly<{
  key: string;
  verdict: "credential_expired" | "credential_restored" | "connector_offline" | "stale_version" | "unknown_version";
  title: string;
  tone: "error" | "warning" | "info";
  reasons: readonly string[];
  recovery: Recovery;
  readsCache: false;
  execution: "unavailable";
}>;

const label = (key: string) => key.replace("@", " v");

/**
 * Readiness of one exact synthetic version for a given simulated credential
 * state. Version staleness and connector reachability are judged first: a
 * re-authorised credential cannot make a superseded version current or reach
 * an offline connector, so those outcomes never read as credential outcomes.
 */
export function connectorReadiness(key: string, credential: CredentialState): ConnectorOutcome {
  const version = FIXTURE_VERSIONS.find((v) => v.key === key);
  const base = { key, readsCache: false as const, execution: "unavailable" as const };
  if (!version)
    return Object.freeze({
      ...base,
      verdict: "unknown_version",
      title: "Synthetic version unavailable",
      tone: "error",
      reasons: Object.freeze([`${key} is not part of this synthetic fixture.`]),
      recovery: Object.freeze({ kind: "none", label: "Choose a listed synthetic version." }),
    });
  if (version.supersededBy)
    return Object.freeze({
      ...base,
      verdict: "stale_version",
      title: "Stale version",
      tone: "warning",
      reasons: Object.freeze([
        `Superseded by ${label(version.supersededBy)}; kept only to reproduce earlier results. The connector credential is not the blocker and is not checked.`,
      ]),
      recovery: Object.freeze({ kind: "open_current", label: `Open the current version, ${label(version.supersededBy)}`, target: version.supersededBy }),
    });
  if (!version.reachable)
    return Object.freeze({
      ...base,
      verdict: "connector_offline",
      title: "Connector offline",
      tone: "error",
      reasons: Object.freeze([
        `Synthetic connector ${version.connectorId} is unreachable, so its credential cannot be checked. Nothing is shown from cache.`,
      ]),
      recovery: Object.freeze({
        kind: "wait_for_custodian",
        label: `The custodian must bring ${version.connectorId} back online. Re-authorising a credential does not reach an offline connector.`,
      }),
    });
  if (credential === "expired")
    return Object.freeze({
      ...base,
      verdict: "credential_expired",
      title: "Credential expired",
      tone: "warning",
      reasons: Object.freeze([
        `The synthetic credential for ${version.connectorId} has expired. Readiness for ${label(key)} is not established and nothing is shown from cache.`,
      ]),
      recovery: Object.freeze({ kind: "reauthorise", label: `Simulate custodian re-authorisation of ${version.connectorId}` }),
    });
  return Object.freeze({
    ...base,
    verdict: "credential_restored",
    title: "Credential re-authorised (simulated)",
    tone: "info",
    reasons: Object.freeze([
      `The simulated re-authorisation applies to ${label(key)} in this view only. Metadata readiness is re-established for the fixture; execution is still unavailable and no grant, policy or roster entry changed.`,
    ]),
    recovery: Object.freeze({ kind: "expire_again", label: `Simulate expiry of the ${version.connectorId} credential again` }),
  });
}
