// G03-S01 "Your provider profile" (#100): the eight designed states and the rows and measures each shows.
//
// No enrolment read, provider dataset read, grant contract or usage ledger is connected to the web app.
// Every state except "offline" is therefore a labelled demo fixture chosen by ?state=<key>; "offline" is
// also what the page shows when the browser reports it is offline. Unknown values read "Unknown" or "—"
// with a reason, never 0. Local drafts come from this tab and are never counted as registered datasets.
import type { DatasetVersion } from "./data-workspace.ts";
import {
  ENROLMENT, GRANTS, LATEST_REFUSAL, LATEST_USAGE, PROVIDER, REGISTERED_DATASETS,
  dayLabel, minuteLabel, recipientsNow, sharingNow, usedBy, type Grant, type RegisteredDataset,
} from "./provider-sharing.ts";
import { PROJECT } from "./fixtures.ts";

export const PROVIDER_STATE_KEYS = ["enrolled", "noprofile", "pending", "lapsed", "denied", "offline", "empty", "unavailable"] as const;
export type ProviderStateKey = (typeof PROVIDER_STATE_KEYS)[number];

export type ProviderCta = { label: string; href: string } | { label: string; retry: true };
export type ProviderState = {
  key: ProviderStateKey;
  label: string;
  tone: "ok" | "warn" | "wait" | "bad" | "info";
  title: string;
  text: string;
  /** The "You can still" task line. */
  task: string;
  cta: ProviderCta;
  /** Refusal states are announced with an alert; the others with a polite status. */
  announce: "status" | "alert";
  context: string;
  /** Which dataset rows the state can show: registered and local drafts, local drafts only, or no table. */
  rows: "all" | "drafts" | "none";
  overview: "full" | "empty" | "none";
};

const CONTEXT = `Provider ${PROVIDER.id} ${PROVIDER.name} · contact ${PROVIDER.contact} (${PROVIDER.contactRole}) · project ${PROJECT.id} ${PROJECT.name}`;
const PROJECT_LABEL = `project ${PROJECT.id} ${PROJECT.name}`;

export const PROVIDER_LINKS = {
  connect: "/data/connections",
  draft: "/data#h-prepare-draft",
  data: "/data",
  refused: "/data/sharing/submission?dataset=DS-0131&state=permission",
  rights: "/data/rights",
  usage: "/data/usage?dataset=DS-0131%401&from=2026-12-02&to=2026-12-10",
  adoption: "/data/usage?dataset=DS-0131%401&state=adoption&from=2026-12-02&to=2026-12-10",
  statement: "/data/usage?dataset=DS-0131%401&state=statement&provider=PRV-0007&from=2026-12-02&to=2026-12-10",
  marketData: "/data/market-data",
} as const;

export const PROVIDER_STATES: Readonly<Record<ProviderStateKey, ProviderState>> = {
  enrolled: {
    key: "enrolled", label: "Enrolled", tone: "ok", announce: "status", rows: "all", overview: "full",
    title: "You are enrolled as a provider for this workspace",
    text: `Enrolment ${ENROLMENT.id} is current. You may describe datasets, record their terms and propose versions for ${PROJECT.id}.`,
    task: "You can still: start a dataset, open a version, or review who is using your data.",
    cta: { label: "Connect a source", href: PROVIDER_LINKS.connect },
    context: CONTEXT,
  },
  noprofile: {
    key: "noprofile", label: "No profile", tone: "warn", announce: "status", rows: "drafts", overview: "none",
    title: "No provider profile for this workspace yet",
    text: `You are signed in to Northwind Analytics (demo), but nobody has enrolled you as a data provider here, so there is no dataset list to show. Ask the workspace owner, ${PROJECT.owner}, to enrol you. Nothing you prepare locally is lost.`,
    task: "You can still: prepare a local draft, check rights for a metadata file in your browser, and read the datasets this project already uses.",
    cta: { label: "Prepare a local draft", href: PROVIDER_LINKS.draft },
    context: `No provider enrolment · Northwind Analytics (demo) · ${PROJECT_LABEL}`,
  },
  pending: {
    key: "pending", label: "Enrolment pending", tone: "wait", announce: "status", rows: "drafts", overview: "none",
    title: "Your enrolment request is waiting for a decision",
    text: `A request to enrol you was recorded on ${dayLabel(ENROLMENT.request.recordedOn)} (reference ${ENROLMENT.request.id}) and has not been decided. Until it is, the service refuses every provider write.`,
    task: "You can still: prepare drafts and check rights locally; they can be submitted after enrolment without retyping.",
    cta: { label: "Prepare a local draft", href: PROVIDER_LINKS.draft },
    context: `Enrolment request ${ENROLMENT.request.id} · pending · contact ${PROVIDER.contact} · ${PROJECT_LABEL}`,
  },
  lapsed: {
    key: "lapsed", label: "Enrolment ended", tone: "bad", announce: "alert", rows: "all", overview: "full",
    title: "Your provider enrolment is no longer current",
    text: `Enrolment ${ENROLMENT.id} ended on ${dayLabel(ENROLMENT.endedOn)}. Versions you registered before then stay readable and keep their identities. New datasets, new terms and new versions are refused until you are enrolled again.`,
    task: "You can still: read your versions, see usage, and revoke a grant you own.",
    cta: { label: "See what was refused", href: PROVIDER_LINKS.refused },
    context: `Provider ${PROVIDER.id} ${PROVIDER.name} · enrolment ${ENROLMENT.id} ended ${dayLabel(ENROLMENT.endedOn)} · read only`,
  },
  denied: {
    key: "denied", label: "No write permission", tone: "bad", announce: "alert", rows: "none", overview: "none",
    title: "You can read datasets here but not provide them",
    text: `Your role in ${PROJECT.id} allows reading dataset metadata. Providing data needs the dataset write permission as well as an enrolment. Nothing was changed.`,
    task: `You can still: read dataset inputs and their rights; ask ${PROJECT.owner} (workspace owner) about the permission.`,
    cta: { label: "Open dataset inputs", href: PROVIDER_LINKS.data },
    context: `Project ${PROJECT.id} ${PROJECT.name} · your role: read dataset metadata · no dataset write permission`,
  },
  offline: {
    key: "offline", label: "Offline", tone: "warn", announce: "status", rows: "drafts", overview: "none",
    title: "You are offline",
    text: "Your profile and dataset list cannot be checked now, so none of them is shown as current. The local draft in this tab is still here.",
    task: "You can still: keep editing the local draft; retry when you are back online.",
    cta: { label: "Retry", retry: true },
    context: "Offline · provider profile not checked · local draft only",
  },
  empty: {
    key: "empty", label: "No datasets yet", tone: "info", announce: "status", rows: "drafts", overview: "empty",
    title: "You are enrolled and have not registered a dataset yet",
    text: `Enrolment ${ENROLMENT.id} is current and you have no registered datasets. Local drafts in this tab are listed separately and are not counted.`,
    task: "You can still: connect a source, or describe a first dataset as a local draft.",
    cta: { label: "Connect a source", href: PROVIDER_LINKS.connect },
    context: CONTEXT,
  },
  unavailable: {
    key: "unavailable", label: "Profile unavailable", tone: "bad", announce: "status", rows: "drafts", overview: "none",
    title: "Your provider profile could not be read",
    text: "You are online and signed in, but the service did not return your enrolment or your dataset list. No count and no earlier list is shown until it answers. The local draft in this tab is unaffected.",
    task: "You can still: keep editing the local draft, check rights for a file in your browser, and try again.",
    cta: { label: "Try again", retry: true },
    context: `Provider profile not read · ${PROJECT_LABEL} · local draft only`,
  },
};

export function parseProviderState(param: unknown): ProviderStateKey {
  return typeof param === "string" && (PROVIDER_STATE_KEYS as readonly string[]).includes(param) ? (param as ProviderStateKey) : "enrolled";
}

/** Registered datasets for the state: a count only where the dataset read is (in this fixture) answered; otherwise null. */
export function registeredDatasets(state: ProviderStateKey): readonly RegisteredDataset[] | null {
  if (state === "enrolled" || state === "lapsed") return REGISTERED_DATASETS;
  if (state === "empty") return [];
  return null;
}
export function registeredCount(state: ProviderStateKey): number | null {
  return registeredDatasets(state)?.length ?? null;
}

export function localDraftsLabel(count: number): string {
  return count === 0 ? "0 · none in this tab" : `${count} · not submitted`;
}

const EARNINGS: [string, string] = ["Earnings", "Not shown here · payments not implemented"];

/** The summary tiles for a state. `drafts` is the live number of LOCAL-DATA drafts in this tab. */
export function providerTiles(state: ProviderStateKey, drafts: number): [string, string][] {
  const local: [string, string] = ["Local drafts in this tab", localDraftsLabel(drafts)];
  const count = registeredCount(state);
  switch (state) {
    case "enrolled":
    case "empty":
      return [["Sharing as", PROVIDER.name], ["Enrolment", `Current · verified ${dayLabel(ENROLMENT.verifiedOn)}`],
        ["Registered datasets", String(count)], local, EARNINGS];
    case "lapsed":
      return [["Sharing as", PROVIDER.name], ["Enrolment", `Ended ${dayLabel(ENROLMENT.endedOn)} · new writes refused`],
        ["Registered datasets", `${count} · still readable`], local, EARNINGS];
    case "noprofile":
      return [["Sharing as", "No provider profile"], ["Enrolment", "None · ask the workspace owner"], local];
    case "pending":
      return [["Sharing as", "Not yet · enrolment pending"], ["Enrolment", `Pending · requested ${dayLabel(ENROLMENT.request.recordedOn)}`],
        ["Registered datasets", "None · writes wait for enrolment"], local];
    case "denied":
      return [["Sharing as", "Not a provider here"], ["Your access", "Read dataset metadata only"], ["Provider writes", "Not permitted for your role"]];
    case "offline":
      return [["Connection", "Offline"], ["Profile and datasets", "Not checked"], local];
    case "unavailable":
      return [["Sharing as", "Unknown · profile not read"], ["Enrolment", "Unknown"], ["Registered datasets", "Unknown"], local];
  }
}

export type ProviderRow = {
  key: string;
  /** Dataset name, used to name the row action. */
  name: string;
  cells: [dataset: string, version: string, rights: string, sharing: string, usedBy: string, state: string];
  action: { label: string; href: string };
  local: boolean;
};

export const PROVIDER_COLUMNS = ["Dataset", "Exact version", "Rights recorded", "Sharing now", "Used by", "State"] as const;

function sharingLabel(dataset: RegisteredDataset, grants: readonly Grant[]): string {
  if (!dataset.policy) return "None · no method is eligible";
  const { active, unused } = sharingNow(grants, dataset.snapshotId);
  if (active === 0) return "None · no active grant";
  const grantsWord = active === 1 ? "active grant" : "active grants";
  return `${active} ${grantsWord}, ${unused === 0 ? "none" : unused} of them unused`;
}

export function registeredRow(dataset: RegisteredDataset, grants: readonly Grant[] = GRANTS): ProviderRow {
  const results = usedBy(dataset.snapshotId);
  const state = dataset.readBackOn
    ? `Registered · read back ${dayLabel(dataset.readBackOn)}`
    : dataset.policy ? "Registered · not read back" : "Registered · rights missing";
  return {
    key: dataset.id,
    name: dataset.name,
    local: false,
    cells: [
      `${dataset.name} · ${dataset.id}`,
      `${dataset.snapshotId} · version ${dataset.version} · as of ${dayLabel(dataset.asOf)}`,
      dataset.policy ? `${dataset.policy.permits} · ${dataset.policy.id} v${dataset.policy.version}` : "Unknown · no policy recorded",
      sharingLabel(dataset, grants),
      results.length ? results.join(", ") : "No recorded result",
      state,
    ],
    action: dataset.policy
      ? { label: "Open version", href: `/data?dataset=${encodeURIComponent(`${dataset.id}@${dataset.version}`)}` }
      : { label: "Check rights", href: PROVIDER_LINKS.rights },
  };
}

/** One row per LOCAL-DATA draft held in this tab. A draft has no version, no rights and cannot be shared or used. */
export function localDraftRows(datasets: readonly DatasetVersion[]): ProviderRow[] {
  return datasets
    .filter((d) => d.source === "local_metadata_draft")
    .map((d) => ({
      key: d.id,
      name: d.name,
      local: true,
      cells: [
        `${d.name} · LOCAL-DATA draft`,
        "None · a draft has no version",
        d.proposal ? `Requested: ${d.proposal.requestedPurpose.replaceAll("_", " ")} (intent only)` : "None requested",
        "Cannot be shared",
        "Cannot be used",
        "Local draft · this tab only · unsubmitted",
      ],
      action: { label: "Continue draft", href: `/data?dataset=${encodeURIComponent(`${d.id}@${d.version}`)}` },
    }));
}

export function providerRows(state: ProviderStateKey, datasets: readonly DatasetVersion[]): ProviderRow[] | null {
  const shape = PROVIDER_STATES[state].rows;
  if (shape === "none") return null;
  const registered = shape === "all" ? (registeredDatasets(state) ?? []).map((d) => registeredRow(d)) : [];
  return [...registered, ...localDraftRows(datasets)];
}

/** "Overview for this provider" rows; null where the state shows no overview. */
export function providerOverview(state: ProviderStateKey): [string, string][] | null {
  const shape = PROVIDER_STATES[state].overview;
  if (shape === "none") return null;
  if (shape === "empty")
    return [["People who may use your data now", "Nobody · no grants"], ["Latest activity", "None recorded"], ["Latest refusal", "None recorded"]];
  const registered = registeredDatasets(state) ?? [];
  const people = recipientsNow(GRANTS, registered.map((d) => d.snapshotId));
  const usageDataset = registered.find((d) => d.id === LATEST_USAGE.datasetId);
  return [
    ["People who may use your data now", people.length ? people.join(", ") : "Nobody · no active grants"],
    ["Quality summary", "Unavailable · no quality check has run for these versions"],
    ["Freshness", registered.map((d) => `${d.name} as of ${dayLabel(d.asOf)}`).join(" · ") || "— · no registered version"],
    ["Latest activity", usageDataset
      ? `${minuteLabel(LATEST_USAGE.at)} · ${LATEST_USAGE.kind} of ${usageDataset.name} under ${LATEST_USAGE.grantId}`
      : "None recorded"],
    ["Latest refusal", `${minuteLabel(LATEST_REFUSAL.at)} · request ${LATEST_REFUSAL.requestId} refused (${LATEST_REFUSAL.reason}) · no access changed`],
  ];
}

export const PROVIDER_PAGE_ACTIONS: readonly { label: string; href: string }[] = [
  { label: "Open dataset inputs", href: PROVIDER_LINKS.data },
  { label: "Downstream usage", href: PROVIDER_LINKS.usage },
  { label: "Adoption for this period", href: PROVIDER_LINKS.adoption },
  { label: "Usage and revenue statement", href: PROVIDER_LINKS.statement },
  { label: "Licensed market data (held)", href: PROVIDER_LINKS.marketData },
];
