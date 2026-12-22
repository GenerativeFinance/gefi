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
      `The simulated re-authorisation applies to ${label(key)} in this view only. Metadata readiness is re-established for this example; execution is still unavailable and no grant, policy or roster entry changed.`,
    ]),
    recovery: Object.freeze({ kind: "expire_again", label: `Simulate expiry of the ${version.connectorId} credential again` }),
  });
}

// G03-S03 "Where does the data stay?" (#100): the provider's connection list around the synthetic fixture above.
// CN-12 is a labelled demo record with its recorded check time; no connector is contacted and no check runs.
// The synthetic rows are derived from FIXTURE_VERSIONS, so the list and the fixture can never disagree.

export type ProviderView = "healthy" | "none" | "checking" | "nocheck";

export const CN12 = Object.freeze({
  id: "CN-12",
  location: "provider-local",
  serves: "Billing export, Bank statement",
  /** The recorded result of the last check. It is re-shown as recorded, never as a current reading. */
  checkedAt: "10 Dec 2026 09:40 UTC",
});

export const PROVIDER_COLUMNS = ["Connection", "Serves", "Reachable", "Credential", "Last check", "What it blocks"] as const;

export type ProviderConnectionRow = Readonly<{
  key: string;
  connection: string;
  serves: string;
  reachable: string;
  credential: string;
  lastCheck: string;
  blocks: string;
  /** Row button: a demo check for CN-12, or the recovery outcome of a synthetic connector. */
  action: Readonly<{ kind: "check"; label: string } | { kind: "recover"; label: string; target: string }> | null;
}>;

/** "SYN-LEDGER@2", "SYN-LEDGER@1" → "SYN-LEDGER v2, v1". */
function servesLabel(versions: readonly FixtureVersion[]): string {
  const byName = new Map<string, number[]>();
  for (const v of versions) {
    const [name, n] = v.key.split("@");
    byName.set(name, [...(byName.get(name) ?? []), Number(n)]);
  }
  return [...byName].map(([name, ns]) => `${name} ${ns.map((n) => `v${n}`).join(", ")}`).join("; ");
}

/** One row per synthetic connector, grouped from the fixture versions it serves. */
export function syntheticConnectors() {
  const ids = [...new Set(FIXTURE_VERSIONS.map((v) => v.connectorId))];
  return ids.map((connectorId) => {
    const versions = FIXTURE_VERSIONS.filter((v) => v.connectorId === connectorId);
    // The version whose readiness the connector blocks: the one no later version supersedes.
    const current = versions.find((v) => !v.supersededBy) ?? versions[0];
    return { connectorId, versions, current, reachable: versions.every((v) => v.reachable), serves: servesLabel(versions) };
  });
}

/**
 * Provider connection rows for a view and the simulated credential state of the selected synthetic version.
 * Reachability is judged before the credential: an unreachable connector reads "Cannot be checked", never
 * "Expired". "Nothing" is shown only for a reachable connection with a current credential. While a check is in
 * flight or the browser is offline, no row reads "Yes" or "No".
 */
export function providerConnectionRows(view: ProviderView, credential: Readonly<{ key: string; state: CredentialState }> | null = null): readonly ProviderConnectionRow[] {
  if (view === "none") return [];
  const cn12: ProviderConnectionRow =
    view === "checking"
      ? { key: CN12.id, connection: `${CN12.id} · ${CN12.location}`, serves: CN12.serves, reachable: "Checking", credential: "Checking",
          lastCheck: `Checking · previous check ${CN12.checkedAt}`, blocks: "Not known until the check answers", action: null }
      : view === "nocheck"
        ? { key: CN12.id, connection: `${CN12.id} · ${CN12.location}`, serves: CN12.serves, reachable: "Not checked", credential: "Not checked",
            lastCheck: `Last checked ${CN12.checkedAt}`, blocks: "Not known while offline", action: null }
        : { key: CN12.id, connection: `${CN12.id} · ${CN12.location}`, serves: CN12.serves, reachable: "Yes", credential: "Current",
            lastCheck: CN12.checkedAt, blocks: "Nothing", action: { kind: "check", label: `Check ${CN12.id} again` } };
  const synthetic = syntheticConnectors().map((c): ProviderConnectionRow => {
    const action = { kind: "recover" as const, label: `Open recovery for ${c.connectorId}`, target: c.current.key };
    const base = { key: c.connectorId, connection: `${c.connectorId} (synthetic)`, serves: c.serves, action };
    if (view === "nocheck")
      return { ...base, reachable: "Not checked", credential: "Not checked", lastCheck: "Not checked · simulated", blocks: "Not known while offline" };
    if (!c.reachable)
      return { ...base, reachable: "No", credential: "Cannot be checked", lastCheck: "Not checked · simulated", blocks: `Readiness of ${label(c.current.key)}` };
    const restored = credential?.state === "restored" && credential.key === c.current.key;
    return restored
      ? { ...base, reachable: "Yes", credential: "Re-authorised (simulated)", lastCheck: "Simulated in this view", blocks: "Nothing for metadata; execution unavailable" }
      : { ...base, reachable: "Yes", credential: "Expired at start", lastCheck: "Not checked · simulated", blocks: `Readiness of ${label(c.current.key)}` };
  });
  return Object.freeze([cn12, ...synthetic].map((r) => Object.freeze(r)));
}

export const DRAFT_HREF = "/data#h-prepare-draft";

export type LocationCard = Readonly<{
  title: string;
  tag: string;
  tone: "info" | "ok" | "off" | "wait";
  rows: readonly (readonly [string, string])[];
  /** A card either ends in a button named by its action, or says in plain text why it has none. */
  action: Readonly<{ label: string; href: string }> | null;
  off: string | null;
  /** Plain-text note shown under the card's button, when its target does less than the label suggests. */
  note?: string;
}>;

const IN_PLACE_ROWS = [
  ["What it is", "A local connector runs in your environment. Records stay there"],
  ["Leaves your site", "Schema, row counts, quality summary"],
  ["Never leaves", "Raw records"],
  ["Needs", "A reachable connector with a current credential"],
] as const;
const UPLOAD: LocationCard = {
  title: "Upload permitted data", tag: "Planned", tone: "off",
  rows: [["What it is", "Copies records to GeFi storage"], ["Leaves your site", "All uploaded records"]],
  action: null, off: "Unavailable: GeFi does not offer upload yet. It needs durable storage and residency controls first.",
};
const DESCRIBE: LocationCard = {
  title: "Describe only, connect later", tag: "Available now · local", tone: "ok",
  rows: [["What it is", "A metadata draft kept in this browser tab"], ["Leaves your site", "Nothing"], ["Result", "An unregistered draft, not a dataset version"]],
  action: { label: "Prepare a local draft", href: DRAFT_HREF }, off: null,
};

/** The three location choices ("Where the records stay"); the in-place card follows the view. */
export function locationCards(view: ProviderView): readonly LocationCard[] {
  const inPlace = (tag: string, tone: LocationCard["tone"], off: string | null): LocationCard => ({
    title: "Connect data in place", tag, tone, rows: IN_PLACE_ROWS,
    action: off ? null : { label: `Use connection ${CN12.id}`, href: DRAFT_HREF }, off,
    ...(off ? {} : { note: `The local draft does not record ${CN12.id}. Binding a dataset to a connection needs the registration service, which is not connected.` }),
  });
  if (view === "none")
    return [inPlace("No connection yet", "off", "No connection is set up for this provider yet. Ask the data custodian to set one up; GeFi cannot add a connection from here."), UPLOAD, DESCRIBE];
  if (view === "checking")
    return [inPlace(`Checking ${CN12.id}`, "wait", `${CN12.id} is being checked. It can be used once the check answers that it is reachable and its credential is current.`), UPLOAD, DESCRIBE];
  if (view === "nocheck")
    return [inPlace("Not checked · offline", "off", `You are offline, so ${CN12.id} cannot be checked or used now.`), UPLOAD, DESCRIBE];
  return [inPlace("Demo connection · not connected live", "info", null), UPLOAD, DESCRIBE];
}

export type ProviderState = Readonly<{
  key: ProviderView;
  label: string;
  tone: "info" | "warning" | "ok";
  title: string;
  text: string;
  task: string;
  context: string;
  cta: Readonly<{ label: string; href: string } | { label: string; next: ProviderView | "retry" }>;
}>;

const STEP = "step 1 of 4: Location";
export const PROVIDER_STATES: Readonly<Record<ProviderView, ProviderState>> = Object.freeze({
  healthy: {
    key: "healthy", label: "Reachable", tone: "ok",
    title: `${CN12.id} is reachable and its credential is current`,
    text: `Checked ${CN12.checkedAt}. This says the connection answers; it does not say any dataset is registered, permitted or ready for a calculation.`,
    task: `You can still: describe the dataset as a local draft. Binding it to ${CN12.id} needs the registration service, which is not connected.`,
    context: `Provider PRV-0007 · new dataset · ${STEP} · connection ${CN12.id} (demo)`,
    cta: { label: "Describe the dataset", href: DRAFT_HREF },
  },
  none: {
    key: "none", label: "No connection", tone: "info",
    title: "No connection is set up for this provider",
    text: "There is nothing to check yet. No connection is set up, which is different from a connection that cannot be reached.",
    task: "You can still: describe the dataset as a local draft and connect later.",
    context: `Provider PRV-0007 · new dataset · ${STEP} · no connection set up`,
    cta: { label: "Prepare a local draft", href: DRAFT_HREF },
  },
  checking: {
    key: "checking", label: "Checking", tone: "info",
    title: `Checking connection ${CN12.id}…`,
    text: `A new check has started and has not answered yet. Until it does, "Reachable" and "Credential" read "Checking", not Yes and not No, and the result from ${CN12.checkedAt} is shown with its time, not as current.`,
    task: "You can still: wait, or describe the dataset as a local draft in the meantime.",
    context: `Provider PRV-0007 · new dataset · ${STEP} · checking connection ${CN12.id}`,
    cta: { label: "Show the result", next: "healthy" },
  },
  nocheck: {
    key: "nocheck", label: "You are offline", tone: "warning",
    title: "You are offline, so no connection can be checked",
    text: `This is about your browser, not about a connector: ${CN12.id} may be perfectly reachable. Every row reads "Not checked" with the time of its last check, and nothing is marked unreachable.`,
    task: "You can still: prepare a local draft; the check runs again when you are back online.",
    context: `Offline · no connection checked · ${STEP}`,
    cta: { label: "Retry the check", next: "retry" },
  },
} satisfies Record<ProviderView, ProviderState>);

/** ?provider-state=none is the only view chosen by address; the others follow actions and the browser. */
export function parseProviderView(value: string | string[] | undefined): ProviderView {
  return value === "none" ? "none" : "healthy";
}
