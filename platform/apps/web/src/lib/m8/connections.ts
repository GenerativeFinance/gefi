// G01-S12 "Connections" (#100). No connections read is connected to the web app, so the list is the demo
// records of the /data reference example, labelled as such. Counts are derived from the rows below; none is
// typed in separately. A state other than the list is chosen with ?state=<key> and is a labelled demo state,
// except "offline", which also follows the browser's own offline signal.
import { DATASETS } from "./data-workspace.ts";
import { REGISTERED_DATASETS } from "./provider-sharing.ts";

export type ConnectionHealth = "healthy" | "expired" | "offline";

export type ConnectionRecord = Readonly<{
  /** Row key; the record's own ID when it has one. */
  key: string;
  /** null: the record does not state an ID. */
  id: string | null;
  /** null: the record does not say where the connector runs. */
  where: "local" | "hosted" | null;
  dataset: Readonly<{ id: string; version: number }>;
  health: ConnectionHealth;
  healthText: string;
  /** Last successful check as recorded, in the time zone the record states; null when not recorded. */
  lastSuccess: string | null;
  nextStep: string;
  /** Only a row with a walkthrough carries one. */
  recoveryHref?: string;
}>;

export const RECOVERY_HREF = "/data/connector-recovery";

/** The four connection cells of the /data reference example's dataset table, and its two failure tiles. */
export const CONNECTIONS: readonly ConnectionRecord[] = Object.freeze([
  Object.freeze({
    key: "CN-04", id: "CN-04", where: "local", dataset: { id: "DS-0102", version: 3 }, health: "healthy",
    healthText: "Healthy", lastSuccess: "30 Nov 2026 22:10 CET", nextStep: "None needed",
  }),
  Object.freeze({
    key: "CN-07", id: "CN-07", where: "hosted", dataset: { id: "DS-0108", version: 5 }, health: "expired",
    healthText: "Credential expired · last data 52 hours old", lastSuccess: null,
    nextStep: "Ask the custodian to re-authorise; see the recovery walkthrough", recoveryHref: RECOVERY_HREF,
  }),
  Object.freeze({
    key: "lakeside", id: null, where: "local", dataset: { id: "DS-0111", version: 2 }, health: "healthy",
    healthText: "Healthy", lastSuccess: null, nextStep: "None needed",
  }),
  Object.freeze({
    key: "CN-11", id: "CN-11", where: null, dataset: { id: "DS-0115", version: 1 }, health: "offline",
    healthText: "Offline since 30 Nov 2026", lastSuccess: "30 Nov 2026 09:12 (time zone not recorded)",
    nextStep: "Runs using DS-0115 are paused; contact the custodian",
  }),
] as ConnectionRecord[]);

export const CONNECTION_COLUMNS = ["Connection", "Where it runs", "Used by dataset", "Health", "Last successful check", "Next step"] as const;

const WHERE: Record<"local" | "hosted", string> = {
  local: "Local, in the data owner’s environment",
  hosted: "Hosted",
};

/** Dataset name, ID and version from the shared dataset records, so a name is never typed twice. */
export function datasetLabel(ref: { id: string; version: number }): string {
  const found = DATASETS.find((d) => d.id === ref.id && d.version === ref.version);
  return found ? `${found.name} ${ref.id} v${ref.version}` : `${ref.id} v${ref.version}`;
}

/** Display cells for one row. Values the record does not state read as an em dash with the reason. */
export function connectionCells(row: ConnectionRecord) {
  return {
    connection: row.id ?? "— · ID not recorded",
    where: row.where ? WHERE[row.where] : "— · not recorded",
    dataset: datasetLabel(row.dataset),
    health: row.healthText,
    lastSuccess: row.lastSuccess ?? "— · not recorded",
    nextStep: row.nextStep,
  };
}

export type ConnectionSummary = { listed: number; healthy: number; needAttention: number };

/** Counts from the rows. Unavailable and loading have no answer, so no count is returned for them. */
export function connectionSummary(rows: readonly ConnectionRecord[], state: ConnectionsStateKey = "list"): ConnectionSummary | null {
  if (state === "unavailable" || state === "loading") return null;
  const healthy = rows.filter((r) => r.health === "healthy").length;
  return { listed: rows.length, healthy, needAttention: rows.length - healthy };
}

/** "4 connections, 2 need attention": what is announced when the list arrives. */
export function arrivalAnnouncement(summary: ConnectionSummary): string {
  const noun = summary.listed === 1 ? "connection" : "connections";
  return `${summary.listed} ${noun}, ${summary.needAttention} need${summary.needAttention === 1 ? "s" : ""} attention`;
}

export type ConnectionsStateKey = "list" | "unavailable" | "loading" | "empty" | "expired" | "unreachable" | "denied" | "offline";

export type ConnectionsState = Readonly<{
  key: ConnectionsStateKey;
  label: string;
  tone: "info" | "warning" | "error";
  /** The unavailable answer is an alert and receives focus; every other state is a polite status. */
  announce: "status" | "alert";
  title: string;
  text: string;
  task: string;
  context: string;
  /** Next state inside this page, or a link to another page. */
  cta: Readonly<{ label: string; next: ConnectionsStateKey } | { label: string; href: string }>;
  tiles: boolean;
  /** Which connection rows the state shows: every row, one row, or none. */
  rows: "all" | "none" | string;
}>;

const CONTEXT = "Northwind Analytics (demo) · demo records · live connection status not connected";
const summaryTitle = (s: ConnectionSummary) => `${s.listed} connections · ${s.healthy} healthy · ${s.needAttention} need attention`;
const ALL = connectionSummary(CONNECTIONS) as ConnectionSummary;

export const PROJECT_ACCESS_HREF = "/workspace/access?project=PRJ-014";

export const CONNECTIONS_STATES: Readonly<Record<ConnectionsStateKey, ConnectionsState>> = Object.freeze({
  list: {
    key: "list", label: "Connections listed", tone: "info", announce: "status",
    title: summaryTitle(ALL),
    text: "Demo records. Live connection status is not connected yet, so the health shown here is not a current reading.",
    task: "You can still: open the connector recovery walkthrough, or go to Datasets.",
    context: CONTEXT, cta: { label: "CN-07 details", next: "expired" }, tiles: true, rows: "all",
  },
  unavailable: {
    key: "unavailable", label: "Service unavailable", tone: "error", announce: "alert",
    title: "The connection list is unavailable",
    text: "The service did not answer. This is different from \"no connections\": the count is unknown, so none is shown.",
    task: "You can still: retry; Datasets and Dataset rights still open.",
    context: "Northwind Analytics (demo) · connection list unavailable · count unknown",
    cta: { label: "Retry", next: "loading" }, tiles: false, rows: "none",
  },
  loading: {
    key: "loading", label: "Loading", tone: "info", announce: "status",
    title: "Loading connections…",
    text: "Connection health is being read. No count and no health is shown until the answer arrives; the dataset table below does not depend on it.",
    task: "You can still: wait, or open Datasets from the navigation.",
    context: CONTEXT, cta: { label: "Demo: show the list", next: "list" }, tiles: false, rows: "none",
  },
  empty: {
    key: "empty", label: "No connections", tone: "info", announce: "status",
    title: "No connections yet",
    text: "This workspace has no connection. Datasets that are file snapshots do not need one.",
    task: "You can still: register a dataset from the Datasets page; registration there is an example and saves nothing.",
    context: CONTEXT, cta: { label: "Show the list", next: "list" }, tiles: true, rows: "none",
  },
  expired: {
    key: "expired", label: "Credential expired", tone: "warning", announce: "status",
    title: "CN-07 credential expired",
    text: "Ask the custodian to re-authorise. Nothing is shown from cache. Runs that need DS-0108 wait; other datasets are unaffected.",
    task: "You can still: follow the recovery walkthrough.",
    context: `Northwind Analytics (demo) · CN-07 · ${datasetLabel({ id: "DS-0108", version: 5 })}`,
    cta: { label: "Show the list", next: "list" }, tiles: true, rows: "CN-07",
  },
  unreachable: {
    key: "unreachable", label: "Connection offline", tone: "error", announce: "status",
    title: "CN-11 (Meridian) unreachable",
    text: "Last success 30 Nov, 09:12. Runs using DS-0115 are paused. It stays in the list with its last known time.",
    task: "You can still: use other datasets; nothing was deleted.",
    context: `Northwind Analytics (demo) · CN-11 · ${datasetLabel({ id: "DS-0115", version: 1 })}`,
    cta: { label: "Show the list", next: "list" }, tiles: true, rows: "CN-11",
  },
  denied: {
    key: "denied", label: "Not permitted", tone: "error", announce: "status",
    title: "You cannot see connections in this project",
    text: "Connection details in this project are limited to its data custodians. Dataset names and rights stay visible on the Datasets page.",
    task: "You can still: see dataset names and rights on Datasets; ask the project’s data owner for connection access.",
    context: "Northwind Analytics (demo) · PRJ-014 · connections not permitted for this session",
    cta: { label: "Check project access", href: PROJECT_ACCESS_HREF }, tiles: false, rows: "none",
  },
  offline: {
    key: "offline", label: "Offline", tone: "warning", announce: "status",
    title: "You are offline",
    text: "Connection health cannot be read. The last list is not shown as current.",
    task: "You can still: retry when online; the dataset table below needs no connection health.",
    context: "Northwind Analytics (demo) · offline · last list not shown as current",
    cta: { label: "Retry", next: "loading" }, tiles: false, rows: "none",
  },
} satisfies Record<ConnectionsStateKey, ConnectionsState>);

/** undefined → the list; a value that names no state → null (the page then shows that the example is unavailable). */
export function parseConnectionsState(value: string | string[] | undefined): ConnectionsStateKey | null {
  if (value === undefined) return "list";
  return typeof value === "string" && Object.hasOwn(CONNECTIONS_STATES, value) ? (value as ConnectionsStateKey) : null;
}

export function connectionsHref(state: ConnectionsStateKey): string {
  return state === "list" ? "/data/connections" : `/data/connections?state=${state}`;
}

/** Rows a state shows. "empty" is the answer of an empty list, so it shows none and counts 0. */
export function connectionRows(state: ConnectionsStateKey): readonly ConnectionRecord[] {
  const rows = CONNECTIONS_STATES[state].rows;
  if (rows === "all") return CONNECTIONS;
  if (rows === "none") return [];
  return CONNECTIONS.filter((r) => r.key === rows);
}

/** The four summary tiles, or null when the state shows none. Empty counts its own (empty) list. */
export function connectionTiles(state: ConnectionsStateKey): [string, string][] | null {
  if (!CONNECTIONS_STATES[state].tiles) return null;
  const summary = connectionSummary(state === "empty" ? [] : CONNECTIONS, state);
  if (!summary) return null;
  return [
    ["Connections listed", String(summary.listed)],
    ["Healthy", String(summary.healthy)],
    ["Need attention", String(summary.needAttention)],
    ["Live status", "Unavailable (not connected)"],
  ];
}

export type ProjectDatasetConnection = Readonly<{
  version: string; rights: string; connection: string; meaning: string; rightsHref?: string;
}>;

/**
 * Datasets of Atlas Runway Plan (PRJ-014), from the shared provider records. Both are file snapshots, so neither
 * has or needs a connection. Rights come from the policy bound to the snapshot; none bound reads "Unknown".
 */
export const PROJECT_DATASET_CONNECTIONS: readonly ProjectDatasetConnection[] = Object.freeze(
  REGISTERED_DATASETS.map((d) => Object.freeze({
    version: `${d.snapshotId} ${d.name}`,
    rights: d.policy ? d.policy.permits : "Unknown",
    connection: "None: file snapshot",
    ...(d.policy
      ? { meaning: "No connection is needed; “none” is not a fault" }
      : { meaning: "Cannot be selected for a run until rights are recorded", rightsHref: "/data/rights" }),
  })),
);
